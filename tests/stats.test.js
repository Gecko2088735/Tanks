'use strict';
const test = require('node:test');
const assert = require('node:assert');
const S = require('../src/shared/stats');
const SAVE = require('../src/shared/save');

test('stats start at zero and bad saved data is cleaned', () => {
  const d = S.defaultStats();
  assert.strictEqual(d.solo.kills, 0); assert.strictEqual(d.multi.duelWins, 0); assert.deepStrictEqual(d.history, []);
  const s = S.sanitize({ solo: { kills: -5, shots: 'x', runs: 3.7, byType: { red: 4, nonsense: 9 } }, multi: { duelWins: 2 }, history: [{ kind: 'x', text: 5 }, { kind: 'duel', text: 'ok', when: 1 }] });
  assert.strictEqual(s.solo.kills, 0); assert.strictEqual(s.solo.shots, 0); assert.strictEqual(s.solo.runs, 3);
  assert.deepStrictEqual(s.solo.byType, { red: 4 }); assert.strictEqual(s.multi.duelWins, 2);
  assert.strictEqual(s.history.length, 1);
});

test('events are counted for my slot only', () => {
  const g = S.defaultStats().multi;
  S.addEvents(g, [
    { type: 'shot', slot: 1 }, { type: 'shot', slot: 0 }, { type: 'mineLaid', slot: 1 },
    { type: 'tankDestroyed', human: false, tankType: 'red', slot: -1, killerSlot: 1, team: 'enemy', killerTeam: 'player' },
    { type: 'tankDestroyed', human: false, tankType: 'red', slot: -1, killerSlot: 0, team: 'enemy', killerTeam: 'player' },
    { type: 'tankDestroyed', human: true, slot: 1, killerSlot: 0 },
    { type: 'tankDestroyed', human: true, slot: 0, killerSlot: 1, team: 'enemy', killerTeam: 'player' }
  ], 1);
  assert.strictEqual(g.shots, 1); assert.strictEqual(g.mines, 1); assert.strictEqual(g.deaths, 1);
  assert.strictEqual(g.kills, 2); assert.strictEqual(g.byType.red, 1);
});

test('solo and co-op runs and duel matches are recorded, history keeps only the last 30', () => {
  const st = S.defaultStats();
  S.recordSolo(st, { tanksDestroyed: 40, missionNo: 12 }, { result: 'failed', gameOver: true, completed: false, missionNo: 12 }, 1);
  assert.strictEqual(st.solo.runs, 1); assert.strictEqual(st.solo.bestRunKills, 40);
  S.recordSolo(st, { tanksDestroyed: 5, missionNo: 13 }, { result: 'cleared', gameOver: false, completed: false, missionNo: 12 }, 2);
  assert.strictEqual(st.solo.bestMission, 12); assert.strictEqual(st.solo.missionsCleared, 1);
  S.recordCoop(st, { missionNo: 4 }, { result: 'failed', gameOver: true, completed: false, missionNo: 4 }, 3, 3);
  assert.strictEqual(st.multi.coopRuns, 1); assert.strictEqual(st.multi.bestParty, 3);
  S.recordDuelMatch(st, 'win', 2, '1v1 won 2 to 1', 4); S.recordDuelMatch(st, 'loss', 2, 'lost', 5); S.recordDuelMatch(st, 'draw', 4, 'draw', 6);
  assert.deepStrictEqual([st.multi.duelWins, st.multi.duelLosses, st.multi.duelDraws, st.multi.bestParty], [1, 1, 1, 4]);
  for (let i = 0; i < 50; i++) S.pushHistory(st, 'solo', 'x' + i, i);
  assert.strictEqual(st.history.length, S.HISTORY_MAX);
  assert.strictEqual(S.formatTime(3725), '1 h 2 min'); assert.strictEqual(S.formatTime(75), '1 min 15 s');
});

test('the save file keeps the profile and the statistics', () => {
  const s = SAVE.sanitize({ version: 2, profile: { name: '  Ace  ', avatar: { k: 'block', id: 'stone' } }, stats: { solo: { kills: 7 } } });
  assert.strictEqual(s.profile.name, 'Ace'); assert.deepStrictEqual(s.profile.avatar, { k: 'block', id: 'stone' }); assert.strictEqual(s.stats.solo.kills, 7);
  const d = SAVE.sanitize({ profile: { name: '<>', avatar: { k: 'tank', id: 'bad' } } });
  assert.strictEqual(d.profile.name, ''); assert.deepStrictEqual(d.profile.avatar, { k: 'tank', id: 'player' });
  assert.strictEqual(SAVE.sanitize(null).profile.name, '');
});

test('achievements: unlock from stats and flags, never twice, and survive a save round trip', () => {
  const A = require('../src/shared/achievements');
  const S = require('../src/shared/save');
  const save = S.sanitize(null);
  assert.deepStrictEqual(save.achievements, {});
  assert.strictEqual(A.evaluate(save, 5).length, 0);
  save.stats.solo.kills = 1;
  assert.deepStrictEqual(A.evaluate(save, 10).map((a) => a.id), ['firstBlood']);
  assert.strictEqual(A.evaluate(save, 11).length, 0, 'not unlocked a second time');
  save.stats.solo.kills = 100;
  assert.deepStrictEqual(A.evaluate(save, 12).map((a) => a.id), ['hunter']);
  A.setFlag(save, 'mapSaved'); A.setFlag(save, 'nonsense');
  assert.ok(!('nonsense' in save.flags));
  assert.ok(A.evaluate(save, 13).some((a) => a.id === 'mapMaker'));
  const CONFIG = require('../src/shared/config');
  CONFIG.enemyOrder.forEach((t) => { save.stats.multi.byType[t] = 1; });
  assert.ok(A.evaluate(save, 14).some((a) => a.id === 'collector'));
  const again = S.sanitize(JSON.parse(JSON.stringify(save)));
  assert.strictEqual(again.achievements.firstBlood, 10);
  assert.strictEqual(A.count(again), A.count(save));
  // junk in a save file is dropped
  const junk = S.sanitize({ achievements: { firstBlood: 'x', fake: 5, hunter: 3 }, flags: { shared: true, other: true } });
  assert.deepStrictEqual(Object.keys(junk.achievements), ['hunter']);
  assert.deepStrictEqual(Object.keys(junk.flags), ['shared']);
  assert.strictEqual(A.LIST.length, new Set(A.LIST.map((a) => a.id)).size, 'ids are unique');
});
