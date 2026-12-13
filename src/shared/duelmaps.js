/* The 1v1 map list: 4 pages of 8 maps. Page one is drawn by hand, pages two to four are built by a
   small generator with a fixed seed, so every computer gets exactly the same maps.
   Each map is the top 7 rows of a 22 x 14 field. The bottom half is the top half turned around,
   so both sides get the same ground. A is where the first start is (the other is A turned around).
   . floor   + or # a block (stone or oak is decided later by how close it is to a start)   o pit */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  var IW = 22, IH = 14, PER_PAGE = 8, PAGES = 4;

  var HAND = [
    { name: 'Crossroads', rows: [
      '......++......++......',
      '.A....+..........+....',
      '..##..........oo..##..',
      '..#...................',
      '.......#..++..++..#...',
      '....+.##........##.+..',
      '..........++..........'] },
    { name: 'Fortress', rows: [
      '......................',
      '.A..+++..........+++..',
      '.....+...oooo.......+.',
      '.....+................',
      '.....#..######..#.....',
      '.........#....#.......',
      '.........#.++.........'] },
    { name: 'Pond', rows: [
      '.......o..............',
      '.A.....oo.....+++.....',
      '..++...oo.............',
      '..++.........ooo......',
      '..........oooo..##....',
      '....+.....o....##.....',
      '....+..###............'] },
    { name: 'Lanes', rows: [
      '......................',
      '.A..........##........',
      '.++++.####....++++.###',
      '......................',
      '...#....++....++....#.',
      '.######.......###.....',
      '......................'] },
    { name: 'Spiral', rows: [
      '......................',
      '.A.#...............#..',
      '...#.######.+++++.#...',
      '...#.#............#...',
      '...#.#.++++++++.#.#...',
      '.....#............#...',
      '...+.#..oo....oo.#....'] },
    { name: 'Checkers', rows: [
      '......................',
      '.A..+..+..+..+..+..+..',
      '...........##.........',
      '..+..+..+..+..+..+..+.',
      '.##.......oo.......##.',
      '...+..+..+..+..+..+...',
      '......................'] },
    { name: 'Twin Pits', rows: [
      '......................',
      '.A...###.........###..',
      '.....#.....oooo....#..',
      '.....#.....oooo....#..',
      '..++.......oooo..++...',
      '..++...###......###...',
      '......................'] },
    { name: 'Maze', rows: [
      '......................',
      '.A.#.+++.#.....#.+++.#',
      '...#.......#...#..#...',
      '.+++.#.###...###.#.++.',
      '.....#.....+.....#....',
      '.##.....#.....#.....#.',
      '.....+.....##.....+...'] }
  ];


  function mulberry(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Top half rows -> the 14 full rows.
  function fullRows(top) {
    var rows = top.slice(), y;
    for (y = 6; y >= 0; y--) rows.push(top[y].split('').reverse().join(''));
    return rows;
  }
  // Can a tank walk from A (1,1) to its turned around twin, and are there enough blocks to matter?
  function playable(top) {
    var rows = fullRows(top), x, y, blocks = 0, free = 0;
    for (y = 0; y < IH; y++) for (x = 0; x < IW; x++) { var c = rows[y][x]; if (c === '+' || c === '#') blocks++; if (c === '.' || c === 'A') free++; }
    if (blocks < 22 || blocks > 84) return false;
    var seen = {}, q = [[1, 1]]; seen['1,1'] = 1;
    for (var k = 0; k < q.length; k++) {
      [[1, 0], [-1, 0], [0, 1], [0, -1]].forEach(function (d) {
        var nx = q[k][0] + d[0], ny = q[k][1] + d[1];
        if (nx < 0 || ny < 0 || nx >= IW || ny >= IH || seen[nx + ',' + ny]) return;
        var ch = rows[ny][nx];
        if (ch === '+' || ch === '#' || ch === 'o') return;
        seen[nx + ',' + ny] = 1; q.push([nx, ny]);
      });
    }
    // every open tile must be reachable, so nobody is walled in
    return seen['20,12'] === 1 && q.length === free;
  }

  // style: how many of each shape to try to place.
  function generate(seed, style) {
    for (var attempt = 0; attempt < 120; attempt++) {
      var rnd = mulberry(seed * 7919 + attempt * 104729);
      var g = [];
      for (var y = 0; y < 7; y++) g.push(new Array(IW).fill('.'));
      var int = function (a, b) { return a + Math.floor(rnd() * (b - a + 1)); };
      var free = function (x, y) { return x >= 0 && y >= 0 && x < IW && y < 7 && g[y][x] === '.' && !(x <= 4 && y <= 4); };
      // all or nothing, and shapes keep one tile apart so lanes stay open
      var rect = function (x, y, w, h, ch) {
        var i, j;
        for (j = -1; j <= h; j++) for (i = -1; i <= w; i++) {
          var xx = x + i, yy = y + j;
          if (xx >= 0 && yy >= 0 && xx < IW && yy < 7 && g[yy][xx] !== '.' && i >= 0 && j >= 0 && i < w && j < h) return false;
          if (xx >= 0 && yy >= 0 && xx < IW && yy < 7 && g[yy][xx] !== '.' && style.touch !== true) return false;
        }
        for (j = 0; j < h; j++) for (i = 0; i < w; i++) if (!free(x + i, y + j)) return false;
        for (j = 0; j < h; j++) for (i = 0; i < w; i++) g[y + j][x + i] = ch;
        return true;
      };
      var tries = function (n, fn) { for (var t = 0; t < n * 6; t++) { if (fn()) { n--; if (n <= 0) break; } } };
      tries(int(style.bars[0], style.bars[1]), function () { return rect(int(0, 18), int(0, 6), int(2, style.barLen || 6), 1, '+'); });
      tries(int(style.vbars[0], style.vbars[1]), function () { return rect(int(0, 21), int(0, 4), 1, int(2, 4), '+'); });
      tries(int(style.blocks[0], style.blocks[1]), function () { return rect(int(0, 19), int(0, 5), 2, 2, '+'); });
      tries(int(style.pillars[0], style.pillars[1]), function () { return rect(int(0, 21), int(0, 6), 1, 1, '+'); });
      tries(int(style.lakes[0], style.lakes[1]), function () { return rect(int(2, 18), int(0, 5), int(2, 3), int(1, 3), 'o'); });
      tries(int(style.ls[0], style.ls[1]), function () {
        var x = int(0, 18), y = int(0, 5), a = int(2, 4), b = int(2, 3);
        return rect(x, y, a, 1, '+') && (rect(x, y + 1, 1, b, '+') || true);
      });
      tries(int(style.diag[0], style.diag[1]), function () {
        var x = int(0, 17), y = int(0, 3), n = int(3, 4), dir = rnd() < 0.5 ? 1 : -1, ok = true, i;
        for (i = 0; i < n; i++) if (!free(x + i, y + (dir > 0 ? i : 3 - i))) ok = false;
        if (!ok) return false;
        for (i = 0; i < n; i++) g[y + (dir > 0 ? i : 3 - i)][x + i] = '+';
        return true;
      });
      g[1][1] = 'A';
      var rows = g.map(function (r) { return r.join(''); });
      if (playable(rows)) return rows;
    }
    return null;
  }

  var STYLES = [
    // page two: open ground, a few big shapes
    { bars: [3, 4], vbars: [1, 2], blocks: [1, 2], pillars: [3, 5], lakes: [0, 1], ls: [1, 2], diag: [0, 1], barLen: 6 },
    { bars: [2, 3], vbars: [2, 3], blocks: [2, 3], pillars: [2, 4], lakes: [0, 0], ls: [1, 2], diag: [0, 0], barLen: 7 },
    { bars: [4, 5], vbars: [0, 1], blocks: [1, 1], pillars: [4, 6], lakes: [0, 0], ls: [0, 1], diag: [1, 2], barLen: 5 },
    { bars: [2, 3], vbars: [1, 2], blocks: [1, 2], pillars: [5, 8], lakes: [1, 1], ls: [1, 1], diag: [0, 1], barLen: 6 },
    { bars: [3, 3], vbars: [3, 4], blocks: [0, 1], pillars: [2, 3], lakes: [0, 1], ls: [2, 3], diag: [0, 0], barLen: 5 },
    { bars: [1, 2], vbars: [1, 2], blocks: [3, 4], pillars: [3, 5], lakes: [0, 0], ls: [0, 1], diag: [1, 2], barLen: 6 },
    { bars: [4, 4], vbars: [2, 2], blocks: [0, 0], pillars: [6, 8], lakes: [0, 1], ls: [0, 0], diag: [0, 1], barLen: 4 },
    { bars: [2, 2], vbars: [2, 3], blocks: [2, 2], pillars: [1, 2], lakes: [1, 2], ls: [2, 2], diag: [1, 1], barLen: 6 },
    // page three: crowded, lots of cover
    { bars: [6, 7], vbars: [4, 5], blocks: [1, 2], pillars: [6, 9], lakes: [0, 0], ls: [2, 3], diag: [0, 1], barLen: 5 },
    { bars: [5, 6], vbars: [5, 6], blocks: [2, 3], pillars: [4, 7], lakes: [0, 1], ls: [1, 2], diag: [0, 0], barLen: 4 },
    { bars: [7, 8], vbars: [3, 4], blocks: [0, 1], pillars: [8, 10], lakes: [0, 0], ls: [1, 1], diag: [1, 2], barLen: 4 },
    { bars: [4, 5], vbars: [4, 5], blocks: [3, 4], pillars: [5, 8], lakes: [1, 1], ls: [2, 2], diag: [0, 1], barLen: 5 },
    { bars: [6, 6], vbars: [6, 7], blocks: [1, 1], pillars: [4, 6], lakes: [0, 0], ls: [3, 4], diag: [0, 0], barLen: 4 },
    { bars: [5, 6], vbars: [3, 4], blocks: [2, 3], pillars: [9, 11], lakes: [0, 1], ls: [0, 1], diag: [1, 2], barLen: 4 },
    { bars: [8, 8], vbars: [5, 5], blocks: [0, 0], pillars: [3, 5], lakes: [0, 0], ls: [2, 2], diag: [2, 2], barLen: 4 },
    { bars: [4, 4], vbars: [6, 6], blocks: [4, 4], pillars: [6, 6], lakes: [0, 1], ls: [1, 2], diag: [1, 1], barLen: 5 },
    // page four: water and open lanes
    { bars: [2, 3], vbars: [1, 2], blocks: [1, 1], pillars: [2, 4], lakes: [3, 4], ls: [1, 1], diag: [0, 1], barLen: 5 },
    { bars: [1, 2], vbars: [0, 1], blocks: [2, 3], pillars: [3, 5], lakes: [4, 5], ls: [0, 1], diag: [0, 0], barLen: 5 },
    { bars: [3, 3], vbars: [2, 2], blocks: [0, 1], pillars: [1, 3], lakes: [3, 3], ls: [2, 2], diag: [1, 2], barLen: 6 },
    { bars: [2, 2], vbars: [3, 3], blocks: [1, 2], pillars: [4, 6], lakes: [2, 3], ls: [1, 2], diag: [0, 1], barLen: 4 },
    { bars: [3, 4], vbars: [1, 1], blocks: [1, 1], pillars: [2, 2], lakes: [5, 6], ls: [0, 0], diag: [0, 1], barLen: 6 },
    { bars: [1, 1], vbars: [2, 3], blocks: [3, 3], pillars: [5, 7], lakes: [2, 2], ls: [1, 1], diag: [1, 1], barLen: 5 },
    { bars: [4, 4], vbars: [0, 0], blocks: [2, 2], pillars: [3, 3], lakes: [4, 4], ls: [2, 3], diag: [0, 0], barLen: 7 },
    { bars: [2, 3], vbars: [2, 3], blocks: [0, 0], pillars: [6, 8], lakes: [3, 4], ls: [0, 1], diag: [2, 2], barLen: 4 }
  ];
  var NAMES = [
    'Ridge', 'Barracks', 'Courtyard', 'Crescent', 'Delta', 'Gauntlet', 'Harbor', 'Island',
    'Labyrinth', 'Catacombs', 'Bunker', 'Warren', 'Citadel', 'Gridlock', 'Switchback', 'Thicket',
    'Lakeside', 'Archipelago', 'Moat', 'Craters', 'Canyon', 'Oasis', 'Rapids', 'Sinkholes'
  ];

  var MAPS = HAND.slice();
  STYLES.forEach(function (st, i) {
    var rows = generate(1000 + i * 31, st);
    if (!rows) rows = HAND[i % HAND.length].rows;   // the generator never fails for these seeds; this is only a safety net
    MAPS.push({ name: NAMES[i], rows: rows });
  });
  MAPS.forEach(function (m, i) { m.page = Math.floor(i / PER_PAGE); });

  var api = { MAPS: MAPS, PER_PAGE: PER_PAGE, PAGES: PAGES, IW: IW, IH: IH, fullRows: fullRows, playable: playable };
  if (isNode) module.exports = api; else TK.duelmaps = api;
})();
