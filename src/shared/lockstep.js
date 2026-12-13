/* Lockstep sync for two players. No drawing, no sockets, no clock.
   Both computers run the same simulation. Each one sends its own player's commands for a
   tick a few ticks in the future, and a tick only runs once both players' commands for it
   are known. A hash of the whole state is swapped once a second. If the hashes ever differ,
   the host sends a full copy of its state and the guest continues from that. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  var NEUTRAL = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
  var HASH_EVERY = 60;        // ticks between state checks
  var KEEP = 900;             // ticks of commands kept for replays

  function fnv(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16);
  }
  // Hash of everything that matters to the game. Events and local cheat flags are left out.
  function hashState(sim) {
    return fnv(JSON.stringify(sim, function (k, v) { return (k === 'events' || k === 'cheats') ? undefined : v; }));
  }
  // An admin action rides along with a player's command, so every computer applies it on the same tick.
  var ADM_TYPES = ['brown', 'grey', 'teal', 'yellow', 'red', 'green', 'purple', 'white', 'black'];
  function cleanAdm(a) {
    if (!a || typeof a !== 'object') return undefined;
    if (a.k === 'kill') return { k: 'kill' };
    if (a.k === 'spawn' && ADM_TYPES.indexOf(a.type) >= 0) {
      var x = Number(a.x), y = Number(a.y);
      return { k: 'spawn', type: a.type, x: isFinite(x) ? Math.round(x * 100) / 100 : 1, y: isFinite(y) ? Math.round(y * 100) / 100 : 1 };
    }
    if (a.k === 'cheat') {
      var sp = Number(a.speed);
      return { k: 'cheat', god: !!a.god, rapid: !!a.rapid, freezeAI: !!a.freezeAI, speed: sp === 1.5 || sp === 2 || sp === 3 ? sp : 1 };
    }
    return undefined;
  }
  function cleanCmd(c) {
    c = c || NEUTRAL;
    var a = Number(c.aimAngle);
    var out = {
      moveX: Math.max(-1, Math.min(1, Number(c.moveX) || 0)), moveY: Math.max(-1, Math.min(1, Number(c.moveY) || 0)),
      aimAngle: isFinite(a) ? Math.round(a * 1000) / 1000 : 0, fire: !!c.fire, mine: !!c.mine
    };
    var adm = cleanAdm(c.adm);
    if (adm) out.adm = adm;
    return out;
  }

  // opts: slot (this player, 0 is the host and keeps the master copy), slots (how many players, 2 to 4),
  // delay (ticks), send(msg, toSlot) where toSlot is optional, onDesync(info)
  function Lockstep(opts) {
    this.slot = opts.slot; this.host = opts.slot === 0; this.n = opts.slots || 2;
    this.delay = opts.delay == null ? 6 : opts.delay;
    this.send = opts.send || function () {};
    this.onDesync = opts.onDesync || function () {};
    this.stats = { desyncs: 0, resyncs: 0, stalls: 0, steps: 0 };
    this.reset();
  }
  Lockstep.prototype.reset = function () {
    this.inputs = []; this.peerHash = [];
    for (var s = 0; s < this.n; s++) { this.inputs.push({}); this.peerHash.push({}); }
    this.localTick = 0;            // next tick this side will give a command for
    this.myHash = {}; this.snaps = {}; this.sentState = {};
    this.pendingState = null;
    for (var k = 0; k < this.delay; k++) for (var q = 0; q < this.n; q++) this.inputs[q][k] = cleanCmd(NEUTRAL);
    this.localTick = this.delay;
  };

  // How far this side's commands are ahead of the simulation.
  Lockstep.prototype.ahead = function (simTick) { return this.localTick - simTick; };

  // Record this side's command for the next free tick and send it.
  Lockstep.prototype.sample = function (cmd) {
    var c = cleanCmd(cmd), k = this.localTick++;
    this.inputs[this.slot][k] = c;
    this.send({ t: 'in', k: k, c: c });
    return k;
  };

  // Commands for a tick if every player's commands are known, else null.
  Lockstep.prototype.cmdsFor = function (tick) {
    var out = {};
    for (var s = 0; s < this.n; s++) {
      var c = this.inputs[s][tick];
      if (!c) return null;
      out[s] = c;
    }
    return out;
  };

  // Call after the sim has stepped. Sends a state hash on check ticks.
  Lockstep.prototype.afterStep = function (sim) {
    this.stats.steps++;
    var tick = sim.tick;
    if (tick % HASH_EVERY === 0) {
      var h = hashState(sim);
      this.myHash[tick] = h;
      if (this.host) { this.snaps[tick] = JSON.stringify(sim, function (k, v) { return k === 'events' ? undefined : v; }); }
      this.send({ t: 'h', k: tick, h: h });
      for (var s = 0; s < this.n; s++) this.compare(tick, s);
      var old = tick - 5 * HASH_EVERY, self = this;
      [this.myHash, this.snaps, this.sentState].concat(this.peerHash).forEach(function (m) { Object.keys(m).forEach(function (kk) { if (parseInt(kk, 10) <= old) delete m[kk]; }); });
      void self;
    }
    var drop = tick - KEEP;
    if (drop > 0 && tick % 120 === 0) {
      for (var q = 0; q < this.n; q++) Object.keys(this.inputs[q]).forEach(function (kk) { if (Number(kk) < drop) delete this.inputs[q][kk]; }, this);
    }
  };

  // Compare my hash for a tick with another player's. The host checks everyone, the others only
  // check the host, so a mismatch is always settled by the host's copy.
  Lockstep.prototype.compare = function (tick, from) {
    if (from === this.slot) return;
    if (!this.host && from !== 0) return;
    var mine = this.myHash[tick], theirs = this.peerHash[from][tick];
    if (mine === undefined || theirs === undefined) return;
    if (mine === theirs) return;
    this.stats.desyncs++;
    this.onDesync({ tick: tick, slot: from });
    if (this.host) this.sendState(tick, from); else this.send({ t: 'rs', k: tick }, 0);
  };
  Lockstep.prototype.sendState = function (tick, to) {
    var key = tick + ':' + to;
    if (!this.host || this.sentState[key] || !this.snaps[tick]) return;
    this.sentState[key] = true;
    this.send({ t: 'st', k: tick, s: this.snaps[tick] }, to);
  };

  // Handle a message from another player (fromSlot is their slot; with two players it can be left out).
  Lockstep.prototype.receive = function (m, fromSlot) {
    if (!m || typeof m !== 'object') return;
    if (fromSlot === undefined) fromSlot = this.slot === 0 ? 1 : 0;
    if (!Number.isInteger(fromSlot) || fromSlot < 0 || fromSlot >= this.n || fromSlot === this.slot) return;
    if (m.t === 'in') {
      if (!Number.isInteger(m.k) || m.k < 0 || m.k > this.localTick + 600) return;
      this.inputs[fromSlot][m.k] = cleanCmd(m.c);
    } else if (m.t === 'h') {
      if (!Number.isInteger(m.k) || typeof m.h !== 'string') return;
      this.peerHash[fromSlot][m.k] = m.h;
      this.compare(m.k, fromSlot);
    } else if (m.t === 'rs') {
      if (this.host && Number.isInteger(m.k)) this.sendState(m.k, fromSlot);
    } else if (m.t === 'st') {
      if (!this.host && fromSlot === 0 && Number.isInteger(m.k) && typeof m.s === 'string') this.pendingState = { k: m.k, s: m.s };
    }
  };

  // Guests only: if the host sent a full state, returns a new sim at that tick (else null).
  // The caller then replays commands to bring it back up to where this side was.
  Lockstep.prototype.takeSnapshot = function () {
    var p = this.pendingState; this.pendingState = null;
    if (!p) return null;
    var st;
    try { st = JSON.parse(p.s); } catch (e) { return null; }
    if (!st || st.tick !== p.k) return null;
    this.stats.resyncs++;
    return st;
  };

  // Run as many ticks as the known commands allow (at most maxSteps). stepFn(sim, cmds, replay)
  // does one tick. Returns the sim to keep using (it changes when the host sends a full state).
  Lockstep.prototype.pump = function (sim, stepFn, maxSteps) {
    var snap = this.takeSnapshot();
    if (snap) {
      var target = sim.tick;
      sim = snap;
      while (sim.tick < target) {
        var rc = this.cmdsFor(sim.tick);
        if (!rc) break;
        stepFn(sim, rc, true);
      }
    }
    var n = 0;
    while (n < maxSteps && !sim.done) {
      var cmds = this.cmdsFor(sim.tick);
      if (!cmds) { this.stats.stalls++; break; }
      stepFn(sim, cmds, false);
      this.afterStep(sim);
      n++;
    }
    return sim;
  };

  var api = { Lockstep: Lockstep, hashState: hashState, cleanCmd: cleanCmd, NEUTRAL: NEUTRAL, HASH_EVERY: HASH_EVERY };
  if (isNode) module.exports = api; else TK.lockstep = api;
})();
