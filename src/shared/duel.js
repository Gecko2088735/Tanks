/* 1v1 rules: maps, tank prices, game modes, round setup and match scoring.
   Pure data and logic. No drawing, no DOM, no sockets, no clock. Both players build the
   same round from the same inputs, so the game stays in step. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var SIM = isNode ? require('./sim') : TK.sim;
  var AI = isNode ? require('./ai') : TK.ai;
  var ARENAS = isNode ? require('./arenas') : TK.arenas;

  var IW = 22, IH = 14, GW = IW + 2, GH = IH + 2;

  /* ---------- maps ----------
     Each map is the top 7 rows of a 22 x 14 field. The bottom half is the top half turned
     around, so both sides get exactly the same ground. A is where the first player starts. The
     other start is A turned around. . floor   + or # a block   o pit. Blocks near a start become
     stone and blocks near the middle become oak, decided by assignStone. */
  var MAPS = [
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

  var mapCache = {};
  // Build the full 24 x 16 grid (with the border ring) and the two start points for a map.
  function buildMap(index) {
    index = ((index | 0) % MAPS.length + MAPS.length) % MAPS.length;
    if (mapCache[index]) return mapCache[index];
    var m = MAPS[index], top = m.rows, rows = [], x, y, a = null;
    for (y = 0; y < 7; y++) rows.push(top[y]);
    for (y = 6; y >= 0; y--) rows.push(top[y].split('').reverse().join(''));
    var walls = [];
    for (y = 0; y < GH; y++) {
      for (x = 0; x < GW; x++) {
        if (x === 0 || y === 0 || x === GW - 1 || y === GH - 1) { walls.push(3); continue; }
        var c = rows[y - 1][x - 1];
        if (c === 'A') { if (!a) a = [x - 1, y - 1]; c = '.'; }
        walls.push(c === '+' ? 1 : c === '#' ? 3 : c === 'o' ? 2 : 0);
      }
    }
    var spawnList = [{ x: a[0] + 1.5, y: a[1] + 1.5 }, { x: IW - 1 - a[0] + 1.5, y: IH - 1 - a[1] + 1.5 }];
    ARENAS.assignStone(walls, GW, GH, spawnList);
    var out = {
      index: index, name: m.name, w: GW, h: GH, walls: walls,
      spawns: [{ x: a[0] + 1.5, y: a[1] + 1.5 }, { x: IW - 1 - a[0] + 1.5, y: IH - 1 - a[1] + 1.5 }]
    };
    mapCache[index] = out;
    return out;
  }

  /* ---------- tanks you can buy ---------- */
  var COSTS = { brown: 1, grey: 2, teal: 3, yellow: 3, red: 4, green: 4, white: 5, purple: 6, black: 8 };
  var ORDER = ['brown', 'grey', 'teal', 'yellow', 'red', 'green', 'white', 'purple', 'black'];
  var MAX_ALLIES = 8;
  var LIMITS = { rounds: [1, 9], points: [3, 30] };

  /* ---------- game modes ---------- */
  var MODES = {
    classic: { name: 'Classic 1v1', info: 'One tank each', points: 'off', rounds: 3, roundsFixed: false, pointsOption: false },
    points1: { name: 'Points: One Pick', info: 'Buy tanks once, 3 rounds', points: 'once', rounds: 3, roundsFixed: true, pointsOption: true },
    pointsN: { name: 'Points: Every Round', info: 'Buy new tanks each round', points: 'every', rounds: 3, roundsFixed: false, pointsOption: true },
    custom: { name: 'Custom', info: 'Pick every rule', points: 'off', rounds: 3, roundsFixed: false, pointsOption: true, custom: true }
  };

  function clampInt(v, lo, hi, dflt) {
    v = Math.floor(Number(v));
    if (!isFinite(v)) return dflt;
    return Math.max(lo, Math.min(hi, v));
  }

  // Turn whatever arrived (from the host over the network, or from the menus) into a safe setup.
  function normalizeSetup(raw) {
    raw = raw || {};
    var mode = MODES[raw.mode] ? raw.mode : 'classic', M = MODES[mode];
    var s = {
      mode: mode,
      map: clampInt(raw.map, 0, MAPS.length - 1, 0),
      rounds: M.roundsFixed ? M.rounds : clampInt(raw.rounds, LIMITS.rounds[0], LIMITS.rounds[1], M.rounds),
      points: clampInt(raw.points, LIMITS.points[0], LIMITS.points[1], 10),
      draft: M.custom ? (raw.draft === 'once' || raw.draft === 'every' ? raw.draft : 'off') : M.points,
      mines: M.custom ? raw.mines !== false : true
    };
    if (s.draft === 'off') s.points = 0;
    return s;
  }

  function costOf(list) {
    var c = 0;
    (list || []).forEach(function (t) { c += COSTS[t] || 0; });
    return c;
  }
  // Keep only tanks that exist, then drop from the end until it fits the budget and the limit.
  function cleanPicks(list, points) {
    var out = (Array.isArray(list) ? list : []).filter(function (t) { return COSTS[t] > 0; }).slice(0, MAX_ALLIES);
    while (out.length && costOf(out) > points) out.pop();
    return out;
  }

  /* ---------- match: rounds, scores, who wins ---------- */
  function newMatch(setup) {
    return { rounds: setup.rounds, wins: [0, 0], draws: 0, played: 0, history: [] };
  }
  function recordRound(match, result) {
    match.played++;
    if (result === 'p0') match.wins[0]++; else if (result === 'p1') match.wins[1]++; else match.draws++;
    match.history.push(result);
  }
  function needed(match) { return Math.floor(match.rounds / 2) + 1; }
  // The match ends early once someone has a majority that can no longer be caught.
  function isOver(match) {
    return match.played >= match.rounds || match.wins[0] >= needed(match) || match.wins[1] >= needed(match);
  }
  function matchWinner(match) {
    if (match.wins[0] > match.wins[1]) return 0;
    if (match.wins[1] > match.wins[0]) return 1;
    return -1;
  }
  // Does this round need a fresh purchase before it starts?
  function needsDraft(setup, roundIndex) {
    return setup.draft === 'every' || (setup.draft === 'once' && roundIndex === 0);
  }
  // Which start point the host takes. Every round flips it, and the count carries on across rematches.
  function hostSide(roundCounter) { return roundCounter % 2; }

  /* ---------- a round ---------- */
  // Free tiles near a start point, nearest first, for the tanks someone bought.
  function nearbyTiles(walls, sx, sy, taken, count) {
    var cx = Math.floor(sx), cy = Math.floor(sy), seen = {}, queue = [[cx, cy]], out = [], qi = 0;
    seen[cx + ',' + cy] = 1;
    while (qi < queue.length && out.length < count) {
      var c = queue[qi++];
      if (!(c[0] === cx && c[1] === cy)) {
        var px = c[0] + 0.5, py = c[1] + 0.5, ok = true;
        for (var i = 0; i < taken.length; i++) if (Math.hypot(taken[i].x - px, taken[i].y - py) < 1.05) { ok = false; break; }
        if (ok) { out.push({ x: px, y: py }); taken.push({ x: px, y: py }); }
      }
      [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(function (d) {
        var nx = c[0] + d[0], ny = c[1] + d[1], k = nx + ',' + ny;
        if (nx < 1 || ny < 1 || nx >= GW - 1 || ny >= GH - 1 || seen[k] || walls[ny * GW + nx]) return;
        seen[k] = 1; queue.push([nx, ny]);
      });
    }
    return out;
  }

  // opts: setup, side (0 or 1: which start the host takes), picks [hostList, guestList], seed, freeze
  function createRound(opts) {
    var setup = normalizeSetup(opts.setup), map = buildMap(setup.map);
    var side = opts.side ? 1 : 0, picks = opts.picks || [[], []];
    var spawnA = map.spawns[side], spawnB = map.spawns[1 - side];
    var mission = {
      n: 0, w: map.w, h: map.h, walls: map.walls.slice(), enemyCount: 0, enemies: [],
      players: [{ x: spawnA.x, y: spawnA.y }, { x: spawnB.x, y: spawnB.y }]
    };
    var st = SIM.createState(mission, { players: [0, 1], seed: opts.seed || 1, freeze: opts.freeze });
    st.duel = { mines: setup.mines, winner: null, map: setup.map, side: side };
    var host = st.tanks[0], guest = st.tanks[1];
    host.human = true; guest.human = true; guest.team = 'enemy';
    host.body = host.turret = Math.atan2(spawnB.y - spawnA.y, spawnB.x - spawnA.x);
    guest.body = guest.turret = Math.atan2(spawnA.y - spawnB.y, spawnA.x - spawnB.x);
    var teams = [{ owner: host, team: 'player', from: spawnA, to: spawnB }, { owner: guest, team: 'enemy', from: spawnB, to: spawnA }];
    var taken = [{ x: spawnA.x, y: spawnA.y }, { x: spawnB.x, y: spawnB.y }];
    teams.forEach(function (side2, k) {
      var list = setup.draft === 'off' ? [] : cleanPicks(picks[k], setup.points);
      var spots = nearbyTiles(map.walls, side2.from.x, side2.from.y, taken, list.length);
      list.forEach(function (type, i) {
        if (!spots[i]) return;
        var ang = Math.atan2(side2.to.y - spots[i].y, side2.to.x - spots[i].x);
        var t = SIM.makeTank(st, { team: side2.team, human: false, type: type, spawnIdx: 100 + k * 20 + i, x: spots[i].x, y: spots[i].y, body: ang, turret: ang, owner: side2.owner.id });
        AI.initTank(st, t);
      });
    });
    return st;
  }

  var api = {
    MAPS: MAPS, buildMap: buildMap, COSTS: COSTS, ORDER: ORDER, MAX_ALLIES: MAX_ALLIES, LIMITS: LIMITS, MODES: MODES,
    normalizeSetup: normalizeSetup, costOf: costOf, cleanPicks: cleanPicks, newMatch: newMatch, recordRound: recordRound,
    isOver: isOver, matchWinner: matchWinner, needed: needed, needsDraft: needsDraft, hostSide: hostSide, createRound: createRound,
    IW: IW, IH: IH
  };
  if (isNode) module.exports = api; else TK.duel = api;
})();
