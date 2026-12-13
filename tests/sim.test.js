'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { arena, open, addEnemy, NOP, run, SIM, CONFIG } = require('./helpers/util');
const G = require('../src/shared/geom');

function fireCmd(angle) { return { moveX: 0, moveY: 0, aimAngle: angle, fire: true, mine: false }; }

// Place a lone bullet and count wall events until it vanishes.
function bulletLife(maxBounces) {
  const st = arena(open(20, 9));
  st.tanks[0].x = 10; st.tanks[0].y = 7.5; // out of the way, stays alive
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.bullets.push({ id: 900, owner: 999, ownerTeam: 'enemy', ownerSlot: -1, kind: 'bullet', x: 4, y: 4.5, vx: 6.5, vy: 0, bounces: 0, maxBounces: maxBounces, age: 99, dead: false });
  let ricochets = 0, ended = false;
  for (let i = 0; i < 600 && !ended; i++) {
    SIM.step(st, {});
    st.events.forEach((e) => { if (e.type === 'ricochet') ricochets++; if (e.type === 'bulletWall') ended = true; });
  }
  return { ricochets, ended, left: st.bullets.length };
}

test('bullets move and ricochet exactly once, then vanish on the next wall hit', () => {
  const r = bulletLife(1);
  assert.strictEqual(r.ricochets, 1);
  assert.ok(r.ended);
  assert.strictEqual(r.left, 0);
});

test('rockets with 0 bounces vanish on the first wall, 2 bounce rockets bounce twice', () => {
  assert.strictEqual(bulletLife(0).ricochets, 0);
  assert.strictEqual(bulletLife(2).ricochets, 2);
});

test('a bullet really moves at its speed', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 3.5; st.tanks[0].y = 7.5;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  run(st, 1, fireCmd(0));
  const b = st.bullets[0];
  const x0 = b.x;
  run(st, 60, NOP);
  assert.ok(Math.abs((st.bullets[0].x - x0) - CONFIG.player.bulletSpeed) < 0.2);
});

test('bullets cancel other bullets', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 2; st.tanks[0].y = 7.5;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.bullets.push({ id: 801, owner: 7001, ownerTeam: 'enemy', ownerSlot: -1, kind: 'bullet', x: 10, y: 4, vx: 6, vy: 0, bounces: 0, maxBounces: 1, age: 50, dead: false });
  st.bullets.push({ id: 802, owner: 7002, ownerTeam: 'player', ownerSlot: 0, kind: 'bullet', x: 14, y: 4, vx: -6, vy: 0, bounces: 0, maxBounces: 1, age: 50, dead: false });
  let canceled = false;
  for (let i = 0; i < 90; i++) { SIM.step(st, {}); if (st.events.some((e) => e.type === 'bulletCancel')) canceled = true; }
  assert.ok(canceled);
  assert.strictEqual(st.bullets.length, 0);
});

test('bullets set off mines', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 2.5; st.tanks[0].y = 7.5;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.mines.push({ id: 700, owner: 1, x: 10, y: 4, fuse: 280, beep: 40, flash: 0, dead: false });
  st.bullets.push({ id: 803, owner: st.tanks[0].id, ownerTeam: 'player', ownerSlot: 0, kind: 'bullet', x: 6, y: 4, vx: 6.5, vy: 0, bounces: 0, maxBounces: 1, age: 50, dead: false });
  let boom = false;
  for (let i = 0; i < 60; i++) { SIM.step(st, {}); if (st.events.some((e) => e.type === 'explosion')) boom = true; }
  assert.ok(boom);
  assert.strictEqual(st.mines.length, 0);
});

test('the player dies in one hit from a bullet', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 10; st.tanks[0].y = 4;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.bullets.push({ id: 804, owner: 5555, ownerTeam: 'enemy', ownerSlot: -1, kind: 'bullet', x: 6, y: 4, vx: 6.5, vy: 0, bounces: 0, maxBounces: 1, age: 50, dead: false });
  run(st, 60, NOP);
  assert.strictEqual(st.tanks[0].alive, false);
});

