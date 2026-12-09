'use strict';
const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/shared/campaign');
const { playAttempt } = require('./helpers/bot');

[1, 2, 3].forEach((n) => {
  test('a scripted bot clears mission ' + n, () => {
    const run = C.newRun({ mode: 'practice', startMission: n, seed: 11 });
    let cleared = false, tries = 0;
    while (!run.gameOver && !cleared) {
      const st = C.startMissionState(run);
      playAttempt(st, 60 * 120);
      const s = C.finishAttempt(run, st);
      tries++;
      cleared = s.result === 'cleared';
    }
    assert.ok(cleared, 'mission ' + n + ' cleared in ' + tries + ' tries');
    assert.ok(tries <= 3);
  });
});
