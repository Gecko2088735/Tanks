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

  // Build a fresh mission state. opts: players (slots), killedSpawns, seed, freeze.
  function createState(mission, opts) {
    opts = opts || {};
    var slots = opts.players || [0];
    var killed = opts.killedSpawns || [];
    var state = {
      v: 1, tick: 0, clock: 0, missionNo: mission.n, w: mission.w, h: mission.h, walls: mission.walls.slice(),
      rng: opts.rngSeed != null ? (opts.rngSeed >>> 0) : R.hash(opts.seed || 1, mission.n * 7 + 13),
      nextId: 1, freeze: opts.freeze == null ? CONFIG.freezeTicks : opts.freeze,
      tanks: [], bullets: [], mines: [], blasts: [], wrecks: [], events: [],
      kills: 0, killsBySlot: [0, 0], killedSpawns: [],
      enemyTotal: mission.enemyCount, status: 'playing', endTimer: 0, done: false, result: null,
      slots: slots.slice()
    };
    var first = mission.players[slots[0]] || mission.players[0];
    slots.forEach(function (slot) {
      var p = mission.players[slot];
      makeTank(state, { team: 'player', slot: slot, type: 'player', x: p.x, y: p.y, body: 0, turret: 0 });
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
    if (t.fireCd > 0) return false;
    if (countBullets(state, t.id) >= cfg.maxBullets) return false;
    var kind = cfg.shot || 'bullet';
    var sx = t.x + Math.cos(angle) * 0.55, sy = t.y + Math.sin(angle) * 0.55;
    if (G.wallAt(state, sx, sy)) { sx = t.x; sy = t.y; }
    state.bullets.push({
      id: newId(state), owner: t.id, ownerTeam: t.team, ownerSlot: t.slot, kind: kind,
      x: sx, y: sy, vx: Math.cos(angle) * cfg.bulletSpeed, vy: Math.sin(angle) * cfg.bulletSpeed,
      bounces: 0, maxBounces: cfg.bounces, age: 0, dead: false
    });
    t.fireCd = cfg.cooldownTicks;
    state.events.push({ type: 'shot', kind: kind, x: t.x, y: t.y, team: t.team });
    return true;
  }

  function tryMine(state, t) {
    var cfg = cfgOf(t);
    if (t.mineCd > 0 || cfg.maxMines <= 0) return false;
    if (countMines(state, t.id) >= cfg.maxMines) return false;
    var fuse = Math.round(CONFIG.mine.fuseSeconds * CONFIG.tickRate);
    state.mines.push({ id: newId(state), owner: t.id, x: t.x, y: t.y, fuse: fuse, beep: 40, flash: 0, dead: false });
    t.mineCd = cfg.mineCooldownTicks || 20;
    state.events.push({ type: 'mineLaid', x: t.x, y: t.y });
    return true;
  }

  function killTank(state, t, killerId) {
    if (!t.alive) return;
    t.alive = false;
    state.wrecks.push({ x: t.x, y: t.y, type: t.type, slot: t.slot });
    state.events.push({ type: 'tankDestroyed', id: t.id, tankType: t.type, team: t.team, slot: t.slot, x: t.x, y: t.y });
    if (t.team === 'enemy') {
      state.kills++;
      state.killedSpawns.push(t.spawnIdx);
      var k = tankById(state, killerId);
      if (k && k.team === 'player' && k.slot >= 0) state.killsBySlot[k.slot]++;
    }
  }

  function detonate(state, m, killerId) {
    if (m.dead) return;
    m.dead = true;
    var rad = CONFIG.mine.blastRadius;
    state.blasts.push({ id: newId(state), x: m.x, y: m.y, age: 0, radius: rad });
    state.events.push({ type: 'explosion', x: m.x, y: m.y });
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
    if (t.team === 'player') t.turret = aim;
    else t.turret = G.turnToward(t.turret, aim, cfg.turretTurn / CONFIG.tickRate);

    var mx = cmd.moveX || 0, my = cmd.moveY || 0, len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; len = 1; }
    var ox = t.x, oy = t.y;
    if (cfg.speed > 0 && len > 0.001) {
      var sp = cfg.speed / CONFIG.tickRate;
      var moved = moveTank(state, t, mx * sp, my * sp);
      t.treadDist += moved;
      t.body = G.turnToward(t.body, Math.atan2(my, mx), cfg.bodyTurn / CONFIG.tickRate);
    }
    t.vx = (t.x - ox) * CONFIG.tickRate;
    t.vy = (t.y - oy) * CONFIG.tickRate;

    if (t.team === 'player') {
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
      var nx = b.x + b.vx / CONFIG.tickRate, ny = b.y + b.vy / CONFIG.tickRate;
      if (G.wallAt(state, nx, ny)) {
        if (b.bounces < b.maxBounces) {
          var v = G.reflect(state, b.x, b.y, b.vx, b.vy, nx, ny);
          b.vx = v[0]; b.vy = v[1]; b.bounces++;
          state.events.push({ type: 'ricochet', x: b.x, y: b.y, kind: b.kind });
        } else {
          b.dead = true;
          state.events.push({ type: 'bulletWall', x: b.x, y: b.y, kind: b.kind });
          continue;
        }
      } else { b.x = nx; b.y = ny; }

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

  function checkEnd(state) {
    if (state.status === 'playing') {
      if (enemiesAlive(state) === 0) {
        state.status = 'cleared'; state.endTimer = CONFIG.endDelayTicks;
        state.bullets = []; state.mines = [];
        state.events.push({ type: 'missionCleared' });
      } else if (playersAlive(state) === 0) {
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
    if (state.freeze > 0) { state.freeze--; updateBlasts(state); return state; }
    state.clock++;
    commands = commands || {};
    for (var i = 0; i < state.tanks.length; i++) {
      var t = state.tanks[i];
      if (!t.alive) continue;
      if (t.team === 'player') {
        applyTank(state, t, commands[t.slot] || IDLE);
      } else {
        t.invisible = t.type === 'white' && state.clock > CONFIG.whiteInvisibleAfter;
        var cmd = AI.think(state, t);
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

  function cloneState(state) { return JSON.parse(JSON.stringify(state)); }

  var api = {
    createState: createState, step: step, cloneState: cloneState, IDLE: IDLE, makeTank: makeTank,
    tankById: tankById, playersAlive: playersAlive, enemiesAlive: enemiesAlive,
    countBullets: countBullets, countMines: countMines, tryFire: tryFire, tryMine: tryMine,
    killTank: killTank, detonate: detonate
  };
  if (isNode) module.exports = api; else TK.sim = api;
})();
