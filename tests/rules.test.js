'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const L = require('../src/shared/levels');
const C = require('../src/shared/campaign');
const S = require('../src/shared/save');
const SF = require('../src/shared/savefile');
const SIM = require('../src/shared/sim');
const G = require('../src/shared/geom');
const CONFIG = require('../src/shared/config');

function comp(m) {
  const c = {};
  m.enemies.forEach((e) => { c[e.type] = (c[e.type] || 0) + 1; });
  return c;
}

/* ---------- missions ---------- */

const ACT1 = CONFIG.missions.actOne;
const TOTAL = CONFIG.missions.total;

test('the first act has 28 missions and a lot of tanks, and the campaign has 108 missions', () => {
  let total = 0;
  for (let n = 1; n <= ACT1; n++) total += L.getMission(n, 1).enemyCount;
  assert.strictEqual(total, L.actOneTotal());
  assert.strictEqual(ACT1, 28);
  assert.strictEqual(TOTAL, 108);
  assert.ok(total >= 120, 'act one is a long fight, ' + total + ' tanks');
});

test('medals are hard to get: finishing the whole first act is not enough for Gold', () => {
  const need = CONFIG.medals.map((m) => m.tanks);
  assert.deepStrictEqual(need, [40, 90, 160, 300]);
  assert.ok(L.actOneTotal() < need[2], 'Gold needs more than the first act can give');
  assert.ok(L.actOneTotal() > need[1], 'Silver is reachable inside the first act');
});

test('anchor missions', () => {
  const m = (n) => L.getMission(n, 99);
  assert.deepStrictEqual(comp(m(1)), { brown: 1 });
  assert.ok(comp(m(2)).grey >= 1);
  assert.deepStrictEqual(comp(m(5)), { brown: 3, grey: 2 });
  assert.ok(comp(m(6)).teal >= 1);
  assert.deepStrictEqual(comp(m(7)), { teal: 2 });
  assert.deepStrictEqual(comp(m(9)), { teal: 5 });
  assert.ok(comp(m(10)).yellow >= 1);
  assert.deepStrictEqual(comp(m(11)), { yellow: 2 });
  assert.ok(comp(m(13)).red >= 1);
  assert.deepStrictEqual(comp(m(14)), { red: 2 });
  assert.deepStrictEqual(comp(m(16)), { red: 3, green: 2 });
  assert.deepStrictEqual(comp(m(17)), { green: 2 });
  assert.deepStrictEqual(comp(m(19)), { red: 3, green: 3, yellow: 1 });
  assert.ok(comp(m(20)).purple >= 1);
  assert.deepStrictEqual(comp(m(21)), { purple: 2 });
  assert.deepStrictEqual(comp(m(22)), { green: 2, purple: 3, red: 1 });
  assert.deepStrictEqual(comp(m(23)), { green: 6 });
  assert.deepStrictEqual(comp(m(26)), { teal: 1, yellow: 1, red: 1, green: 1, purple: 2 });
  assert.deepStrictEqual(comp(m(27)), { white: 3 });
  assert.deepStrictEqual(comp(m(28)), { white: 2, purple: 3 });
  assert.deepStrictEqual(comp(m(36)), { green: 1, purple: 2, white: 2 });
  assert.ok(comp(m(51)).black >= 1);
  assert.deepStrictEqual(comp(m(58)), { green: 1, white: 1, black: 2 });
  assert.deepStrictEqual(comp(m(82)), { grey: 8 });
  assert.deepStrictEqual(comp(m(108)), { green: 1, black: 4, white: 1, brown: 2 });
});

test('showcase missions give a new tank type its own spotlight', () => {
  [[7, 'teal'], [11, 'yellow'], [14, 'red'], [17, 'green'], [21, 'purple']].forEach(([n, type]) => {
    const m = L.getMission(n, 1);
    assert.ok(m.title, 'mission ' + n + ' has a title');
    assert.ok(m.enemies.every((e) => e.type === type), 'mission ' + n + ' is all ' + type);
    assert.strictEqual(m.enemyCount, 2);
  });
});

