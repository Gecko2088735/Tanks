'use strict';
// A simple scripted player used by tests and the screenshot tool.
const G = require('../../src/shared/geom');
const AI = require('../../src/shared/ai');
const SIM = require('../../src/shared/sim');
const CONFIG = require('../../src/shared/config');

function botCommand(state, slot, mem) {
  const me = state.tanks.find((t) => t.team === 'player' && t.slot === slot && t.alive);
  const cmd = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
  if (!me) return cmd;
  const foes = state.tanks.filter((t) => t.team === 'enemy' && t.alive);
  if (!foes.length) return cmd;
  foes.sort((a, b) => G.dist(me.x, me.y, a.x, a.y) - G.dist(me.x, me.y, b.x, b.y));
  let tgt = foes.find((f) => G.los(state, me.x, me.y, f.x, f.y)) || foes[0];
  const seen = G.los(state, me.x, me.y, tgt.x, tgt.y);
  const d = G.dist(me.x, me.y, tgt.x, tgt.y);
  const tt = d / CONFIG.player.bulletSpeed;
  let ax = tgt.x + tgt.vx * tt * 0.8, ay = tgt.y + tgt.vy * tt * 0.8;
  if (!G.los(state, me.x, me.y, ax, ay)) { ax = tgt.x; ay = tgt.y; }
  cmd.aimAngle = Math.atan2(ay - me.y, ax - me.x);
  mem.toggle = !mem.toggle;
  cmd.fire = seen && d < 14 && mem.toggle;

  let mv = null;
  const dodge = AI.dodgeDir(state, me, 28);
  if (dodge) mv = dodge;
  else if (!seen || d > 8) {
    const field = G.flowField(state, tgt.x, tgt.y);
    const st = G.flowStep(state, me.x, me.y, field);
    mv = st ? [st.x - me.x, st.y - me.y] : [tgt.x - me.x, tgt.y - me.y];
  } else if (d < 4.5) mv = [me.x - tgt.x, me.y - tgt.y];
  else {
    if (!mem.sideT || mem.sideT-- <= 0) { mem.side = -(mem.side || 1); mem.sideT = 50; }
    mv = [-(tgt.y - me.y) * mem.side, (tgt.x - me.x) * mem.side];
  }
  const s = AI.steer(state, me, mv[0], mv[1]);
  cmd.moveX = s[0]; cmd.moveY = s[1];
  return cmd;
}

// Play one mission attempt to the end (or maxTicks). Returns the finished state.
function playAttempt(state, maxTicks) {
  const mem = {};
  for (let i = 0; i < maxTicks && !state.done; i++) {
    SIM.step(state, { 0: botCommand(state, 0, mem) });
  }
  return state;
}

module.exports = { botCommand, playAttempt };
