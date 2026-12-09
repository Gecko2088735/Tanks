/* Save data rules. Pure functions only. The file itself is read and written by
   the Electron main process (see savefile.js). */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var CAMP = isNode ? require('./campaign') : TK.campaign;

  function defaultSave() {
    return {
      version: 1,
      options: { musicVolume: 0.6, sfxVolume: 0.8, muted: false, fullscreen: true, showFps: false, unlockAll: false },
      progress: { fullUnlocked: false, cleared: [], bestMedal: 0, bestTanks: 0, totalTanks: 0, campaignsWon: 0 },
      campaign: null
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
    ['muted', 'fullscreen', 'showFps', 'unlockAll'].forEach(function (k) { if (typeof o[k] === 'boolean') d.options[k] = o[k]; });
    d.progress.fullUnlocked = p.fullUnlocked === true;
    if (Array.isArray(p.cleared)) {
      d.progress.cleared = p.cleared.filter(function (n, i, a) { return Number.isInteger(n) && n >= 1 && n <= 100 && a.indexOf(n) === i; }).sort(function (a, b) { return a - b; });
    }
    ['bestMedal', 'bestTanks', 'totalTanks', 'campaignsWon'].forEach(function (k) {
      if (typeof p[k] === 'number' && isFinite(p[k]) && p[k] >= 0) d.progress[k] = Math.floor(p[k]);
    });
    d.progress.bestMedal = Math.min(d.progress.bestMedal, CONFIG.medals.length);
    var c = raw.campaign;
    if (c && typeof c === 'object' && c.mode === 'campaign' && Number.isInteger(c.missionNo) && c.missionNo >= 1 && c.missionNo <= 100 && !c.gameOver && !c.completed) {
      d.campaign = {
        mode: 'campaign', seed: (c.seed >>> 0), missionNo: c.missionNo,
        lives: Math.max(1, Math.floor(c.lives || 1)), tanksDestroyed: Math.max(0, Math.floor(c.tanksDestroyed || 0)),
        missionsCleared: Math.max(0, Math.floor(c.missionsCleared || 0)),
        killedSpawns: Array.isArray(c.killedSpawns) ? c.killedSpawns.filter(Number.isInteger) : [],
        medal: Math.max(0, Math.min(4, Math.floor(c.medal || 0))), gameOver: false, completed: false
      };
    }
    return d;
  }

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
    if (run.tanksDestroyed > p.bestTanks) p.bestTanks = run.tanksDestroyed;
    if (run.medal > p.bestMedal) p.bestMedal = run.medal;
    if (summary.result === 'cleared') {
      if (p.cleared.indexOf(summary.missionNo) < 0) { p.cleared.push(summary.missionNo); p.cleared.sort(function (a, b) { return a - b; }); }
      if (run.mode === 'campaign' && summary.missionNo >= CONFIG.missions.openAtStart) p.fullUnlocked = true;
      if (run.mode === 'campaign' && summary.completed) p.campaignsWon++;
    }
    if (run.mode === 'campaign') {
      save.campaign = (run.gameOver || run.completed) ? null : JSON.parse(JSON.stringify(run));
    }
    return save;
  }

  // Remember the run at the start of a mission so Continue works after quitting.
  function snapshotCampaign(save, run) {
    if (run.mode === 'campaign' && !run.gameOver && !run.completed) save.campaign = JSON.parse(JSON.stringify(run));
    return save;
  }

  var api = { defaultSave: defaultSave, sanitize: sanitize, maxUnlocked: maxUnlocked, isUnlocked: isUnlocked, recordAttempt: recordAttempt, snapshotCampaign: snapshotCampaign };
  if (isNode) module.exports = api; else TK.save = api;
})();
