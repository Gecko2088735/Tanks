/* Mission and arena data. Pure data and pure functions, no drawing.
   Arena coordinates are interior tiles: x 0..21, y 0..13. The full grid adds a
   one tile border ring (24 by 16) that is always solid. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var RNG = isNode ? require('./rng') : TK.rng;

  var GW = CONFIG.grid.w, GH = CONFIG.grid.h;
  var IW = GW - 2, IH = GH - 2;

  // Block helpers. R is a filled rectangle, D is a diagonal run of single blocks.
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
  function cat() { return Array.prototype.concat.apply([], arguments); }

  // Each arena: player spawns, blocks, the enemies of its own mission, and extra
  // spawn points that random missions and derived missions may use.
  var ARENAS = {
    1: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(3, 2, 2, 2), R(17, 2, 2, 2), R(3, 10, 2, 2), R(17, 10, 2, 2), R(8, 5, 6, 1), R(8, 8, 6, 1)),
      enemies: [['brown', 15, 7]],
      spawns: [[10, 1], [10, 12], [19, 4], [19, 9], [14, 3], [14, 10], [20, 7], [7, 1], [7, 12]]
    },
    2: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(6, 2, 1, 4), R(6, 8, 1, 4), R(11, 5, 2, 4), R(16, 6, 1, 2)),
      enemies: [['brown', 17, 3], ['grey', 17, 10]],
      spawns: [[10, 1], [10, 12], [20, 6], [20, 7], [14, 1], [14, 12], [19, 1], [19, 12], [14, 6], [14, 7]]
    },
    3: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(5, 0, 1, 5), R(5, 9, 1, 5), R(10, 3, 2, 2), R(10, 9, 2, 2), R(15, 5, 1, 4)),
      enemies: [['brown', 18, 6], ['grey', 12, 6], ['grey', 18, 11]],
      spawns: [[18, 2], [8, 1], [8, 12], [13, 1], [13, 12], [20, 4], [20, 9], [15, 3], [15, 10]]
    },
    4: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(10, 6, 2, 2), [[5, 2], [5, 11], [16, 2], [16, 11]]),
      enemies: [['grey', 17, 3], ['grey', 17, 10], ['brown', 12, 12]],
      spawns: [[19, 1], [19, 12], [14, 1], [14, 12], [19, 6], [19, 7], [9, 1], [9, 12], [14, 6], [8, 3], [8, 10]]
    },
    5: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(8, 2, 1, 5), R(8, 9, 1, 3), R(13, 3, 1, 3), R(13, 8, 1, 3), R(17, 1, 3, 1)),
      enemies: [['teal', 18, 6], ['grey', 11, 3], ['grey', 11, 10], ['brown', 18, 11]],
      spawns: [[11, 6], [11, 7], [16, 3], [16, 10]]
    },
    6: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(10, 3, 1, 8), R(14, 5, 3, 1), R(14, 8, 3, 1), R(5, 2, 2, 1), R(5, 11, 2, 1)),
      enemies: [['teal', 13, 2], ['teal', 13, 11], ['grey', 18, 5], ['brown', 19, 9]],
      spawns: [[16, 1], [16, 12], [20, 3], [20, 10], [14, 6], [14, 7]]
    },
    7: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(9, 2, 1, 4), R(9, 8, 1, 4), R(14, 0, 1, 5), R(14, 9, 1, 5), R(17, 5, 3, 1), R(17, 8, 3, 1), R(5, 4, 2, 1), R(5, 9, 2, 1)),
      enemies: [['teal', 12, 3], ['teal', 12, 10], ['teal', 19, 3], ['teal', 19, 10]],
      spawns: [[12, 6], [12, 7], [16, 6], [16, 7], [19, 6], [19, 7]]
    },
    8: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(6, 3, 2, 2), R(6, 9, 2, 2), R(11, 5, 2, 4), R(16, 3, 2, 2), R(16, 9, 2, 2)),
      enemies: [['yellow', 19, 6], ['teal', 14, 2], ['grey', 14, 11], ['brown', 19, 1]],
      spawns: [[10, 2], [10, 11], [14, 6], [14, 7], [19, 12], [19, 7], [20, 4], [20, 9]]
    },
    9: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(4, 4, 5, 1), R(4, 9, 5, 1), R(12, 2, 1, 4), R(12, 8, 1, 4), R(16, 6, 3, 2)),
      enemies: [['yellow', 10, 7], ['yellow', 14, 1], ['teal', 19, 3], ['grey', 19, 10]],
      spawns: [[14, 6], [14, 7], [10, 2], [10, 11], [19, 6]]
    },
    10: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(10, 4, 2, 6), R(5, 2, 3, 1), R(5, 11, 3, 1), R(15, 2, 1, 3), R(15, 9, 1, 3), R(18, 6, 2, 2)),
      enemies: [['red', 14, 6], ['yellow', 18, 2], ['teal', 18, 11], ['grey', 13, 2], ['brown', 20, 7]],
      spawns: [[13, 11], [17, 4], [17, 9], [20, 1], [20, 12], [13, 7]]
    },
    11: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(D(6, 2, 3, 1, 1), D(6, 11, 3, 1, -1), R(13, 5, 2, 4)),
      enemies: [['red', 12, 2], ['red', 12, 11], ['yellow', 17, 6], ['teal', 19, 3], ['grey', 19, 10]],
      spawns: [[15, 1], [15, 12], [10, 6], [10, 7], [17, 3], [17, 10], [20, 6]]
    },
    12: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(7, 0, 1, 4), R(7, 10, 1, 4), D(13, 3, 5, 1, 1)),
      enemies: [['red', 9, 6], ['red', 16, 4], ['green', 20, 1], ['green', 20, 12]],
      spawns: [[12, 1], [12, 12], [18, 9], [19, 6], [11, 9], [11, 3], [16, 10]]
    },
    13: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(5, 5, 1, 4), R(9, 1, 1, 5), R(9, 8, 1, 5), R(13, 4, 1, 6), R(17, 2, 2, 1), R(17, 11, 2, 1)),
      enemies: [['red', 11, 3], ['red', 11, 10], ['green', 20, 6], ['yellow', 15, 2], ['teal', 16, 12]],
      spawns: [[11, 6], [11, 7], [15, 6], [15, 7], [19, 2], [19, 12], [20, 9], [15, 12]]
    },
    14: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(4, 3, 6, 1), R(12, 3, 6, 1), R(4, 10, 6, 1), R(12, 10, 6, 1), R(8, 5, 1, 4), R(13, 5, 1, 4)),
      enemies: [['red', 15, 1], ['red', 15, 12], ['red', 18, 6], ['green', 10, 1], ['green', 10, 12], ['green', 20, 6]],
      spawns: [[12, 6], [12, 7], [16, 4], [16, 9], [19, 3], [19, 10]]
    },
    15: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(9, 5, 1, 4), R(12, 5, 1, 4), R(10, 2, 2, 1), R(10, 11, 2, 1), R(16, 3, 1, 3), R(16, 8, 1, 3)),
      enemies: [['purple', 18, 6], ['red', 14, 2], ['red', 14, 11], ['green', 20, 12], ['yellow', 20, 1]],
      spawns: [[10, 3], [10, 10], [14, 6], [14, 7], [18, 2], [18, 11], [19, 7]]
    },
    16: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(6, 2, 1, 4), R(6, 8, 1, 4), R(11, 0, 1, 5), R(11, 9, 1, 5), R(15, 4, 3, 1), R(15, 9, 3, 1)),
      enemies: [['green', 20, 1], ['green', 20, 12], ['purple', 14, 6], ['purple', 17, 2], ['purple', 17, 11]],
      spawns: [[9, 6], [9, 7], [13, 2], [13, 11], [19, 6], [19, 7], [17, 7], [8, 1], [8, 12]]
    },
    17: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(7, 0, 1, 4), R(7, 9, 1, 5), R(12, 0, 1, 5), R(12, 8, 1, 6), R(17, 0, 1, 5), R(17, 8, 1, 6)),
      enemies: [['green', 10, 2], ['green', 14, 2], ['green', 19, 2], ['green', 10, 11], ['green', 14, 11], ['green', 19, 11]],
      spawns: [[10, 6], [14, 6], [19, 6], [10, 7], [14, 7], [19, 7]]
    },
    18: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(5, 3, 2, 2), R(5, 9, 2, 2), R(10, 0, 1, 4), R(10, 10, 1, 4), R(10, 6, 1, 2), R(15, 3, 1, 3), R(15, 8, 1, 3), R(18, 6, 2, 1)),
      enemies: [['purple', 13, 2], ['purple', 13, 11], ['teal', 18, 3], ['teal', 18, 10], ['red', 13, 6], ['green', 20, 6]],
      spawns: [[17, 1], [17, 12], [13, 7], [20, 2], [20, 11]]
    },
    19: {
      player: [2, 6], p2: [2, 7],
      blocks: cat(R(4, 2, 1, 3), R(4, 9, 1, 3), R(7, 6, 2, 2), R(10, 1, 3, 1), R(10, 12, 3, 1), R(12, 5, 1, 4), R(16, 3, 2, 1), R(16, 10, 2, 1), R(19, 5, 1, 4)),
      enemies: [['purple', 10, 4], ['purple', 10, 9], ['red', 15, 6], ['green', 20, 2], ['teal', 20, 11], ['yellow', 15, 12]],
      spawns: [[15, 2], [17, 7], [13, 11], [13, 2], [8, 12], [8, 1]]
    },
    20: {
      player: [2, 6], p2: [2, 7],
      blocks: [],
      enemies: [['white', 18, 3], ['white', 18, 10]],
      spawns: [[16, 6], [16, 7]]
    }
  };

  // Hand-built missions after 20: they reuse an earlier arena and place
  // specific tanks on that arena's spawn points.
  var DERIVED = {
    30: { arena: 19, place: [['green', 20, 2], ['purple', 10, 4], ['purple', 10, 9], ['white', 15, 6], ['white', 15, 12]] },
    40: { arena: 16, place: [['purple', 14, 6], ['white', 17, 2], ['white', 17, 11], ['yellow', 20, 1], ['yellow', 20, 12], ['green', 19, 6]] },
    50: { arena: 18, place: [['black', 18, 3], ['purple', 13, 2], ['white', 13, 11], ['white', 13, 7], ['green', 20, 6], ['teal', 18, 10]] },
    60: { arena: 14, place: [['green', 20, 6], ['white', 15, 1], ['black', 19, 3], ['black', 19, 10]] },
    70: { arena: 13, place: [['black', 15, 2], ['black', 16, 12], ['purple', 11, 3], ['purple', 11, 10], ['white', 19, 2], ['green', 20, 6]] },
    80: { arena: 12, place: [['black', 16, 4], ['white', 12, 1], ['white', 12, 12], ['purple', 18, 9], ['green', 20, 1], ['green', 20, 12]] },
    90: { arena: 4, place: [['grey', 17, 3], ['grey', 17, 10], ['grey', 19, 1], ['grey', 19, 12], ['grey', 14, 1], ['grey', 14, 12], ['grey', 19, 6], ['grey', 14, 6]] },
    100: { arena: 1, place: [['green', 20, 7], ['black', 19, 4], ['black', 19, 9], ['black', 14, 3], ['black', 14, 10], ['white', 10, 12], ['brown', 15, 7], ['brown', 10, 1]] }
  };

  function parseArena(no) {
    var a = ARENAS[no];
    if (!a) throw new Error('No arena ' + no);
    var walls = new Array(GW * GH).fill(0);
    for (var x = 0; x < GW; x++) { walls[x] = 1; walls[(GH - 1) * GW + x] = 1; }
    for (var y = 0; y < GH; y++) { walls[y * GW] = 1; walls[y * GW + GW - 1] = 1; }
    a.blocks.forEach(function (b) {
      if (b[0] < 0 || b[1] < 0 || b[0] >= IW || b[1] >= IH) throw new Error('Arena ' + no + ' block out of range');
      walls[(b[1] + 1) * GW + (b[0] + 1)] = 1;
    });
    var points = [];
    var seen = {};
    function add(x, y) { var k = x + ',' + y; if (!seen[k]) { seen[k] = 1; points.push([x, y]); } }
    a.enemies.forEach(function (e) { add(e[1], e[2]); });
    a.spawns.forEach(function (s) { add(s[0], s[1]); });
    return { no: no, walls: walls, player: a.player, p2: a.p2 || [a.player[0], a.player[1] + 1], enemies: a.enemies, points: points };
  }

  function toWorld(ix, iy) { return { x: ix + 1.5, y: iy + 1.5 }; }

  function enemyCountFor(n) {
    var bp = CONFIG.missions.countBreakpoints, c = bp[0][1];
    for (var i = 0; i < bp.length; i++) if (n >= bp[i][0]) c = bp[i][1];
    return c;
  }

  var BASE_WEIGHT = { brown: 1, grey: 1, teal: 3, yellow: 3, red: 4, green: 3, purple: 4, white: 3, black: 3 };
  var EASY = { brown: 1, grey: 1, teal: 1 };
  function typeWeight(type, n) {
    if (n < CONFIG.enemies[type].first) return 0;
    var k = Math.max(0, (n - 20) / 80);
    return BASE_WEIGHT[type] * (EASY[type] ? Math.max(0.3, 1 - k) : 1 + k);
  }

  function randomArenaList() {
    var ex = CONFIG.missions.randomArenaExclude, out = [];
    for (var i = 2; i <= 19; i++) if (ex.indexOf(i) < 0) out.push(i);
    return out;
  }

  function buildMission(n, arenaNo, enemyList, kind) {
    var ar = parseArena(arenaNo);
    var pw = toWorld(ar.player[0], ar.player[1]);
    var p2 = toWorld(ar.p2[0], ar.p2[1]);
    var enemies = enemyList.map(function (e, i) {
      var w = toWorld(e[1], e[2]);
      return { type: e[0], x: w.x, y: w.y, spawnIdx: i, ix: e[1], iy: e[2] };
    });
    return {
      n: n, name: 'Mission ' + n, arena: arenaNo, kind: kind, w: GW, h: GH, walls: ar.walls,
      players: [{ x: pw.x, y: pw.y }, { x: p2.x, y: p2.y }],
      enemies: enemies, enemyCount: enemies.length
    };
  }

  function randomMission(n, seed) {
    var o = RNG.make(RNG.hash(seed >>> 0, n));
    var arenas = randomArenaList();
    var arenaNo = RNG.pick(o, arenas);
    var ar = parseArena(arenaNo);
    var count = enemyCountFor(n);
    var minD = CONFIG.missions.randomMinSpawnDistance;
    var px = ar.player[0], py = ar.player[1];
    var pts = ar.points.map(function (p) { return { p: p, d: Math.hypot(p[0] - px, p[1] - py) }; });
    var far = pts.filter(function (q) { return q.d >= minD; });
    var chosen;
    if (far.length >= count) {
      chosen = RNG.shuffle(o, far.map(function (q) { return q.p; })).slice(0, count);
    } else {
      pts.sort(function (a, b) { return b.d - a.d; });
      chosen = pts.slice(0, count).map(function (q) { return q.p; });
    }
    var types = Object.keys(CONFIG.enemies);
    var list = chosen.map(function (p) {
      var total = 0, ws = types.map(function (t) { var w = typeWeight(t, n); total += w; return w; });
      var r = RNG.next(o) * total, pickT = types[0];
      for (var i = 0; i < types.length; i++) { r -= ws[i]; if (r <= 0) { pickT = types[i]; break; } }
      return [pickT, p[0], p[1]];
    });
    return buildMission(n, arenaNo, list, 'random');
  }

  function isFixedMission(n) { return n <= 20 || !!DERIVED[n]; }

  function getMission(n, seed) {
    if (n < 1 || n > CONFIG.missions.total) throw new Error('Mission out of range: ' + n);
    if (n <= 20) return buildMission(n, n, ARENAS[n].enemies, 'fixed');
    if (DERIVED[n]) {
      var d = DERIVED[n];
      var ar = parseArena(d.arena);
      d.place.forEach(function (e) {
        var ok = ar.points.some(function (p) { return p[0] === e[1] && p[1] === e[2]; });
        if (!ok) throw new Error('Mission ' + n + ' places a tank off a spawn point: ' + e.join(','));
      });
      return buildMission(n, d.arena, d.place, 'fixed');
    }
    return randomMission(n, seed || 0);
  }

  function asciiOf(mission) {
    var rows = [];
    for (var y = 0; y < mission.h; y++) {
      var s = '';
      for (var x = 0; x < mission.w; x++) s += mission.walls[y * mission.w + x] ? '#' : '.';
      rows.push(s.split(''));
    }
    mission.players.forEach(function (p, i) { rows[Math.floor(p.y)][Math.floor(p.x)] = i === 0 ? 'P' : 'Q'; });
    var L = { brown: 'b', grey: 'a', teal: 't', yellow: 'y', red: 'r', green: 'g', purple: 'u', white: 'w', black: 'k' };
    mission.enemies.forEach(function (e) { rows[Math.floor(e.y)][Math.floor(e.x)] = L[e.type]; });
    return rows.map(function (r) { return r.join(''); });
  }

  var api = {
    ARENAS: ARENAS, DERIVED: DERIVED, getMission: getMission, parseArena: parseArena, enemyCountFor: enemyCountFor,
    randomArenaList: randomArenaList, isFixedMission: isFixedMission, asciiOf: asciiOf, toWorld: toWorld,
    typeWeight: typeWeight
  };
  if (isNode) module.exports = api; else TK.levels = api;
})();
