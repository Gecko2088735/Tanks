/* Lifetime statistics, kept in the save file. Pure functions over a plain object.
   Two groups: solo (one player) and multi (co-op and 1v1 with other people). */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;

  var HISTORY_MAX = 30;
  var SOLO_KEYS = ['runs', 'missionsCleared', 'bestMission', 'kills', 'deaths', 'shots', 'mines', 'seconds', 'gameOvers', 'completed', 'bestRunKills'];
  var MULTI_KEYS = ['coopRuns', 'coopMissions', 'coopBestMission', 'duelMatches', 'duelWins', 'duelLosses', 'duelDraws',
    'roundsWon', 'roundsLost', 'kills', 'deaths', 'shots', 'mines', 'seconds', 'bestParty', 'teamKills'];

  function zero(keys) { var o = {}; keys.forEach(function (k) { o[k] = 0; }); o.byType = {}; return o; }
  function defaultStats() { return { solo: zero(SOLO_KEYS), multi: zero(MULTI_KEYS), history: [] }; }

  function cleanCount(v) { return typeof v === 'number' && isFinite(v) && v >= 0 ? Math.min(Math.floor(v), 1e9) : 0; }
  function cleanGroup(raw, keys) {
    var out = zero(keys);
    if (!raw || typeof raw !== 'object') return out;
    keys.forEach(function (k) { out[k] = cleanCount(raw[k]); });
    if (raw.byType && typeof raw.byType === 'object') {
      Object.keys(raw.byType).forEach(function (t) { if (CONFIG.enemies[t]) out.byType[t] = cleanCount(raw.byType[t]); });
    }
    return out;
  }
  function sanitize(raw) {
    var d = defaultStats();
    if (!raw || typeof raw !== 'object') return d;
    d.solo = cleanGroup(raw.solo, SOLO_KEYS); d.multi = cleanGroup(raw.multi, MULTI_KEYS);
    if (Array.isArray(raw.history)) {
      d.history = raw.history.slice(-HISTORY_MAX).filter(function (h) { return h && typeof h.text === 'string'; }).map(function (h) {
        return { kind: h.kind === 'solo' || h.kind === 'coop' || h.kind === 'duel' ? h.kind : 'solo', text: h.text.slice(0, 80), when: typeof h.when === 'number' ? h.when : 0 };
      });
    }
    return d;
  }

  function pushHistory(stats, kind, text, when) {
    stats.history.push({ kind: kind, text: String(text).slice(0, 80), when: when || 0 });
    if (stats.history.length > HISTORY_MAX) stats.history.splice(0, stats.history.length - HISTORY_MAX);
  }

  // Count what one tick of a game told us. group is stats.solo or stats.multi, mySlot is my player slot.
  function addEvents(group, events, mySlot) {
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      if (e.type === 'shot' && e.slot === mySlot) group.shots++;
      else if (e.type === 'mineLaid' && e.slot === mySlot) group.mines++;
      else if (e.type === 'tankDestroyed') {
        if (e.human && e.slot === mySlot) group.deaths++;
        if (e.killerSlot === mySlot && !(e.human && e.slot === mySlot)) {
          if (e.human) { if (e.team === (e.killerTeam)) group.teamKills = (group.teamKills || 0) + 1; }
          group.kills++;
          if (!e.human && e.tankType) group.byType[e.tankType] = (group.byType[e.tankType] || 0) + 1;
        }
      }
    }
  }

  function recordSolo(stats, run, summary, when) {
    var g = stats.solo;
    g.runs += summary.gameOver || summary.completed ? 1 : 0;
    if (summary.result === 'cleared') {
      g.missionsCleared++;
      if (summary.missionNo > g.bestMission) g.bestMission = summary.missionNo;
    }
    if (summary.gameOver) {
      g.gameOvers++;
      if (run.tanksDestroyed > g.bestRunKills) g.bestRunKills = run.tanksDestroyed;
      pushHistory(stats, 'solo', 'Game over at mission ' + run.missionNo + ' with ' + run.tanksDestroyed + ' tanks', when);
    } else if (summary.completed) {
      g.completed++;
      if (run.tanksDestroyed > g.bestRunKills) g.bestRunKills = run.tanksDestroyed;
      pushHistory(stats, 'solo', 'Finished all levels with ' + run.tanksDestroyed + ' tanks', when);
    }
  }
  function recordCoop(stats, run, summary, players, when) {
    var g = stats.multi;
    if (players > g.bestParty) g.bestParty = players;
    if (summary.result === 'cleared') {
      g.coopMissions++;
      if (summary.missionNo > g.coopBestMission) g.coopBestMission = summary.missionNo;
    }
    if (summary.gameOver || summary.completed) {
      g.coopRuns++;
      pushHistory(stats, 'coop', (summary.completed ? 'Co-op: finished all levels' : 'Co-op: game over at mission ' + run.missionNo) + ' with ' + players + ' players', when);
    }
  }
  // winnerTeam: 0 if my team won the round, 1 if they did, -1 draw
  function recordDuelRound(stats, myTeamWon, drew) {
    if (drew) return;
    if (myTeamWon) stats.multi.roundsWon++; else stats.multi.roundsLost++;
  }
  function recordDuelMatch(stats, result, players, text, when) {
    var g = stats.multi;
    g.duelMatches++;
    if (result === 'win') g.duelWins++; else if (result === 'loss') g.duelLosses++; else g.duelDraws++;
    if (players > g.bestParty) g.bestParty = players;
    pushHistory(stats, 'duel', text, when);
  }
  function addSeconds(group, s) { group.seconds += Math.max(0, Math.min(3600, Math.floor(s))); }

  function formatTime(sec) {
    sec = Math.floor(sec);
    var h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60);
    return h > 0 ? h + ' h ' + m + ' min' : m + ' min ' + (sec % 60) + ' s';
  }

  var api = { defaultStats: defaultStats, sanitize: sanitize, addEvents: addEvents, recordSolo: recordSolo, recordCoop: recordCoop,
    recordDuelRound: recordDuelRound, recordDuelMatch: recordDuelMatch, addSeconds: addSeconds, pushHistory: pushHistory, formatTime: formatTime, HISTORY_MAX: HISTORY_MAX };
  if (isNode) module.exports = api; else TK.stats = api;
})();