test('pits stop tanks but not bullets', () => {
  const m = L.getMission(7, 1);
  const st = SIM.createState(m, { freeze: 0 });
  const pit = m.walls.indexOf(2);
  assert.ok(pit > 0, 'mission 7 has pits');
  const px = (pit % m.w) + 0.5, py = Math.floor(pit / m.w) + 0.5;
  assert.strictEqual(G.wallAt(st, px, py), false, 'bullets fly over pits');
  assert.strictEqual(G.solidAt(st, px, py), true, 'tanks cannot enter pits');
  assert.strictEqual(G.circleWall(st, px, py, CONFIG.tankRadius), true);
  // a tank walking into the pit is stopped
  const t = st.tanks[0];
  t.x = px - 1.6; t.y = py; t.body = 0;
  for (let i = 0; i < 120; i++) SIM.step(st, { 0: { moveX: 1, moveY: 0, aimAngle: 0, fire: false, mine: false } });
  assert.ok(t.x < px - 0.4, 'tank stopped at the pit edge, x=' + t.x);
  // a bullet crosses it
  const b = { id: 99, owner: 0, ownerTeam: 'player', ownerSlot: 0, kind: 'bullet', x: px - 1.2, y: py, vx: 6, vy: 0, bounces: 0, maxBounces: 1, age: 20, dead: false };
  st.bullets.push(b);
  for (let i = 0; i < 20; i++) SIM.step(st, {});
  assert.ok(st.bullets.length === 0 || st.bullets[0].x > px, 'bullet passed the pit');
});

test('mission 4 is very open, mission 27 has no blocks, mission 82 uses arena 4, mission 108 uses arena 1', () => {
  const count = (m) => m.walls.filter((v) => v === 1 || v === 3).length - (2 * m.w + 2 * (m.h - 2));
  assert.ok(count(L.getMission(4, 1)) <= 8);
  assert.strictEqual(count(L.getMission(27, 1)), 0);
  assert.deepStrictEqual(L.getMission(82, 1).walls, L.getMission(4, 1).walls);
  assert.deepStrictEqual(L.getMission(108, 1).walls, L.getMission(1, 1).walls);
});

test('every first act mission uses its own arena and the maps are all different', () => {
  const seen = new Set();
  for (let n = 1; n <= ACT1; n++) seen.add(JSON.stringify(L.getMission(n, 1).walls));
  assert.strictEqual(seen.size, ACT1);
});

test('mission 23 has six green tanks in six different areas', () => {
  const m = L.getMission(23, 1);
  const cell = (e) => (e.ix < 12 ? 0 : e.ix < 16 ? 1 : 2) + (e.iy < 7 ? 0 : 3);
  assert.strictEqual(new Set(m.enemies.map(cell)).size, 6);
});

test('mission 43: the purple tank starts right in the player line of fire', () => {
  const st = SIM.createState(L.getMission(43, 1), { freeze: 0 });
  const p = st.tanks[0], pu = st.tanks.find((t) => t.type === 'purple');
  assert.ok(G.los(st, p.x, p.y, pu.x, pu.y));
  assert.ok(Math.abs(pu.y - p.y) < 0.6);
});

test('each tank color first appears on its listed mission and never earlier', () => {
  const first = {};
  for (let n = 1; n <= TOTAL; n++) {
    L.getMission(n, 4242).enemies.forEach((e) => { if (first[e.type] === undefined) first[e.type] = n; });
  }
  Object.keys(CONFIG.enemies).forEach((t) => {
    assert.ok(first[t] >= CONFIG.enemies[t].first, t + ' appears at ' + first[t]);
  });
  for (let n = 1; n <= ACT1; n++) {
    L.getMission(n, 1).enemies.forEach((e) => assert.ok(n >= CONFIG.enemies[e.type].first, e.type + ' too early in ' + n));
  }
  const want = { brown: 1, grey: 2, teal: 6, yellow: 10, red: 13, green: 16, purple: 20, white: 27, black: 51 };
  Object.keys(want).forEach((t) => assert.strictEqual(first[t], want[t], t));
});

test('every mission has walkable spawns that connect to the player', () => {
  for (let n = 1; n <= TOTAL; n++) {
    const m = L.getMission(n, 777 + n);
    const st = SIM.createState(m, { freeze: 0 });
    const field = G.flowField(st, m.players[0].x, m.players[0].y);
    assert.ok(field[Math.floor(m.players[0].y) * m.w + Math.floor(m.players[0].x)] === 0, 'player on floor ' + n);
    m.enemies.forEach((e) => {
      const d = field[Math.floor(e.y) * m.w + Math.floor(e.x)];
      assert.ok(d >= 0, 'mission ' + n + ' enemy ' + e.type + ' unreachable');
    });
    // all floor tiles reachable (no sealed pockets)
    for (let i = 0; i < m.walls.length; i++) if (!m.walls[i]) assert.ok(field[i] >= 0, 'mission ' + n + ' sealed pocket at ' + i);
    assert.strictEqual(m.enemies.length, m.enemyCount);
  }
});

