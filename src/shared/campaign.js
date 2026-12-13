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
      lives: opts.coop ? CONFIG.lives.coopStart : CONFIG.lives.start,
      tanksDestroyed: 0,
      missionsCleared: 0,
      rewarded: [],                              // reward missions already paid out this run
      killedSpawns: [],                          // enemies of the current mission already destroyed
      medal: 0,
      gameOver: false,
      completed: false,
      coop: !!opts.coop,                         // online players sharing the lives
      slots: opts.coop ? Math.max(2, Math.min(4, opts.slots || 2)) : 1,
      types: opts.coop && opts.types ? opts.types : null   // start tank of each player, for the pick your tank mode
    };
  }

  function isRewardMission(n) { return CONFIG.lives.rewardMissions.indexOf(n) >= 0; }

  // The next reward mission at or after n that this run has not been paid for yet, or 0.
  function nextReward(run) {
    var list = CONFIG.lives.rewardMissions;
    for (var i = 0; i < list.length; i++) if (list[i] >= run.missionNo && run.rewarded.indexOf(list[i]) < 0) return list[i];
    return 0;
  }

  function missionOf(run) { return LEVELS.getMission(run.missionNo, run.seed); }

  function startMissionState(run, opts) {
    opts = opts || {};
    // run.slots is the number of players (1 to 4). run.types names the start tank of each slot, if chosen.
    var n = run.coop ? Math.max(2, Math.min(4, run.slots || 2)) : 1, slots = [];
    for (var i = 0; i < n; i++) slots.push(i);
    return SIM.createState(missionOf(run), {
      players: slots, playerTypes: run.coop ? run.types : undefined, killedSpawns: run.killedSpawns, seed: run.seed,
      freeze: opts.freeze
    });
  }

  // Apply the result of a finished mission attempt to the run.
  // Returns a summary the UI can show.
  function finishAttempt(run, sim) {
    var out = {
      result: sim.result, missionNo: run.missionNo, kills: sim.kills,
      extraLife: false, livesBefore: run.lives, medalBefore: run.medal, medalAfter: run.medal,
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
      // Extra lives are a reward for the hard missions in CONFIG.lives.rewardMissions.
      if (isRewardMission(run.missionNo) && run.rewarded.indexOf(run.missionNo) < 0) {
        run.rewarded.push(run.missionNo); run.lives++; out.extraLife = true;
      }
      if (run.missionNo >= CONFIG.missions.total) { run.completed = true; out.completed = true; }
      else run.missionNo++;
    } else {
      run.lives--;
      if (run.lives <= 0) { run.lives = 0; run.gameOver = true; out.gameOver = true; }
    }
    out.lives = run.lives; out.livesAfter = run.lives;
    out.tanksDestroyed = run.tanksDestroyed;
    return out;
  }

  var api = { isRewardMission: isRewardMission, nextReward: nextReward, medalFor: medalFor, newRun: newRun, missionOf: missionOf, startMissionState: startMissionState, finishAttempt: finishAttempt };
  if (isNode) module.exports = api; else TK.campaign = api;
})();
