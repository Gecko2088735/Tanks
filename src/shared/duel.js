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

  var DM = isNode ? require('./duelmaps') : TK.duelmaps;
  var MAPS = DM.MAPS, PER_PAGE = DM.PER_PAGE, PAGES = DM.PAGES;

  var mapCache = {};
  // Turn 14 rows of 22 characters into the 24 x 16 grid with its border ring.
  function gridFromRows(rows, autoStone, spawnList) {
    var walls = [], x, y;
    for (y = 0; y < GH; y++) {
      for (x = 0; x < GW; x++) {
        if (x === 0 || y === 0 || x === GW - 1 || y === GH - 1) { walls.push(3); continue; }
        var c = rows[y - 1][x - 1];
        walls.push(c === '+' ? 1 : c === '#' ? 3 : c === 'o' ? 2 : 0);
      }
    }
    if (autoStone) ARENAS.assignStone(walls, GW, GH, spawnList);
    return walls;
  }
  // Build the full grid and the two start points for one of the built in maps.
  function buildMap(index) {
    index = ((index | 0) % MAPS.length + MAPS.length) % MAPS.length;
    if (mapCache[index]) return mapCache[index];
    var m = MAPS[index], rows = DM.fullRows(m.rows), a = null, x, y;
    for (y = 0; y < IH && !a; y++) for (x = 0; x < IW; x++) if (rows[y][x] === 'A') { a = [x, y]; break; }
    rows = rows.map(function (r) { return r.replace(/A/g, '.'); });
    var spawns = [{ x: a[0] + 1.5, y: a[1] + 1.5 }, { x: IW - 1 - a[0] + 1.5, y: IH - 1 - a[1] + 1.5 }];
    var out = { index: index, name: m.name, page: m.page, w: GW, h: GH, walls: gridFromRows(rows, true, spawns), spawns: spawns };
    mapCache[index] = out;
    return out;
  }
  // A map made in the editor. Blocks stay exactly as drawn, oak or stone.
  function buildLayout(layout) {
    var spawns = [{ x: layout.a[0] + 1.5, y: layout.a[1] + 1.5 }, { x: layout.b[0] + 1.5, y: layout.b[1] + 1.5 }];
    return { index: -1, name: 'Custom map', page: -1, w: GW, h: GH, walls: gridFromRows(layout.rows, false), spawns: spawns, units: layout.units };
  }
  function blankLayout() {
    var rows = [], y;
    for (y = 0; y < IH; y++) rows.push(new Array(IW + 1).join('.'));
    return { rows: rows, a: [1, 1], b: [IW - 2, IH - 2], units: [] };
  }
  var LAYOUT_UNITS = 40;
  // Clean up a layout that came from the editor or from the network. Returns null when it is unusable.
  function cleanLayout(raw) {
    if (!raw || !Array.isArray(raw.rows) || raw.rows.length !== IH) return null;
    var rows = [], y, x;
    for (y = 0; y < IH; y++) {
      var r = String(raw.rows[y] || '');
      if (r.length !== IW) return null;
      rows.push(r.replace(/[^.+#o]/g, '.'));
    }
    function pt(p, dflt) {
      if (!Array.isArray(p)) return dflt;
      var px = clampInt(p[0], 0, IW - 1, dflt[0]), py = clampInt(p[1], 0, IH - 1, dflt[1]);
      return [px, py];
    }
    var a = pt(raw.a, [1, 1]), b = pt(raw.b, [IW - 2, IH - 2]);
    if (a[0] === b[0] && a[1] === b[1]) return null;
    var out = { rows: rows, a: a, b: b, units: [] }, taken = {};
    // starts and units always stand on open floor
    function clear(p) { var r2 = out.rows[p[1]]; out.rows[p[1]] = r2.substr(0, p[0]) + '.' + r2.substr(p[0] + 1); }
    clear(a); clear(b);
    taken[a.join()] = 1; taken[b.join()] = 1;
    (Array.isArray(raw.units) ? raw.units : []).slice(0, LAYOUT_UNITS).forEach(function (u) {
      if (!Array.isArray(u) || u.length < 4 || !(COSTS[u[1]] > 0)) return;
      var ux = clampInt(u[2], 0, IW - 1, -1), uy = clampInt(u[3], 0, IH - 1, -1);
      if (ux < 0 || uy < 0 || taken[ux + ',' + uy] || out.rows[uy][ux] !== '.') return;
      taken[ux + ',' + uy] = 1;
      out.units.push([u[0] === 1 ? 1 : 0, u[1], ux, uy]);
    });
    return out;
  }

  /* ---------- tanks you can buy ---------- */
  var COSTS = { brown: 1, grey: 2, teal: 3, yellow: 3, red: 4, green: 4, white: 5, purple: 6, black: 8 };
  var ORDER = ['brown', 'grey', 'teal', 'yellow', 'red', 'green', 'white', 'purple', 'black'];
  var MAX_ALLIES = 8;
  var LIMITS = { rounds: [1, 9], points: [3, 30] };
  // The admin panel lifts the limits.
  var ADMIN_LIMITS = { rounds: [1, 99], points: [3, 500], allies: 40 };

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
    var admin = raw.admin === true, L = admin ? ADMIN_LIMITS : LIMITS;
    var s = {
      mode: mode,
      map: clampInt(raw.map, 0, MAPS.length - 1, 0),
      rounds: M.roundsFixed ? M.rounds : clampInt(raw.rounds, L.rounds[0], L.rounds[1], M.rounds),
      points: clampInt(raw.points, L.points[0], L.points[1], 10),
      draft: M.custom ? (raw.draft === 'once' || raw.draft === 'every' ? raw.draft : 'off') : M.points,
      mines: M.custom ? raw.mines !== false : true,
      admin: admin
    };
    if (M.custom && raw.layout) { var lay = cleanLayout(raw.layout); if (lay) s.layout = lay; }
    if (s.draft === 'off') s.points = 0;
    return s;
  }
  function maxAllies(setup) { return setup && setup.admin ? ADMIN_LIMITS.allies : MAX_ALLIES; }

  function costOf(list) {
    var c = 0;
    (list || []).forEach(function (t) { c += COSTS[t] || 0; });
    return c;
  }
  // Keep only tanks that exist, then drop from the end until it fits the budget and the limit.
  function cleanPicks(list, points, max) {
    var out = (Array.isArray(list) ? list : []).filter(function (t) { return COSTS[t] > 0; }).slice(0, max || MAX_ALLIES);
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

  // Which team each human is on when the party has not chosen: alternate A, B, A, B.
  function defaultTeams(n) {
    var out = [];
    for (var i = 0; i < n; i++) out.push(i % 2 === 0 ? 'player' : 'enemy');
    return out;
  }
  // Both teams need somebody, otherwise fall back to alternating.
  function cleanTeams(list, n) {
    var out = [], i;
    for (i = 0; i < n; i++) out.push(list && list[i] === 'enemy' ? 'enemy' : list && list[i] === 'player' ? 'player' : (i % 2 === 0 ? 'player' : 'enemy'));
    var a = out.indexOf('player') >= 0, b = out.indexOf('enemy') >= 0;
    return a && b ? out : defaultTeams(n);
  }

  /* opts: setup, side (0 or 1: which start team A takes), picks (a list of bought tanks for each
     human, by slot), seed, freeze, humans (the team of each human, by slot: 'player' is team A,
     'enemy' is team B; two players by default) */
  function createRound(opts) {
    var setup = normalizeSetup(opts.setup), map = setup.layout ? buildLayout(setup.layout) : buildMap(setup.map);
    var side = opts.side ? 1 : 0, picks = opts.picks || [[], []];
    var humans = cleanTeams(opts.humans || ['player', 'enemy'], Math.max(2, Math.min(4, (opts.humans || [1, 1]).length)));
    var spawnOf = { player: map.spawns[side], enemy: map.spawns[1 - side] };
    var taken = [{ x: spawnOf.player.x, y: spawnOf.player.y }, { x: spawnOf.enemy.x, y: spawnOf.enemy.y }];
    var used = { player: 0, enemy: 0 };
    var places = humans.map(function (team) {
      var base = spawnOf[team], pos = base;
      if (used[team] > 0) { var sp = nearbyTiles(map.walls, base.x, base.y, taken, 1); if (sp[0]) pos = sp[0]; }
      used[team]++;
      return { x: pos.x, y: pos.y };
    });
    var mission = { n: 0, w: map.w, h: map.h, walls: map.walls.slice(), enemyCount: 0, enemies: [], players: places };
    var slots = humans.map(function (t, i) { return i; });
    var st = SIM.createState(mission, { players: slots, seed: opts.seed || 1, freeze: opts.freeze });
    st.duel = { mines: setup.mines, winner: null, map: setup.layout ? -1 : setup.map, side: side };
    var owners = [];
    humans.forEach(function (team, i) {
      var t = st.tanks[i], foe = spawnOf[team === 'player' ? 'enemy' : 'player'];
      t.human = true; t.team = team;
      t.body = t.turret = Math.atan2(foe.y - t.y, foe.x - t.x);
      owners.push(t);
    });
    humans.forEach(function (team, k) {
      var from = spawnOf[team], to = spawnOf[team === 'player' ? 'enemy' : 'player'];
      var list = setup.draft === 'off' ? [] : cleanPicks(picks[k], setup.points, maxAllies(setup));
      var spots = nearbyTiles(map.walls, from.x, from.y, taken, list.length);
      list.forEach(function (type, i) {
        if (!spots[i]) return;
        var ang = Math.atan2(to.y - spots[i].y, to.x - spots[i].x);
        var t = SIM.makeTank(st, { team: team, human: false, type: type, spawnIdx: 100 + k * 40 + i, x: spots[i].x, y: spots[i].y, body: ang, turret: ang, owner: owners[k].id });
        AI.initTank(st, t);
      });
    });
    // tanks placed in the map editor stand where they were put, for whoever owns that start
    (map.units || []).forEach(function (u, i) {
      var team = (u[0] === side) ? 'player' : 'enemy', foe = spawnOf[team === 'player' ? 'enemy' : 'player'];
      var x = u[2] + 1.5, y = u[3] + 1.5, ang = Math.atan2(foe.y - y, foe.x - x);
      var t = SIM.makeTank(st, { team: team, human: false, type: u[1], spawnIdx: 700 + i, x: x, y: y, body: ang, turret: ang, owner: -1 });
      AI.initTank(st, t);
    });
    return st;
  }

  var api = {
    MAPS: MAPS, PER_PAGE: PER_PAGE, PAGES: PAGES, buildMap: buildMap, buildLayout: buildLayout, blankLayout: blankLayout, cleanLayout: cleanLayout,
    ADMIN_LIMITS: ADMIN_LIMITS, maxAllies: maxAllies, defaultTeams: defaultTeams, cleanTeams: cleanTeams, COSTS: COSTS, ORDER: ORDER, MAX_ALLIES: MAX_ALLIES, LIMITS: LIMITS, MODES: MODES,
    normalizeSetup: normalizeSetup, costOf: costOf, cleanPicks: cleanPicks, newMatch: newMatch, recordRound: recordRound,
    isOver: isOver, matchWinner: matchWinner, needed: needed, needsDraft: needsDraft, hostSide: hostSide, createRound: createRound,
    IW: IW, IH: IH
  };
  if (isNode) module.exports = api; else TK.duel = api;
})();