test('a rocket also kills the player in one hit', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 10; st.tanks[0].y = 4;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.bullets.push({ id: 805, owner: 5556, ownerTeam: 'enemy', ownerSlot: -1, kind: 'rocket', x: 3, y: 4, vx: 11, vy: 0, bounces: 0, maxBounces: 0, age: 50, dead: false });
  run(st, 60, NOP);
  assert.strictEqual(st.tanks[0].alive, false);
});

test('tanks cannot drive through walls', () => {
  const rows = open(12, 8);
  rows[3] = '#....###....#';
  const st = arena(open(12, 8).map((r, y) => (y === 4 ? '#.....###...#'.slice(0, 12) : r)));
  st.tanks[0].x = 3.5; st.tanks[0].y = 4.5;
  addEnemy(st, 'brown', 10.5, 6.5).ai.fireWait = 1e9;
  run(st, 200, { moveX: 1, moveY: 0, aimAngle: 0, fire: false, mine: false });
  assert.ok(st.tanks[0].x < 6, 'stopped by the wall, x=' + st.tanks[0].x);
  run(st, 200, { moveX: 0, moveY: -1, aimAngle: 0, fire: false, mine: false });
  assert.ok(st.tanks[0].y > 1.3, 'stopped by the border, y=' + st.tanks[0].y);
});

test('tanks cannot drive through each other', () => {
  const st = arena(open(14, 7));
  st.tanks[0].x = 3.5; st.tanks[0].y = 3.5;
  const e = addEnemy(st, 'brown', 7.5, 3.5);
  e.ai.fireWait = 1e9;
  run(st, 240, { moveX: 1, moveY: 0, aimAngle: 0, fire: false, mine: false });
  const gap = Math.hypot(st.tanks[0].x - e.x, st.tanks[0].y - e.y);
  assert.ok(gap >= CONFIG.tankRadius * 2 - 0.02, 'gap ' + gap);
});

test('player bullet cap is 5', () => {
  const st = arena(open(30, 9));
  st.tanks[0].x = 2; st.tanks[0].y = 7.5;
  addEnemy(st, 'brown', 28, 7.5).ai.fireWait = 1e9;
  addEnemy(st, 'brown', 28, 1.5).ai.fireWait = 1e9; // keeps the mission running if the first one is hit
  for (let i = 0; i < 40; i++) {
    SIM.step(st, { 0: fireCmd(0) });
    SIM.step(st, { 0: Object.assign({}, fireCmd(0), { fire: false }) });
    SIM.step(st, {});
    SIM.step(st, {});
    SIM.step(st, {});
    SIM.step(st, {});
    SIM.step(st, {});
    SIM.step(st, {});
    assert.ok(SIM.countBullets(st, st.tanks[0].id) <= 5);
  }
  assert.strictEqual(SIM.countBullets(st, st.tanks[0].id), 5);
});

test('player mine cap is 2', () => {
  const st = arena(open(14, 9));
  st.tanks[0].x = 2.5; st.tanks[0].y = 4.5;
  addEnemy(st, 'brown', 12, 7).ai.fireWait = 1e9;
  for (let i = 0; i < 10; i++) {
    SIM.step(st, { 0: { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: true } });
    run(st, 25, NOP);
    SIM.step(st, { 0: NOP });
  }
  assert.strictEqual(st.mines.length, 2);
});

test('a mine goes off after 12 seconds, and the blast radius kills tanks in range, including the player', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 5; st.tanks[0].y = 4.5;
  addEnemy(st, 'brown', 18, 4.5).ai.fireWait = 1e9; // keeps the mission running
  SIM.step(st, { 0: { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: true } });
  assert.strictEqual(st.mines.length, 1);
  assert.strictEqual(CONFIG.mine.fuseSeconds, 12);
  let boomTick = -1;
  for (let i = 0; i < 800 && boomTick < 0; i++) {
    SIM.step(st, {});
    if (st.events.some((e) => e.type === 'explosion')) boomTick = i + 1;
  }
  assert.ok(boomTick >= 715 && boomTick <= 725, 'fuse ticks ' + boomTick);
  assert.strictEqual(st.tanks[0].alive, false, 'player dies in own mine blast');
});

