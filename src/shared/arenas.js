/* Arena layouts. Pure data. Interior coordinates: x 0..21, y 0..13.
   The playable grid also has a one tile border ring that is always solid.
   blocks: solid wood blocks. Tanks and bullets cannot pass.
   holes:  pits. Tanks cannot cross them, but bullets fly right over.
   Player one always starts at (2,6) and player two at (2,7). */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  var IW = 22, IH = 14;

  // R is a filled rectangle, D is a diagonal run of single tiles.
  function R(x, y, w, h) {
    var out = [];
    for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) out.push([x + i, y + j]);
    return out;
  }
  function D(x, y, n, sx, sy) {
    var out = [];
    for (var i = 0; i < n; i++) out.push([x + i * sx, y + i * sy]);
    return out;
  }
  // P is a list of single tiles.
  function P() {
    var out = [];
    for (var i = 0; i < arguments.length; i += 2) out.push([arguments[i], arguments[i + 1]]);
    return out;
  }
  function cat() { return Array.prototype.concat.apply([], arguments); }
  // mv: keep the shapes and add their top to bottom mirror. mh: left to right mirror.
  function mv() {
    var l = cat.apply(null, arguments);
    return l.concat(l.map(function (p) { return [p[0], IH - 1 - p[1]]; }));
  }
  function mh() {
    var l = cat.apply(null, arguments);
    return l.concat(l.map(function (p) { return [IW - 1 - p[0], p[1]]; }));
  }


  // Decide which blocks are stone and which are oak by where they stand. Blocks closer to a
  // start point than to the middle of the map are stone (a mine never clears them). Blocks
  // nearer the middle are oak. walls is the full grid with its border ring; spawns are world
  // positions; keep lists tile indexes that must stay oak.
  function assignStone(walls, w, h, spawns, keep) {
    var tiles = [], i, gx, gy;
    for (gy = 1; gy < h - 1; gy++) {
      for (gx = 1; gx < w - 1; gx++) {
        i = gy * w + gx;
        if (walls[i] !== 1 && walls[i] !== 3) continue;
        var cx = gx + 0.5, cy = gy + 0.5, dS = 1e9;
        spawns.forEach(function (p) { dS = Math.min(dS, Math.hypot(cx - p.x, cy - p.y)); });
        var dC = Math.hypot(cx - w / 2, cy - h / 2);
        tiles.push({ i: i, score: dS - dC });
      }
    }
    var kept = keep || [];
    tiles.forEach(function (t) { walls[t.i] = t.score < 0 && kept.indexOf(t.i) < 0 ? 3 : 1; });
    // An arena always keeps a little of each kind, so mines can open it up but never empty it.
    if (tiles.length > 2) {
      tiles.sort(function (a, b) { return a.score - b.score; });
      var third = Math.ceil(tiles.length / 3);
      if (!tiles.some(function (t) { return walls[t.i] === 3; })) for (var a = 0; a < third; a++) walls[tiles[a].i] = 3;
      if (!tiles.some(function (t) { return walls[t.i] === 1; })) for (var b = 0; b < third; b++) walls[tiles[tiles.length - 1 - b].i] = 1;
    }
  }

  var A = {};

  A[1] = { // training yard: four corner blocks and two long bars
    blocks: mv(R(3, 2, 2, 2), R(17, 2, 2, 2), R(8, 5, 6, 1))
  };
  A[2] = {
    blocks: cat(mv(R(6, 2, 1, 4), R(15, 1, 4, 1)), R(11, 5, 2, 4), R(16, 6, 1, 2))
  };
  A[3] = {
    blocks: cat(mv(R(5, 0, 1, 5), R(10, 3, 2, 2)), R(15, 5, 1, 4), R(8, 6, 1, 2))
  };
  A[4] = { // open ground with a pair of ponds
    blocks: cat(mv(R(5, 2, 1, 1), R(16, 2, 1, 1)), R(10, 6, 2, 2)),
    holes: mv(R(8, 3, 2, 2), R(12, 3, 2, 2))
  };
  A[5] = { // bunker: two alcoves and a wall to hide behind
    blocks: cat(mv(R(12, 1, 7, 1), R(12, 2, 1, 3), R(18, 2, 1, 2)), R(7, 5, 1, 4))
  };
  A[6] = {
    blocks: mv(R(8, 2, 1, 4), R(13, 3, 1, 3), R(17, 1, 3, 1)),
    holes: mv(R(4, 4, 1, 2))
  };
  A[7] = { // rocket duel: a river with a ford in the middle. Shots cross it, tanks do not.
    blocks: cat(R(14, 5, 2, 4), mv(R(5, 5, 1, 1), R(17, 4, 1, 2))),
    holes: mv(R(9, 0, 2, 4))
  };
  A[8] = {
    blocks: mv(R(10, 3, 1, 4), R(14, 5, 3, 1), R(5, 2, 2, 1)),
    holes: mv(R(18, 1, 2, 1))
  };
  A[9] = {
    blocks: mv(R(9, 2, 1, 4), R(14, 0, 1, 5), R(17, 5, 3, 1), R(5, 4, 2, 1))
  };
  A[10] = {
    blocks: cat(mv(R(6, 3, 2, 2), R(16, 3, 2, 2)), R(11, 5, 2, 4)),
    holes: mv(R(9, 1, 1, 2), R(13, 1, 1, 2))
  };
  A[11] = { // minefield: staggered pillars
    blocks: mv(P(7, 2, 10, 2, 13, 2, 16, 2, 8, 5, 11, 5, 14, 5, 17, 5))
  };
  A[12] = {
    blocks: cat(mv(R(4, 4, 5, 1), R(12, 2, 1, 4)), R(16, 6, 3, 2))
  };
  A[13] = {
    blocks: cat(mv(R(5, 2, 3, 1), R(15, 2, 1, 3)), R(10, 4, 2, 6), R(18, 6, 2, 2))
  };
  A[14] = { // red alert: a pit in the middle, diagonal bumpers to bounce shots
    blocks: mv(D(5, 2, 3, 1, 1), D(14, 2, 3, 1, -1), R(8, 0, 1, 2)),
    holes: R(10, 5, 2, 4)
  };
  A[15] = {
    blocks: cat(mv(D(6, 2, 3, 1, 1), R(16, 0, 1, 3)), R(13, 5, 2, 4))
  };
  A[16] = {
    blocks: mv(R(7, 0, 1, 4), D(13, 3, 5, 1, 1))
  };
  A[17] = { // crossfire: bank shots off the long walls
    blocks: mv(R(7, 3, 1, 3), R(12, 0, 1, 4), R(12, 5, 2, 1), R(17, 2, 1, 3))
  };
  A[18] = {
    blocks: cat(mv(R(9, 1, 1, 5), R(13, 4, 1, 3), R(17, 2, 2, 1)), R(5, 5, 1, 4))
  };
  A[19] = {
    blocks: cat(mv(R(4, 3, 6, 1), R(12, 3, 6, 1)), R(8, 5, 1, 4), R(13, 5, 1, 4)),
    holes: mv(R(19, 1, 1, 2))
  };
  A[20] = {
    blocks: cat(R(9, 5, 1, 4), R(12, 5, 1, 4), mv(R(10, 2, 2, 1), R(16, 3, 1, 3)))
  };
  A[21] = { // two tables to circle around
    blocks: mv(R(8, 4, 6, 1), R(8, 5, 1, 1), R(13, 5, 1, 1)),
    holes: mv(R(4, 1, 2, 2), R(17, 1, 2, 2))
  };
  A[22] = {
    blocks: mv(R(6, 2, 1, 4), R(11, 0, 1, 5), R(15, 4, 3, 1))
  };
  A[23] = {
    blocks: mv(R(7, 0, 1, 4), R(12, 0, 1, 5), R(17, 0, 1, 5))
  };
  A[24] = {
    blocks: cat(mv(R(5, 3, 2, 2), R(10, 0, 1, 4), R(15, 3, 1, 3)), R(10, 6, 1, 2), R(18, 6, 2, 2))
  };
  A[25] = {
    blocks: cat(mv(R(4, 2, 1, 3), R(10, 1, 3, 1), R(16, 3, 2, 1)), R(7, 6, 2, 2), R(12, 5, 1, 4), R(19, 5, 1, 4)),
    holes: mv(R(14, 1, 2, 1))
  };
  A[26] = { // crossroads
    blocks: cat(mv(R(5, 3, 3, 1), R(14, 3, 3, 1), R(9, 0, 1, 3), R(9, 5, 1, 1), R(18, 0, 1, 3)), R(12, 5, 1, 4)),
    holes: mv(R(2, 3, 1, 1))
  };
  A[27] = { blocks: [] }; // wide open on purpose
  A[28] = { // ghost hunt: a winding maze
    blocks: cat(R(6, 0, 1, 9), R(10, 5, 1, 9), R(14, 0, 1, 9), R(18, 5, 1, 9))
  };
  A[29] = { // diamond with a gate top and bottom
    blocks: mh(mv(D(7, 6, 3, 1, -1))),
    holes: mv(R(2, 2, 1, 2), R(19, 2, 1, 2))
  };
  A[30] = { // ponds and pillars
    blocks: cat(R(10, 5, 2, 4), mv(R(8, 0, 1, 2), R(13, 0, 1, 2), R(18, 0, 1, 2))),
    holes: mv(R(5, 2, 3, 2), R(14, 3, 3, 2))
  };
  A[31] = { // fortress with a moat in the courtyard
    blocks: cat(mv(R(8, 3, 2, 1), R(12, 3, 2, 1), R(8, 4, 1, 2), R(13, 4, 1, 2)), mv(P(4, 2, 17, 2, 4, 5, 17, 5))),
    holes: R(10, 6, 2, 2)
  };
  A[32] = { // arms
    blocks: mv(R(5, 1, 9, 1), R(5, 2, 1, 3), R(9, 3, 1, 3), R(13, 3, 1, 3), R(17, 1, 1, 5))
  };

  Object.keys(A).forEach(function (k) {
    A[k].holes = A[k].holes || [];
    A[k].player = [2, 6];
    A[k].p2 = [2, 7];
  });

  var api = { assignStone: assignStone, ARENAS: A, R: R, D: D, mv: mv, mh: mh, cat: cat, IW: IW, IH: IH };
  if (isNode) module.exports = api; else TK.arenas = api;
})();
