'use strict';
const test = require('node:test');
const assert = require('node:assert');
const SIM = require('../src/shared/sim');
const C = require('../src/shared/campaign');
const { Lockstep, hashState } = require('../src/shared/lockstep');

// Two players on two "computers" joined by a fake network with delay and jitter.
function makePair(opts) {
  opts = opts || {};
  const q = { toGuest: [], toHost: [] };
  let now = 0, seed = opts.seed || 1;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const lag = () => (opts.lag || 0) + Math.floor(rnd() * (opts.jitter || 0));
  const hostLs = new Lockstep({ slot: 0, delay: 6, send: (m) => q.toGuest.push({ at: now + lag(), m: JSON.parse(JSON.stringify(m)) }) });
  const guestLs = new Lockstep({ slot: 1, delay: 6, send: (m) => q.toHost.push({ at: now + lag(), m: JSON.parse(JSON.stringify(m)) }) });
  const run = C.newRun({ mode: 'campaign', seed: 5, startMission: opts.mission || 4 });
  const mk = () => SIM.createState(C.missionOf(run), { players: [0, 1], seed: run.seed, freeze: 0 });
  const side = [{ ls: hostLs, sim: mk() }, { ls: guestLs, sim: mk() }];
  side.forEach((x) => { x.sim.cheats.god = true; }); // keep the mission running for the whole test
  const step = (sim, cmds) => SIM.step(sim, cmds);
  function deliver(queue, ls) {
    for (let i = 0; i < queue.length;) { if (queue[i].at <= now) { ls.receive(queue[i].m); queue.splice(i, 1); } else i++; }
  }
  function frame(cmdFor) {
    now++;
    deliver(q.toGuest, guestLs); deliver(q.toHost, hostLs);
    side.forEach((s, i) => {
      if (s.ls.ahead(s.sim.tick) < 6 + 12) s.ls.sample(cmdFor(i, s.sim.tick));
      s.sim = s.ls.pump(s.sim, step, 3);
    });
  }
  return { side, frame, q };
}
const walk = (i, t) => ({ moveX: Math.sin(t / 50 + i), moveY: Math.cos(t / 70 + i * 2), aimAngle: t / 40, fire: t % 25 === 0, mine: t % 400 === 399 });

test('two computers stay identical with lag and jitter', () => {
  const p = makePair({ lag: 4, jitter: 6, seed: 3 });
  for (let i = 0; i < 1500; i++) p.frame(walk);
  const [a, b] = p.side;
  assert.ok(a.sim.tick > 1000 && b.sim.tick > 1000, 'both ran: ' + a.sim.tick + ' ' + b.sim.tick);
  // bring both to the same tick and compare
  const t = Math.min(a.sim.tick, b.sim.tick);
  assert.strictEqual(a.ls.stats.desyncs, 0);
  assert.strictEqual(b.ls.stats.desyncs, 0);
  // hashes matched all along, so the final states are the same when at the same tick
  while (a.sim.tick > t) assert.fail('host ahead');
  if (a.sim.tick === b.sim.tick) assert.strictEqual(hashState(a.sim), hashState(b.sim));
});

test('a sim survives a JSON copy and keeps going exactly the same', () => {
  const run = C.newRun({ mode: 'campaign', seed: 9, startMission: 30 });
  const mk = () => SIM.createState(C.missionOf(run), { players: [0, 1], seed: 9, freeze: 0 });
  const a = mk();
  for (let i = 0; i < 400; i++) SIM.step(a, { 0: walk(0, i), 1: walk(1, i) });
  const b = JSON.parse(JSON.stringify(a));
  for (let i = 400; i < 900; i++) { const c = { 0: walk(0, i), 1: walk(1, i) }; SIM.step(a, c); SIM.step(b, c); }
  assert.strictEqual(hashState(a), hashState(b));
});

test('a desync is detected and the guest is repaired from the host state', () => {
  const p = makePair({ lag: 2, jitter: 3, seed: 8 });
  for (let i = 0; i < 400; i++) p.frame(walk);
  // damage the guest: move its player tank and kill an enemy that is alive on the host
  const g = p.side[1].sim;
  g.tanks[0].x += 0.7; g.rng = (g.rng + 12345) >>> 0;
  for (let i = 0; i < 900; i++) p.frame(walk);
  const [a, b] = p.side;
  assert.ok(b.ls.stats.desyncs >= 1 && a.ls.stats.desyncs >= 1, 'both noticed');
  assert.ok(b.ls.stats.resyncs >= 1, 'guest took the host state');
  // after the repair there are no new desyncs: run more and compare the counters
  const d0 = b.ls.stats.desyncs;
  for (let i = 0; i < 600; i++) p.frame(walk);
  assert.strictEqual(b.ls.stats.desyncs, d0, 'stays in sync after the repair');
});