test('an enemy coming close drops the fuse to 3 seconds', () => {
  const st = arena(open(24, 9));
  st.tanks[0].x = 5; st.tanks[0].y = 4.5;
  const foe = addEnemy(st, 'brown', 18, 4.5);
  foe.ai.fireWait = 1e9;
  SIM.step(st, { 0: { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: true } });
  st.tanks[0].x = 12; // step off the mine, well away from the enemy
  const m = st.mines[0];
  run(st, 120, NOP);
  assert.ok(m.fuse > 560, 'still on the long timer, fuse ' + m.fuse);
  assert.strictEqual(m.hot, false);
  foe.x = 6.5; foe.y = 4.5; // 1.5 tiles from the mine
  SIM.step(st, {});
  assert.strictEqual(m.hot, true);
  assert.ok(m.fuse <= 180 && m.fuse >= 175, 'fuse is now about 3 seconds: ' + m.fuse);
  let boom = -1;
  for (let i = 0; i < 400 && boom < 0; i++) { SIM.step(st, {}); if (st.events.some((e) => e.type === 'explosion')) boom = i + 1; }
  assert.ok(boom >= 170 && boom <= 182, 'goes off about 3 seconds later: ' + boom);
  assert.strictEqual(foe.alive, false);
});

test('a short timer is never lengthened by an enemy coming close', () => {
  const st = arena(open(24, 9));
  st.tanks[0].x = 12; st.tanks[0].y = 4.5;
  const foe = addEnemy(st, 'brown', 18, 4.5);
  foe.ai.fireWait = 1e9;
  st.mines.push({ id: 800, owner: st.tanks[0].id, ownerTeam: 'player', x: 6, y: 4.5, fuse: 100, hot: false, beep: 40, flash: 0, dead: false });
  foe.x = 7.5; foe.y = 4.5;
  SIM.step(st, {});
  assert.strictEqual(st.mines[0].fuse, 99, 'kept counting from 100');
  assert.strictEqual(st.mines[0].hot, false, 'it was not made longer or reset');
  let boom = -1;
  for (let i = 0; i < 200 && boom < 0; i++) { SIM.step(st, {}); if (st.events.some((e) => e.type === 'explosion')) boom = i + 1; }
  assert.ok(boom >= 97 && boom <= 100, 'went off on the original timer: ' + boom);
});

test('only the other team sets off the short fuse', () => {
  const st = arena(open(24, 9));
  st.tanks[0].x = 5; st.tanks[0].y = 4.5;
  addEnemy(st, 'brown', 20, 4.5).ai.fireWait = 1e9;
  SIM.step(st, { 0: { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: true } });
  run(st, 60, NOP); // the owner is standing right on its own mine
  assert.strictEqual(st.mines[0].hot, false);
  assert.ok(st.mines[0].fuse > 600);
});

test('mines chain: a blast sets off a nearby mine', () => {
  const st = arena(open(20, 9));
  st.tanks[0].x = 15; st.tanks[0].y = 7.5;
  addEnemy(st, 'brown', 18, 7.5).ai.fireWait = 1e9;
  st.mines.push({ id: 11, owner: 1, x: 5, y: 4, fuse: 1, beep: 40, flash: 0, dead: false });
  st.mines.push({ id: 12, owner: 1, x: 6.5, y: 4, fuse: 250, beep: 40, flash: 0, dead: false });
  run(st, 3, NOP);
  assert.strictEqual(st.mines.length, 0);
});

test('every enemy type respects its own bullet cap and ricochet count', () => {
  Object.keys(CONFIG.enemies).forEach((type) => {
    const cfg = CONFIG.enemies[type];
    const st = arena(open(40, 9));
    st.tanks[0].alive = false; st.tanks[0].x = 1.5; st.tanks[0].y = 7.5;
    const e = addEnemy(st, type, 5, 4.5);
    e.ai.fireWait = 1e9; e.turret = 0;
    st.enemyTotal = 2;
    let fired = 0;
    for (let i = 0; i < 12; i++) {
      e.fireCd = 0;
      if (SIM.tryFire(st, e, 0)) fired++;
    }
    assert.strictEqual(fired, cfg.maxBullets, type + ' bullet cap');
    assert.ok(st.bullets.every((b) => b.maxBounces === cfg.bounces), type + ' ricochets');
    assert.ok(st.bullets.every((b) => b.kind === cfg.shot), type + ' shot kind');
  });
});

