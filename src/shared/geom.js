/* Geometry and line of sight helpers shared by the simulation and the AI.
   Everything reads plain state objects. No drawing. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;

  var TAU = Math.PI * 2;

  // Wall values: 0 floor, 1 oak block (a mine blast breaks it), 2 pit, 3 stone block (never breaks).
  // Bullets are stopped by oak and stone blocks only. Tanks are stopped by all three.
  function wallAt(state, x, y) {
    var gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= state.w || gy >= state.h) return true;
    var v = state.walls[gy * state.w + gx];
    return v === 1 || v === 3;
  }
  // A step from (x,y) to (nx,ny) is blocked if the end is in a wall, or if it squeezes diagonally
  // between two blocks that only touch at a corner. Fast bullets used to slip through those gaps.
  function stepBlocked(state, x, y, nx, ny) {
    if (wallAt(state, nx, ny)) return true;
    var gx0 = Math.floor(x), gy0 = Math.floor(y), gx1 = Math.floor(nx), gy1 = Math.floor(ny);
    if (gx0 !== gx1 && gy0 !== gy1) return wallAt(state, gx1 + 0.5, gy0 + 0.5) && wallAt(state, gx0 + 0.5, gy1 + 0.5);
    return false;
  }
  function solidAt(state, x, y) {
    var gx = Math.floor(x), gy = Math.floor(y);
    if (gx < 0 || gy < 0 || gx >= state.w || gy >= state.h) return true;
    return state.walls[gy * state.w + gx] > 0;
  }

  function circleWall(state, x, y, r) {
    var x0 = Math.floor(x - r), x1 = Math.floor(x + r), y0 = Math.floor(y - r), y1 = Math.floor(y + r);
    for (var gy = y0; gy <= y1; gy++) {
      for (var gx = x0; gx <= x1; gx++) {
        if (gx < 0 || gy < 0 || gx >= state.w || gy >= state.h || state.walls[gy * state.w + gx] > 0) {
          var cx = Math.max(gx, Math.min(x, gx + 1));
          var cy = Math.max(gy, Math.min(y, gy + 1));
          var dx = x - cx, dy = y - cy;
          if (dx * dx + dy * dy < r * r) return true;
        }
      }
    }
    return false;
  }

  function angDiff(a, b) {
    var d = (b - a) % TAU;
    if (d > Math.PI) d -= TAU;
    if (d < -Math.PI) d += TAU;
    return d;
  }
  function turnToward(cur, target, maxStep) {
    var d = angDiff(cur, target);
    if (Math.abs(d) <= maxStep) return target;
    return cur + (d > 0 ? maxStep : -maxStep);
  }
  function dist(ax, ay, bx, by) { return Math.hypot(bx - ax, by - ay); }

  // Reflect a velocity off whichever wall faces the bullet is moving into.
  function reflect(state, x, y, vx, vy, nx, ny) {
    var wx = wallAt(state, nx, y), wy = wallAt(state, x, ny);
    if (wx && !wy) vx = -vx;
    else if (wy && !wx) vy = -vy;
    else { vx = -vx; vy = -vy; }
    return [vx, vy];
  }

  function los(state, x0, y0, x1, y1) {
    var d = dist(x0, y0, x1, y1);
    var n = Math.max(1, Math.ceil(d / 0.15));
    for (var i = 1; i < n; i++) {
      var t = i / n;
      var px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
      if (wallAt(state, px, py)) return false;
      var pt = (i - 1) / n;
      if (stepBlocked(state, x0 + (x1 - x0) * pt, y0 + (y1 - y0) * pt, px, py)) return false;
    }
    return true;
  }

  // Follow a shot path with up to maxBounces ricochets. Reports whether it
  // passes through the target circle and whether it would hit the shooter.
  function traceShot(state, x, y, angle, maxBounces, maxLen, tx, ty, hitR, selfX, selfY) {
    var step = 0.12, px = x, py = y, vx = Math.cos(angle), vy = Math.sin(angle), b = 0, len = 0, iter = 0;
    while (len < maxLen && iter++ < 900) {
      var nx = px + vx * step, ny = py + vy * step;
      if (stepBlocked(state, px, py, nx, ny)) {
        if (b >= maxBounces) return { hit: false, self: false, len: len, bounces: b };
        var v = reflect(state, px, py, vx, vy, nx, ny);
        vx = v[0]; vy = v[1]; b++;
        continue;
      }
      px = nx; py = ny; len += step;
      if (Math.hypot(px - tx, py - ty) < hitR) return { hit: true, self: false, len: len, bounces: b };
      if (selfX !== undefined && (b > 0 || len > 1.3) && Math.hypot(px - selfX, py - selfY) < hitR) {
        return { hit: false, self: true, len: len, bounces: b };
      }
    }
    return { hit: false, self: false, len: len, bounces: b };
  }

  // Search every angle for the best shot at a target, allowing ricochets.
  function findShot(state, sx, sy, tx, ty, maxBounces, stepDeg, maxLen) {
    var hitR = CONFIG.tankRadius * 0.9;
    var direct = Math.atan2(ty - sy, tx - sx);
    if (los(state, sx, sy, tx, ty)) return { angle: direct, bounces: 0, len: dist(sx, sy, tx, ty) };
    if (maxBounces <= 0) return null;
    var best = null, step = stepDeg * Math.PI / 180;
    for (var a = -Math.PI; a < Math.PI; a += step) {
      var r = traceShot(state, sx, sy, a, maxBounces, maxLen || 22, tx, ty, hitR, sx, sy);
      if (r.hit && (!best || r.bounces < best.bounces || (r.bounces === best.bounces && r.len < best.len))) {
        best = { angle: a, bounces: r.bounces, len: r.len };
      }
    }
    return best;
  }

  // Breadth first distance field from a tile. Cached per state tick.
  var cacheOwner = null, cacheTick = -1, cacheRev = 0, cacheFields = {};
  function flowField(state, tx, ty) {
    if (cacheOwner !== state || cacheTick !== state.tick || cacheRev !== state.wallRev) { cacheOwner = state; cacheTick = state.tick; cacheRev = state.wallRev; cacheFields = {}; }
    var gx = Math.floor(tx), gy = Math.floor(ty), key = gx + ',' + gy;
    if (cacheFields[key]) return cacheFields[key];
    var w = state.w, h = state.h, d = new Array(w * h).fill(-1);
    if (gx < 0 || gy < 0 || gx >= w || gy >= h || state.walls[gy * w + gx]) { cacheFields[key] = d; return d; }
    var q = [gy * w + gx]; d[q[0]] = 0;
    for (var qi = 0; qi < q.length; qi++) {
      var c = q[qi], cx = c % w, cy = (c - cx) / w;
      var nb = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (var k = 0; k < 4; k++) {
        var nx = cx + nb[k][0], ny = cy + nb[k][1];
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        var ni = ny * w + nx;
        if (state.walls[ni] || d[ni] >= 0) continue;
        d[ni] = d[c] + 1; q.push(ni);
      }
    }
    cacheFields[key] = d;
    return d;
  }

  // Next waypoint (tile center) when following a flow field downhill.
  function flowStep(state, fx, fy, field) {
    var w = state.w, gx = Math.floor(fx), gy = Math.floor(fy);
    if (gx < 0 || gy < 0 || gx >= w || gy >= state.h) return null;
    var here = field[gy * w + gx];
    var best = null, bestD = here < 0 ? 1e9 : here;
    for (var oy = -1; oy <= 1; oy++) {
      for (var ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        var nx = gx + ox, ny = gy + oy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= state.h) continue;
        var nd = field[ny * w + nx];
        if (nd < 0) continue;
        if (ox && oy && (state.walls[gy * w + nx] || state.walls[ny * w + gx])) continue;
        if (nd < bestD) { bestD = nd; best = { x: nx + 0.5, y: ny + 0.5 }; }
      }
    }
    return best;
  }

  function nearestFree(state, x, y) {
    var gx = Math.floor(x), gy = Math.floor(y);
    for (var r = 0; r < 8; r++) {
      for (var oy = -r; oy <= r; oy++) {
        for (var ox = -r; ox <= r; ox++) {
          if (Math.max(Math.abs(ox), Math.abs(oy)) !== r) continue;
          var nx = gx + ox, ny = gy + oy;
          if (nx < 1 || ny < 1 || nx >= state.w - 1 || ny >= state.h - 1) continue;
          if (!state.walls[ny * state.w + nx]) return { x: nx + 0.5, y: ny + 0.5 };
        }
      }
    }
    return { x: x, y: y };
  }

  var api = {
    TAU: TAU, wallAt: wallAt, stepBlocked: stepBlocked, solidAt: solidAt, circleWall: circleWall, angDiff: angDiff, turnToward: turnToward, dist: dist,
    reflect: reflect, los: los, traceShot: traceShot, findShot: findShot, flowField: flowField,
    flowStep: flowStep, nearestFree: nearestFree
  };
  if (isNode) module.exports = api; else TK.geom = api;
})();