test('random missions use the right tank count for their number', () => {
  for (let n = ACT1 + 1; n <= TOTAL; n++) {
    if (L.isFixedMission(n)) continue;
    const m = L.getMission(n, 31337);
    const want = n >= 99 ? 9 : n >= 89 ? 8 : n >= 69 ? 7 : n >= 42 ? 6 : 5;
    assert.strictEqual(m.enemyCount, want, 'mission ' + n);
    assert.strictEqual(m.kind, 'random');
  }
  assert.strictEqual(L.enemyCountFor(29), 5);
  assert.strictEqual(L.enemyCountFor(41), 5);
  assert.strictEqual(L.enemyCountFor(42), 6);
  assert.strictEqual(L.enemyCountFor(69), 7);
  assert.strictEqual(L.enemyCountFor(89), 8);
  assert.strictEqual(L.enemyCountFor(99), 9);
});

test('random missions are identical for the same seed and use only allowed arenas', () => {
  for (let n = ACT1 + 1; n <= TOTAL; n++) {
    if (L.isFixedMission(n)) continue;
    const a = L.getMission(n, 2024), b = L.getMission(n, 2024);
    assert.deepStrictEqual(a, b, 'mission ' + n);
    assert.ok(CONFIG.missions.randomArenaExclude.indexOf(a.arena) < 0, 'arena ' + a.arena);
    assert.ok(L.randomArenaList().indexOf(a.arena) >= 0);
  }
  let different = 0;
  for (let n = ACT1 + 1; n <= TOTAL; n++) {
    if (L.isFixedMission(n)) continue;
    if (JSON.stringify(L.getMission(n, 1)) !== JSON.stringify(L.getMission(n, 2))) different++;
  }
  assert.ok(different > 40, 'different seeds change the layout');
});

test('random missions keep enemies away from the player start and from each other', () => {
  for (let n = ACT1 + 1; n <= TOTAL; n++) {
    if (L.isFixedMission(n)) continue;
    const m = L.getMission(n, 9);
    m.enemies.forEach((e) => assert.ok(Math.hypot(e.x - m.players[0].x, e.y - m.players[0].y) >= 5, 'mission ' + n));
    m.enemies.forEach((e, i) => m.enemies.forEach((o, j) => { if (i < j) assert.ok(Math.hypot(e.x - o.x, e.y - o.y) >= 0.9, 'mission ' + n + ' overlap'); }));
  }
});

/* ---------- lives, medals, flow ---------- */

function clearMission(run) {
  const st = C.startMissionState(run, { freeze: 0 });
  st.tanks.filter((t) => t.team === 'enemy').forEach((t) => SIM.killTank(st, t, st.tanks[0].id));
  for (let i = 0; i < 200 && !st.done; i++) SIM.step(st, {});
  assert.strictEqual(st.result, 'cleared');
  return C.finishAttempt(run, st);
}
function failMission(run, killFirst) {
  const st = C.startMissionState(run, { freeze: 0 });
  const foes = st.tanks.filter((t) => t.team === 'enemy');
  for (let i = 0; i < (killFirst || 0); i++) SIM.killTank(st, foes[i], st.tanks[0].id);
  SIM.killTank(st, st.tanks[0], foes[foes.length - 1].id);
  for (let i = 0; i < 200 && !st.done; i++) SIM.step(st, {});
  assert.strictEqual(st.result, 'failed');
  return C.finishAttempt(run, st);
}

test('lives: start at 3, and extra lives come only from the hard missions on the list', () => {
  const run = C.newRun({ mode: 'campaign', seed: 1 });
  assert.strictEqual(run.lives, 3);
  assert.strictEqual(CONFIG.lives.start, 3);
  const got = [];
  for (let i = 1; i <= 40; i++) { const s = clearMission(run); if (s.extraLife) got.push(s.missionNo); }
  assert.deepStrictEqual(got, CONFIG.lives.rewardMissions.filter((n) => n <= 40));
  assert.strictEqual(run.lives, 3 + got.length);
});

test('extra life missions are spread unevenly and are not a fixed step', () => {
  const r = CONFIG.lives.rewardMissions;
  const gaps = r.slice(1).map((n, i) => n - r[i]);
  assert.ok(new Set(gaps).size >= 4, 'gaps differ: ' + gaps);
  assert.ok(r.every((n) => n >= 1 && n <= TOTAL));
  assert.ok(r.every((n) => L.getMission(n, 5).enemyCount >= 4), 'reward missions are big fights');
  assert.ok([7, 14, 18].every((n) => r.indexOf(n) < 0));
});