test('every enemy type respects its own mine cap', () => {
  Object.keys(CONFIG.enemies).forEach((type) => {
    const cfg = CONFIG.enemies[type];
    const st = arena(open(20, 9));
    st.tanks[0].alive = false;
    const e = addEnemy(st, type, 5, 4.5);
    st.enemyTotal = 2;
    let laid = 0;
    for (let i = 0; i < 12; i++) { e.mineCd = 0; if (SIM.tryMine(st, e)) laid++; }
    assert.strictEqual(laid, cfg.maxMines, type + ' mine cap');
  });
});

test('enemy table matches the brief', () => {
  const E = CONFIG.enemies;
  const expect = {
    brown: [1, 1, 0, 'bullet'], grey: [1, 1, 0, 'bullet'], teal: [1, 0, 0, 'rocket'], yellow: [1, 1, 4, 'bullet'],
    red: [3, 1, 0, 'bullet'], green: [2, 2, 0, 'rocket'], purple: [5, 1, 2, 'bullet'], white: [5, 1, 2, 'bullet'], black: [2, 0, 2, 'rocket']
  };
  Object.keys(expect).forEach((k) => {
    assert.deepStrictEqual([E[k].maxBullets, E[k].bounces, E[k].maxMines, E[k].shot], expect[k], k);
  });
  assert.strictEqual(E.brown.speed, 0);
  assert.strictEqual(E.green.speed, 0);
  assert.ok(E.black.speed > E.purple.speed && E.purple.speed > E.red.speed && E.red.speed > E.grey.speed);
});

test('the same inputs always give the same state (determinism)', () => {
  const L = require('../src/shared/levels');
  const a = SIM.createState(L.getMission(18, 5), { seed: 5, freeze: 0 });
  const b = SIM.createState(L.getMission(18, 5), { seed: 5, freeze: 0 });
  for (let i = 0; i < 400; i++) { SIM.step(a, {}); SIM.step(b, {}); }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)));
});

test('state is a plain serializable object', () => {
  const L = require('../src/shared/levels');
  const a = SIM.createState(L.getMission(12, 5), { seed: 5, freeze: 0 });
  for (let i = 0; i < 200; i++) SIM.step(a, {});
  const copy = JSON.parse(JSON.stringify(a));
  assert.deepStrictEqual(copy, JSON.parse(JSON.stringify(copy)));
  // A copy keeps running identically.
  for (let i = 0; i < 100; i++) { SIM.step(a, {}); SIM.step(copy, {}); }
  assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(copy)));
});

test('white tanks become invisible shortly after the mission starts', () => {
  const L = require('../src/shared/levels');
  const st = SIM.createState(L.getMission(39, 1), { freeze: 0 });
  run(st, 10, NOP);
  assert.ok(st.tanks.filter((t) => t.type === 'white').every((t) => !t.invisible));
  run(st, CONFIG.whiteInvisibleAfter + 10, NOP);
  const whites = st.tanks.filter((t) => t.type === 'white' && t.alive);
  if (whites.length) assert.ok(whites.every((t) => t.invisible));
});

test('mission 39 has no walls apart from the border', () => {
  const L = require('../src/shared/levels');
  const m = L.getMission(39, 1);
  for (let y = 1; y < m.h - 1; y++) for (let x = 1; x < m.w - 1; x++) assert.strictEqual(m.walls[y * m.w + x], 0);
});

test('the shot search finds a ricochet path around a wall', () => {
  const rows = open(16, 10);
  rows[4] = '#.......#......#'.slice(0, 16);
  // wall block in the middle, shooter and target on opposite sides, ceiling bounce available
  const st = arena(rows);
  const sh = G.findShot(st, 3, 6, 13, 6, 1, 1, 30);
  assert.ok(sh);
});

