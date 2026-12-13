'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { arena, open, addEnemy, NOP, run, SIM, CONFIG } = require('./helpers/util');
const AI = require('../src/shared/ai');
const G = require('../src/shared/geom');

function holdPlayer(st, x, y) { const p = st.tanks[0]; p.x = x; p.y = y; p.alive = true; st.status = 'playing'; st.done = false; }

test('the yellow tank roams, lays mines, and does not blow itself up', () => {
  let deaths = 0, totalMines = 0, farTravel = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const st = arena(open(24, 16), { seed });
    holdPlayer(st, 2.5, 13.5);
    const y = addEnemy(st, 'yellow', 16.5, 6.5);
    let path = 0, px = y.x, py = y.y, laid = 0;
    for (let i = 0; i < 1800; i++) {
      SIM.step(st, { 0: NOP }); holdPlayer(st, 2.5, 13.5);
      path += Math.hypot(y.x - px, y.y - py); px = y.x; py = y.y;
      st.events.forEach((e) => { if (e.type === 'mineLaid') laid++; });
      if (!y.alive) { deaths++; break; }
    }
    totalMines += laid; farTravel += path;
  }
  assert.ok(farTravel / 10 > 40, 'yellow covers ground, average path ' + (farTravel / 10).toFixed(0));
  assert.ok(totalMines / 10 >= 3, 'yellow lays mines, average ' + totalMines / 10);
  assert.ok(deaths <= 2, 'yellow died on its own ' + deaths + ' times in 10 runs');
});

test('yellow runs away from the mine it just laid', () => {
  const st = arena(open(24, 16), { seed: 4 });
  holdPlayer(st, 5.5, 8.5);
  const y = addEnemy(st, 'yellow', 9.5, 8.5);
  y.ai.mineWait = 0; y.ai.fleeT = 0;
  let laidAt = -1, mx = 0, my = 0;
  for (let i = 0; i < 200 && laidAt < 0; i++) {
    SIM.step(st, { 0: NOP }); holdPlayer(st, 5.5, 8.5);
    if (st.mines.length) { laidAt = i; mx = st.mines[0].x; my = st.mines[0].y; }
  }
  assert.ok(laidAt >= 0, 'it laid a mine near the player');
  run(st, 90, NOP);
  assert.ok(G.dist(y.x, y.y, mx, my) > CONFIG.mine.blastRadius, 'it moved out of the blast zone, distance ' + G.dist(y.x, y.y, mx, my).toFixed(2));
});

test('enemies hold fire instead of shooting their friends', () => {
  const st = arena(open(30, 12), { seed: 3 });
  holdPlayer(st, 27.5, 6.5);
  const a = addEnemy(st, 'brown', 8.5, 6.5);
  const b = addEnemy(st, 'brown', 14.5, 6.5);
  [a, b].forEach((t) => { t.turret = 0; t.ai.fireWait = 0; t.ai.aimT = 9999; t.ai.aim = 0; });
  assert.strictEqual(AI.hitsAlly(st, a, 0, 1), true, 'a has b in the line of fire');
  assert.strictEqual(AI.hitsAlly(st, b, 0, 1), false, 'b has a clear shot');
  for (let i = 0; i < 600; i++) { SIM.step(st, { 0: NOP }); holdPlayer(st, 27.5, 6.5); }
  assert.ok(b.alive, 'b was not shot by a');
});

