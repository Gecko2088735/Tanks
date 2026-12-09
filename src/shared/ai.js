/* Enemy tank brains. Each tank type has its own behavior. think() reads the
   state and returns an input command. It never draws and never touches the DOM.
   All randomness goes through the seeded generator stored on the state. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var R = isNode ? require('./rng') : TK.rng;
  var G = isNode ? require('./geom') : TK.geom;

  var PI = Math.PI;

  // Tuning for the four chasing types.
  var TACTICS = {
    red: { keepMin: 3, keepMax: 6.5, bounces: 1, bounceTry: 0.4, lead: 0, err: 0.12, mines: false, dodge: 0, flank: false, fireMin: 10, fireMax: 40, planStep: 2.5 },
    purple: { keepMin: 4, keepMax: 7, bounces: 1, bounceTry: 1, lead: 0.6, err: 0.05, mines: true, mineDist: 4.5, mineMin: 150, mineMax: 300, dodge: 18, flank: true, fireMin: 8, fireMax: 30, planStep: 1.5 },
    white: { keepMin: 3, keepMax: 6, bounces: 1, bounceTry: 0.5, lead: 0, err: 0.16, mines: true, mineDist: 3.5, mineMin: 200, mineMax: 380, dodge: 0, flank: false, fireMin: 12, fireMax: 50, planStep: 3 },
    black: { keepMin: 5.5, keepMax: 8.5, bounces: 0, bounceTry: 0, lead: 1, err: 0.015, mines: true, mineDist: 4.5, mineMin: 120, mineMax: 260, dodge: 42, flank: false, fireMin: 20, fireMax: 60, planStep: 3 }
  };

  function initTank(state, t) {
    t.ai = {
      fireWait: R.int(state, 90) + 30, mineWait: R.int(state, 120) + 60, thinkCd: R.int(state, 20),
      strafeT: 0, strafe: 1, retreatT: 0, wanderT: 0, aimT: 0, coverT: 0, planCd: R.int(state, 30),
      dx: 0, dy: 0, stuck: 0, freeT: 0, fx: 0, fy: 0, aim: t.turret, err: 0, plan: null, cover: null
    };
  }

  function nearestPlayer(state, t) {
    var best = null, bd = 1e9;
    for (var i = 0; i < state.tanks.length; i++) {
      var p = state.tanks[i];
      if (p.team !== 'player' || !p.alive) continue;
      var d = G.dist(t.x, t.y, p.x, p.y);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  function angleTo(a, b) { return Math.atan2(b.y - a.y, b.x - a.x); }

  // Turn a wanted direction into one that does not head into a wall.
  function steer(state, t, dx, dy) {
    var len = Math.hypot(dx, dy);
    if (len < 1e-6) return [0, 0];
    dx /= len; dy /= len;
    var pr = CONFIG.tankRadius * 0.92;
    var offs = [0, 0.5, -0.5, 1.0, -1.0, 1.6, -1.6];
    for (var i = 0; i < offs.length; i++) {
      var c = Math.cos(offs[i]), s = Math.sin(offs[i]);
      var ex = dx * c - dy * s, ey = dx * s + dy * c;
      if (!G.circleWall(state, t.x + ex * 0.45, t.y + ey * 0.45, pr)) return [ex, ey];
    }
    return [0, 0];
  }

  function clearAhead(state, t, dx, dy, d) {
    var pr = CONFIG.tankRadius * 0.92;
    return !G.circleWall(state, t.x + dx * d, t.y + dy * d, pr) && !G.circleWall(state, t.x + dx * d * 0.5, t.y + dy * d * 0.5, pr);
  }

  function wander(state, t, ai, cmd, pause) {
    if (ai.wanderT <= 0 || (ai.stuck > 8)) {
      var tries = 0, a, dx = 0, dy = 0;
      do {
        a = R.int(state, 8) * PI / 4;
        dx = Math.cos(a); dy = Math.sin(a);
        tries++;
      } while (tries < 10 && !clearAhead(state, t, dx, dy, 1.3));
      ai.dx = dx; ai.dy = dy;
      ai.wanderT = R.int(state, 90) + 40;
      ai.stuck = 0;
      if (R.chance(state, pause)) { ai.dx = 0; ai.dy = 0; ai.wanderT = R.int(state, 40) + 20; }
    } else if ((ai.dx || ai.dy) && !clearAhead(state, t, ai.dx, ai.dy, 0.7)) {
      ai.wanderT = 0;
    }
    cmd.moveX = ai.dx; cmd.moveY = ai.dy;
  }

  function mineEscape(state, t) {
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      var d = G.dist(t.x, t.y, m.x, m.y);
      if (d < CONFIG.mine.blastRadius + 0.5) {
        if (d < 0.01) return [1, 0];
        return [t.x - m.x, t.y - m.y];
      }
    }
    return null;
  }

  // Direction to sidestep the soonest bullet that will pass close to this tank.
  function dodgeDir(state, t, win) {
    var best = null, bt = 1e9;
    for (var i = 0; i < state.bullets.length; i++) {
      var b = state.bullets[i];
      if (b.owner === t.id) continue;
      var vx = b.vx / 60, vy = b.vy / 60, vv = vx * vx + vy * vy;
      if (vv < 1e-9) continue;
      var rx = t.x - b.x, ry = t.y - b.y;
      var tc = (rx * vx + ry * vy) / vv;
      if (tc <= 0 || tc > win) continue;
      var cx = b.x + vx * tc - t.x, cy = b.y + vy * tc - t.y;
      if (Math.hypot(cx, cy) > 0.8) continue;
      if (tc < bt) {
        bt = tc;
        var n = Math.hypot(vx, vy);
        var px = -vy / n, py = vx / n;
        if (px * cx + py * cy > 0) { px = -px; py = -py; }
        best = [px, py];
      }
    }
    return best;
  }

  function findCover(state, t, tgt) {
    var best = null, bs = 1e9, r = CONFIG.tankRadius * 0.95;
    for (var k = 0; k < 16; k++) {
      var a = k * G.TAU / 16, ux = Math.cos(a), uy = Math.sin(a);
      for (var dd = 1; dd <= 4; dd++) {
        var px = t.x + ux * dd, py = t.y + uy * dd;
        if (G.circleWall(state, px, py, r)) break;
        if (!G.los(state, px, py, tgt.x, tgt.y)) {
          var score = dd - 0.15 * G.dist(px, py, tgt.x, tgt.y);
          if (score < bs) { bs = score; best = { x: px, y: py }; }
          break;
        }
      }
    }
    return best;
  }

  /* ---------- per type behaviors ---------- */

  function brown(state, t, ai, cmd, tgt) {
    if (ai.aimT <= 0) {
      if (tgt && R.chance(state, 0.2)) ai.aim = angleTo(t, tgt) + R.range(state, -0.15, 0.15);
      else ai.aim = R.range(state, -PI, PI);
      ai.aimT = R.int(state, 120) + 60;
    }
    cmd.aimAngle = ai.aim;
    if (ai.fireWait <= 0 && Math.abs(G.angDiff(t.turret, ai.aim)) < 0.06) {
      cmd.fire = true; ai.fireWait = R.int(state, 130) + 90;
    }
  }

  function grey(state, t, ai, cmd, tgt) {
    wander(state, t, ai, cmd, 0.25);
    if (ai.aimT <= 0) {
      ai.aim = tgt ? angleTo(t, tgt) + R.range(state, -0.5, 0.5) : R.range(state, -PI, PI);
      ai.aimT = R.int(state, 60) + 40;
    }
    cmd.aimAngle = ai.aim;
    if (ai.fireWait <= 0 && Math.abs(G.angDiff(t.turret, ai.aim)) < 0.1) {
      cmd.fire = true; ai.fireWait = R.int(state, 130) + 110;
    }
  }

  function teal(state, t, ai, cmd, tgt) {
    if (!tgt) { wander(state, t, ai, cmd, 0.7); return; }
    var d = G.dist(t.x, t.y, tgt.x, tgt.y);
    var seen = G.los(state, t.x, t.y, tgt.x, tgt.y);
    var ang = angleTo(t, tgt);
    cmd.aimAngle = ang;
    if (seen) {
      if (Math.abs(G.angDiff(t.turret, ang)) < 0.05 && ai.fireWait <= 0) {
        cmd.fire = true; ai.fireWait = R.int(state, 60) + 50; ai.coverT = 70; ai.cover = null;
      }
      if (ai.coverT > 0 || d < 5) {
        if (!ai.cover || ai.thinkCd <= 0) { ai.cover = findCover(state, t, tgt); ai.thinkCd = 20; }
      }
    }
    if (ai.cover && G.dist(t.x, t.y, ai.cover.x, ai.cover.y) > 0.25 && (ai.coverT > 0 || seen)) {
      var s = steer(state, t, ai.cover.x - t.x, ai.cover.y - t.y);
      cmd.moveX = s[0]; cmd.moveY = s[1];
    } else {
      ai.cover = null;
      if (!seen) wander(state, t, ai, cmd, 0.75);
    }
  }

  function yellow(state, t, ai, cmd, tgt) {
    if (ai.wanderT <= 0 || ai.stuck > 5) ai.wanderT = R.int(state, 50) + 20;
    // Re-use wander but with short leashes so it zigzags.
    wander(state, t, ai, cmd, 0.05);
    if (ai.mineWait <= 0) { cmd.mine = true; ai.mineWait = R.int(state, 65) + 45; }
    if (ai.aimT <= 0) {
      ai.aim = tgt ? angleTo(t, tgt) + R.range(state, -0.9, 0.9) : R.range(state, -PI, PI);
      ai.aimT = R.int(state, 40) + 30;
    }
    cmd.aimAngle = ai.aim;
    if (ai.fireWait <= 0 && Math.abs(G.angDiff(t.turret, ai.aim)) < 0.15) {
      cmd.fire = true; ai.fireWait = R.int(state, 100) + 80;
    }
  }

  function green(state, t, ai, cmd, tgt, cfg) {
    if (!tgt) { ai.aim += 0.012; cmd.aimAngle = ai.aim; return; }
    if (ai.thinkCd <= 0) {
      ai.thinkCd = R.int(state, 10) + 12;
      var sh = G.findShot(state, t.x, t.y, tgt.x, tgt.y, cfg.bounces, 0.8, 24);
      var plan = sh;
      if (sh) {
        var tt = sh.len / cfg.bulletSpeed;
        var px = tgt.x + tgt.vx * tt, py = tgt.y + tgt.vy * tt;
        if (!G.wallAt(state, px, py)) {
          var s2 = G.findShot(state, t.x, t.y, px, py, cfg.bounces, 0.8, 24);
          if (s2) plan = s2;
        }
      }
      ai.plan = plan ? { a: plan.angle } : null;
    }
    if (ai.plan) {
      cmd.aimAngle = ai.plan.a;
      if (Math.abs(G.angDiff(t.turret, ai.plan.a)) < 0.025 && ai.fireWait <= 0) {
        cmd.fire = true; ai.fireWait = R.int(state, 25) + 20;
      }
    } else {
      cmd.aimAngle = angleTo(t, tgt);
    }
  }

  function chase(state, t, ai, tgt, P) {
    var gx = tgt.x, gy = tgt.y;
    if (P.flank) {
      var mates = state.tanks.filter(function (o) { return o.alive && o.type === t.type; }).sort(function (a, b) { return a.id - b.id; });
      var n = mates.length, k = mates.indexOf(t);
      if (n > 1) {
        var phi = PI / 4 + k * G.TAU / n;
        var fx = Math.max(1.5, Math.min(state.w - 1.5, tgt.x + Math.cos(phi) * 5));
        var fy = Math.max(1.5, Math.min(state.h - 1.5, tgt.y + Math.sin(phi) * 5));
        var p = G.nearestFree(state, fx, fy);
        if (G.dist(t.x, t.y, p.x, p.y) > 1.5) { gx = p.x; gy = p.y; }
      }
    }
    var field = G.flowField(state, gx, gy);
    var st = G.flowStep(state, t.x, t.y, field);
    if (!st) return [gx - t.x, gy - t.y];
    return [st.x - t.x, st.y - t.y];
  }

  function tactical(state, t, ai, cmd, tgt, cfg, P) {
    if (!tgt) { wander(state, t, ai, cmd, 0.3); return; }
    var dx = tgt.x - t.x, dy = tgt.y - t.y, d = Math.max(0.001, Math.hypot(dx, dy));
    var seen = G.los(state, t.x, t.y, tgt.x, tgt.y);
    var mv = null;
    var esc = mineEscape(state, t);
    var dg = P.dodge > 0 ? dodgeDir(state, t, P.dodge) : null;
    if (esc) mv = esc;
    else if (dg) mv = dg;
    else if (ai.retreatT > 0) mv = [-dx / d, -dy / d];
    else if (!seen || d > P.keepMax) mv = chase(state, t, ai, tgt, P);
    else if (d < P.keepMin) mv = [-dx / d, -dy / d];
    else {
      if (ai.strafeT <= 0) { ai.strafe = -ai.strafe || 1; ai.strafeT = R.int(state, 70) + 40; }
      mv = [-dy / d * ai.strafe, dx / d * ai.strafe];
    }
    var s = steer(state, t, mv[0], mv[1]);
    cmd.moveX = s[0]; cmd.moveY = s[1];

    var aim = null, planShot = false;
    if (seen) {
      var lx = tgt.x, ly = tgt.y;
      if (P.lead > 0) {
        var tt = d / cfg.bulletSpeed;
        var ax = tgt.x + tgt.vx * tt * P.lead, ay = tgt.y + tgt.vy * tt * P.lead;
        if (!G.wallAt(state, ax, ay) && G.los(state, t.x, t.y, ax, ay)) { lx = ax; ly = ay; }
      }
      aim = Math.atan2(ly - t.y, lx - t.x) + ai.err;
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
        var ok = true;
        if (planShot) ok = G.traceShot(state, t.x, t.y, t.turret, P.bounces, 20, tgt.x, tgt.y, CONFIG.tankRadius, t.x, t.y).hit;
        if (ok) {
          cmd.fire = true;
          ai.fireWait = R.int(state, P.fireMax - P.fireMin + 1) + P.fireMin;
          ai.err = R.range(state, -P.err, P.err);
        }
      }
    } else {
      cmd.aimAngle = Math.atan2(dy, dx);
    }
    if (P.mines && ai.mineWait <= 0 && d < P.mineDist) {
      cmd.mine = true;
      ai.mineWait = R.int(state, P.mineMax - P.mineMin) + P.mineMin;
      ai.retreatT = 50;
    }
  }

  function think(state, t) {
    var cfg = CONFIG.enemies[t.type], ai = t.ai;
    ai.fireWait--; ai.mineWait--; ai.thinkCd--; ai.strafeT--; ai.retreatT--;
    ai.wanderT--; ai.aimT--; ai.coverT--; ai.planCd--;
    var cmd = { moveX: 0, moveY: 0, aimAngle: t.turret, fire: false, mine: false };
    var tgt = nearestPlayer(state, t);
    switch (t.type) {
      case 'brown': brown(state, t, ai, cmd, tgt); break;
      case 'grey': grey(state, t, ai, cmd, tgt); break;
      case 'teal': teal(state, t, ai, cmd, tgt); break;
      case 'yellow': yellow(state, t, ai, cmd, tgt); break;
      case 'green': green(state, t, ai, cmd, tgt, cfg); break;
      default: tactical(state, t, ai, cmd, tgt, cfg, TACTICS[t.type]);
    }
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

  var api = { think: think, initTank: initTank, nearestPlayer: nearestPlayer, dodgeDir: dodgeDir, steer: steer, TACTICS: TACTICS };
  if (isNode) module.exports = api; else TK.ai = api;
})();
