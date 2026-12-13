/* A party: up to four players who stay together between games. Pure rules and data, no sockets and
   no screens. The owner keeps the real copy and sends it to everybody; everyone else only reads it.
   Roles: the owner (host) can do everything. A co-host can set up and propose a game, and the owner
   has to approve it, but a co-host can never remove or demote the owner. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var CONFIG = isNode ? require('./config') : TK.config;

  var MAX = 4, NAME_MAX = 14;
  var KINDS = {
    coop: { name: 'Co-op Levels', info: 'Work together through the levels', min: 2 },
    coopPick: { name: 'Co-op Pick Tanks', info: 'Each player starts as a tank the host picks', min: 2 },
    duel: { name: '1v1 and Teams', info: 'Tank against tank, 2 to 4 players', min: 2 }
  };
  // Tanks that can be picked as a start tank in co-op. Brown is left out because it cannot move.
  var PICKABLE = ['player', 'grey', 'teal', 'yellow', 'red', 'green', 'white', 'purple', 'black'];
  var AVATAR_TANKS = ['player', 'brown', 'grey', 'teal', 'yellow', 'red', 'green', 'white', 'purple', 'black'];
  var AVATAR_BLOCKS = ['oak', 'stone', 'pit'];

  function cleanName(raw, dflt) {
    var s = String(raw == null ? '' : raw).replace(/[^A-Za-z0-9 _\-.!?]/g, '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX);
    return s || (dflt === undefined ? 'Player' : dflt);
  }
  function cleanAvatar(a) {
    if (a && a.k === 'tank' && AVATAR_TANKS.indexOf(a.id) >= 0) return { k: 'tank', id: a.id };
    if (a && a.k === 'block' && AVATAR_BLOCKS.indexOf(a.id) >= 0) return { k: 'block', id: a.id };
    return { k: 'tank', id: 'player' };
  }
  function cleanProfile(p) { p = p || {}; return { name: cleanName(p.name, 'Player'), avatar: cleanAvatar(p.avatar) }; }

  function create(ownerSeat, profile) {
    var party = { owner: ownerSeat, members: {}, cohosts: [], teams: {}, phase: 'lobby' };
    party.members[ownerSeat] = cleanProfile(profile);
    return party;
  }
  function seats(party) {
    return Object.keys(party.members).map(Number).sort(function (a, b) { return a - b; });
  }
  function isOwner(party, seat) { return party.owner === seat; }
  function isCohost(party, seat) { return party.cohosts.indexOf(seat) >= 0; }
  function role(party, seat) { return isOwner(party, seat) ? 'owner' : isCohost(party, seat) ? 'cohost' : 'member'; }

  // A name nobody else in the party has yet: adds " 2" and so on.
  function uniqueName(party, seat, wanted) {
    var base = cleanName(wanted, 'Player'), name = base, n = 2;
    function taken(nm) { return seats(party).some(function (s) { return s !== seat && party.members[s].name.toLowerCase() === nm.toLowerCase(); }); }
    while (taken(name)) { var suffix = ' ' + n++; name = base.slice(0, NAME_MAX - suffix.length) + suffix; }
    return name;
  }
  // Add or update a member. The owner calls this when a profile arrives.
  function setMember(party, seat, profile) {
    var p = cleanProfile(profile);
    if (!party.members[seat] && seats(party).length >= MAX) return false;
    p.name = uniqueName(party, seat, p.name);
    party.members[seat] = p;
    return true;
  }
  function removeMember(party, seat) {
    delete party.members[seat]; delete party.teams[seat];
    party.cohosts = party.cohosts.filter(function (s) { return s !== seat; });
  }

  /* ----- who may do what ----- */
  function canChooseGame(party, seat) { return !!party.members[seat] && (isOwner(party, seat) || isCohost(party, seat)); }
  // A game started by a co-host waits for the owner to say yes. The owner is always last to approve.
  function needsApproval(party, seat) { return !isOwner(party, seat); }
  function canKick(party, by, target) { return isOwner(party, by) && target !== by && !!party.members[target]; }
  function canGiveOwner(party, by, target) { return isOwner(party, by) && target !== by && !!party.members[target]; }
  function canSetCohost(party, by, target) { return isOwner(party, by) && target !== by && !!party.members[target]; }
  function canEditTeams(party, by) { return canChooseGame(party, by); }

  function setCohost(party, by, target, on) {
    if (!canSetCohost(party, by, target)) return false;
    var has = isCohost(party, target);
    if (on && !has) party.cohosts.push(target);
    if (!on && has) party.cohosts = party.cohosts.filter(function (s) { return s !== target; });
    return true;
  }
  function giveOwner(party, by, target) {
    if (!canGiveOwner(party, by, target)) return false;
    party.owner = target;
    party.cohosts = party.cohosts.filter(function (s) { return s !== target; });
    return true;
  }
  // Somebody left. If it was the owner the relay picked a new one.
  function memberLeft(party, seat, newOwner) {
    removeMember(party, seat);
    if (party.members[newOwner]) { party.owner = newOwner; party.cohosts = party.cohosts.filter(function (s) { return s !== newOwner; }); }
    else if (!party.members[party.owner]) party.owner = seats(party)[0];
    return party;
  }

  // The players of a round, owner first (the owner is slot 0 and keeps the master copy of the game).
  function roster(party) {
    var all = seats(party).filter(function (s) { return s !== party.owner; });
    all.unshift(party.owner);
    return all;
  }
  function slotOf(rosterList, seat) { return rosterList.indexOf(seat); }

  // Teams for 1v1 and team games: A is 'player' (blue side), B is 'enemy'.
  function teamList(party, rosterList) {
    var want = rosterList.map(function (s) { return party.teams[s]; });
    return require_teams(want);
  }
  function require_teams(list) {
    var out = list.map(function (t, i) { return t === 'enemy' ? 'enemy' : t === 'player' ? 'player' : (i % 2 === 0 ? 'player' : 'enemy'); });
    if (out.indexOf('player') < 0 || out.indexOf('enemy') < 0) out = out.map(function (t, i) { return i % 2 === 0 ? 'player' : 'enemy'; });
    return out;
  }
  function setTeam(party, by, seat, team) {
    if (!canEditTeams(party, by) || !party.members[seat]) return false;
    party.teams[seat] = team === 'enemy' ? 'enemy' : 'player';
    return true;
  }

  /* ----- a game picked in the party menu ----- */
  // Make sure a proposed or announced game is something this party can play. Returns a clean game or null.
  function cleanGame(raw, party, DUEL) {
    if (!raw || !KINDS[raw.kind]) return null;
    var n = seats(party).length;
    if (n < KINDS[raw.kind].min) return null;
    var g = { kind: raw.kind };
    if (raw.kind === 'coopPick') {
      g.types = {};
      seats(party).forEach(function (s) {
        var t = raw.types && raw.types[s];
        g.types[s] = PICKABLE.indexOf(t) >= 0 ? t : 'player';
      });
    } else if (raw.kind === 'duel') {
      g.setup = DUEL ? DUEL.normalizeSetup(raw.setup) : raw.setup;
    }
    return g;
  }

  // What a stored party looks like when sent around: only plain data.
  function pack(party) { return JSON.parse(JSON.stringify(party)); }
  // Take a party sent by the owner. Anything odd is dropped.
  function unpack(raw) {
    if (!raw || typeof raw !== 'object' || !raw.members) return null;
    var party = { owner: raw.owner | 0, members: {}, cohosts: [], teams: {}, phase: raw.phase === 'playing' ? 'playing' : 'lobby' };
    Object.keys(raw.members).slice(0, MAX).forEach(function (k) {
      var s = Number(k); if (!(s >= 0 && s < MAX)) return;
      party.members[s] = cleanProfile(raw.members[k]);
    });
    if (!party.members[party.owner]) return null;
    (Array.isArray(raw.cohosts) ? raw.cohosts : []).forEach(function (s) { if (party.members[s] && s !== party.owner && party.cohosts.indexOf(s) < 0) party.cohosts.push(s); });
    Object.keys(raw.teams || {}).forEach(function (k) { if (party.members[k]) party.teams[k] = raw.teams[k] === 'enemy' ? 'enemy' : 'player'; });
    return party;
  }

  var api = {
    MAX: MAX, NAME_MAX: NAME_MAX, KINDS: KINDS, PICKABLE: PICKABLE, AVATAR_TANKS: AVATAR_TANKS, AVATAR_BLOCKS: AVATAR_BLOCKS,
    cleanName: cleanName, cleanAvatar: cleanAvatar, cleanProfile: cleanProfile, create: create, seats: seats, role: role,
    isOwner: isOwner, isCohost: isCohost, uniqueName: uniqueName, setMember: setMember, removeMember: removeMember,
    canChooseGame: canChooseGame, needsApproval: needsApproval, canKick: canKick, canGiveOwner: canGiveOwner,
    canSetCohost: canSetCohost, canEditTeams: canEditTeams, setCohost: setCohost, giveOwner: giveOwner, memberLeft: memberLeft,
    roster: roster, slotOf: slotOf, teamList: teamList, setTeam: setTeam, cleanGame: cleanGame, pack: pack, unpack: unpack
  };
  if (isNode) module.exports = api; else TK.party = api;
})();
