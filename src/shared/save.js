/* Save data rules. Pure functions only. The file itself is read and written by
   the Electron main process (see savefile.js). */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var CAMP = isNode ? require('./campaign') : TK.campaign;
  var STATS = isNode ? require('./stats') : TK.stats;
  var PARTY = isNode ? require('./party') : TK.party;
  var ACH = isNode ? require('./achievements') : TK.achievements;
  // duel.js loads after this file in the page, so look it up only when it is needed
  function duelApi() { return isNode ? require('./duel') : TK.duel; }
  var MAX_MAPS = 8;

  function defaultSave() {
    return {
      version: 2,
      options: { musicVolume: 0.6, sfxVolume: 0.8, muted: false, fullscreen: true, showFps: false, fpsCap: 60, unlockAll: false, server: '' },
      progress: { fullUnlocked: false, cleared: [], bestMedal: 0, bestTanks: 0, totalTanks: 0, campaignsWon: 0 },
      profile: { name: '', avatar: { k: 'tank', id: 'player' } },   // shown to other players, kept for good
      achievements: {}, flags: {},                  // unlocked achievements (id to time) and yes or no markers
      maps: [],                                     // maps made in the map editor, up to MAX_MAPS
      stats: STATS.defaultStats()
    };
  }

  function clamp01(v, d) { return typeof v === 'number' && isFinite(v) ? Math.max(0, Math.min(1, v)) : d; }

  // Merge anything loaded from disk over the defaults and fix bad values.
  function sanitize(raw) {
    var d = defaultSave();
    if (!raw || typeof raw !== 'object') return d;
    var o = raw.options || {}, p = raw.progress || {};
    d.options.musicVolume = clamp01(o.musicVolume, d.options.musicVolume);
    d.options.sfxVolume = clamp01(o.sfxVolume, d.options.sfxVolume);
    if (typeof o.server === 'string') d.options.server = o.server.replace(/[^A-Za-z0-9:\/._\-]/g, '').slice(0, 200);
    if (o.fpsCap === 30 || o.fpsCap === 60 || o.fpsCap === 120 || o.fpsCap === 0) d.options.fpsCap = o.fpsCap;
    ['muted', 'fullscreen', 'showFps', 'unlockAll'].forEach(function (k) { if (typeof o[k] === 'boolean') d.options[k] = o[k]; });
    d.progress.fullUnlocked = p.fullUnlocked === true;
    // Saves from version 1 used the old mission numbers, so their cleared list no longer matches.
    if (Array.isArray(p.cleared) && raw.version === 2) {
      d.progress.cleared = p.cleared.filter(function (n, i, a) { return Number.isInteger(n) && n >= 1 && n <= CONFIG.missions.total && a.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
    }
    ['bestMedal', 'bestTanks', 'totalTanks', 'campaignsWon'].forEach(function (k) {
      if (typeof p[k] === 'number' && isFinite(p[k]) && p[k] >= 0) d.progress[k] = Math.floor(p[k]);
    });
    d.progress.bestMedal = Math.min(d.progress.bestMedal, CONFIG.medals.length);
    var pr = raw.profile || {};
    d.profile = { name: typeof pr.name === 'string' ? PARTY.cleanName(pr.name, '') : '', avatar: PARTY.cleanAvatar(pr.avatar) };
    d.stats = STATS.sanitize(raw.stats);
    var af = ACH.sanitize(raw.achievements, raw.flags); d.achievements = af.achievements; d.flags = af.flags;
    if (Array.isArray(raw.maps)) {
      raw.maps.forEach(function (m) {
        if (!m || typeof m !== 'object' || d.maps.length >= MAX_MAPS) return;
        var lay = duelApi().cleanLayout(m.layout);
        if (lay) d.maps.push({ name: cleanMapName(m.name, d.maps.length + 1), layout: lay });
      });
    }
    return d;
  }

  function cleanMapName(n, i) {
    var t = typeof n === 'string' ? n.replace(/[^A-Za-z0-9 _\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16) : '';
    return t || 'Map ' + i;
  }
  // Saves a map in the list. A map with the same name is replaced. Returns 'saved', 'replaced', 'full' or 'bad'.
  function saveMap(save, name, layout) {
    var lay = duelApi().cleanLayout(layout);
    if (!lay) return 'bad';
    var nm = cleanMapName(name, save.maps.length + 1), low = nm.toLowerCase();
    for (var i = 0; i < save.maps.length; i++) {
      if (save.maps[i].name.toLowerCase() === low) { save.maps[i] = { name: nm, layout: lay }; return 'replaced'; }
    }
    if (save.maps.length >= MAX_MAPS) return 'full';
    save.maps.push({ name: nm, layout: lay });
    return 'saved';
  }
  function deleteMap(save, index) { if (index >= 0 && index < save.maps.length) save.maps.splice(index, 1); }

  // Highest mission number the player may start from Level Select.
  function maxUnlocked(save) {
    if (save.options.unlockAll || save.progress.fullUnlocked) return CONFIG.missions.total;
    return CONFIG.missions.openAtStart;
  }
  function isUnlocked(save, n) { return n >= 1 && n <= maxUnlocked(save); }

  // Called after every finished attempt with the run and the summary from finishAttempt.
  function recordAttempt(save, run, summary) {
    var p = save.progress;
    p.totalTanks += summary.kills;
    // Runs that used admin cheats never change the best medal or best run.
    if (!run.cheated) {
      if (run.tanksDestroyed > p.bestTanks) p.bestTanks = run.tanksDestroyed;
      if (run.medal > p.bestMedal) p.bestMedal = run.medal;
    }
    if (summary.result === 'cleared') {
      if (p.cleared.indexOf(summary.missionNo) < 0) { p.cleared.push(summary.missionNo); p.cleared.sort(function (a, b) { return a - b; }); }
      if (run.mode === 'campaign' && summary.missionNo >= CONFIG.missions.openAtStart) p.fullUnlocked = true;
      if (run.mode === 'campaign' && summary.completed) p.campaignsWon++;
    }
    return save;
  }

  var api = { defaultSave: defaultSave, sanitize: sanitize, maxUnlocked: maxUnlocked, isUnlocked: isUnlocked, recordAttempt: recordAttempt, saveMap: saveMap, deleteMap: deleteMap, MAX_MAPS: MAX_MAPS };
  if (isNode) module.exports = api; else TK.save = api;
})();