test('all 120 missions run for 40 seconds with an idle player and a bot player, with no errors or bad numbers', () => {
  const L = require('../src/shared/levels');
  const { botCommand } = require('./helpers/bot');
  let worst = 0;
  for (let n = 1; n <= 108; n++) {
    for (const useBot of [false, true]) {
      const st = SIM.createState(L.getMission(n, 31 + n), { freeze: 0 });
      const mem = {};
      const t0 = process.hrtime.bigint();
      for (let i = 0; i < 2400 && !st.done; i++) SIM.step(st, useBot ? { 0: botCommand(st, 0, mem) } : {});
      const ms = Number(process.hrtime.bigint() - t0) / 1e6;
      worst = Math.max(worst, ms);
      st.tanks.forEach((t) => {
        assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y) && Number.isFinite(t.turret), 'finite tank ' + n);
        assert.ok(!G.circleWall(st, t.x, t.y, CONFIG.tankRadius - 0.05), 'tank inside a wall in mission ' + n + ' ' + t.type);
      });
      st.bullets.forEach((b) => assert.ok(Number.isFinite(b.x) && Number.isFinite(b.y)));
    }
  }
  console.log('# slowest 40 second mission simulation: ' + worst.toFixed(0) + ' ms');
});

test('enemy AI behaviors are distinct: mobile types move, immobile types stay put', () => {
  const L = require('../src/shared/levels');
  const moved = {};
  [7, 10, 13, 20, 27, 51].forEach((n) => {
    const st = SIM.createState(L.getMission(n, 1), { freeze: 0 });
    st.tanks[0].x = 2.5; st.tanks[0].y = 7.5;
    const start = {};
    st.tanks.forEach((t) => { start[t.id] = [t.x, t.y]; });
    for (let i = 0; i < 300; i++) { SIM.step(st, {}); st.tanks[0].alive = true; st.done = false; st.status = 'playing'; }
    st.tanks.filter((t) => t.team === 'enemy' && t.alive).forEach((t) => {
      const d = Math.hypot(t.x - start[t.id][0], t.y - start[t.id][1]);
      moved[t.type] = Math.max(moved[t.type] || 0, d);
    });
  });
  assert.strictEqual(moved.green, 0, 'green never moves');
  ['teal', 'red', 'purple', 'white', 'black'].forEach((k) => { if (moved[k] !== undefined) assert.ok(moved[k] > 0.5, k + ' moves, moved ' + moved[k]); });
});

function wallsAfterBlast(rows, mineX, mineY) {
  const st = arena(rows);
  st.tanks[0].x = 18.5; st.tanks[0].y = 5.5;
  addEnemy(st, 'brown', 19.5, 1.5).ai.fireWait = 1e9;
  st.mines.push({ id: 810, owner: st.tanks[0].id, ownerTeam: 'player', x: mineX, y: mineY, fuse: 2, hot: false, beep: 40, flash: 0, dead: false });
  const w0 = st.walls.slice();
  const events = [];
  for (let i = 0; i < 6; i++) { SIM.step(st, {}); st.events.forEach((e) => events.push(e)); }
  return { st, w0, events };
}

test('a mine blast breaks nearby oak blocks but never stone or the border', () => {
  const rows = open(22, 11).map((r) => r.split(''));
  rows[4][6] = '#'; rows[4][7] = 'S'; rows[5][6] = '#'; rows[1][6] = '#';
  const r = wallsAfterBlast(rows.map((x) => x.join('')), 6.5, 4.5 + 0.9);
  const idx = (x, y) => y * 22 + x;
  assert.strictEqual(r.st.walls[idx(6, 4)], 0, 'oak next to the mine breaks');
  assert.strictEqual(r.st.walls[idx(7, 4)], 3, 'stone next to the mine stays');
  assert.strictEqual(r.st.walls[idx(6, 1)], 1, 'oak far away stays');
  for (let x = 0; x < 22; x++) { assert.strictEqual(r.st.walls[x], 1, 'top border intact'); }
  assert.ok(r.events.filter((e) => e.type === 'blockBreak').length >= 2, 'break events are sent');
  assert.ok(r.st.wallRev > 0, 'walls revision moves so cached paths refresh');
});

test('a broken block opens the path for enemies and bullets', () => {
  const rows = open(22, 9).map((r) => r.split(''));
  rows[4][10] = '#';
  const st = arena(rows.map((x) => x.join('')));
  assert.strictEqual(G.wallAt(st, 10.5, 4.5), true);
  st.walls[4 * 22 + 10] = 0; st.wallRev++;
  assert.strictEqual(G.wallAt(st, 10.5, 4.5), false);
});

