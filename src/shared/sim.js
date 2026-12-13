/* The game simulation. It takes input commands and produces plain state.
   No drawing, no DOM, no clock, no Math.random. Runs at a fixed 60 ticks per second. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var R = isNode ? require('./rng') : TK.rng;
  var G = isNode ? require('./geom') : TK.geom;
  var AI = isNode ? require('./ai') : TK.ai;

  var IDLE = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };

  function cfgOf(t) { return t.type === 'player' ? CONFIG.player : CONFIG.enemies[t.type]; }
  function newId(state) { return state.nextId++; }
  // Human controlled tanks follow input commands. In 1v1 a human can be on either team and allies are AI.
  function isHuman(t) { return t.human !== undefined ? t.human : t.team === 'player'; }

  function makeTank(state, props) {
    var t = {
      id: newId(state), team: 'enemy', slot: -1, type: 'brown', spawnIdx: -1,
      x: 0, y: 0, vx: 0, vy: 0, body: 0, turret: 0, alive: true,
      fireCd: 0, mineCd: 0, prevFire: false, prevMine: false, treadDist: 0, invisible: false, ai: null
    };
    for (var k in props) t[k] = props[k];
    state.tanks.push(t);
    return t;
  }

  // The nearest free tile centre around a point that is not on top of any tank already placed.
  function spotNear(state, base, gap) {
    var cx = Math.floor(base.x), cy = Math.floor(base.y), best = null, bd = 1e9;
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var x = cx + dx + 0.5, y = cy + dy + 0.5;
        if (x < 1 || y < 1 || x > state.w - 1 || y > state.h - 1 || G.circleWall(state, x, y, CONFIG.tankRadius)) continue;
        var ok = true;
        for (var i = 0; i < state.tanks.length; i++) if (Math.hypot(state.tanks[i].x - x, state.tanks[i].y - y) < gap) { ok = false; break; }
        var d = Math.hypot(x - base.x, y - base.y);
        if (ok && d < bd) { bd = d; best = { x: x, y: y }; }
      }
    }
    return best || { x: base.x, y: base.y };
  }

  // Build a fresh mission state. opts: players (slots), killedSpawns, seed, freeze.
  function createState(mission, opts) {
    opts = opts || {};
    var slots = opts.players || [0];
    var killed = opts.killedSpawns || [];
    var state = {
      v: 1, tick: 0, clock: 0, missionNo: mission.n, w: mission.w, h: mission.h, walls: mission.walls.slice(), wallRev: 0,
      rng: opts.rngSeed != null ? (opts.rngSeed >>> 0) : R.hash(opts.seed || 1, mission.n * 7 + 13),
      nextId: 1, freeze: opts.freeze == null ? CONFIG.freezeTicks : opts.freeze,
      tanks: [], bullets: [], mines: [], blasts: [], wrecks: [], events: [],
      cheats: { god: false, freezeAI: false, rapid: false, speed: 1 },
      kills: 0, killsBySlot: [0, 0], killedSpawns: [],
      enemyTotal: mission.enemyCount, status: 'playing', endTimer: 0, done: false, result: null,
      slots: slots.slice()
    };
    var first = mission.players[slots[0]] || mission.players[0];
    slots.forEach(function (slot) {
      var p = mission.players[slot];
      if (!p) p = spotNear(state, first, 1.05);    // a third or fourth player stands next to the first
      var ptype = opts.playerTypes && opts.playerTypes[slot] && CONFIG.enemies[opts.playerTypes[slot]] ? opts.playerTypes[slot] : 'player';
      makeTank(state, { team: 'player', slot: slot, type: ptype, x: p.x, y: p.y, body: 0, turret: 0 });
    });
    mission.enemies.forEach(function (e) {
      if (killed.indexOf(e.spawnIdx) >= 0) return;
      var t = makeTank(state, {
        team: 'enemy', type: e.type, spawnIdx: e.spawnIdx, x: e.x, y: e.y,
        body: Math.atan2(first.y - e.y, first.x - e.x), turret: Math.atan2(first.y - e.y, first.x - e.x)
      });
      AI.initTank(state, t);
    });
    // Enemies that were already destroyed stay destroyed: show them as wrecks.
    mission.enemies.forEach(function (e) {
      if (killed.indexOf(e.spawnIdx) >= 0) state.wrecks.push({ x: e.x, y: e.y, type: e.type, slot: -1 });
    });
    return state;
  }

  function tankById(state, id) {
    for (var i = 0; i < state.tanks.length; i++) if (state.tanks[i].id === id) return state.tanks[i];
    return null;
  }
  function playersAlive(state) { return state.tanks.filter(function (t) { return t.team === 'player' && t.alive; }).length; }
  function enemiesAlive(state) { return state.tanks.filter(function (t) { return t.team === 'enemy' && t.alive; }).length; }
  function countBullets(state, ownerId) {
    var n = 0;
    for (var i = 0; i < state.bullets.length; i++) if (state.bullets[i].owner === ownerId && !state.bullets[i].dead) n++;
    return n;
  }
  function countMines(state, ownerId) {
    var n = 0;
    for (var i = 0; i < state.mines.length; i++) if (state.mines[i].owner === ownerId && !state.mines[i].dead) n++;
    return n;
  }

  /* ---------- movement ---------- */

  function blocked(state, t, nx, ny) {
    var r = CONFIG.tankRadius;
    if (G.circleWall(state, nx, ny, r)) return true;
    for (var i = 0; i < state.tanks.length; i++) {
      var o = state.tanks[i];
      if (o === t || !o.alive) continue;
      var nd = Math.hypot(nx - o.x, ny - o.y);
      if (nd < r * 2) {
        var od = Math.hypot(t.x - o.x, t.y - o.y);
        if (nd < od) return true;
      }
    }
    return false;
  }

  function moveTank(state, t, dx, dy) {
    var ox = t.x, oy = t.y;
    if (dx && !blocked(state, t, t.x + dx, t.y)) t.x += dx;
    if (dy && !blocked(state, t, t.x, t.y + dy)) t.y += dy;
    return Math.hypot(t.x - ox, t.y - oy);
  }

  /* ---------- weapons ---------- */

  function tryFire(state, t, angle) {
    var cfg = cfgOf(t);
    var rapid = isHuman(t) && state.cheats && state.cheats.rapid;
    if (t.fireCd > 0 && !rapid) return false;
    if (countBullets(state, t.id) >= cfg.maxBullets && !rapid) return false;
    var kind = cfg.shot || 'bullet';
    var sx = t.x + Math.cos(angle) * 0.55, sy = t.y + Math.sin(angle) * 0.55;
    if (G.wallAt(state, sx, sy)) { sx = t.x; sy = t.y; }
    state.bullets.push({
      id: newId(state), owner: t.id, ownerTeam: t.team, ownerSlot: t.slot, kind: kind,
      x: sx, y: sy, vx: Math.cos(angle) * cfg.bulletSpeed, vy: Math.sin(angle) * cfg.bulletSpeed,
      bounces: 0, maxBounces: cfg.bounces, age: 0, dead: false
    });
    t.fireCd = cfg.cooldownTicks;
    state.events.push({ type: 'shot', kind: kind, x: t.x, y: t.y, team: t.team, slot: isHuman(t) ? t.slot : -1 });
    return true;
  }

  function tryMine(state, t) {
    var cfg = cfgOf(t);
    var rapid = isHuman(t) && state.cheats && state.cheats.rapid;
    if ((t.mineCd > 0 || countMines(state, t.id) >= cfg.maxMines) && !rapid) return false;
    if (cfg.maxMines <= 0) return false;
    if (state.duel && state.duel.mines === false) return false;
    var fuse = Math.round(CONFIG.mine.fuseSeconds * CONFIG.tickRate);
    state.mines.push({ id: newId(state), owner: t.id, ownerTeam: t.team, x: t.x, y: t.y, fuse: fuse, hot: false, beep: 40, flash: 0, dead: false });
    t.mineCd = cfg.mineCooldownTicks || 20;
    state.events.push({ type: 'mineLaid', x: t.x, y: t.y, slot: isHuman(t) ? t.slot : -1 });
    return true;
  }

  function killTank(state, t, killerId) {
    if (!t.alive) return;
    if (isHuman(t) && state.cheats && state.cheats.god) return;
    t.alive = false;
    var killer = tankById(state, killerId);
    if (state.duel) state.duel.since = 0;
    state.wrecks.push({ x: t.x, y: t.y, type: t.type, slot: t.slot });
    state.events.push({ type: 'tankDestroyed', id: t.id, tankType: t.type, team: t.team, slot: t.slot, x: t.x, y: t.y,
      human: isHuman(t), killerSlot: killer && isHuman(killer) ? killer.slot : -1, killerType: killer ? killer.type : '', killerTeam: killer ? killer.team : '' });
    if (t.team === 'enemy') {
      state.kills++;
      state.killedSpawns.push(t.spawnIdx);
      var k = tankById(state, killerId);
      if (k && k.team === 'player' && k.slot >= 0) state.killsBySlot[k.slot]++;
    }
  }

  // A mine blast breaks oak blocks close to it. Stone blocks and the border never break.
  function breakBlocks(state, m) {
    var r = CONFIG.mine.blockRadius, x0 = Math.floor(m.x - r), x1 = Math.floor(m.x + r), y0 = Math.floor(m.y - r), y1 = Math.floor(m.y + r);
    for (var gy = y0; gy <= y1; gy++) {
      for (var gx = x0; gx <= x1; gx++) {
        if (gx < 1 || gy < 1 || gx >= state.w - 1 || gy >= state.h - 1) continue;
        var i = gy * state.w + gx;
        if (state.walls[i] !== 1) continue;
        if (G.dist(gx + 0.5, gy + 0.5, m.x, m.y) > r) continue;
        state.walls[i] = 0;
        state.wallRev = (state.wallRev || 0) + 1;
        state.events.push({ type: 'blockBreak', x: gx + 0.5, y: gy + 0.5 });
      }
    }
  }

  function detonate(state, m, killerId) {
    if (m.dead) return;
    m.dead = true;
    var rad = CONFIG.mine.blastRadius;
    state.blasts.push({ id: newId(state), x: m.x, y: m.y, age: 0, radius: rad });
    state.events.push({ type: 'explosion', x: m.x, y: m.y });
    breakBlocks(state, m);
    var owner = m.owner;
    for (var i = 0; i < state.tanks.length; i++) {
      var t = state.tanks[i];
      if (t.alive && G.dist(t.x, t.y, m.x, m.y) <= rad) killTank(state, t, killerId != null ? killerId : owner);
    }
    for (var j = 0; j < state.bullets.length; j++) {
      var b = state.bullets[j];
      if (!b.dead && G.dist(b.x, b.y, m.x, m.y) <= rad) b.dead = true;
    }
    for (var k = 0; k < state.mines.length; k++) {
      var o = state.mines[k];
      if (!o.dead && G.dist(o.x, o.y, m.x, m.y) <= rad) detonate(state, o, killerId != null ? killerId : owner);
    }
  }

  /* ---------- per tick pieces ---------- */

  function applyTank(state, t, cmd) {
    var cfg = cfgOf(t);
    if (t.fireCd > 0) t.fireCd--;
    if (t.mineCd > 0) t.mineCd--;

    var aim = isFinite(cmd.aimAngle) ? cmd.aimAngle : t.turret;
    if (isHuman(t)) t.turret = aim;
    else t.turret = G.turnToward(t.turret, aim, cfg.turretTurn / CONFIG.tickRate);

    var mx = cmd.moveX || 0, my = cmd.moveY || 0, len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; len = 1; }
    var ox = t.x, oy = t.y;
    if (cfg.speed > 0 && len > 0.001) {
      var sp = cfg.speed / CONFIG.tickRate * (isHuman(t) && state.cheats ? state.cheats.speed || 1 : 1);
      var moved = moveTank(state, t, mx * sp, my * sp);
      t.treadDist += moved;
      t.body = G.turnToward(t.body, Math.atan2(my, mx), cfg.bodyTurn / CONFIG.tickRate);
    }
    t.vx = (t.x - ox) * CONFIG.tickRate;
    t.vy = (t.y - oy) * CONFIG.tickRate;

    if (isHuman(t)) {
      if (cmd.fire && !t.prevFire) tryFire(state, t, t.turret);
      if (cmd.mine && !t.prevMine) tryMine(state, t);
      t.prevFire = !!cmd.fire; t.prevMine = !!cmd.mine;
    } else {
      if (cmd.fire) tryFire(state, t, t.turret);
      if (cmd.mine) tryMine(state, t);
    }
  }

  function updateBullets(state) {
    var B = state.bullets, i, j;
    for (i = 0; i < B.length; i++) {
      var b = B[i];
      if (b.dead) continue;
      b.age++;
      // Move in small sub steps so a fast rocket can never skip over a wall or squeeze through a corner.
      var stepLen = Math.hypot(b.vx, b.vy) / CONFIG.tickRate, subs = Math.max(1, Math.ceil(stepLen / 0.025)), s, hitWall = false;
      for (s = 0; s < subs; s++) {
        var nx = b.x + b.vx / CONFIG.tickRate / subs, ny = b.y + b.vy / CONFIG.tickRate / subs;
        if (G.stepBlocked(state, b.x, b.y, nx, ny)) { hitWall = true; break; }
        b.x = nx; b.y = ny;
      }
      if (hitWall) {
        if (b.bounces < (state.duel && state.duel.sudden ? 1e6 : b.maxBounces)) {
          var v = G.reflect(state, b.x, b.y, b.vx, b.vy, b.x + b.vx / CONFIG.tickRate / subs, b.y + b.vy / CONFIG.tickRate / subs);
          b.vx = v[0]; b.vy = v[1]; b.bounces++;
          state.events.push({ type: 'ricochet', x: b.x, y: b.y, kind: b.kind });
        } else {
          b.dead = true;
          state.events.push({ type: 'bulletWall', x: b.x, y: b.y, kind: b.kind });
          continue;
        }
      }

      var hitR = CONFIG.tankRadius + CONFIG.bulletRadius;
      for (j = 0; j < state.tanks.length; j++) {
        var t = state.tanks[j];
        if (!t.alive) continue;
        if (b.owner === t.id && b.age < CONFIG.bulletSelfGrace) continue;
        if (G.dist(b.x, b.y, t.x, t.y) < hitR) {
          b.dead = true;
          state.events.push({ type: 'bulletHit', x: b.x, y: b.y });
          killTank(state, t, b.owner);
          break;
        }
      }
      if (b.dead) continue;
      for (j = 0; j < state.mines.length; j++) {
        var m = state.mines[j];
        if (!m.dead && G.dist(b.x, b.y, m.x, m.y) < CONFIG.mine.triggerRadius) {
          b.dead = true;
          detonate(state, m, b.owner);
          break;
        }
      }
      if (b.dead) continue;
      for (j = 0; j < B.length; j++) {
        var c = B[j];
        if (j === i || c.dead || c.owner === b.owner) continue;
        if (G.dist(b.x, b.y, c.x, c.y) < CONFIG.bulletCancelRadius) {
          b.dead = true; c.dead = true;
          state.events.push({ type: 'bulletCancel', x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 });
          break;
        }
      }
    }
    state.bullets = B.filter(function (q) { return !q.dead; });
  }

  function updateMines(state) {
    for (var i = 0; i < state.mines.length; i++) {
      var m = state.mines[i];
      if (m.dead) continue;
      // A tank from the other team that comes close makes the mine count down from 3 seconds.
      // If the 12 second timer is already shorter than that, it keeps its own shorter time.
      var hotTicks = Math.round(CONFIG.mine.proximitySeconds * CONFIG.tickRate);
      if (m.fuse > hotTicks) {
        var team = m.ownerTeam || (tankById(state, m.owner) || {}).team;
        for (var q = 0; q < state.tanks.length; q++) {
          var o = state.tanks[q];
          if (o.alive && o.team !== team && G.dist(o.x, o.y, m.x, m.y) <= CONFIG.mine.proximityRadius) { m.fuse = hotTicks; m.hot = true; break; }
        }
      }
      m.fuse--;
      if (m.flash > 0) m.flash--;
      m.beep--;
      if (m.beep <= 0) {
        m.flash = 5;
        m.beep = Math.max(5, Math.min(44, Math.round(m.fuse / CONFIG.tickRate * 8) + 4));
        state.events.push({ type: 'mineBeep', x: m.x, y: m.y, urgent: m.fuse < 90 });
      }
      if (m.fuse <= 0) detonate(state, m, m.owner);
    }
    state.mines = state.mines.filter(function (q) { return !q.dead; });
    // Bullets removed by a blast.
    state.bullets = state.bullets.filter(function (q) { return !q.dead; });
  }

  function updateBlasts(state) {
    for (var i = 0; i < state.blasts.length; i++) state.blasts[i].age++;
    state.blasts = state.blasts.filter(function (b) { return b.age < CONFIG.mine.blastTicks; });
  }

  // 1v1 rounds: a side is out when all of its tanks are gone. Both gone at once is a draw.
  // When nobody has died for a long time, or both humans are gone and the rest cannot find each
  // other, the round goes to sudden death: everyone is visible, hunts the other team and shoots
  // bullets that bounce for ever, so somebody always wins in the end.
  var STALL_NO_HUMANS = 8 * 60, STALL_ANY = 60 * 60;
  function checkSuddenDeath(state) {
    var d = state.duel;
    if (d.sudden) return;
    d.since = (d.since || 0) + 1;
    var humans = state.tanks.some(function (t) { return t.alive && isHuman(t); });
    if (d.since >= STALL_ANY || (!humans && d.since >= STALL_NO_HUMANS)) {
      d.sudden = true;
      state.events.push({ type: 'suddenDeath' });
    }
  }

  function checkDuelEnd(state) {
    if (state.status === 'playing') checkSuddenDeath(state);
    if (state.status === 'playing') {
      var a = state.tanks.filter(function (t) { return t.team === 'player' && t.alive; }).length;
      var b = state.tanks.filter(function (t) { return t.team === 'enemy' && t.alive; }).length;
      if (a > 0 && b > 0) return;
      state.status = 'ended'; state.endTimer = 50;
      state.duel.winner = a > 0 ? 0 : b > 0 ? 1 : -1;
      state.events.push({ type: 'roundOver', winner: state.duel.winner });
    } else {
      state.endTimer--;
      if (state.endTimer <= 0) { state.done = true; state.result = state.duel.winner === 0 ? 'p0' : state.duel.winner === 1 ? 'p1' : 'draw'; }
    }
  }

  function checkEnd(state) {
    if (state.done) return;
    if (state.duel) { checkDuelEnd(state); return; }
    // The last enemy dying always wins at once, even if the player died in the same moment.
    if (state.status !== 'cleared' && enemiesAlive(state) === 0) {
      state.status = 'cleared'; state.endTimer = 0;
      state.bullets = []; state.mines = [];
      state.events.push({ type: 'missionCleared' });
      state.done = true; state.result = 'cleared';
      return;
    }
    if (state.status === 'playing') {
      if (playersAlive(state) === 0) {
        state.status = 'failed'; state.endTimer = CONFIG.endDelayTicks;
        state.events.push({ type: 'playersDead' });
      }
    } else {
      state.endTimer--;
      if (state.endTimer <= 0) { state.done = true; state.result = state.status; }
    }
  }

  // Advance one tick. commands is { [slot]: {moveX, moveY, aimAngle, fire, mine} }.
  function step(state, commands) {
    state.events = [];
    if (state.done) return state;
    state.tick++;
    commands = commands || {};
    for (var cs in commands) if (commands[cs] && commands[cs].adm) applyAdmin(state, commands[cs].adm);
    if (state.freeze > 0) { state.freeze--; updateBlasts(state); return state; }
    state.clock++;
    for (var i = 0; i < state.tanks.length; i++) {
      var t = state.tanks[i];
      if (!t.alive) continue;
      if (isHuman(t)) {
        applyTank(state, t, commands[t.slot] || IDLE);
      } else {
        t.invisible = t.type === 'white' && state.clock > CONFIG.whiteInvisibleAfter && !(state.duel && state.duel.sudden);
        var cmd = state.cheats && state.cheats.freezeAI ? IDLE : state.duel && state.duel.sudden ? AI.hunt(state, t) : AI.think(state, t);
        applyTank(state, t, cmd);
        if (t.invisible && Math.hypot(t.vx, t.vy) > 0.3 && (state.clock + t.id * 7) % 48 === 0) {
          state.events.push({ type: 'whiteHum', x: t.x, y: t.y });
        }
      }
    }
    updateBullets(state);
    updateMines(state);
    updateBlasts(state);
    checkEnd(state);
    return state;
  }

  /* ---------- admin helpers (used by the admin panel) ---------- */
  function adminSpawn(state, type, x, y) {
    var spawnIdx = 900 + state.tanks.length;
    var t = makeTank(state, { team: 'enemy', type: type, spawnIdx: spawnIdx, x: x, y: y, body: 0, turret: 0 });
    AI.initTank(state, t);
    state.enemyTotal++;
    return t;
  }
  function adminKillAll(state) {
    var p = state.tanks.filter(function (t) { return t.team === 'player' && t.alive; })[0];
    state.tanks.forEach(function (t) { if (t.team === 'enemy' && t.alive) killTank(state, t, p ? p.id : null); });
  }

  // Admin actions sent through the lockstep commands in online games. Every computer applies them on the same tick.
  function applyAdmin(state, op) {
    if (op.k === 'kill') adminKillAll(state);
    else if (op.k === 'spawn') { var p = G.nearestFree(state, op.x, op.y); adminSpawn(state, op.type, p.x, p.y); }
    else if (op.k === 'cheat') state.cheats = { god: !!op.god, freezeAI: !!op.freezeAI, rapid: !!op.rapid, speed: op.speed || 1 };
  }

  function cloneState(state) { return JSON.parse(JSON.stringify(state)); }

  var api = {
    createState: createState, step: step, cloneState: cloneState, IDLE: IDLE, makeTank: makeTank, isHuman: isHuman,
    tankById: tankById, playersAlive: playersAlive, enemiesAlive: enemiesAlive,
    countBullets: countBullets, countMines: countMines, tryFire: tryFire, tryMine: tryMine,
    applyAdmin: applyAdmin, killTank: killTank, detonate: detonate, adminSpawn: adminSpawn, adminKillAll: adminKillAll
  };
  if (isNode) module.exports = api; else TK.sim = api;
})();
