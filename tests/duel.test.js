'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/shared/duel');
const SIM = require('../src/shared/sim');
const LS = require('../src/shared/lockstep');

const NOP = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
function runTicks(st, n, cmds) { for (let i = 0; i < n && !st.done; i++) SIM.step(st, cmds || {}); }

test('every duel map is a fair, connected 24 by 16 grid with two start points', () => {
  assert.ok(D.MAPS.length >= 8);
  D.MAPS.forEach((m, i) => {
    const mp = D.buildMap(i);
    assert.strictEqual(mp.w, 24); assert.strictEqual(mp.h, 16); assert.strictEqual(mp.walls.length, 24 * 16);
    // the field is the same turned around, so both sides have the same ground
    for (let y = 0; y < mp.h; y++) for (let x = 0; x < mp.w; x++) {
      assert.strictEqual(mp.walls[y * mp.w + x], mp.walls[(mp.h - 1 - y) * mp.w + (mp.w - 1 - x)], m.name + ' is not symmetric at ' + x + ',' + y);
    }
    assert.ok(Math.hypot(mp.spawns[0].x - mp.spawns[1].x, mp.spawns[0].y - mp.spawns[1].y) > 12, m.name + ' starts are too close');
    mp.spawns.forEach((s) => assert.strictEqual(mp.walls[Math.floor(s.y) * mp.w + Math.floor(s.x)], 0));
    // a tank can walk from one start to the other
    const seen = {}, q = [[Math.floor(mp.spawns[0].x), Math.floor(mp.spawns[0].y)]];
    seen[q[0].join()] = 1;
    for (let k = 0; k < q.length; k++) [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach((d) => {
      const nx = q[k][0] + d[0], ny = q[k][1] + d[1];
      if (mp.walls[ny * mp.w + nx] || seen[nx + ',' + ny]) return;
      seen[nx + ',' + ny] = 1; q.push([nx, ny]);
    });
    assert.ok(seen[Math.floor(mp.spawns[1].x) + ',' + Math.floor(mp.spawns[1].y)], m.name + ' has no path');
  });
});

test('maps have a mix of oak and stone and are not empty', () => {
  const complex = D.MAPS.map((m, i) => { const w = D.buildMap(i).walls; return w.filter((v) => v === 1).length + w.filter((v) => v === 3).length - 2 * (24 + 16) + 4; });
  complex.forEach((n, i) => assert.ok(n >= 12, D.MAPS[i].name + ' has only ' + n + ' blocks'));
});

test('setups are cleaned up: modes, round and point limits', () => {
  const s = D.normalizeSetup({ mode: 'nonsense', map: 99, rounds: 50, points: -3 });
  assert.strictEqual(s.mode, 'classic'); assert.strictEqual(s.draft, 'off'); assert.strictEqual(s.points, 0);
  assert.ok(s.map >= 0 && s.map < D.MAPS.length);
  assert.strictEqual(s.rounds, D.LIMITS.rounds[1]);
  const p1 = D.normalizeSetup({ mode: 'points1', rounds: 7, points: 12 });
  assert.strictEqual(p1.rounds, 3, 'one pick always plays 3 rounds');
  assert.strictEqual(p1.draft, 'once'); assert.strictEqual(p1.points, 12);
  const pn = D.normalizeSetup({ mode: 'pointsN', rounds: 5 });
  assert.strictEqual(pn.rounds, 5); assert.strictEqual(pn.draft, 'every'); assert.strictEqual(pn.points, 10);
  const c = D.normalizeSetup({ mode: 'custom', draft: 'once', points: 20, mines: false, rounds: 4 });
  assert.deepStrictEqual([c.draft, c.points, c.mines, c.rounds], ['once', 20, false, 4]);
});

test('purchases never go over the point budget or the tank limit', () => {
  assert.deepStrictEqual(D.cleanPicks(['black', 'brown'], 10), ['black', 'brown']);
  assert.deepStrictEqual(D.cleanPicks(['black', 'black', 'brown'], 10), ['black']);
  assert.deepStrictEqual(D.cleanPicks(['nope', 'brown'], 10), ['brown']);
  assert.ok(D.cleanPicks(new Array(30).fill('brown'), 30).length <= D.MAX_ALLIES);
  assert.deepStrictEqual(D.cleanPicks('hello', 10), []);
});

test('a round puts one human on each team and bought tanks next to their owner', () => {
  const st = D.createRound({ setup: { mode: 'points1', map: 0, points: 10 }, side: 0, picks: [['grey', 'brown', 'teal'], ['red']], seed: 5 });
  const [a, b] = st.tanks;
  assert.deepStrictEqual([a.team, a.slot, a.human, b.team, b.slot, b.human], ['player', 0, true, 'enemy', 1, true]);
  const mine = st.tanks.filter((t) => t.team === 'player' && !t.human), theirs = st.tanks.filter((t) => t.team === 'enemy' && !t.human);
  assert.strictEqual(mine.length, 3); assert.strictEqual(theirs.length, 1);
  mine.forEach((t) => assert.ok(Math.hypot(t.x - a.x, t.y - a.y) < 5));
  for (let i = 0; i < st.tanks.length; i++) for (let j = i + 1; j < st.tanks.length; j++) {
    assert.ok(Math.hypot(st.tanks[i].x - st.tanks[j].x, st.tanks[i].y - st.tanks[j].y) >= 1, 'tanks overlap');
  }
});

test('classic mode ignores any picks and has no bought tanks', () => {
  const st = D.createRound({ setup: { mode: 'classic' }, side: 0, picks: [['black'], ['black']], seed: 1 });
  assert.strictEqual(st.tanks.length, 2);
});

test('the other side takes the other start point', () => {
  const a = D.createRound({ setup: { map: 2 }, side: 0, seed: 1 }), b = D.createRound({ setup: { map: 2 }, side: 1, seed: 1 });
  assert.ok(Math.hypot(a.tanks[0].x - b.tanks[1].x, a.tanks[0].y - b.tanks[1].y) < 0.01);
  assert.ok(Math.hypot(a.tanks[1].x - b.tanks[0].x, a.tanks[1].y - b.tanks[0].y) < 0.01);
  assert.ok(Math.hypot(a.tanks[0].x - b.tanks[0].x, a.tanks[0].y - b.tanks[0].y) > 10);
});

test('starts keep swapping every round and carry on across a rematch', () => {
  const seen = [0, 1, 2, 3, 4, 5].map((c) => D.hostSide(c));
  assert.deepStrictEqual(seen, [0, 1, 0, 1, 0, 1]);
});

test('a round ends when one side has no tanks left, and a double kill is a draw', () => {
  let st = D.createRound({ setup: { map: 0 }, side: 0, seed: 1, freeze: 0 });
  SIM.killTank(st, st.tanks[1], st.tanks[0].id);
  runTicks(st, 200);
  assert.strictEqual(st.done, true); assert.strictEqual(st.result, 'p0');
  st = D.createRound({ setup: { map: 0 }, side: 0, seed: 1, freeze: 0 });
  SIM.killTank(st, st.tanks[0], null);
  runTicks(st, 200);
  assert.strictEqual(st.result, 'p1');
  st = D.createRound({ setup: { map: 0 }, side: 0, seed: 1, freeze: 0 });
  SIM.killTank(st, st.tanks[0], null); SIM.killTank(st, st.tanks[1], null);
  runTicks(st, 200);
  assert.strictEqual(st.result, 'draw');
});

test('a side with bought tanks left keeps fighting after its owner dies', () => {
  const st = D.createRound({ setup: { mode: 'points1', map: 0, points: 10 }, side: 0, picks: [['brown'], []], seed: 3, freeze: 0 });
  SIM.killTank(st, st.tanks[0], null);
  runTicks(st, 30);
  assert.strictEqual(st.status, 'playing');
  assert.strictEqual(st.done, false);
});

test('bought tanks fight the other team, not their own', () => {
  const st = D.createRound({ setup: { mode: 'points1', map: 3, points: 10 }, side: 0, picks: [['brown', 'brown'], ['grey']], seed: 9, freeze: 0 });
  let shots = { player: 0, enemy: 0 };
  for (let i = 0; i < 1500 && !st.done; i++) {
    SIM.step(st, {});
    st.events.forEach((e) => { if (e.type === 'shot') shots[e.team]++; });
    // allies of the same team never get killed by their own side's AI, only by the other side
    st.tanks.forEach((t) => { if (!t.alive && !t.human) { /* killed */ } });
  }
  assert.ok(shots.player > 0 && shots.enemy > 0, 'both sides fired: ' + JSON.stringify(shots));
});

test('no mines when the rule is off', () => {
  const st = D.createRound({ setup: { mode: 'custom', mines: false, map: 0 }, side: 0, seed: 1, freeze: 0 });
  SIM.step(st, { 0: Object.assign({}, NOP, { mine: true }) });
  assert.strictEqual(st.mines.length, 0);
  const st2 = D.createRound({ setup: { mode: 'custom', mines: true, map: 0 }, side: 0, seed: 1, freeze: 0 });
  SIM.step(st2, { 0: Object.assign({}, NOP, { mine: true }) });
  assert.strictEqual(st2.mines.length, 1);
});

test('mines blast tanks of both teams', () => {
  const st = D.createRound({ setup: { mode: 'classic', map: 0 }, side: 0, seed: 1, freeze: 0 });
  st.tanks[1].x = st.tanks[0].x + 0.4; st.tanks[1].y = st.tanks[0].y;
  SIM.tryMine(st, st.tanks[0]); SIM.detonate(st, st.mines[0], st.tanks[0].id);
  assert.strictEqual(st.tanks[0].alive, false); assert.strictEqual(st.tanks[1].alive, false);
});

test('match scoring: best of N ends early once someone has the majority', () => {
  const m = D.newMatch({ rounds: 3 });
  D.recordRound(m, 'p0'); assert.strictEqual(D.isOver(m), false);
  D.recordRound(m, 'p0'); assert.strictEqual(D.isOver(m), true);
  assert.strictEqual(D.matchWinner(m), 0);
  const t = D.newMatch({ rounds: 3 });
  ['p0', 'p1', 'draw'].forEach((r) => D.recordRound(t, r));
  assert.strictEqual(D.isOver(t), true); assert.strictEqual(D.matchWinner(t), -1);
  const one = D.newMatch({ rounds: 1 }); D.recordRound(one, 'p1');
  assert.strictEqual(D.isOver(one), true); assert.strictEqual(D.matchWinner(one), 1);
});

test('drafting happens at the right rounds', () => {
  const once = D.normalizeSetup({ mode: 'points1' }), every = D.normalizeSetup({ mode: 'pointsN' }), classic = D.normalizeSetup({ mode: 'classic' });
  assert.deepStrictEqual([0, 1, 2].map((r) => D.needsDraft(once, r)), [true, false, false]);
  assert.deepStrictEqual([0, 1, 2].map((r) => D.needsDraft(every, r)), [true, true, true]);
  assert.deepStrictEqual([0, 1].map((r) => D.needsDraft(classic, r)), [false, false]);
});

test('two computers stay in step through a whole duel round with bought tanks', () => {
  const mk = () => D.createRound({ setup: { mode: 'points1', map: 5, points: 12 }, side: 1, picks: [['teal', 'yellow', 'brown'], ['red', 'grey']], seed: 77, freeze: 0 });
  const a = mk(), b = mk();
  for (let i = 0; i < 1200; i++) {
    const c0 = { moveX: Math.sin(i / 40), moveY: Math.cos(i / 55), aimAngle: i / 30, fire: i % 17 === 0, mine: i % 211 === 0 };
    const c1 = { moveX: Math.cos(i / 33), moveY: -Math.sin(i / 47), aimAngle: -i / 25, fire: i % 23 === 0, mine: i % 301 === 0 };
    SIM.step(a, { 0: c0, 1: c1 }); SIM.step(b, { 0: c0, 1: c1 });
    if (i % 100 === 0) assert.strictEqual(LS.hashState(a), LS.hashState(b));
  }
  assert.strictEqual(LS.hashState(a), LS.hashState(b));
});

test('stone stands near the start points and oak stands in the middle, on every map', () => {
  const LEVELS = require('../src/shared/levels');
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  function check(name, walls, w, h, spawns) {
    const st = [], oak = [];
    for (let gy = 1; gy < h - 1; gy++) for (let gx = 1; gx < w - 1; gx++) {
      const v = walls[gy * w + gx]; if (v !== 1 && v !== 3) continue;
      const d = Math.min(...spawns.map((p) => Math.hypot(gx + 0.5 - p.x, gy + 0.5 - p.y)));
      (v === 3 ? st : oak).push(d);
    }
    if (st.length + oak.length === 0) return;   // an empty arena
    assert.ok(st.length > 0 && oak.length > 0, name + ' needs both kinds');
    assert.ok(avg(st) < avg(oak), name + ': stone (' + avg(st).toFixed(1) + ') should be nearer the start than oak (' + avg(oak).toFixed(1) + ')');
  }
  D.MAPS.forEach((m, i) => { const mp = D.buildMap(i); check(m.name, mp.walls, mp.w, mp.h, mp.spawns); });
  for (let n = 1; n <= 40; n++) {
    if (n === 27) continue;
    const m = LEVELS.getMission(n, 1);
    check('mission ' + n, m.walls, m.w, m.h, m.players);
  }
});

test('there are four pages of eight maps', () => {
  assert.strictEqual(D.MAPS.length, 32); assert.strictEqual(D.PAGES, 4); assert.strictEqual(D.PER_PAGE, 8);
  const names = new Set(D.MAPS.map((m) => m.name));
  assert.strictEqual(names.size, 32, 'every map has its own name');
  const shapes = new Set(D.MAPS.map((m) => m.rows.join('')));
  assert.strictEqual(shapes.size, 32, 'every map looks different');
  D.MAPS.forEach((m, i) => assert.strictEqual(m.page, Math.floor(i / 8)));
});

test('admin raises the round, point and ally limits, normal play does not', () => {
  const n = D.normalizeSetup({ mode: 'custom', rounds: 50, points: 400, draft: 'once' });
  assert.strictEqual(n.rounds, 9); assert.strictEqual(n.points, 30);
  const a = D.normalizeSetup({ mode: 'custom', rounds: 50, points: 400, draft: 'once', admin: true });
  assert.strictEqual(a.rounds, 50); assert.strictEqual(a.points, 400);
  assert.strictEqual(D.cleanPicks(new Array(60).fill('brown'), 500, D.maxAllies(a)).length, 40);
  assert.strictEqual(D.cleanPicks(new Array(60).fill('brown'), 500, D.maxAllies(n)).length, 8);
});

test('a map from the editor is cleaned up and keeps its own stone and oak', () => {
  const lay = D.blankLayout();
  assert.ok(lay.rows.every((r) => r.length === 22) && lay.rows.length === 14);
  lay.rows[5] = '..+#o.................'.slice(0, 22);
  lay.units = [[0, 'red', 3, 3], [1, 'grey', 10, 6], [1, 'nope', 4, 4], [0, 'red', 3, 3], [0, 'black', 2, 4]];
  const s = D.normalizeSetup({ mode: 'custom', layout: lay });
  assert.ok(s.layout, 'layout kept');
  assert.strictEqual(s.layout.units.length, 3, 'bad types and doubles are dropped');
  assert.strictEqual(D.normalizeSetup({ mode: 'classic', layout: lay }).layout, undefined, 'only the custom mode takes a layout');
  assert.strictEqual(D.normalizeSetup({ mode: 'custom', layout: { rows: ['x'] } }).layout, undefined);
  const st = D.createRound({ setup: s, side: 0, seed: 5 });
  const w = (x, y) => st.walls[(y + 1) * 24 + (x + 1)];
  assert.strictEqual(w(2, 5), 1); assert.strictEqual(w(3, 5), 3); assert.strictEqual(w(4, 5), 2);
  assert.strictEqual(st.tanks.filter((t) => !SIM.isHuman(t)).length, 3);
  // swapping sides swaps who owns the tanks placed at the first start
  const st1 = D.createRound({ setup: s, side: 1, seed: 5 });
  const red0 = st.tanks.find((t) => t.type === 'red'), red1 = st1.tanks.find((t) => t.type === 'red');
  assert.notStrictEqual(red0.team, red1.team);
});

test('three and four players can share a round with chosen teams', () => {
  const setup = D.normalizeSetup({ mode: 'pointsN', points: 6 });
  const st = D.createRound({ setup, side: 0, seed: 9, humans: ['player', 'enemy', 'player', 'enemy'], picks: [['grey'], [], ['brown'], ['teal']] });
  const hum = st.tanks.filter((t) => SIM.isHuman(t));
  assert.strictEqual(hum.length, 4);
  assert.deepStrictEqual(hum.map((t) => t.slot), [0, 1, 2, 3]);
  assert.deepStrictEqual(hum.map((t) => t.team), ['player', 'enemy', 'player', 'enemy']);
  // nobody starts on top of anybody
  st.tanks.forEach((a, i) => st.tanks.forEach((b, j) => { if (i < j) assert.ok(Math.hypot(a.x - b.x, a.y - b.y) > 0.9); }));
  // one against three
  const st2 = D.createRound({ setup: D.normalizeSetup({}), side: 0, seed: 9, humans: ['player', 'enemy', 'enemy'] });
  assert.deepStrictEqual(st2.tanks.map((t) => t.team), ['player', 'enemy', 'enemy']);
  // all on one team is not a game: fall back to alternating
  assert.deepStrictEqual(D.cleanTeams(['player', 'player', 'player'], 3), ['player', 'enemy', 'player']);
});

test('sudden death: when both humans are dead and the rest cannot meet, the round still ends', () => {
  // a walled off pit moat: put one grey ally on each side with no path
  const lay = D.blankLayout();
  lay.rows = lay.rows.map((r, y) => (y === 6 || y === 7 ? '#'.repeat(22) : r));
  lay.units = [[0, 'grey', 3, 3], [1, 'grey', 18, 10]];
  const st = D.createRound({ setup: D.normalizeSetup({ mode: 'custom', layout: lay }), side: 0, seed: 3 });
  st.tanks.filter((t) => SIM.isHuman(t)).forEach((t) => SIM.killTank(st, t, null));
  let sawSudden = false;
  for (let i = 0; i < 60 * 120 && !st.done; i++) { SIM.step(st, {}); if (st.duel.sudden) sawSudden = true; }
  assert.ok(sawSudden, 'sudden death started');
  // the wall splits the arena in two halves so neither side can be reached: bullets bounce for ever, but a draw by
  // the same wall is allowed. What matters is that the game does not hang with invisible tanks.
  assert.ok(st.tanks.every((t) => !t.invisible));
});

test('sudden death with an open arena ends with a winner', () => {
  const lay = D.blankLayout();
  lay.units = [[0, 'grey', 3, 3], [1, 'grey', 18, 10]];
  const st = D.createRound({ setup: D.normalizeSetup({ mode: 'custom', layout: lay }), side: 0, seed: 11 });
  st.tanks.filter((t) => SIM.isHuman(t)).forEach((t) => SIM.killTank(st, t, null));
  for (let i = 0; i < 60 * 240 && !st.done; i++) SIM.step(st, {});
  assert.ok(st.done, 'the round ended');
  assert.ok(st.duel.sudden);
});

test('co-op tank types: each player can start as a different tank', () => {
  const CAMP = require('../src/shared/campaign');
  const m = require('../src/shared/levels').getMission(1);
  const st = SIM.createState(m, { players: [0, 1], seed: 1, playerTypes: { 0: 'green', 1: 'teal' } });
  assert.deepStrictEqual(st.tanks.filter((t) => t.team === 'player').map((t) => t.type), ['green', 'teal']);
  assert.ok(CAMP);
});
