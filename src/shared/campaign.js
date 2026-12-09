/* Run and campaign rules: lives, extra lives, medals, mission flow.
   Pure functions over a plain "run" object, so a run can be saved as JSON. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;
  var LEVELS = isNode ? require('./levels') : TK.levels;
  var SIM = isNode ? require('./sim') : TK.sim;

  // Medal tier for a number of destroyed tanks: 0 none, 1 bronze, 2 silver, 3 gold, 4 platinum.
  function medalFor(total) {
    var tier = 0;
    for (var i = 0; i < CONFIG.medals.length; i++) if (total >= CONFIG.medals[i].tanks) tier = i + 1;
    return tier;
  }

  function newRun(opts) {
    opts = opts || {};
    return {
      mode: opts.mode || 'campaign',            // 'campaign' or 'practice'
      seed: (opts.seed != null ? opts.seed : 12345) >>> 0,
      missionNo: opts.startMission || 1,
      lives: CONFIG.lives.start,
      tanksDestroyed: 0,
      missionsCleared: 0,
      killedSpawns: [],                          // enemies of the current mission already destroyed
      medal: 0,
      gameOver: false,
      completed: false
    };
  }

  function missionOf(run) { return LEVELS.getMission(run.missionNo, run.seed); }

  function startMissionState(run, opts) {
    opts = opts || {};
    return SIM.createState(missionOf(run), {
      players: [0], killedSpawns: run.killedSpawns, seed: run.seed,
      freeze: opts.freeze
    });
  }

  // Apply the result of a finished mission attempt to the run.
  // Returns a summary the UI can show.
  function finishAttempt(run, sim) {
    var out = {
      result: sim.result, missionNo: run.missionNo, kills: sim.kills,
      extraLife: false, medalBefore: run.medal, medalAfter: run.medal,
      gameOver: false, completed: false
    };
    run.tanksDestroyed += sim.kills;
    run.killedSpawns = run.killedSpawns.concat(sim.killedSpawns);
    var m = medalFor(run.tanksDestroyed);
    if (m > run.medal) run.medal = m;
    out.medalAfter = run.medal;

    if (sim.result === 'cleared') {
      run.missionsCleared++;
      run.killedSpawns = [];
      if (run.missionsCleared % CONFIG.lives.extraEvery === 0) { run.lives++; out.extraLife = true; }
      if (run.missionNo >= CONFIG.missions.total) { run.completed = true; out.completed = true; }
      else run.missionNo++;
    } else {
      run.lives--;
      if (run.lives <= 0) { run.lives = 0; run.gameOver = true; out.gameOver = true; }
    }
    out.lives = run.lives;
    out.tanksDestroyed = run.tanksDestroyed;
    return out;
  }

  var api = { medalFor: medalFor, newRun: newRun, missionOf: missionOf, startMissionState: startMissionState, finishAttempt: finishAttempt };
  if (isNode) module.exports = api; else TK.campaign = api;
})();
