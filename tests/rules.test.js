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

test('missions 1 to 20 contain exactly 84 enemy tanks', () => {
  let total = 0;
  for (let n = 1; n <= 20; n++) total += L.getMission(n, 1).enemyCount;
  assert.strictEqual(total, 84);
});

test('anchor missions match the brief', () => {
  const m = (n) => L.getMission(n, 99);
  assert.deepStrictEqual(comp(m(1)), { brown: 1 });
  assert.ok(comp(m(2)).grey >= 1);
  assert.ok(comp(m(5)).teal >= 1);
  assert.deepStrictEqual(comp(m(7)), { teal: 4 });
  assert.ok(comp(m(8)).yellow >= 1);
  assert.ok(comp(m(10)).red >= 1);
  assert.deepStrictEqual(comp(m(12)), { red: 2, green: 2 });
  assert.deepStrictEqual(comp(m(14)), { red: 3, green: 3 });
  assert.ok(comp(m(15)).purple >= 1);
  assert.deepStrictEqual(comp(m(16)), { green: 2, purple: 3 });
  assert.deepStrictEqual(comp(m(17)), { green: 6 });
  assert.deepStrictEqual(comp(m(18)), { purple: 2, teal: 2, red: 1, green: 1 });
  assert.deepStrictEqual(comp(m(20)), { white: 2 });
  assert.deepStrictEqual(comp(m(30)), { green: 1, purple: 2, white: 2 });
  assert.deepStrictEqual(comp(m(40)), { white: 2, yellow: 2, green: 1, purple: 1 });
  assert.ok(comp(m(50)).black >= 1);
  assert.deepStrictEqual(comp(m(60)), { green: 1, white: 1, black: 2 });
  assert.deepStrictEqual(comp(m(90)), { grey: 8 });
  assert.deepStrictEqual(comp(m(100)), { green: 1, black: 4, white: 1, brown: 2 });
  assert.ok(comp(m(70)).black && comp(m(80)).black);
});

test('mission 12: one red has a direct line to the player, one red is behind a diagonal wall', () => {
  const m = L.getMission(12, 1);
  const st = SIM.createState(m, { freeze: 0 });
  const p = st.tanks[0];
  const reds = st.tanks.filter((t) => t.type === 'red');
  const seen = reds.map((r) => G.los(st, p.x, p.y, r.x, r.y));
  assert.deepStrictEqual(seen.slice().sort(), [false, true]);
});

test('mission 4 is very open, mission 20 has no walls, mission 90 uses the mission 4 arena, mission 100 the mission 1 arena', () => {
  const count = (m) => m.walls.reduce((a, b) => a + b, 0) - (2 * m.w + 2 * (m.h - 2));
  assert.ok(count(L.getMission(4, 1)) <= 8);
  assert.strictEqual(count(L.getMission(20, 1)), 0);
  assert.deepStrictEqual(L.getMission(90, 1).walls, L.getMission(4, 1).walls);
  assert.deepStrictEqual(L.getMission(100, 1).walls, L.getMission(1, 1).walls);
});

test('mission 17 has six green tanks in six different areas', () => {
  const m = L.getMission(17, 1);
  const cell = (e) => (e.ix < 12 ? 0 : e.ix < 16 ? 1 : 2) + (e.iy < 7 ? 0 : 3);
  assert.strictEqual(new Set(m.enemies.map(cell)).size, 6);
});

test('mission 40: the purple tank starts right in the player line of fire', () => {
  const st = SIM.createState(L.getMission(40, 1), { freeze: 0 });
  const p = st.tanks[0], pu = st.tanks.find((t) => t.type === 'purple');
  assert.ok(G.los(st, p.x, p.y, pu.x, pu.y));
  assert.ok(Math.abs(pu.y - p.y) < 0.6);
});