test('the extra life really lands in the life counter, even after dying on the way', () => {
  const run = C.newRun({ mode: 'campaign', seed: 2, startMission: 9 });
  failMission(run, 0);
  failMission(run, 1);
  assert.strictEqual(run.lives, 1);
  const before = run.lives;
  const s = clearMission(run); // mission 9 is a reward mission
  assert.strictEqual(s.extraLife, true);
  assert.strictEqual(s.livesBefore, before);
  assert.strictEqual(s.livesAfter, before + 1);
  assert.strictEqual(run.lives, 2);
  assert.strictEqual(s.lives, 2);
  assert.strictEqual(run.missionNo, 10);
  // dying again on the next mission costs exactly one
  failMission(run, 0);
  assert.strictEqual(run.lives, 1);
});

test('a reward is paid once per run, and nextReward points at the next one', () => {
  const run = C.newRun({ mode: 'campaign', seed: 2, startMission: 9 });
  assert.strictEqual(C.nextReward(run), 9);
  clearMission(run);
  assert.strictEqual(C.nextReward(run), 19);
  run.missionNo = 9; // replaying the same mission cannot pay twice
  const lives = run.lives;
  const s = clearMission(run);
  assert.strictEqual(s.extraLife, false);
  assert.strictEqual(run.lives, lives);
});

test('dying costs a life, resets positions, keeps destroyed enemies destroyed, 0 lives is game over', () => {
  const run = C.newRun({ mode: 'campaign', seed: 1, startMission: 3 }); // mission 3 has 4 tanks
  const s1 = failMission(run, 1);
  assert.strictEqual(run.lives, 2);
  assert.strictEqual(run.missionNo, 3);
  assert.strictEqual(run.tanksDestroyed, 1);
  const st = C.startMissionState(run, { freeze: 0 });
  assert.strictEqual(st.tanks.filter((t) => t.team === 'enemy').length, 3, 'one enemy stays destroyed');
  const m = L.getMission(3, 1);
  assert.strictEqual(st.tanks[0].x, m.players[0].x);
  assert.strictEqual(st.tanks[0].y, m.players[0].y);
  failMission(run, 0);
  assert.strictEqual(run.lives, 1);
  assert.strictEqual(run.gameOver, false);
  const last = failMission(run, 0);
  assert.strictEqual(run.lives, 0);
  assert.strictEqual(last.gameOver, true);
  assert.strictEqual(run.gameOver, true);
});

test('kills before dying count once toward the total', () => {
  const run = C.newRun({ mode: 'campaign', seed: 1, startMission: 3 });
  failMission(run, 2);
  assert.strictEqual(run.tanksDestroyed, 2);
  clearMission(run); // the other two
  assert.strictEqual(run.tanksDestroyed, 4);
});

