'use strict';
const test = require('node:test');
const assert = require('node:assert');
const P = require('../src/shared/party');
const D = require('../src/shared/duel');

function four() {
  const p = P.create(0, { name: 'Host', avatar: { k: 'tank', id: 'red' } });
  assert.ok(P.setMember(p, 1, { name: 'Ann' })); assert.ok(P.setMember(p, 2, { name: 'Bo' })); assert.ok(P.setMember(p, 3, { name: 'Cy' }));
  return p;
}

test('names and avatars are cleaned, and names are unique in a party', () => {
  assert.strictEqual(P.cleanName('  Hi   <b>there</b>  '), 'Hi bthereb');
  assert.ok(P.cleanName('x'.repeat(50)).length <= P.NAME_MAX);
  assert.strictEqual(P.cleanName('   '), 'Player');
  assert.deepStrictEqual(P.cleanAvatar({ k: 'tank', id: 'nope' }), { k: 'tank', id: 'player' });
  assert.deepStrictEqual(P.cleanAvatar({ k: 'block', id: 'stone' }), { k: 'block', id: 'stone' });
  const p = P.create(0, { name: 'Sam' });
  P.setMember(p, 1, { name: 'sam' });
  assert.notStrictEqual(p.members[1].name.toLowerCase(), 'sam');
  assert.ok(p.members[1].name.length <= P.NAME_MAX);
});

test('a party holds at most four players', () => {
  const p = four();
  assert.strictEqual(P.setMember(p, 3 + 1, { name: 'Dee' }), false);
  assert.strictEqual(P.seats(p).length, 4);
});

test('the owner can do everything, a co-host cannot touch the owner', () => {
  const p = four();
  assert.ok(P.setCohost(p, 0, 1, true));
  assert.strictEqual(P.role(p, 1), 'cohost');
  assert.ok(P.canChooseGame(p, 1)); assert.ok(!P.canChooseGame(p, 2));
  assert.ok(P.needsApproval(p, 1)); assert.ok(!P.needsApproval(p, 0));
  // a co-host cannot kick, demote, hand out roles or take the party
  assert.ok(!P.canKick(p, 1, 0)); assert.ok(!P.canKick(p, 1, 2));
  assert.ok(!P.setCohost(p, 1, 2, true)); assert.ok(!P.giveOwner(p, 1, 1));
  assert.strictEqual(p.owner, 0);
  assert.ok(P.canKick(p, 0, 2)); assert.ok(!P.canKick(p, 0, 0));
  assert.ok(P.setCohost(p, 0, 1, false)); assert.strictEqual(P.role(p, 1), 'member');
});

test('handing over the party makes the old owner a normal member', () => {
  const p = four();
  P.setCohost(p, 0, 2, true);
  assert.ok(P.giveOwner(p, 0, 2));
  assert.strictEqual(p.owner, 2); assert.ok(!P.isCohost(p, 2));
  assert.strictEqual(P.role(p, 0), 'member');
  assert.ok(!P.canKick(p, 0, 1));
});

test('when the owner leaves the relay picks the next owner', () => {
  const p = four();
  P.setCohost(p, 0, 1, true);
  P.memberLeft(p, 0, 1);
  assert.strictEqual(p.owner, 1); assert.ok(!P.isCohost(p, 1)); assert.deepStrictEqual(P.seats(p), [1, 2, 3]);
});

test('the roster puts the owner first, teams are never one sided', () => {
  const p = four(); P.giveOwner(p, 0, 2);
  assert.deepStrictEqual(P.roster(p), [2, 0, 1, 3]);
  assert.deepStrictEqual(P.teamList(p, P.roster(p)), ['player', 'enemy', 'player', 'enemy']);
  P.setTeam(p, 2, 0, 'player'); P.setTeam(p, 2, 1, 'player'); P.setTeam(p, 2, 2, 'player'); P.setTeam(p, 2, 3, 'player');
  const t = P.teamList(p, P.roster(p));
  assert.ok(t.includes('player') && t.includes('enemy'));
  P.setTeam(p, 2, 3, 'enemy');
  assert.deepStrictEqual(P.teamList(p, P.roster(p)), ['player', 'player', 'player', 'enemy']);
  assert.ok(!P.setTeam(p, 1, 3, 'enemy'), 'plain members cannot move teams');
});

test('games need enough players and clean data', () => {
  const p = P.create(0, { name: 'Solo' });
  assert.strictEqual(P.cleanGame({ kind: 'coop' }, p, D), null);
  P.setMember(p, 1, { name: 'Two' });
  assert.deepStrictEqual(P.cleanGame({ kind: 'coop' }, p, D), { kind: 'coop' });
  assert.strictEqual(P.cleanGame({ kind: 'bogus' }, p, D), null);
  const g = P.cleanGame({ kind: 'coopPick', types: { 0: 'black', 1: 'brown', 7: 'red' } }, p, D);
  assert.deepStrictEqual(g.types, { 0: 'black', 1: 'player' }, 'brown cannot move so it is not allowed, strangers are dropped');
  const d = P.cleanGame({ kind: 'duel', setup: { mode: 'custom', rounds: 99 } }, p, D);
  assert.strictEqual(d.setup.rounds, 9);
});

test('a party survives being packed, sent and unpacked, and bad data is rejected', () => {
  const p = four(); P.setCohost(p, 0, 3, true); P.setTeam(p, 0, 1, 'enemy');
  const q = P.unpack(JSON.parse(JSON.stringify(P.pack(p))));
  assert.deepStrictEqual(q, p);
  assert.strictEqual(P.unpack(null), null); assert.strictEqual(P.unpack({ owner: 0, members: {} }), null);
  const bad = P.unpack({ owner: 0, members: { 0: { name: '<script>' }, 9: { name: 'x' } }, cohosts: [0, 5], teams: { 0: 'zzz' } });
  assert.deepStrictEqual(P.seats(bad), [0]); assert.deepStrictEqual(bad.cohosts, []);
});