test('each tank color first appears on its listed mission and never earlier', () => {
  const first = {};
  for (let n = 1; n <= 100; n++) {
    L.getMission(n, 4242).enemies.forEach((e) => { if (first[e.type] === undefined) first[e.type] = n; });
  }
  Object.keys(CONFIG.enemies).forEach((t) => {
    assert.ok(first[t] >= CONFIG.enemies[t].first, t + ' appears at ' + first[t]);
  });
  for (let n = 1; n <= 20; n++) {
    L.getMission(n, 1).enemies.forEach((e) => assert.ok(n >= CONFIG.enemies[e.type].first, e.type + ' too early in ' + n));
  }
  // exact introductions inside the hand built range
  assert.strictEqual(first.brown, 1); assert.strictEqual(first.grey, 2); assert.strictEqual(first.teal, 5);
  assert.strictEqual(first.yellow, 8); assert.strictEqual(first.red, 10); assert.strictEqual(first.green, 12);
  assert.strictEqual(first.purple, 15); assert.strictEqual(first.white, 20);
  assert.strictEqual(first.black, 50);
});

test('every mission has walkable spawns that connect to the player', () => {
  for (let n = 1; n <= 100; n++) {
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
  for (let n = 21; n <= 99; n++) {
    if (L.isFixedMission(n)) continue;
    const m = L.getMission(n, 31337);
    const want = n >= 91 ? 8 : n >= 81 ? 7 : n >= 61 ? 6 : n >= 34 ? 5 : 4;
    assert.strictEqual(m.enemyCount, want, 'mission ' + n);
    assert.strictEqual(m.kind, 'random');
  }
  assert.strictEqual(L.enemyCountFor(21), 4);
  assert.strictEqual(L.enemyCountFor(33), 4);
  assert.strictEqual(L.enemyCountFor(34), 5);
  assert.strictEqual(L.enemyCountFor(61), 6);
  assert.strictEqual(L.enemyCountFor(81), 7);
  assert.strictEqual(L.enemyCountFor(91), 8);
});

test('random missions are identical for the same seed and use only allowed arenas', () => {
  for (let n = 21; n <= 99; n++) {
    if (L.isFixedMission(n)) continue;
    const a = L.getMission(n, 2024), b = L.getMission(n, 2024);
    assert.deepStrictEqual(a, b, 'mission ' + n);
    assert.ok([1, 4, 5, 20].indexOf(a.arena) < 0, 'arena ' + a.arena);
    assert.ok(a.arena >= 2 && a.arena <= 19);
  }
  let different = 0;
  for (let n = 21; n <= 99; n++) {
    if (L.isFixedMission(n)) continue;
    if (JSON.stringify(L.getMission(n, 1)) !== JSON.stringify(L.getMission(n, 2))) different++;
  }
  assert.ok(different > 40, 'different seeds change the layout');
});

test('random missions keep enemies away from the player start when they can', () => {
  for (let n = 21; n <= 99; n++) {
    if (L.isFixedMission(n)) continue;
    const m = L.getMission(n, 9);
    m.enemies.forEach((e) => assert.ok(Math.hypot(e.x - m.players[0].x, e.y - m.players[0].y) >= 5, 'mission ' + n));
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

test('lives: start at 3 and +1 every 5 cleared missions', () => {
  const run = C.newRun({ mode: 'campaign', seed: 1 });
  assert.strictEqual(run.lives, 3);
  const extra = [];
  for (let i = 1; i <= 15; i++) { const s = clearMission(run); extra.push(s.extraLife); }
  assert.deepStrictEqual(extra.map((v, i) => v ? i + 1 : 0).filter(Boolean), [5, 10, 15]);
  assert.strictEqual(run.lives, 6);
});

test('dying costs a life, resets positions, keeps destroyed enemies destroyed, 0 lives is game over', () => {
  const run = C.newRun({ mode: 'campaign', seed: 1, startMission: 3 }); // mission 3 has 3 tanks
  const s1 = failMission(run, 1);
  assert.strictEqual(run.lives, 2);
  assert.strictEqual(run.missionNo, 3);
  assert.strictEqual(run.tanksDestroyed, 1);
  const st = C.startMissionState(run, { freeze: 0 });
  assert.strictEqual(st.tanks.filter((t) => t.team === 'enemy').length, 2, 'one enemy stays destroyed');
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
  clearMission(run); // the last one
  assert.strictEqual(run.tanksDestroyed, 3);
});

test('medal thresholds trigger at exactly 20, 40, 84 and 160 tanks', () => {
  const at = (n) => C.medalFor(n);
  assert.deepStrictEqual([0, 19, 20, 39, 40, 83, 84, 159, 160, 500].map(at), [0, 0, 1, 1, 2, 2, 3, 3, 4, 4]);
  assert.deepStrictEqual(CONFIG.medals.map((m) => m.tanks), [20, 40, 84, 160]);
});

test('clearing missions 1 to 20 in order earns Gold with exactly 84 tanks and unlocks all 100 missions', () => {
  let save = S.defaultSave();
  const run = C.newRun({ mode: 'campaign', seed: 5 });
  assert.strictEqual(S.maxUnlocked(save), 20);
  let medalAt = {};
  for (let n = 1; n <= 20; n++) {
    const s = clearMission(run);
    S.recordAttempt(save, run, s);
    if (!medalAt[run.medal]) medalAt[run.medal] = n;
  }
  assert.strictEqual(run.tanksDestroyed, 84);
  assert.strictEqual(run.medal, 3);
  assert.strictEqual(medalAt[3], 20, 'gold arrives on mission 20');
  assert.ok(medalAt[1] < medalAt[2] && medalAt[2] < medalAt[3]);
  assert.strictEqual(run.missionNo, 21);
  assert.strictEqual(save.progress.fullUnlocked, true);
  assert.strictEqual(S.maxUnlocked(save), 100);
  assert.strictEqual(save.progress.bestMedal, 3);
  assert.strictEqual(S.isUnlocked(save, 100), true);
});

test('clearing mission 100 completes the game', () => {
  const run = C.newRun({ mode: 'campaign', seed: 5, startMission: 100 });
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
  assert.strictEqual(back.campaign.missionNo, 7);
  assert.strictEqual(back.campaign.tanksDestroyed, run.tanksDestroyed);
  assert.strictEqual(back.campaign.lives, run.lives);
  assert.strictEqual(back.campaign.seed, 77);
  assert.deepStrictEqual(back.progress.cleared, [1, 2, 3, 4, 5, 6]);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a corrupt save file falls back to defaults', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-save-'));
  const file = path.join(dir, 'save.json');
  fs.writeFileSync(file, '{not json');
  assert.deepStrictEqual(SF.load(file), S.defaultSave());
  fs.writeFileSync(file, JSON.stringify({ progress: { cleared: [1, 1, 'x', 500, 3], bestMedal: 99 }, options: { musicVolume: 7 } }));
  const s = SF.load(file);
  assert.deepStrictEqual(s.progress.cleared, [1, 3]);
  assert.strictEqual(s.progress.bestMedal, 4);
  assert.strictEqual(s.options.musicVolume, 1);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('practice runs never overwrite the campaign save and never unlock missions', () => {
  const save = S.defaultSave();
  const camp = C.newRun({ mode: 'campaign', seed: 3 });
  S.recordAttempt(save, camp, clearMission(camp));
  const before = JSON.stringify(save.campaign);
  const prac = C.newRun({ mode: 'practice', seed: 3, startMission: 20 });
  S.recordAttempt(save, prac, clearMission(prac));
  assert.strictEqual(JSON.stringify(save.campaign), before);
  assert.strictEqual(save.progress.fullUnlocked, false);
  assert.strictEqual(S.maxUnlocked(save), 20);
  assert.ok(save.progress.cleared.indexOf(20) >= 0);
});

test('the unlock all missions option opens everything', () => {
  const save = S.defaultSave();
  assert.strictEqual(S.isUnlocked(save, 21), false);
  save.options.unlockAll = true;
  assert.strictEqual(S.isUnlocked(save, 21), true);
  assert.strictEqual(S.isUnlocked(save, 100), true);
  assert.strictEqual(S.isUnlocked(save, 101), false);
});

test('a game over clears the campaign save but keeps progress', () => {
  const save = S.defaultSave();
  const run = C.newRun({ mode: 'campaign', seed: 3, startMission: 3 });
  S.recordAttempt(save, run, failMission(run, 2));
  assert.ok(save.campaign);
  S.recordAttempt(save, run, failMission(run, 0));
  S.recordAttempt(save, run, failMission(run, 0));
  assert.strictEqual(save.campaign, null);
  assert.strictEqual(save.progress.bestTanks, 2);
});
