/* Mission data and pure builders. No drawing.
   Missions 1 to 28 are hand built (the first act). Some later missions are hand
   built too (DERIVED). The rest are random mixes made from a seed.
   Arena data lives in arenas.js. Coordinates here are interior tiles. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var RNG = isNode ? require('./rng') : TK.rng;
  var ARENAS = (isNode ? require('./arenas') : TK.arenas).ARENAS;

  var GW = CONFIG.grid.w, GH = CONFIG.grid.h;
  var IW = GW - 2, IH = GH - 2;

  // The first act, in play order. Each entry names its arena and its enemies [type, x, y].
  // Hard missions that pay an extra life are listed in config.js (lives.rewardMissions).
  var ACT1 = {
    1: { arena: 1, enemies: [['brown', 15, 7]] },
    2: { arena: 2, enemies: [['brown', 17, 3], ['grey', 17, 10]] },
    3: { arena: 3, enemies: [['brown', 9, 12], ['brown', 17, 11], ['grey', 18, 2]] },
    4: { arena: 3, enemies: [['brown', 18, 6], ['grey', 12, 6], ['grey', 18, 11], ['brown', 20, 3]] },
    5: { arena: 4, enemies: [['grey', 19, 12], ['grey', 19, 1], ['grey', 12, 1]] },
    6: { arena: 4, enemies: [['grey', 17, 3], ['grey', 17, 10], ['brown', 12, 12], ['grey', 20, 6]] },
    7: { arena: 5, name: 'Bunker', enemies: [['brown', 16, 3], ['brown', 16, 10], ['brown', 19, 6], ['grey', 11, 6], ['grey', 19, 2]] },
    8: { arena: 11, name: 'Brown Wall', enemies: [['brown', 20, 11], ['brown', 20, 2], ['brown', 19, 5], ['brown', 19, 8], ['brown', 17, 12], ['brown', 11, 9], ['brown', 13, 0], ['brown', 13, 12], ['brown', 16, 4], ['brown', 16, 7]] },
    9: { arena: 29, enemies: [['teal', 19, 8], ['brown', 16, 1], ['brown', 11, 1]] },
    10: { arena: 6, enemies: [['teal', 18, 6], ['grey', 11, 3], ['grey', 11, 10], ['brown', 18, 11], ['grey', 20, 2]] },
    11: { arena: 7, name: 'Rocket Duel', enemies: [['teal', 19, 3], ['teal', 19, 10]] },
    12: { arena: 8, enemies: [['teal', 18, 7], ['grey', 14, 11], ['grey', 12, 6], ['brown', 19, 3]] },
    13: { arena: 8, enemies: [['teal', 13, 2], ['teal', 13, 11], ['grey', 18, 5], ['brown', 19, 9], ['teal', 20, 7]] },
    14: { arena: 9, enemies: [['teal', 12, 3], ['teal', 12, 10], ['teal', 19, 3], ['teal', 19, 10], ['teal', 20, 6]] },
    15: { arena: 30, enemies: [['yellow', 10, 11], ['grey', 20, 12], ['grey', 20, 2]] },
    16: { arena: 10, enemies: [['yellow', 19, 6], ['teal', 14, 2], ['grey', 14, 11], ['brown', 19, 1], ['teal', 20, 12]] },
    17: { arena: 11, name: 'Minefield', enemies: [['yellow', 18, 3], ['yellow', 18, 10]] },
    18: { arena: 12, name: 'Grey Swarm', enemies: [['grey', 19, 10], ['grey', 19, 1], ['grey', 15, 2], ['grey', 9, 6], ['grey', 10, 9], ['grey', 10, 12], ['grey', 6, 12], ['grey', 10, 1], ['grey', 14, 12], ['grey', 14, 9], ['grey', 14, 5], ['grey', 17, 12]] },
    19: { arena: 12, enemies: [['yellow', 10, 7], ['yellow', 14, 1], ['teal', 19, 3], ['grey', 19, 10], ['grey', 20, 12]] },
    20: { arena: 31, enemies: [['red', 14, 12], ['grey', 8, 12], ['grey', 20, 4]] },
    21: { arena: 13, enemies: [['red', 14, 6], ['yellow', 18, 2], ['teal', 18, 11], ['grey', 13, 2], ['brown', 20, 7], ['yellow', 20, 12]] },
    22: { arena: 14, name: 'Red Alert', enemies: [['red', 18, 3], ['red', 18, 10]] },
    23: { arena: 15, enemies: [['red', 12, 2], ['red', 12, 11], ['yellow', 17, 6], ['teal', 19, 3], ['grey', 19, 10], ['red', 20, 6]] },
    24: { arena: 16, enemies: [['green', 9, 10], ['grey', 18, 3], ['brown', 18, 12]] },
    25: { arena: 16, enemies: [['red', 9, 6], ['red', 16, 4], ['green', 20, 1], ['green', 20, 12], ['red', 12, 11]] },
    26: { arena: 17, name: 'Crossfire', enemies: [['green', 20, 2], ['green', 20, 11]] },
    27: { arena: 18, enemies: [['red', 11, 3], ['red', 11, 10], ['green', 20, 6], ['yellow', 15, 2], ['teal', 16, 12], ['red', 19, 1]] },
    28: { arena: 19, enemies: [['red', 15, 1], ['red', 15, 12], ['red', 18, 6], ['green', 10, 1], ['green', 10, 12], ['green', 20, 6], ['yellow', 10, 6]] },
    29: { arena: 20, enemies: [['purple', 13, 1], ['grey', 19, 12], ['grey', 14, 12]] },
    30: { arena: 20, enemies: [['purple', 18, 6], ['red', 14, 2], ['red', 14, 11], ['green', 20, 12], ['yellow', 20, 1], ['teal', 20, 9]] },
    31: { arena: 21, name: 'Purple Pair', enemies: [['purple', 18, 4], ['purple', 18, 9]] },
    32: { arena: 32, name: 'Chaos', enemies: [['brown', 11, 10], ['brown', 19, 3], ['brown', 20, 11], ['grey', 11, 6], ['grey', 15, 1], ['grey', 15, 6], ['teal', 15, 12], ['teal', 19, 8], ['teal', 11, 3], ['yellow', 15, 9], ['yellow', 20, 0], ['red', 0, 13]] },
    33: { arena: 22, enemies: [['green', 20, 1], ['green', 20, 12], ['purple', 14, 6], ['purple', 17, 2], ['purple', 17, 11], ['red', 20, 7]] },
    34: { arena: 23, enemies: [['green', 10, 2], ['green', 14, 2], ['green', 19, 2], ['green', 10, 11], ['green', 14, 11], ['green', 19, 11]] },
    35: { arena: 24, enemies: [['purple', 13, 2], ['purple', 13, 11], ['teal', 18, 3], ['teal', 18, 10], ['red', 13, 6], ['green', 20, 6], ['red', 20, 12]] },
    36: { arena: 25, enemies: [['purple', 10, 4], ['purple', 10, 9], ['red', 15, 6], ['green', 20, 2], ['teal', 20, 11], ['yellow', 17, 12], ['red', 12, 2]] },
    37: { arena: 26, enemies: [['white', 20, 7], ['red', 14, 8], ['red', 15, 1]] },
    38: { arena: 26, name: 'Crossroads', enemies: [['teal', 19, 2], ['yellow', 13, 11], ['red', 15, 6], ['green', 20, 12], ['purple', 12, 2], ['purple', 20, 6]] },
    39: { arena: 27, enemies: [['white', 18, 3], ['white', 18, 10], ['white', 18, 6]] },
    40: { arena: 28, name: 'Ghost Hunt', enemies: [['white', 8, 2], ['white', 12, 11], ['purple', 16, 2], ['purple', 20, 11], ['purple', 20, 2]] }
  };

  // Hand built missions after the first act. They reuse an arena.
  var DERIVED = {
    48: { arena: 25, name: 'Heavy Guard', place: [['green', 20, 2], ['purple', 10, 4], ['purple', 10, 9], ['white', 15, 6], ['white', 17, 12]] },
    52: { arena: 12, name: 'Mine Storm', place: [['yellow', 20, 6], ['yellow', 9, 12], ['yellow', 14, 8], ['yellow', 19, 9], ['yellow', 14, 1], ['yellow', 19, 2], ['yellow', 9, 7], ['yellow', 15, 11]] },
    55: { arena: 22, place: [['purple', 14, 6], ['white', 17, 2], ['white', 17, 11], ['yellow', 20, 1], ['yellow', 20, 12], ['green', 19, 6]] },
    59: { arena: 8, name: 'Rocket Rain', place: [['teal', 13, 10], ['teal', 20, 4], ['teal', 15, 1], ['teal', 12, 1], ['teal', 9, 1], ['teal', 10, 12], ['teal', 20, 9], ['teal', 16, 11], ['red', 12, 5], ['red', 8, 10]] },
    63: { arena: 24, name: 'Black Ops', place: [['black', 18, 3], ['purple', 13, 2], ['white', 13, 11], ['white', 13, 7], ['green', 20, 6], ['teal', 18, 10]] },
    70: { arena: 19, place: [['green', 20, 6], ['white', 15, 1], ['black', 19, 3], ['black', 19, 10]] },
    74: { arena: 15, name: 'Red Rush', place: [['red', 11, 4], ['red', 19, 1], ['red', 16, 7], ['red', 18, 9], ['red', 14, 11], ['red', 9, 6], ['red', 10, 9], ['red', 10, 1], ['red', 19, 4], ['red', 20, 7]] },
    78: { arena: 18, name: 'Night Raid', place: [['black', 15, 2], ['black', 16, 12], ['purple', 11, 3], ['purple', 11, 10], ['white', 19, 2], ['green', 20, 6]] },
    85: { arena: 16, place: [['black', 16, 4], ['white', 12, 1], ['white', 12, 12], ['purple', 18, 9], ['green', 20, 1], ['green', 20, 12]] },
    94: { arena: 4, name: 'Swarm', place: [['grey', 17, 3], ['grey', 17, 10], ['grey', 19, 1], ['grey', 19, 12], ['grey', 14, 1], ['grey', 14, 12], ['grey', 19, 6], ['grey', 14, 6]] },
    98: { arena: 19, name: 'Hornet Nest', place: [['purple', 17, 5], ['purple', 20, 6], ['purple', 10, 7], ['purple', 19, 9], ['purple', 9, 1], ['purple', 8, 12], ['black', 15, 12], ['black', 12, 1]] },
    103: { arena: 29, place: [['black', 20, 3], ['black', 20, 10], ['purple', 16, 6], ['purple', 12, 1], ['red', 17, 2], ['red', 17, 11]] },
    107: { arena: 32, name: 'Total Chaos', place: [['grey', 11, 7], ['grey', 11, 3], ['grey', 15, 2], ['teal', 19, 9], ['teal', 15, 9], ['teal', 19, 3], ['yellow', 11, 10], ['yellow', 15, 12], ['red', 15, 5], ['red', 20, 6], ['red', 19, 12], ['purple', 1, 13], ['purple', 17, 7], ['white', 21, 0], ['white', 8, 13], ['black', 10, 0]] },
    111: { arena: 31, name: 'Fortress', place: [['white', 19, 3], ['white', 19, 10], ['white', 15, 6], ['black', 20, 6], ['black', 15, 1], ['green', 20, 12]] },
    120: { arena: 1, name: 'Final Battle', place: [['green', 20, 7], ['black', 19, 4], ['black', 19, 9], ['black', 14, 3], ['black', 14, 10], ['white', 10, 12], ['brown', 15, 7], ['brown', 10, 1]] }
  };

  var arenaCache = {};

  // The main structure is stone and never breaks: the biggest group of touching blocks in the
  // arena (and any other group as big as it), plus any group of 10 or more. Every other group
  // is oak, so a mine can clear it. An arena can list `soft` tiles (interior x,y pairs) that stay
  // oak inside a stone group.
  function markStone(walls, soft) {
    var seen = {}, keep = {}, groups = [], biggest = 0;
    (soft || []).forEach(function (p) { keep[(p[1] + 1) * GW + p[0] + 1] = 1; });
    for (var i = 0; i < walls.length; i++) {
      if (walls[i] !== 1 || seen[i]) continue;
      var group = [i], qi = 0;
      seen[i] = 1;
      while (qi < group.length) {
        var c = group[qi++], cx = c % GW, cy = (c - cx) / GW;
        [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
          var nx = cx + d[0], ny = cy + d[1];
          if (nx < 0 || ny < 0 || nx >= GW || ny >= GH) return;
          var ni = ny * GW + nx;
          if (walls[ni] === 1 && !seen[ni]) { seen[ni] = 1; group.push(ni); }
        });
      }
      groups.push(group);
      if (group.length > biggest) biggest = group.length;
    }
    var stone = groups.map(function (g) { return g.length >= 3 && (g.length === biggest || g.length >= 10); });
    // Every arena keeps some stone and some oak, so a mine can open it up but never empty it.
    if (groups.length > 0 && stone.indexOf(true) < 0) stone = groups.map(function (g, k) { return k % 2 === 0; });
    if (groups.length > 1 && stone.indexOf(false) < 0) stone = groups.map(function (g, k) { return k % 2 === 0 && g.length === biggest; });
    if (groups.length > 1 && stone.indexOf(false) < 0) stone = groups.map(function (g, k) { return k % 2 === 0; });
    groups.forEach(function (g, k) {
      if (stone[k]) g.forEach(function (t) { if (!keep[t]) walls[t] = 3; });
    });
  }

  function parseArena(no) {
    if (arenaCache[no]) return arenaCache[no];
    var a = ARENAS[no];
    if (!a) throw new Error('No arena ' + no);
    var walls = new Array(GW * GH).fill(0), x, y;
    for (x = 0; x < GW; x++) { walls[x] = 3; walls[(GH - 1) * GW + x] = 3; }
    for (y = 0; y < GH; y++) { walls[y * GW] = 3; walls[y * GW + GW - 1] = 3; }
    function put(list, v, what) {
      list.forEach(function (b) {
        if (b[0] < 0 || b[1] < 0 || b[0] >= IW || b[1] >= IH) throw new Error('Arena ' + no + ' ' + what + ' out of range: ' + b);
        walls[(b[1] + 1) * GW + (b[0] + 1)] = v;
      });
    }
    put(a.blocks, 1, 'block');
    put(a.holes || [], 2, 'hole');
    markStone(walls, a.soft);
    var px = a.player[0], py = a.player[1], p2 = a.p2 || [px, py + 1];
    if (walls[(py + 1) * GW + px + 1] || walls[(p2[1] + 1) * GW + p2[0] + 1]) throw new Error('Arena ' + no + ' blocks a player start');
    // Tiles a tank can walk to from the player start (4 way flood fill, interior coordinates).
    var seen = {}, queue = [[px, py]], points = [];
    seen[px + ',' + py] = 1;
    for (var qi = 0; qi < queue.length; qi++) {
      var c = queue[qi];
      points.push([c[0], c[1]]);
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var nx = c[0] + d[0], ny = c[1] + d[1], k = nx + ',' + ny;
        if (nx < 0 || ny < 0 || nx >= IW || ny >= IH || seen[k]) return;
        if (walls[(ny + 1) * GW + nx + 1]) return;
        seen[k] = 1; queue.push([nx, ny]);
      });
    }
    var out = { no: no, walls: walls, player: a.player, p2: p2, points: points, reach: seen };
    arenaCache[no] = out;
    return out;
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
    var k = Math.max(0, (n - CONFIG.missions.actOne) / (CONFIG.missions.total - CONFIG.missions.actOne));
    return BASE_WEIGHT[type] * (EASY[type] ? Math.max(0.3, 1 - k) : 1 + k);
  }

  function randomArenaList() {
    var ex = CONFIG.missions.randomArenaExclude, out = [];
    Object.keys(ARENAS).map(Number).sort(function (a, b) { return a - b; }).forEach(function (i) { if (ex.indexOf(i) < 0) out.push(i); });
    return out;
  }

  function isReward(n) { return CONFIG.lives.rewardMissions.indexOf(n) >= 0; }

  function buildMission(n, arenaNo, enemyList, kind, name) {
    var ar = parseArena(arenaNo);
    var pw = toWorld(ar.player[0], ar.player[1]);
    var p2 = toWorld(ar.p2[0], ar.p2[1]);
    var enemies = enemyList.map(function (e, i) {
      var w = toWorld(e[1], e[2]);
      return { type: e[0], x: w.x, y: w.y, spawnIdx: i, ix: e[1], iy: e[2] };
    });
    return {
      n: n, name: 'Mission ' + n, title: name || '', arena: arenaNo, kind: kind, w: GW, h: GH, walls: ar.walls,
      reward: isReward(n),
      players: [{ x: pw.x, y: pw.y }, { x: p2.x, y: p2.y }],
      enemies: enemies, enemyCount: enemies.length
    };
  }

  function checkPlacement(n, arenaNo, list) {
    var ar = parseArena(arenaNo);
    list.forEach(function (e) {
      if (!ar.reach[e[1] + ',' + e[2]]) throw new Error('Mission ' + n + ' places a ' + e[0] + ' on a blocked or unreachable tile: ' + e[1] + ',' + e[2]);
      if (Math.hypot(e[1] - ar.player[0], e[2] - ar.player[1]) < 4) throw new Error('Mission ' + n + ' places a tank too close to the player');
    });
  }

  // Spots for random missions: reachable, far from the player, preferring open ground.
  function spawnCandidates(ar, minD, strict) {
    return ar.points.filter(function (p) {
      if (Math.hypot(p[0] - ar.player[0], p[1] - ar.player[1]) < minD) return false;
      if (!strict) return true;
      for (var oy = -1; oy <= 1; oy++) for (var ox = -1; ox <= 1; ox++) {
        var nx = p[0] + ox, ny = p[1] + oy;
        if (nx < 0 || ny < 0 || nx >= IW || ny >= IH) return false;
        if (ar.walls[(ny + 1) * GW + nx + 1]) return false;
      }
      return true;
    });
  }

  function randomMission(n, seed) {
    var o = RNG.make(RNG.hash(seed >>> 0, n));
    var arenaNo = RNG.pick(o, randomArenaList());
    var ar = parseArena(arenaNo);
    var count = enemyCountFor(n);
    var minD = CONFIG.missions.randomMinSpawnDistance;
    var pool = spawnCandidates(ar, minD, true);
    if (pool.length < count * 3) pool = spawnCandidates(ar, minD, false);
    pool = RNG.shuffle(o, pool.slice());
    var chosen = [], spacing = 3.2, i;
    while (chosen.length < count && spacing >= 0.9) {
      for (i = 0; i < pool.length && chosen.length < count; i++) {
        var p = pool[i];
        if (chosen.indexOf(p) >= 0) continue;
        var ok = chosen.every(function (q) { return Math.hypot(p[0] - q[0], p[1] - q[1]) >= spacing; });
        if (ok) chosen.push(p);
      }
      spacing -= 0.8;
    }
    var types = Object.keys(CONFIG.enemies);
    var list = chosen.map(function (p) {
      var total = 0, ws = types.map(function (t) { var w = typeWeight(t, n); total += w; return w; });
      var r = RNG.next(o) * total, pickT = types[0];
      for (var k = 0; k < types.length; k++) { r -= ws[k]; if (r <= 0) { pickT = types[k]; break; } }
      return [pickT, p[0], p[1]];
    });
    return buildMission(n, arenaNo, list, 'random', '');
  }

  function isFixedMission(n) { return n <= CONFIG.missions.actOne || !!DERIVED[n]; }

  function getMission(n, seed) {
    if (n < 1 || n > CONFIG.missions.total) throw new Error('Mission out of range: ' + n);
    if (ACT1[n]) {
      checkPlacement(n, ACT1[n].arena, ACT1[n].enemies);
      return buildMission(n, ACT1[n].arena, ACT1[n].enemies, 'fixed', ACT1[n].name);
    }
    if (DERIVED[n]) {
      var d = DERIVED[n];
      checkPlacement(n, d.arena, d.place);
      return buildMission(n, d.arena, d.place, 'fixed', d.name);
    }
    return randomMission(n, seed || 0);
  }

  // Total enemy tanks in the first act (this is the Gold medal target).
  function actOneTotal() {
    var t = 0;
    for (var n = 1; n <= CONFIG.missions.actOne; n++) t += ACT1[n].enemies.length;
    return t;
  }

  function asciiOf(mission) {
    var rows = [];
    for (var y = 0; y < mission.h; y++) {
      var s = '';
      for (var x = 0; x < mission.w; x++) { var v = mission.walls[y * mission.w + x]; s += v === 1 ? '+' : v === 3 ? '#' : v === 2 ? 'o' : '.'; }
      rows.push(s.split(''));
    }
    mission.players.forEach(function (p, i) { rows[Math.floor(p.y)][Math.floor(p.x)] = i === 0 ? 'P' : 'Q'; });
    var L = { brown: 'b', grey: 'a', teal: 't', yellow: 'y', red: 'r', green: 'g', purple: 'u', white: 'w', black: 'k' };
    mission.enemies.forEach(function (e) { rows[Math.floor(e.y)][Math.floor(e.x)] = L[e.type]; });
    return rows.map(function (r) { return r.join(''); });
  }

  var api = {
    ARENAS: ARENAS, ACT1: ACT1, DERIVED: DERIVED, getMission: getMission, parseArena: parseArena, enemyCountFor: enemyCountFor,
    randomArenaList: randomArenaList, isFixedMission: isFixedMission, isReward: isReward, asciiOf: asciiOf, toWorld: toWorld,
    typeWeight: typeWeight, actOneTotal: actOneTotal
  };
  if (isNode) module.exports = api; else TK.levels = api;
})();
