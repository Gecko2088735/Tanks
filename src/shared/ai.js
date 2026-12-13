/* Enemy tank brains. Each tank type has its own behavior. think() reads the
   state and returns an input command. It never draws and never touches the DOM.
   All randomness goes through the seeded generator stored on the state.

   Shared senses used by every mobile tank:
   - bullet prediction (follows ricochets) and sidestepping
   - mine avoidance (never walks into a live blast zone on purpose)
   - spacing from allied tanks
   - a friendly fire check before every shot */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var R = isNode ? require('./rng') : TK.rng;
  var G = isNode ? require('./geom') : TK.geom;

  var PI = Math.PI;

  // Tuning for the chasing types. dodge is the look ahead in seconds (0 means no dodging).
  var TACTICS = {
    red: { keepMin: 3.5, keepMax: 6.5, bounces: 1, bounceTry: 0.6, lead: 0.5, err: 0.06, mines: false, dodge: 0.45, flank: true, fireMin: 5, fireMax: 22, planStep: 2.5 },
    purple: { keepMin: 4, keepMax: 7, bounces: 1, bounceTry: 1, lead: 0.8, err: 0.025, mines: true, mineDist: 5, mineMin: 110, mineMax: 220, dodge: 0.8, flank: true, fireMin: 4, fireMax: 18, planStep: 1.5 },
    white: { keepMin: 2.5, keepMax: 5.5, bounces: 1, bounceTry: 0.6, lead: 0.5, err: 0.06, mines: true, mineDist: 4.2, mineMin: 140, mineMax: 260, dodge: 0.45, flank: true, fireMin: 6, fireMax: 28, planStep: 3 },
    black: { keepMin: 5.5, keepMax: 8.5, bounces: 0, bounceTry: 0, lead: 1, err: 0.008, mines: true, mineDist: 5, mineMin: 90, mineMax: 200, dodge: 1.1, flank: true, fireMin: 8, fireMax: 32, planStep: 3 }
  };

  function initTank(state, t) {
    t.ai = {
      fireWait: R.int(state, 90) + 30, mineWait: R.int(state, 120) + 60, thinkCd: R.int(state, 20),
      strafeT: 0, strafe: 1, retreatT: 0, wanderT: 0, aimT: 0, coverT: 0, planCd: R.int(state, 30),
      dx: 0, dy: 0, stuck: 0, freeT: 0, fx: 0, fy: 0, aim: t.turret, err: 0, plan: null, cover: null,
      fleeT: 0, fleeX: 0, fleeY: 0, goalT: 0, goalX: 0, goalY: 0,
      pmx: 0, pmy: 0, turnHold: 0, emerg: false, blocked: false, pauseT: 0, commitT: 0, cx: 0, cy: 0
    };
  }

  function nearestPlayer(state, t) {
    var best = null, bd = 1e9;
    for (var i = 0; i < state.tanks.length; i++) {
      var p = state.tanks[i];
      if (p.team === t.team || !p.alive) continue;
      var d = G.dist(t.x, t.y, p.x, p.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function angleTo(a, b) { return Math.atan2(b.y - a.y, b.x - a.x); }
  function norm(x, y) { var l = Math.hypot(x, y); return l < 1e-6 ? [0, 0] : [x / l, y / l]; }

  /* ---------- senses ---------- */

  function liveMineNear(state, x, y, pad) {
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (!m.dead && G.dist(x, y, m.x, m.y) <= CONFIG.mine.blastRadius + pad) return m;
    }
    return null;
  }

  // Turn a wanted direction into one that does not head into a wall or a mine blast.
  function steer(state, t, dx, dy) {
    var len = Math.hypot(dx, dy);
    if (len < 1e-6) return [0, 0];
    dx /= len; dy /= len;
    var pr = CONFIG.tankRadius * 0.92;
    var offs = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6];
    var inside = !!liveMineNear(state, t.x, t.y, 0.2), i, first = null;
    for (i = 0; i < offs.length; i++) {
      var c = Math.cos(offs[i]), s = Math.sin(offs[i]);
      var ex = dx * c - dy * s, ey = dx * s + dy * c;
      if (G.circleWall(state, t.x + ex * 0.45, t.y + ey * 0.45, pr)) continue;
      if (!first) first = [ex, ey];
      if (inside || !liveMineNear(state, t.x + ex * 0.7, t.y + ey * 0.7, 0.1)) return [ex, ey];
    }
    // Every way forward leads into a mine blast: stand still and pick a new goal rather than twitch at its edge.
    if (first && !inside && t.ai) { t.ai.blocked = true; return [0, 0]; }
    return first || [0, 0];
  }

  function clearAhead(state, t, dx, dy, d) {
    var pr = CONFIG.tankRadius * 0.92;
    return !G.circleWall(state, t.x + dx * d, t.y + dy * d, pr) && !G.circleWall(state, t.x + dx * d * 0.5, t.y + dy * d * 0.5, pr);
  }

  // Push away from allied tanks that are too close so groups do not clump or block each other.
  function separation(state, t) {
    var sx = 0, sy = 0;
    for (var i = 0; i < state.tanks.length; i++) {
      var o = state.tanks[i];
      if (o === t || !o.alive || o.team !== t.team) continue;
      var dx = t.x - o.x, dy = t.y - o.y, d = Math.hypot(dx, dy);
      if (d < 1.7 && d > 0.001) { var w = (1.7 - d) / 1.7; sx += dx / d * w; sy += dy / d * w; }
    }
    return [sx, sy];
  }

  // Follow every bullet that is not ours (including ricochets) and find the first one that
  // will pass close to this tank. Returns {t, dir} where dir is a sidestep direction.
  function bulletThreat(state, t, win) {
    var STEP = 1 / 30, n = Math.ceil(win / STEP), best = null, bt = 1e9;
    for (var i = 0; i < state.bullets.length; i++) {
      var b = state.bullets[i];
      if (b.dead || (b.owner === t.id && b.bounces === 0)) continue;
      var vx = b.vx, vy = b.vy, sp = Math.hypot(vx, vy);
      if (sp < 1e-6) continue;
      if (G.dist(b.x, b.y, t.x, t.y) > sp * win + 1.4) continue;
      var x = b.x, y = b.y, bn = b.bounces;
      for (var k = 1; k <= n; k++) {
        var nx = x + vx * STEP, ny = y + vy * STEP;
        if (G.wallAt(state, nx, ny)) {
          if (bn >= b.maxBounces) break;
          var r = G.reflect(state, x, y, vx, vy, nx, ny); vx = r[0]; vy = r[1]; bn++;
          continue;
        }
        x = nx; y = ny;
        if (Math.hypot(x - t.x, y - t.y) < 0.8) {
          if (k * STEP < bt) { bt = k * STEP; best = { vx: vx, vy: vy, x: x, y: y }; }
          break;
        }
      }
    }
    if (!best) return null;
    var p = norm(-best.vy, best.vx);
    if (p[0] * (t.x - best.x) + p[1] * (t.y - best.y) < 0) p = [-p[0], -p[1]];
    if (G.circleWall(state, t.x + p[0] * 0.5, t.y + p[1] * 0.5, CONFIG.tankRadius * 0.92)) {
      p = [-p[0], -p[1]];
      if (G.circleWall(state, t.x + p[0] * 0.5, t.y + p[1] * 0.5, CONFIG.tankRadius * 0.92)) {
        var back = norm(-best.vx, -best.vy);
        return { t: bt, dir: back };
      }
    }
    return { t: bt, dir: p };
  }

  function mineEscape(state, t) {
    var m = liveMineNear(state, t.x, t.y, 0.5);
    if (!m) return null;
    var d = G.dist(t.x, t.y, m.x, m.y);
    if (d < 0.01) return [1, 0];
    return [t.x - m.x, t.y - m.y];
  }

  // True when a shot along the current turret angle would hit one of our own allies.
  function hitsAlly(state, t, angle, bounces) {
    for (var i = 0; i < state.tanks.length; i++) {
      var o = state.tanks[i];
      if (o === t || !o.alive || o.team !== t.team) continue;
      if (G.dist(t.x, t.y, o.x, o.y) > 16) continue;
      var r = G.traceShot(state, t.x, t.y, angle, bounces, 14, o.x, o.y, CONFIG.tankRadius * 1.05);
      if (r.hit) return true;
    }
    return false;
  }

  // True when the shot would cross a live mine that is close enough to catch the shooter in the blast.
  function shotHitsOwnMine(state, t, angle, bounces) {
    var close = [], i, rad = CONFIG.mine.blastRadius + 0.5;
    for (i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (!m.dead && G.dist(t.x, t.y, m.x, m.y) < rad) close.push(m);
    }
    if (!close.length) return false;
    var px = t.x, py = t.y, vx = Math.cos(angle), vy = Math.sin(angle), b = 0, len = 0;
    while (len < 14) {
      var nx = px + vx * 0.15, ny = py + vy * 0.15;
      if (G.wallAt(state, nx, ny)) {
        if (b >= bounces) return false;
        var r = G.reflect(state, px, py, vx, vy, nx, ny); vx = r[0]; vy = r[1]; b++;
        continue;
      }
      px = nx; py = ny; len += 0.15;
      for (i = 0; i < close.length; i++) if (Math.hypot(px - close[i].x, py - close[i].y) < CONFIG.mine.triggerRadius + 0.25) return true;
    }
    return false;
  }

  function fireSafe(state, t, angle, bounces, tgt) {
    if (hitsAlly(state, t, angle, bounces)) return false;
    if (shotHitsOwnMine(state, t, angle, bounces)) return false;
    if (bounces > 0 && tgt) {
      var r = G.traceShot(state, t.x, t.y, angle, bounces, 18, tgt.x, tgt.y, CONFIG.tankRadius, t.x, t.y);
      if (r.self) return false;
    }
    return true;
  }

  function leadPoint(state, t, tgt, speed, lead) {
    var d = G.dist(t.x, t.y, tgt.x, tgt.y), tt = d / speed, i, px = tgt.x, py = tgt.y;
    for (i = 0; i < 2; i++) {
      px = tgt.x + tgt.vx * tt * lead; py = tgt.y + tgt.vy * tt * lead;
      tt = G.dist(t.x, t.y, px, py) / speed;
    }
    if (G.solidAt(state, px, py) || !G.los(state, t.x, t.y, px, py)) return { x: tgt.x, y: tgt.y };
    return { x: px, y: py };
  }

  function wander(state, t, ai, cmd, pause, toward) {
    if (ai.wanderT <= 0 || ai.stuck > 8) {
      var tries = 0, a, dx = 0, dy = 0;
      if (toward && R.chance(state, 0.55)) {
        var f = G.flowField(state, toward.x, toward.y), st = G.flowStep(state, t.x, t.y, f);
        if (st) { var u = norm(st.x - t.x, st.y - t.y); dx = u[0]; dy = u[1]; tries = -1; }
      }
      if (tries >= 0) {
        do {
          a = R.int(state, 8) * PI / 4;
          dx = Math.cos(a); dy = Math.sin(a);
          tries++;
        } while (tries < 10 && !clearAhead(state, t, dx, dy, 1.3));
      }
      ai.dx = dx; ai.dy = dy;
      ai.wanderT = R.int(state, 70) + 30;
      ai.stuck = 0;
      if (R.chance(state, pause)) { ai.dx = 0; ai.dy = 0; ai.wanderT = R.int(state, 40) + 20; }
    } else if ((ai.dx || ai.dy) && !clearAhead(state, t, ai.dx, ai.dy, 0.7)) {
      ai.wanderT = 0;
    }
    cmd.moveX = ai.dx; cmd.moveY = ai.dy;
  }

  // Common movement wrapper: sidestep bullets, escape mines, keep spacing, then steer around walls.
  function applyMove(state, t, cmd, mv, win) {
    var esc = mineEscape(state, t);
    var th = win > 0 ? bulletThreat(state, t, win) : null;
    var m = mv || [0, 0];
    var ai = t.ai;
    // Once a dodge or an escape starts, stick with it for a moment so the tank does not flip at the edge.
    if (ai.commitT > 0 && (ai.cx || ai.cy)) { ai.commitT--; m = [ai.cx, ai.cy]; }
    else if (esc) { m = norm(esc[0], esc[1]); ai.cx = m[0]; ai.cy = m[1]; ai.commitT = 14; }
    else if (th) { m = th.dir; ai.cx = m[0]; ai.cy = m[1]; ai.commitT = 8; }
    else if (m[0] || m[1]) {
      var u = norm(m[0], m[1]), sp = separation(state, t);
      m = [u[0] + sp[0] * 0.9, u[1] + sp[1] * 0.9];
    }
    var s = steer(state, t, m[0], m[1]);
    cmd.moveX = s[0]; cmd.moveY = s[1];
    ai.emerg = !!(esc || th || ai.commitT > 0);
    return !!th;
  }

  function findCover(state, t, tgt) {
    var best = null, bs = 1e9, r = CONFIG.tankRadius * 0.95;
    for (var k = 0; k < 16; k++) {
      var a = k * G.TAU / 16, ux = Math.cos(a), uy = Math.sin(a);
      for (var dd = 1; dd <= 4; dd++) {
        var px = t.x + ux * dd, py = t.y + uy * dd;
        if (G.circleWall(state, px, py, r)) break;
        if (liveMineNear(state, px, py, 0.1)) break;
        if (!G.los(state, px, py, tgt.x, tgt.y)) {
          var score = dd - 0.15 * G.dist(px, py, tgt.x, tgt.y);
          if (score < bs) { bs = score; best = { x: px, y: py }; }
          break;
        }
      }
    }
    return best;
  }

  // Walk toward a spot using the flow field, which respects walls and pits.
  function pathTo(state, t, gx, gy) {
    var field = G.flowField(state, gx, gy);
    var st = G.flowStep(state, t.x, t.y, field);
    if (!st) return [gx - t.x, gy - t.y];
    return [st.x - t.x, st.y - t.y];
  }

  function aimAndFire(state, t, ai, cmd, aim, tol, bounces, tgt, wait) {
    cmd.aimAngle = aim;
    if (ai.fireWait <= 0 && Math.abs(G.angDiff(t.turret, aim)) < tol && fireSafe(state, t, t.turret, bounces, tgt)) {
      cmd.fire = true; ai.fireWait = wait;
      return true;
    }
    return false;
  }

  /* ---------- per type behaviors ---------- */

  // Brown: a turret that cannot move. Slow to react, aims badly, tries an occasional bank shot.
  function brown(state, t, ai, cmd, tgt, cfg) {
    var seen = tgt && G.los(state, t.x, t.y, tgt.x, tgt.y);
    if (ai.aimT <= 0) {
      if (seen) { ai.aim = angleTo(t, tgt) + R.range(state, -0.07, 0.07); ai.aimT = R.int(state, 18) + 14; }
      else if (tgt && R.chance(state, 0.35)) {
        var sh = G.findShot(state, t.x, t.y, tgt.x, tgt.y, cfg.bounces, 5, 18);
        ai.aim = sh ? sh.angle + R.range(state, -0.05, 0.05) : R.range(state, -PI, PI);
        ai.aimT = R.int(state, 70) + 40;
      } else { ai.aim = R.range(state, -PI, PI); ai.aimT = R.int(state, 90) + 50; }
    }
    aimAndFire(state, t, ai, cmd, ai.aim, 0.07, cfg.bounces, tgt, R.int(state, 70) + 50);
  }

  // Grey: slow wanderer that drifts toward you, aims loosely, mostly shoots when it sees you.
  function grey(state, t, ai, cmd, tgt, cfg) {
    var seen = tgt && G.los(state, t.x, t.y, tgt.x, tgt.y);
    var mv = null;
    if (tgt && seen && G.dist(t.x, t.y, tgt.x, tgt.y) < 3.2) mv = norm(t.x - tgt.x, t.y - tgt.y);
    else {
      wander(state, t, ai, cmd, 0.2, tgt);
      mv = [cmd.moveX, cmd.moveY];
    }
    applyMove(state, t, cmd, mv, 0.15);
    if (ai.aimT <= 0) {
      if (seen) ai.aim = angleTo(t, tgt) + R.range(state, -0.14, 0.14);
      else if (tgt && R.chance(state, 0.4)) {
        var sh = G.findShot(state, t.x, t.y, tgt.x, tgt.y, cfg.bounces, 6, 16);
        ai.aim = sh ? sh.angle : angleTo(t, tgt) + R.range(state, -0.8, 0.8);
      } else ai.aim = tgt ? angleTo(t, tgt) + R.range(state, -0.9, 0.9) : R.range(state, -PI, PI);
      ai.aimT = R.int(state, 50) + 30;
    }
    aimAndFire(state, t, ai, cmd, ai.aim, 0.1, cfg.bounces, tgt, R.int(state, 70) + 60);
  }

  // Teal: an ambusher with fast rockets. Hunts for a line of sight, fires once, then ducks behind cover.
  function teal(state, t, ai, cmd, tgt, cfg) {
    if (!tgt) { wander(state, t, ai, cmd, 0.7); return; }
    var d = G.dist(t.x, t.y, tgt.x, tgt.y);
    var seen = G.los(state, t.x, t.y, tgt.x, tgt.y);
    var mv = null;
    if (seen) {
      var lp = leadPoint(state, t, tgt, cfg.bulletSpeed, 0.35);
      var ang = Math.atan2(lp.y - t.y, lp.x - t.x);
      if (aimAndFire(state, t, ai, cmd, ang, 0.045, 0, tgt, R.int(state, 40) + 38)) { ai.coverT = 90; ai.cover = null; }
      if (ai.coverT > 0 || d < 4.5) {
        if (!ai.cover || ai.thinkCd <= 0) { ai.cover = findCover(state, t, tgt); ai.thinkCd = 20; }
      } else if (d > 8.5) mv = pathTo(state, t, tgt.x, tgt.y);
    } else {
      cmd.aimAngle = angleTo(t, tgt);
      if (ai.coverT > 0 && ai.cover && G.dist(t.x, t.y, ai.cover.x, ai.cover.y) > 0.3) mv = [ai.cover.x - t.x, ai.cover.y - t.y];
      else if (ai.coverT > 0) mv = [0, 0];
      else mv = d > 4 ? pathTo(state, t, tgt.x, tgt.y) : [t.x - tgt.x, t.y - tgt.y];
    }
    if (seen && ai.cover && (ai.coverT > 0 || d < 4.5) && G.dist(t.x, t.y, ai.cover.x, ai.cover.y) > 0.25) mv = [ai.cover.x - t.x, ai.cover.y - t.y];
    applyMove(state, t, cmd, mv, 0.45);
  }

  // Yellow: a fast mine layer. Roams toward you, drops a mine, then runs clear of it. Takes loose shots.
  function yellow(state, t, ai, cmd, tgt, cfg) {
    var d = tgt ? G.dist(t.x, t.y, tgt.x, tgt.y) : 99, mv = null;
    var mineCount = 0, i;
    for (i = 0; i < state.mines.length; i++) if (state.mines[i].owner === t.id && !state.mines[i].dead) mineCount++;
    if (ai.fleeT > 0) {
      mv = [t.x - ai.fleeX, t.y - ai.fleeY];
    } else {
      if (ai.goalT <= 0) {
        ai.goalT = R.int(state, 60) + 50;
        // Mostly work toward a spot a few tiles from the player. Sometimes cut across the map.
        if (tgt && R.chance(state, 0.65)) {
          var a = R.range(state, -PI, PI), rr = R.range(state, 2.5, 6);
          var p = G.nearestFree(state, tgt.x + Math.cos(a) * rr, tgt.y + Math.sin(a) * rr);
          for (i = 0; i < 6 && liveMineNear(state, p.x, p.y, 0.6); i++) { a = R.range(state, -PI, PI); p = G.nearestFree(state, tgt.x + Math.cos(a) * rr, tgt.y + Math.sin(a) * rr); }
          ai.goalX = p.x; ai.goalY = p.y;
        } else {
          var q = G.nearestFree(state, R.range(state, 2, state.w - 2), R.range(state, 2, state.h - 2));
          for (i = 0; i < 6 && liveMineNear(state, q.x, q.y, 0.6); i++) q = G.nearestFree(state, R.range(state, 2, state.w - 2), R.range(state, 2, state.h - 2));
          ai.goalX = q.x; ai.goalY = q.y;
        }
      }
      if (G.dist(t.x, t.y, ai.goalX, ai.goalY) < 0.6) ai.goalT = 0;
      mv = pathTo(state, t, ai.goalX, ai.goalY);
      // Never lay a mine without a way out: need open ground and no other mine close by.
      var spot = !liveMineNear(state, t.x, t.y, 0.7) && mineCount < 2;
      var near = tgt && d < 6.5;
      if (spot && ai.mineWait <= 0 && (near || R.chance(state, 0.004))) {
        cmd.mine = true; ai.mineWait = R.int(state, 70) + 60;
        ai.fleeT = 62; ai.fleeX = t.x; ai.fleeY = t.y; ai.goalT = 0;
      }
    }
    applyMove(state, t, cmd, mv, 0.4);
    if (!cmd.mine && ai.mineWait <= 0 && ai.fleeT > 0) cmd.mine = false;
    var seen = tgt && G.los(state, t.x, t.y, tgt.x, tgt.y);
    if (ai.aimT <= 0) {
      if (seen) { var lp = leadPoint(state, t, tgt, cfg.bulletSpeed, 0.5); ai.aim = Math.atan2(lp.y - t.y, lp.x - t.x) + R.range(state, -0.18, 0.18); }
      else ai.aim = tgt ? angleTo(t, tgt) + R.range(state, -0.9, 0.9) : R.range(state, -PI, PI);
      ai.aimT = R.int(state, 30) + 24;
    }
    aimAndFire(state, t, ai, cmd, ai.aim, 0.14, cfg.bounces, tgt, R.int(state, 60) + 55);
  }

  // Green: a fixed turret that does the math. Finds bank shots, leads moving targets, never hits friends.
  function green(state, t, ai, cmd, tgt, cfg) {
    if (!tgt) { ai.aim += 0.012; cmd.aimAngle = ai.aim; return; }
    if (ai.thinkCd <= 0) {
      ai.thinkCd = R.int(state, 10) + 10;
      var sh = G.findShot(state, t.x, t.y, tgt.x, tgt.y, cfg.bounces, 0.8, 24);
      var plan = sh;
      if (sh) {
        var tt = sh.len / cfg.bulletSpeed;
        var px = tgt.x + tgt.vx * tt, py = tgt.y + tgt.vy * tt;
        if (!G.solidAt(state, px, py)) {
          var s2 = G.findShot(state, t.x, t.y, px, py, cfg.bounces, 0.8, 24);
          if (s2) plan = s2;
        }
      }
      ai.plan = plan ? { a: plan.angle } : null;
    }
    if (ai.plan) {
      cmd.aimAngle = ai.plan.a;
      if (Math.abs(G.angDiff(t.turret, ai.plan.a)) < 0.025 && ai.fireWait <= 0 && fireSafe(state, t, t.turret, cfg.bounces, tgt)) {
        cmd.fire = true; ai.fireWait = R.int(state, 22) + 18;
      }
    } else {
      // No shot yet: keep the barrel on the player so it is ready when one opens up.
      cmd.aimAngle = angleTo(t, tgt);
    }
  }

  function chase(state, t, ai, tgt, P) {
    var gx = tgt.x, gy = tgt.y;
    if (P.flank) {
      var mates = state.tanks.filter(function (o) { return o.alive && o.team === t.team && o.type === t.type; }).sort(function (a, b) { return a.id - b.id; });
      var n = mates.length, k = mates.indexOf(t);
      if (n > 1) {
        var phi = PI / 4 + k * G.TAU / n;
        var fx = Math.max(1.5, Math.min(state.w - 1.5, tgt.x + Math.cos(phi) * 5));
        var fy = Math.max(1.5, Math.min(state.h - 1.5, tgt.y + Math.sin(phi) * 5));
        var p = G.nearestFree(state, fx, fy);
        if (G.dist(t.x, t.y, p.x, p.y) > 1.5) { gx = p.x; gy = p.y; }
      }
    }
    return pathTo(state, t, gx, gy);
  }

  // Red, purple, white and black share one brain with different settings.
  function tactical(state, t, ai, cmd, tgt, cfg, P) {
    if (!tgt) { wander(state, t, ai, cmd, 0.3); return; }
    var dx = tgt.x - t.x, dy = tgt.y - t.y, d = Math.max(0.001, Math.hypot(dx, dy));
    var seen = G.los(state, t.x, t.y, tgt.x, tgt.y);
    var mv = null;
    if (ai.retreatT > 0) mv = [-dx / d, -dy / d];
    else if (!seen || d > P.keepMax) mv = chase(state, t, ai, tgt, P);
    else if (d < P.keepMin) mv = [-dx / d, -dy / d];
    else {
      if (ai.strafeT <= 0) { ai.strafe = -ai.strafe || 1; ai.strafeT = R.int(state, 120) + 100; ai.pauseT = 20; }
      var sx = -dy / d * ai.strafe, sy = dx / d * ai.strafe;
      if (ai.pauseT > 0) mv = [0, 0];
      else if (!clearAhead(state, t, sx, sy, 0.9)) {
        // Hit a wall: stop for a moment, then go the other way for a good while.
        ai.strafe = -ai.strafe; ai.pauseT = 25; ai.strafeT = R.int(state, 90) + 80; mv = [0, 0];
      } else mv = [sx, sy];
    }
    applyMove(state, t, cmd, mv, P.dodge);

    var aim = null, planShot = false;
    if (seen) {
      var l = P.lead > 0 ? leadPoint(state, t, tgt, cfg.bulletSpeed, P.lead) : tgt;
      aim = Math.atan2(l.y - t.y, l.x - t.x) + ai.err;
      ai.plan = null;
    } else if (P.bounces > 0 && P.bounceTry > 0) {
      if (ai.planCd <= 0) {
        ai.planCd = R.int(state, 25) + 25; ai.plan = null;
        if (R.chance(state, P.bounceTry)) {
          var sh = G.findShot(state, t.x, t.y, tgt.x, tgt.y, P.bounces, P.planStep, 20);
          if (sh && sh.bounces > 0) ai.plan = { a: sh.angle };
        }
      }
      if (ai.plan) { aim = ai.plan.a; planShot = true; }
    }
    if (aim !== null) {
      cmd.aimAngle = aim;
      if (Math.abs(G.angDiff(t.turret, aim)) < 0.07 && ai.fireWait <= 0) {
        var ok = fireSafe(state, t, t.turret, P.bounces, tgt);
        if (ok && planShot) ok = G.traceShot(state, t.x, t.y, t.turret, P.bounces, 20, tgt.x, tgt.y, CONFIG.tankRadius, t.x, t.y).hit;
        if (ok) {
          cmd.fire = true;
          ai.fireWait = R.int(state, P.fireMax - P.fireMin + 1) + P.fireMin;
          ai.err = R.range(state, -P.err, P.err);
        }
      }
    } else {
      cmd.aimAngle = Math.atan2(dy, dx);
    }
    // Mines: lay one when the player is close, then back off so it is not caught in its own blast.
    if (P.mines && ai.mineWait <= 0 && d < P.mineDist && !liveMineNear(state, t.x, t.y, 0.7)) {
      cmd.mine = true;
      ai.mineWait = R.int(state, P.mineMax - P.mineMin) + P.mineMin;
      ai.retreatT = 50;
    }
  }

  // Smooth the final move so a tank does not twitch back and forth. Sharp turns are blended, and
  // after a big turn the tank holds its new heading for half a second. Dodging bullets and
  // escaping mines skip this so reactions stay instant.
  function smoothMove(state, t, ai, cmd) {
    var wx = cmd.moveX, wy = cmd.moveY, wl = Math.hypot(wx, wy), pl = Math.hypot(ai.pmx, ai.pmy);
    if (ai.turnHold > 0) ai.turnHold--;
    if (!ai.emerg && wl > 0.1 && pl > 0.1) {
      var dot = (wx * ai.pmx + wy * ai.pmy) / (wl * pl);
      if (dot < 0.3) {
        if (ai.turnHold > 0 && clearAhead(state, t, ai.pmx / pl, ai.pmy / pl, 0.7)) { wx = ai.pmx / pl * wl; wy = ai.pmy / pl * wl; }
        else if (ai.turnHold <= 0) ai.turnHold = 30;
      } else {
        var bx = ai.pmx / pl * 0.5 + wx / wl * 0.5, by = ai.pmy / pl * 0.5 + wy / wl * 0.5, bl = Math.hypot(bx, by) || 1;
        wx = bx / bl * wl; wy = by / bl * wl;
      }
    }
    if (wl > 0.1) { ai.pmx = wx; ai.pmy = wy; } else { ai.pmx *= 0.8; ai.pmy *= 0.8; }
    cmd.moveX = wx; cmd.moveY = wy;
  }

  function think(state, t) {
    var cfg = CONFIG.enemies[t.type], ai = t.ai;
    ai.fireWait--; ai.mineWait--; ai.thinkCd--; ai.strafeT--; ai.retreatT--;
    ai.wanderT--; ai.aimT--; ai.coverT--; ai.planCd--; ai.fleeT--; ai.goalT--;
    var cmd = { moveX: 0, moveY: 0, aimAngle: t.turret, fire: false, mine: false };
    ai.emerg = false; ai.blocked = false;
    if (ai.pauseT > 0) ai.pauseT--;
    var tgt = nearestPlayer(state, t);
    switch (t.type) {
      case 'brown': brown(state, t, ai, cmd, tgt, cfg); break;
      case 'grey': grey(state, t, ai, cmd, tgt, cfg); break;
      case 'teal': teal(state, t, ai, cmd, tgt, cfg); break;
      case 'yellow': yellow(state, t, ai, cmd, tgt, cfg); break;
      case 'green': green(state, t, ai, cmd, tgt, cfg); break;
      default: tactical(state, t, ai, cmd, tgt, cfg, TACTICS[t.type]);
    }
    if (ai.blocked) { ai.goalT = 0; ai.wanderT = 0; }
    if (cfg.speed > 0) smoothMove(state, t, ai, cmd);
    if (cfg.speed > 0) {
      var want = Math.hypot(cmd.moveX, cmd.moveY) > 0.1;
      var spd = Math.hypot(t.vx, t.vy);
      if (want && spd < 0.2 * cfg.speed) ai.stuck++; else ai.stuck = Math.max(0, ai.stuck - 2);
      if (ai.freeT > 0) {
        ai.freeT--;
        var s = steer(state, t, ai.fx, ai.fy);
        cmd.moveX = s[0]; cmd.moveY = s[1];
      } else if (ai.stuck > 24) {
        ai.stuck = 0; ai.freeT = 25;
        var a = R.range(state, -PI, PI);
        ai.fx = Math.cos(a); ai.fy = Math.sin(a);
      }
    }
    return cmd;
  }

  // Sudden death: walk straight at the nearest enemy and keep shooting at it. Bullets bounce for
  // ever in this mode, so even a shot that misses on the first pass keeps coming back.
  function hunt(state, t) {
    var cfg = CONFIG.enemies[t.type], ai = t.ai;
    var cmd = { moveX: 0, moveY: 0, aimAngle: t.turret, fire: false, mine: false };
    var tgt = nearestPlayer(state, t);
    if (!tgt) return cmd;
    cmd.aimAngle = angleTo(t, tgt);
    if (cfg.speed > 0 && G.dist(t.x, t.y, tgt.x, tgt.y) > 2.5) {
      var s = steer(state, t, tgt.x, tgt.y);
      cmd.moveX = s[0]; cmd.moveY = s[1];
    }
    ai.fireWait--;
    var aimed = Math.abs(G.angDiff ? G.angDiff(t.turret, cmd.aimAngle) : 0) < 0.5;
    if (ai.fireWait <= 0 && aimed) { cmd.fire = true; ai.fireWait = 20 + R.int(state, 25); }
    return cmd;
  }

  var api = {
    hunt: hunt, think: think, initTank: initTank, nearestPlayer: nearestPlayer, dodgeDir: function (state, t, win) { var r = bulletThreat(state, t, win / 60); return r ? r.dir : null; },
    bulletThreat: bulletThreat, steer: steer, TACTICS: TACTICS, hitsAlly: hitsAlly
  };
  if (isNode) module.exports = api; else TK.ai = api;
})();