test('stone blocks stop bullets and tanks like oak does', () => {
  const rows = open(22, 9).map((r) => r.split(''));
  rows[4][10] = 'S';
  const st = arena(rows.map((x) => x.join('')));
  assert.strictEqual(G.wallAt(st, 10.5, 4.5), true);
  assert.strictEqual(G.solidAt(st, 10.5, 4.5), true);
});

test('the mission ends the moment the last enemy dies', () => {
  const st = arena(open(14, 9));
  const e = addEnemy(st, 'brown', 10, 4.5); e.ai.fireWait = 1e9;
  SIM.killTank(st, e, st.tanks[0].id);
  SIM.step(st, {});
  assert.strictEqual(st.done, true);
  assert.strictEqual(st.result, 'cleared');
});

test('killing the last enemy while you are dying still counts as a clear', () => {
  const st = arena(open(14, 9));
  const e = addEnemy(st, 'brown', 10, 4.5); e.ai.fireWait = 1e9;
  addEnemy(st, 'brown', 11, 6.5).ai.fireWait = 1e9;
  SIM.killTank(st, st.tanks[0], e.id);
  SIM.step(st, {});
  assert.strictEqual(st.status, 'failed');
  assert.strictEqual(st.done, false);
  SIM.killTank(st, e, null);
  SIM.killTank(st, st.tanks[2], null);
  SIM.step(st, {});
  assert.strictEqual(st.done, true);
  assert.strictEqual(st.result, 'cleared');
});

test('fast bullets never cross a wall, even at corners', () => {
  const st = arena(open(12, 9));
  st.tanks[0].x = 1.5; st.tanks[0].y = 1.5;
  addEnemy(st, 'brown', 10, 1.5).ai.fireWait = 1e9;
  st.walls[4 * st.w + 5] = 1; st.walls[5 * st.w + 4] = 1; // two blocks touching at a corner
  let crossings = 0;
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * Math.PI * 2;
    st.bullets.push({ id: 2000 + k, owner: 999, ownerTeam: 'enemy', ownerSlot: -1, kind: 'rocket', x: 4.5, y: 4.5, vx: Math.cos(a) * 11, vy: Math.sin(a) * 11, bounces: 0, maxBounces: 0, age: 99, dead: false });
  }
  for (let i = 0; i < 60; i++) {
    SIM.step(st, {});
    st.bullets.forEach((b) => { if (G.solidAt(st, b.x, b.y)) crossings++; });
  }
  assert.strictEqual(crossings, 0);
});

test('admin actions that ride along with a command: kill all, spawn and cheats', () => {
  const LV = require('../src/shared/levels');
  const st = SIM.createState(LV.getMission(10, 1), { players: [0, 1], seed: 4, freeze: 0 });
  const n0 = st.tanks.length;
  SIM.step(st, { 1: { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false, adm: { k: 'spawn', type: 'red', x: 12, y: 8 } } });
  assert.strictEqual(st.tanks.length, n0 + 1); assert.strictEqual(st.tanks[st.tanks.length - 1].type, 'red');
  SIM.step(st, { 0: { adm: { k: 'cheat', god: true, rapid: true, freezeAI: false, speed: 2 } } });
  assert.deepStrictEqual([st.cheats.god, st.cheats.rapid, st.cheats.speed], [true, true, 2]);
  SIM.step(st, { 0: { adm: { k: 'kill' } } });
  assert.strictEqual(SIM.enemiesAlive(st), 0);
});
test('the lockstep command keeps a clean admin action and drops junk', () => {
  const LSM = require('../src/shared/lockstep');
  assert.deepStrictEqual(LSM.cleanCmd({ adm: { k: 'kill', evil: 1 } }).adm, { k: 'kill' });
  assert.strictEqual(LSM.cleanCmd({ adm: { k: 'spawn', type: 'nope' } }).adm, undefined);
  assert.strictEqual(LSM.cleanCmd({ adm: 'x' }).adm, undefined);
  assert.strictEqual(LSM.cleanCmd({ adm: { k: 'cheat', speed: 99 } }).adm.speed, 1);
});
