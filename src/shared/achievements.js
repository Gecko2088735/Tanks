/* Achievements. Pure functions. Everything is worked out from the saved statistics and a few
   yes or no flags, so an achievement can never be lost and nothing here needs the game running. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;

  var FLAGS = ['mapSaved', 'mapsFull', 'shared', 'tutorial'];
  function kills(s) { return s.stats.solo.kills + s.stats.multi.kills; }
  function seconds(s) { return s.stats.solo.seconds + s.stats.multi.seconds; }
  function everyType(s) {
    return CONFIG.enemyOrder.every(function (t) { return (s.stats.solo.byType[t] || 0) + (s.stats.multi.byType[t] || 0) > 0; });
  }

  var LIST = [
    { id: 'tutorial', name: 'Basic Training', desc: 'Finish the tutorial.', test: function (s) { return !!s.flags.tutorial; } },
    { id: 'firstBlood', name: 'First Blood', desc: 'Destroy a tank.', test: function (s) { return kills(s) >= 1; } },
    { id: 'hunter', name: 'Tank Hunter', desc: 'Destroy 100 tanks.', test: function (s) { return kills(s) >= 100; } },
    { id: 'legend', name: 'Tank Legend', desc: 'Destroy 1000 tanks.', test: function (s) { return kills(s) >= 1000; } },
    { id: 'collector', name: 'Full Collection', desc: 'Destroy every type of enemy tank.', test: everyType },
    { id: 'mission10', name: 'Getting Warm', desc: 'Clear mission 10.', test: function (s) { return s.stats.solo.bestMission >= 10; } },
    { id: 'mission50', name: 'Veteran', desc: 'Clear mission 50.', test: function (s) { return s.stats.solo.bestMission >= 50; } },
    { id: 'allLevels', name: 'Level Master', desc: 'Beat every level in one run.', test: function (s) { return s.stats.solo.completed >= 1; } },
    { id: 'mines', name: 'Minefield', desc: 'Lay 25 mines.', test: function (s) { return s.stats.solo.mines + s.stats.multi.mines >= 25; } },
    { id: 'together', name: 'Better Together', desc: 'Clear a co-op mission.', test: function (s) { return s.stats.multi.coopMissions >= 1; } },
    { id: 'fullHouse', name: 'Full House', desc: 'Play in a party of 4.', test: function (s) { return s.stats.multi.bestParty >= 4; } },
    { id: 'duelist', name: 'Duelist', desc: 'Win a battle match.', test: function (s) { return s.stats.multi.duelWins >= 1; } },
    { id: 'champion', name: 'Champion', desc: 'Win 10 battle matches.', test: function (s) { return s.stats.multi.duelWins >= 10; } },
    { id: 'mapMaker', name: 'Map Maker', desc: 'Save a map you made.', test: function (s) { return !!s.flags.mapSaved; } },
    { id: 'cartographer', name: 'Cartographer', desc: 'Fill all 8 map slots.', test: function (s) { return !!s.flags.mapsFull; } },
    { id: 'sharer', name: 'Sharing is Caring', desc: 'Copy a map code to share a map.', test: function (s) { return !!s.flags.shared; } },
    { id: 'marathon', name: 'Marathon', desc: 'Play for 1 hour in total.', test: function (s) { return seconds(s) >= 3600; } }
  ];

  function defaults() { return { achievements: {}, flags: {} }; }
  function ids() { return LIST.map(function (a) { return a.id; }); }

  // Clean what came from a save file: only known ids with a time, only known flags that are true.
  function sanitize(rawAch, rawFlags) {
    var out = defaults(), known = ids();
    if (rawAch && typeof rawAch === 'object') known.forEach(function (id) { if (typeof rawAch[id] === 'number' && isFinite(rawAch[id])) out.achievements[id] = rawAch[id]; });
    if (rawFlags && typeof rawFlags === 'object') FLAGS.forEach(function (f) { if (rawFlags[f] === true) out.flags[f] = true; });
    return out;
  }
  function setFlag(save, name) { if (FLAGS.indexOf(name) >= 0) save.flags[name] = true; }

  // Unlocks everything that is now earned. Returns the achievements that are new.
  function evaluate(save, now) {
    var fresh = [];
    LIST.forEach(function (a) {
      if (save.achievements[a.id] !== undefined) return;
      if (a.test(save)) { save.achievements[a.id] = now || 1; fresh.push(a); }
    });
    return fresh;
  }
  function count(save) { return LIST.filter(function (a) { return save.achievements[a.id] !== undefined; }).length; }

  var api = { LIST: LIST, FLAGS: FLAGS, defaults: defaults, sanitize: sanitize, setFlag: setFlag, evaluate: evaluate, count: count };
  if (isNode) module.exports = api; else TK.achievements = api;
})();