test('medal thresholds trigger at exactly 40, 90, 160 and 300 tanks', () => {
  const at = (n) => C.medalFor(n);
  assert.deepStrictEqual([0, 39, 40, 89, 90, 159, 160, 299, 300, 900].map(at), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepStrictEqual(CONFIG.medals.map((m) => m.tanks), [40, 90, 160, 300]);
});

test('clearing missions 1 to 28 in order earns Silver but not Gold, and unlocks all 108 missions', () => {
  let save = S.defaultSave();
  const run = C.newRun({ mode: 'campaign', seed: 5 });
  assert.strictEqual(S.maxUnlocked(save), ACT1);
  let medalAt = {};
  for (let n = 1; n <= ACT1; n++) {
    const s = clearMission(run);
    S.recordAttempt(save, run, s);
    if (!medalAt[run.medal]) medalAt[run.medal] = n;
  }
  assert.strictEqual(run.tanksDestroyed, L.actOneTotal());
  assert.strictEqual(run.medal, 2);
  assert.ok(medalAt[1] < medalAt[2]);
  assert.strictEqual(run.missionNo, ACT1 + 1);
  assert.strictEqual(save.progress.fullUnlocked, true);
  assert.strictEqual(S.maxUnlocked(save), TOTAL);
  assert.strictEqual(save.progress.bestMedal, 2);
  assert.strictEqual(S.isUnlocked(save, TOTAL), true);
});

test('clearing the last mission completes the game', () => {
  const run = C.newRun({ mode: 'campaign', seed: 5, startMission: TOTAL });
  const s = clearMission(run);
  assert.strictEqual(s.completed, true);
  assert.strictEqual(run.completed, true);
});

/* ---------- save and load ---------- */

test('save and load round trip through a real file', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-save-'));
  const file = path.join(dir, 'save.json');
  assert.deepStrictEqual(SF.load(file), S.defaultSave());
  const save = S.defaultSave();
  save.options.showFps = true; save.options.musicVolume = 0.25;
  const run = C.newRun({ mode: 'campaign', seed: 77 });
  for (let i = 0; i < 6; i++) S.recordAttempt(save, run, clearMission(run));
  SF.write(file, save);
  const back = SF.load(file);
  assert.strictEqual(back.options.showFps, true);
  assert.strictEqual(back.options.musicVolume, 0.25);
  assert.strictEqual(back.campaign, undefined, 'the campaign is never resumed');
  assert.deepStrictEqual(back.progress.cleared, [1, 2, 3, 4, 5, 6]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a corrupt save file falls back to defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-save-'));
  const file = path.join(dir, 'save.json');
  fs.writeFileSync(file, '{not json');
  assert.deepStrictEqual(SF.load(file), S.defaultSave());
  fs.writeFileSync(file, JSON.stringify({ version: 2, progress: { cleared: [1, 1, 'x', 500, 3], bestMedal: 99 }, options: { musicVolume: 7 } }));
  const s = SF.load(file);
  assert.deepStrictEqual(s.progress.cleared, [1, 3]);
  assert.strictEqual(s.progress.bestMedal, 4);
  assert.strictEqual(s.options.musicVolume, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('an old version 1 save keeps options and best medal but drops the old mission numbers and any saved run', () => {
  const s = S.sanitize({ version: 1, options: { musicVolume: 0.3 }, progress: { cleared: [1, 2, 20], bestMedal: 3, bestTanks: 90, fullUnlocked: true }, campaign: { mode: 'campaign', missionNo: 8, lives: 2 } });
  assert.deepStrictEqual(s.progress.cleared, []);
  assert.strictEqual(s.progress.bestMedal, 3);
  assert.strictEqual(s.progress.fullUnlocked, true);
  assert.strictEqual(s.options.musicVolume, 0.3);
  assert.strictEqual(s.campaign, undefined);
});

test('practice runs never unlock missions', () => {
  const save = S.defaultSave();
  const prac = C.newRun({ mode: 'practice', seed: 3, startMission: ACT1 });
  S.recordAttempt(save, prac, clearMission(prac));
  assert.strictEqual(save.progress.fullUnlocked, false);
  assert.strictEqual(S.maxUnlocked(save), ACT1);
  assert.ok(save.progress.cleared.indexOf(ACT1) >= 0);
});

test('the unlock all missions option opens everything', () => {
  const save = S.defaultSave();
  assert.strictEqual(S.isUnlocked(save, ACT1 + 1), false);
  save.options.unlockAll = true;
  assert.strictEqual(S.isUnlocked(save, ACT1 + 1), true);
  assert.strictEqual(S.isUnlocked(save, TOTAL), true);
  assert.strictEqual(S.isUnlocked(save, TOTAL + 1), false);
});

test('a game over keeps progress', () => {
  const save = S.defaultSave();
  const run = C.newRun({ mode: 'campaign', seed: 3, startMission: 3 });
  S.recordAttempt(save, run, failMission(run, 2));
  S.recordAttempt(save, run, failMission(run, 0));
  S.recordAttempt(save, run, failMission(run, 0));
  assert.strictEqual(run.gameOver, true);
  assert.strictEqual(save.progress.bestTanks, 2);
});

test('runs that used admin cheats never change the best scores', () => {
  const save = S.defaultSave();
  const run = C.newRun({ mode: 'campaign', seed: 3, startMission: 3 });
  run.cheated = true;
  S.recordAttempt(save, run, clearMission(run));
  assert.strictEqual(save.progress.bestTanks, 0);
  assert.strictEqual(save.progress.bestMedal, 0);
});

test('every arena keeps some stone that a mine can never clear, and the border is stone', () => {
  const LEV = require('../src/shared/levels');
  for (let n = 1; n <= 32; n++) {
    const m = LEV.parseArena(n), w = 24;
    let stone = 0, oak = 0;
    m.walls.forEach((v, i) => {
      const x = i % w, y = (i - x) / w, edge = x === 0 || y === 0 || x === w - 1 || y === 15;
      if (edge) { assert.strictEqual(v, 3, 'border of arena ' + n + ' is stone'); return; }
      if (v === 3) stone++; if (v === 1) oak++;
    });
    if (n !== 27) assert.ok(stone > 0 && oak > 0, 'arena ' + n + ' has both stone (' + stone + ') and oak (' + oak + ')');
  }
});