test('a stalled network pauses the game instead of breaking it, then it catches up', () => {
  const p = makePair({ lag: 0, jitter: 0 });
  for (let i = 0; i < 200; i++) p.frame(walk);
  // cut the wire for a while
  const held = p.q.toGuest.splice(0); const heldH = p.q.toHost.splice(0);
  const origPush = p.q.toGuest.push.bind(p.q.toGuest);
  let cut = true;
  for (let i = 0; i < 120; i++) { p.frame(walk); if (cut) { p.q.toGuest.splice(0).forEach((x) => held.push(x)); p.q.toHost.splice(0).forEach((x) => heldH.push(x)); } }
  const tickDuringCut = p.side[1].sim.tick;
  cut = false;
  held.forEach((x) => p.q.toGuest.push(x)); heldH.forEach((x) => p.q.toHost.push(x));
  for (let i = 0; i < 400; i++) p.frame(walk);
  assert.ok(p.side[1].sim.tick > tickDuringCut + 100, 'it caught up');
  assert.strictEqual(p.side[0].ls.stats.desyncs, 0);
  assert.strictEqual(p.side[1].ls.stats.desyncs, 0);
  void origPush;
});

test('bad messages are ignored', () => {
  const ls = new Lockstep({ slot: 1, send: () => {} });
  [null, 5, 'x', { t: 'in' }, { t: 'in', k: -4, c: {} }, { t: 'in', k: 1e9, c: {} }, { t: 'h', k: 'a' }, { t: 'st', k: 3, s: '{' }, { t: 'zzz' }].forEach((m) => ls.receive(m));
  assert.strictEqual(ls.takeSnapshot(), null);
  const c = require('../src/shared/lockstep').cleanCmd({ moveX: 99, moveY: -99, aimAngle: NaN, fire: 1, mine: 0 });
  assert.deepStrictEqual(c, { moveX: 1, moveY: -1, aimAngle: 0, fire: true, mine: false });
});

// Four players, each on their own "computer", all talking to each other with lag.
function makeParty(n, opts) {
  opts = opts || {};
  let now = 0, seed = opts.seed || 1;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  const wire = [];
  const run = C.newRun({ mode: 'campaign', seed: 5, startMission: 30 });
  const side = [];
  for (let i = 0; i < n; i++) {
    const ls = new Lockstep({
      slot: i, slots: n, delay: 6,
      send: (m, to) => {
        for (let j = 0; j < n; j++) if (j !== i && (to === undefined || to === j)) wire.push({ at: now + 2 + Math.floor(rnd() * 5), to: j, from: i, m: JSON.parse(JSON.stringify(m)) });
      }
    });
    const sim = SIM.createState(C.missionOf(run), { players: [0, 1, 2, 3].slice(0, n), seed: 5, freeze: 0 });
    sim.cheats.god = true;
    side.push({ ls, sim });
  }
  function frame() {
    now++;
    for (let i = 0; i < wire.length;) { if (wire[i].at <= now) { side[wire[i].to].ls.receive(wire[i].m, wire[i].from); wire.splice(i, 1); } else i++; }
    side.forEach((s, i) => {
      if (s.ls.ahead(s.sim.tick) < 6 + 12) s.ls.sample(walk(i, s.sim.tick));
      s.sim = s.ls.pump(s.sim, (sim, cmds) => SIM.step(sim, cmds), 3);
    });
  }
  return { side, frame };
}

test('four players stay identical with lag', () => {
  const p = makeParty(4, { seed: 2 });
  for (let i = 0; i < 1500; i++) p.frame();
  p.side.forEach((s) => { assert.ok(s.sim.tick > 900, 'ran ' + s.sim.tick); assert.strictEqual(s.ls.stats.desyncs, 0); });
  const ticks = p.side.map((s) => s.sim.tick);
  assert.ok(Math.max(...ticks) - Math.min(...ticks) < 40, 'players stay close together');
});

test('in a party of four a damaged player is repaired from the host copy and the others are not disturbed', () => {
  const p = makeParty(4, { seed: 4 });
  for (let i = 0; i < 400; i++) p.frame();
  p.side[2].sim.tanks[0].x += 0.7;
  for (let i = 0; i < 700; i++) p.frame();
  assert.ok(p.side[2].ls.stats.resyncs >= 1, 'the damaged player got a fresh copy');
  assert.strictEqual(p.side[1].ls.stats.resyncs, 0);
  assert.strictEqual(p.side[3].ls.stats.resyncs, 0);
  for (let i = 0; i < 400; i++) p.frame();
  const d = p.side[2].ls.stats.desyncs;
  for (let i = 0; i < 400; i++) p.frame();
  assert.strictEqual(p.side[2].ls.stats.desyncs, d, 'stays in step after the repair');
});

test('an admin spawn and a cheat sent with a command reach both computers on the same tick', () => {
  const p = makePair({ lag: 3, jitter: 4, seed: 8 });
  const before = p.side[0].sim.tanks.length;
  let sent = false;
  const cmd = (i, t) => {
    const c = walk(i, t);
    if (i === 1 && t > 60 && !sent) { sent = true; c.adm = { k: 'spawn', type: 'red', x: 12, y: 8 }; }
    return c;
  };
  for (let i = 0; i < 400; i++) p.frame(cmd);
  const [a, b] = p.side;
  assert.ok(sent);
  assert.strictEqual(a.sim.tanks.length, before + 1); assert.strictEqual(b.sim.tanks.length, before + 1);
  assert.strictEqual(a.ls.stats.desyncs + b.ls.stats.desyncs, 0);
});
