'use strict';
const SIM = require('../../src/shared/sim');
const CONFIG = require('../../src/shared/config');

// Build an arena state from ASCII rows. '#' oak block, 'S' stone block, '.' floor, P player.
// The rows describe the whole grid. Enemy tanks are added by the test.
function arena(rows, opts) {
  const h = rows.length, w = rows[0].length;
  const walls = [];
  let player = { x: 2.5, y: 2.5 };
  rows.forEach((r, y) => r.split('').forEach((c, x) => {
    walls.push(c === '#' ? 1 : c === 'S' ? 3 : 0);
    if (c === 'P') player = { x: x + 0.5, y: y + 0.5 };
  }));
  const mission = { n: 1, name: 'T', w, h, walls, players: [player, { x: player.x, y: player.y + 1 }], enemies: [], enemyCount: 0 };
  const state = SIM.createState(mission, Object.assign({ freeze: 0 }, opts || {}));
  return state;
}

function open(w, h, extra) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    let s = '';
    for (let x = 0; x < w; x++) s += (x === 0 || y === 0 || x === w - 1 || y === h - 1) ? '#' : '.';
    rows.push(s);
  }
  return rows;
}

function addEnemy(state, type, x, y, extra) {
  const t = SIM.makeTank(state, Object.assign({ team: 'enemy', type, spawnIdx: state.tanks.length, x, y }, extra || {}));
  require('../../src/shared/ai').initTank(state, t);
  state.enemyTotal++;
  return t;
}

const NOP = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
function wrap(c) { return c && 'moveX' in c ? { 0: c } : c; }
function run(state, n, cmds) {
  for (let i = 0; i < n; i++) SIM.step(state, wrap(typeof cmds === 'function' ? cmds(i) : cmds));
}
// Freeze enemy brains so tests can control only what they mean to.
function mute(state) { state.tanks.forEach((t) => { if (t.team === 'enemy') t.ai.fireWait = 1e9; }); }

module.exports = { arena, open, addEnemy, NOP, run, mute, SIM, CONFIG };