test('tanks sidestep a bullet that is flying at them, including a ricochet', () => {
  const st = arena(open(24, 16), { seed: 5 });
  holdPlayer(st, 2.5, 13.5);
  const p = addEnemy(st, 'purple', 16.5, 8.5);
  st.bullets.push({ id: 900, owner: st.tanks[0].id, ownerTeam: 'player', ownerSlot: 0, kind: 'bullet', x: 12.5, y: 8.5, vx: 6.5, vy: 0, bounces: 0, maxBounces: 1, age: 30, dead: false });
  const th = AI.bulletThreat(st, p, 0.8);
  assert.ok(th, 'it sees the bullet coming');
  assert.ok(Math.abs(th.dir[1]) > 0.8 && Math.abs(th.dir[0]) < 0.5, 'and picks a sideways direction ' + th.dir);
  let ymax = 0;
  for (let i = 0; i < 60; i++) { SIM.step(st, { 0: NOP }); holdPlayer(st, 2.5, 13.5); ymax = Math.max(ymax, Math.abs(p.y - 8.5)); if (!p.alive) break; }
  assert.ok(p.alive, 'the purple tank dodged');
  assert.ok(ymax > 0.5, 'it moved out of the lane');
  // a bullet that will bounce off the far wall and come back
  const q = arena(open(24, 16), { seed: 5 });
  holdPlayer(q, 2.5, 13.5);
  const r = addEnemy(q, 'purple', 5.5, 8.5);
  q.bullets.push({ id: 901, owner: q.tanks[0].id, ownerTeam: 'player', ownerSlot: 0, kind: 'bullet', x: 19.5, y: 8.5, vx: 6.5, vy: 0, bounces: 0, maxBounces: 1, age: 30, dead: false });
  assert.ok(AI.bulletThreat(q, r, 4), 'it sees the ricochet coming back');
});

test('tanks do not walk into a live mine blast zone on the way to the player', () => {
  const st = arena(open(30, 14), { seed: 6 });
  holdPlayer(st, 3.5, 7.5);
  const foe = addEnemy(st, 'red', 20.5, 7.5);
  const other = addEnemy(st, 'brown', 26.5, 2.5);
  foe.ai.fireWait = 1e9; other.ai.fireWait = 1e9;
  st.mines.push({ id: 777, owner: other.id, x: 12.5, y: 7.5, fuse: 600, beep: 40, flash: 0, dead: false });
  let closest = 99;
  for (let i = 0; i < 240; i++) {
    SIM.step(st, { 0: NOP }); holdPlayer(st, 3.5, 7.5);
    st.mines.forEach((m) => { m.fuse = 600; });
    closest = Math.min(closest, G.dist(foe.x, foe.y, 12.5, 7.5));
    if (!foe.alive) break;
  }
  assert.ok(closest > CONFIG.mine.blastRadius - 0.25, 'closest approach to the mine ' + closest.toFixed(2));
});

test('enemy tanks do not stand still on top of each other', () => {
  const st = arena(open(24, 16), { seed: 8 });
  holdPlayer(st, 3.5, 13.5);
  const a = addEnemy(st, 'red', 12.5, 6.5), b = addEnemy(st, 'red', 12.9, 6.5), c = addEnemy(st, 'red', 12.5, 6.9);
  for (let i = 0; i < 180; i++) { SIM.step(st, { 0: NOP }); holdPlayer(st, 3.5, 13.5); }
  const d = (u, v) => G.dist(u.x, u.y, v.x, v.y);
  assert.ok(d(a, b) > 0.9 && d(a, c) > 0.9 && d(b, c) > 0.9, 'they spread out');
});

test('moving tanks do not twitch back and forth', () => {
  // Count sharp reversals of direction (sampled every 6 ticks) over 40 seconds in open ground.
  ['grey', 'teal', 'yellow', 'red', 'purple', 'white', 'black', 'green'].forEach((type) => {
    const st = arena(open(22, 14));
    st.cheats.god = true; st.tanks[0].x = 3; st.tanks[0].y = 3;
    const e = addEnemy(st, type, 15, 9);
    let flips = 0, last = null, ox = e.x, oy = e.y;
    for (let i = 1; i <= 2400; i++) {
      SIM.step(st, {});
      if (i % 6 === 0) {
        const dx = e.x - ox, dy = e.y - oy; ox = e.x; oy = e.y;
        if (Math.hypot(dx, dy) > 0.02) {
          const a = Math.atan2(dy, dx);
          if (last !== null && Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))) > 2.6) flips++;
          last = a;
        }
      }
    }
    assert.ok(flips <= 50, type + ' reversed direction ' + flips + ' times in 40 seconds');
  });
});
