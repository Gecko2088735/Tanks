'use strict';
// Developer tool: opens four real game windows, joins them into one party through a local relay,
// and walks through the party features: names, host and co-host, approval, co-op for four,
// pick your tank, a team battle with a map from the editor, leaving, and statistics.
// Run with: xvfb-run -a -s "-screen 0 1400x900x24" npx electron --no-sandbox tools/party-check-main.js
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TANKS_NO_AUTOSTART = '1';
process.env.TANKS_WINDOWED = '1';
process.env.TANKS_NO_LOCK = '1';
process.env.TANKS_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-party-'));
const { app } = require('electron');
const game = require('../main.js');
const { createRelay } = require('../server/relay');
const outDir = process.env.SHOT_DIR || path.join(__dirname, '..', 'shots');
fs.mkdirSync(outDir, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures.push(msg); };

app.whenReady().then(async () => { try {
  const relay = createRelay();
  await new Promise((r) => relay.listen(0, r));
  const url = 'ws://127.0.0.1:' + relay.server.address().port;
  const mk = async (i) => {
    const w = game.createWindow();
    w.setContentSize(1280, 720); w.setPosition(i * 40, i * 30);
    w.webContents.setBackgroundThrottling(false);
    await new Promise((r) => w.webContents.once('did-finish-load', r));
    return w;
  };
  const W = [];
  for (let i = 0; i < 4; i++) W.push(await mk(i));
  const [A, B, C, D] = W;
  await wait(900);
  const ex = (w, code) => w.webContents.executeJavaScript(code, true);
  const shot = async (w, name) => { await wait(250); const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG()); console.log('saved', name + '.png'); };
  const waitFor = async (w, code, ms) => { const t0 = Date.now(); while (Date.now() - t0 < (ms || 5000)) { if (await ex(w, code)) return true; await wait(100); } return false; };
  const screenIs = (w, s, ms) => waitFor(w, '__tanksDebug.screen() === ' + JSON.stringify(s), ms);
  const info = (w) => ex(w, 'JSON.stringify(__tanksDebug.coopInfo())').then((j) => JSON.parse(j));
  const click = (w, id) => ex(w, 'document.getElementById(' + JSON.stringify(id) + ').click()');
  // click a button inside a container by its text
  const clickText = (w, scope, text) => ex(w, '(function(){var b=Array.prototype.slice.call(document.querySelectorAll(' + JSON.stringify(scope) + ')).filter(function(e){return e.textContent.indexOf(' + JSON.stringify(text) + ')===0})[0]; if(!b) return false; b.click(); return true;})()');
  // click a button on one member's card in the party screen
  const cardBtn = (w, name, text) => ex(w, '(function(){var cards=Array.prototype.slice.call(document.querySelectorAll("#partyRoster .pcard")).filter(function(c){var n=c.querySelector(".nm"); return n && n.textContent.indexOf(' + JSON.stringify(name) + ')===0}); if(!cards[0]) return false; var b=Array.prototype.slice.call(cards[0].querySelectorAll("button")).filter(function(x){return x.textContent===' + JSON.stringify(text) + '})[0]; if(!b) return false; b.click(); return true;})()');
  const key = (w, type, code) => ex(w, 'window.dispatchEvent(new KeyboardEvent(' + JSON.stringify(type) + ', { code: ' + JSON.stringify(code) + ' }))');

  // ---------- the main menu ----------
  check((await ex(A, 'document.getElementById("b-coop").textContent')) === 'Online', 'the menu button says Online');
  check((await ex(A, 'document.getElementById("b-stats").textContent')) === 'Statistics', 'there is a Statistics button');
  check((await ex(A, 'var q=document.getElementById("b-quit"), s=document.getElementById("b-stats"); q.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_PRECEDING ? false : true')) === false, 'Statistics sits above Quit');
  check((await ex(A, 'document.getElementById("menuStats")')) === null, 'the old stats text under the buttons is gone');
  check((await ex(A, 'document.getElementById("b-quit").classList.contains("hold")')) === true, 'Quit is a hold button');
  check((await ex(A, 'document.getElementById("b-profile").offsetWidth > 0')) === true, 'a small profile chip is on the menu');
  await ex(A, 'document.getElementById("b-stats").click()');
  check(await screenIs(A, 'stats', 2000), 'Statistics opens');
  check((await ex(A, 'Array.prototype.map.call(document.querySelectorAll("#stTabs button"), function(b){return b.textContent}).join()')) === 'Solo,Multiplayer,Achievements', 'Statistics has Solo, Multiplayer and Achievements');
  await shot(A, 'p01-stats');
  await ex(A, '__tanksDebug.goMenu()');

  // ---------- profile ----------
  await ex(A, 'document.getElementById("b-profile").click()');
  check(await screenIs(A, 'profile', 2000), 'the profile chip opens the profile editor');
  await ex(A, 'document.getElementById("pfName").value = "Ace"; Array.prototype.slice.call(document.querySelectorAll("#avGrid .pick"))[5].click(); document.getElementById("b-pf-save").click()');
  check(await screenIs(A, 'menu', 2000), 'saving the profile returns to the menu');
  check((await ex(A, 'document.getElementById("chipName").textContent')) === 'Ace', 'the menu chip shows the new name');
  await ex(A, 'document.getElementById("b-profile").click()'); await shot(A, 'p02-profile');
  await ex(A, 'document.getElementById("b-pf-back").click()');

  // ---------- create and join a party ----------
  await click(A, 'b-coop');
  check(await screenIs(A, 'coop', 2000), 'Online opens the party connect screen');
  await ex(A, 'document.getElementById("coopServer").value = ""; document.getElementById("b-coop-host").click()');
  check(/server address/i.test(await ex(A, 'document.getElementById("coopMsg").textContent')), 'an empty server address is explained');
  await ex(A, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("b-coop-host").click()');
  check(await screenIs(A, 'party', 4000), 'the host lands in the party screen');
  const code = await ex(A, 'document.getElementById("partyCode").textContent');
  check(/^[A-Z0-9]{5}$/.test(code), 'the party has a 5 letter code (' + code + ')');
  await click(B, 'b-coop'); await ex(B, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("coopJoinCode").value = "ZZZZZ"; document.getElementById("b-coop-join").click()');
  check(await waitFor(B, '/No game/.test(document.getElementById("coopMsg").textContent)', 3000), 'a wrong code says no game');
  for (const w of [B, C, D]) {
    if (w !== B) await click(w, 'b-coop');
    await ex(w, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("coopJoinCode").value = ' + JSON.stringify(code.toLowerCase()) + '; document.getElementById("b-coop-join").click()');
    check(await screenIs(w, 'party', 4000), 'a player joins the party');
  }
  check(await waitFor(A, '__tanksDebug.coopInfo().members === 4', 4000), 'the owner sees 4 members');
  check(await waitFor(D, '__tanksDebug.coopInfo().members === 4', 4000), 'the last joiner sees 4 members too');
  let names = (await info(D)).names;
  check(new Set(names).size === 4, 'names in the party are all different: ' + names.join(', '));
  check(names.includes('Ace'), 'the owner profile name is shown');
  // a fifth player cannot get in
  const E = await mk(4); await wait(700);
  await click(E, 'b-coop'); await ex(E, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("coopJoinCode").value = ' + JSON.stringify(code) + '; document.getElementById("b-coop-join").click()');
  check(await waitFor(E, '/full/.test(document.getElementById("coopMsg").textContent)', 4000), 'a fifth player is told the party is full');
  E.destroy();
  await shot(A, 'p03-party-owner');

  // renaming yourself inside the party
  await ex(B, 'document.getElementById("b-party-profile").click()');
  check(await screenIs(B, 'profile', 2000), 'My Profile works inside the party');
  await ex(B, 'document.getElementById("pfName").value = "Bee"; document.getElementById("b-pf-save").click()');
  check(await screenIs(B, 'party', 2000), 'saving returns to the party');
  check(await waitFor(A, '__tanksDebug.coopInfo().names.indexOf("Bee") >= 0', 3000), 'everyone sees the new name');

  // ---------- roles ----------
  check(!(await cardBtn(B, 'Ace', 'Make host')) && !(await cardBtn(B, 'Ace', 'Remove')), 'a plain member has no host controls');
  let ownerSeat = (await info(A)).owner;
  await cardBtn(A, 'Player', 'Make co-host');          // C or D, whoever is called Player first
  await wait(500);
  const cohostSeat = (await info(A)).cohosts[0];
  check(Number.isInteger(cohostSeat), 'the owner can make a co-host');
  const cw = W[cohostSeat];
  check((await info(cw)).cohosts.includes(cohostSeat), 'the co-host knows they are one');
  check(await waitFor(cw, 'document.getElementById("b-party-choose").style.display !== "none"', 2000), 'a co-host gets the Choose Game button');
  check(!(await cardBtn(cw, 'Ace', 'Remove')) && !(await cardBtn(cw, 'Ace', 'Make host')), 'a co-host cannot remove or replace the host');
  await shot(cw, 'p04-party-cohost');

  // ---------- co-host proposes a game, the owner approves ----------
  await click(cw, 'b-party-choose');
  check(await screenIs(cw, 'pgame', 2000), 'the co-host opens the game list');
  check((await ex(cw, 'document.querySelectorAll("#gameList .btn").length')) === 6, 'six games are listed');
  await shot(cw, 'p05-games');
  await clickText(cw, '#gameList .btn', 'Co-op Levels');
  check(await screenIs(cw, 'party', 2000), 'the co-host goes back to the party after sending the game');
  check(await waitFor(A, 'document.getElementById("partyProposal").classList.contains("show")', 3000), 'the owner sees the proposed game');
  check(await ex(A, '__tanksDebug.screen() === "party"'), 'the game has not started without approval');
  await shot(A, 'p06-proposal');
  await clickText(A, '#partyProposal button', 'Decline');
  check(await waitFor(A, '!document.getElementById("partyProposal").classList.contains("show")', 2000), 'declining clears the proposal');
  await click(cw, 'b-party-choose'); await clickText(cw, '#gameList .btn', 'Co-op Levels');
  check(await waitFor(A, 'document.getElementById("partyProposal").classList.contains("show")', 3000), 'it can be proposed again');
  await clickText(A, '#partyProposal button', 'Approve');
  for (const w of W) check(await screenIs(w, 'intro', 5000), 'a player sees the co-op intro');
  for (const w of W) check(await waitFor(w, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 9000), 'a player starts playing');
  check((await ex(B, '__tanksDebug.sim().tanks.filter(function(t){return t.team==="player"}).length')) === 4, 'four player tanks are in the game');
  check((await ex(C, '__tanksDebug.run().lives')) === 2, 'co-op starts with 2 lives');
  const slots = await Promise.all(W.map((w) => info(w).then((i) => i.slot)));
  check(slots[0] === 0 && new Set(slots).size === 4, 'every player has their own slot: ' + slots.join(','));
  await ex(D, '__tanksDebug.togglePause()');
  check((await ex(D, 'document.getElementById("b-dp-party").style.display')) !== 'none', 'the online pause menu has Back to Party');
  check((await ex(D, 'document.getElementById("b-pause-quit").style.display')) === 'none' && (await ex(D, 'document.getElementById("b-restart").style.display')) === 'none', 'no Quit or Start Over in an online pause menu');
  check((await ex(D, 'document.getElementById("b-admin-pause").style.display')) !== 'none', 'the admin button is on the online pause menu');
  check((await ex(D, 'document.getElementById("b-dp-party").classList.contains("hold")')) === true, 'Back to Party is a hold button');
  await shot(D, 'p09-pause-online');
  // admin from a pause menu: spawn and kill ride along with the commands
  const before = await ex(A, '__tanksDebug.tankCount()');
  await ex(D, '__tanksDebug.openAdmin("pause"); __tanksDebug.tryPin("swiftnessez")');
  check(await screenIs(D, 'admin', 2000), 'admin opens from the online pause menu');
  await ex(D, 'document.getElementById("a-god").checked = true; document.getElementById("a-god").dispatchEvent(new Event("change")); document.getElementById("a-spawn").click()');
  check(await waitFor(A, '__tanksDebug.tankCount() === ' + (before + 1), 30000), 'a tank spawned from the admin panel appears for everybody');
  check(await waitFor(A, '__tanksDebug.sim().cheats.god === true', 30000), 'god mode from the admin panel reaches everybody');
  await ex(D, '__tanksDebug.closeAdminForTest()');
  await ex(D, '__tanksDebug.togglePause()');
  // everyone moves and shoots (aiming up and to the left, away from the lone enemy, so the mission stays open)
  const dirs = ['KeyD', 'KeyS', 'KeyA', 'KeyW'];
  for (let i = 0; i < 4; i++) await key(W[i], 'keydown', dirs[i]);
  for (let i = 0; i < 10; i++) {
    for (const w of W) await ex(w, 'window.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 300, clientY: 150 })); window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }))');
    await wait(150);
  }
  for (let i = 0; i < 4; i++) await key(W[i], 'keyup', dirs[i]);
  await wait(1500);
  const hashes = [];
  for (const w of W) hashes.push((await info(w)).hashes);
  const common = Object.keys(hashes[0]).filter((k) => hashes.every((h) => h[k] !== undefined));
  check(common.length >= 3, 'all four windows checked their state ' + common.length + ' times');
  check(common.every((k) => hashes.every((h) => h[k] === hashes[0][k])), 'every checked state was identical on all four windows');
  const desyncs = [];
  for (const w of W) desyncs.push((await info(w)).stats.desyncs);
  check(desyncs.every((d) => d === 0), 'no desync was detected on any window');
  await shot(A, 'p07-coop4-owner'); await shot(D, 'p08-coop4-last');

  if ((await ex(A, '__tanksDebug.screen()')) === 'play') {
  await ex(D, 'document.getElementById("a-killall").click()');
  check(await waitFor(A, '__tanksDebug.screen() === "clear"', 30000), 'destroy all enemies clears the mission for everybody');
  await shot(A, 'p10-clear-online');
  check((await ex(A, 'document.getElementById("b-clear-menu").textContent')) === 'Back to Party', 'the end screen leads back to the party');
  const nextShown = async (w) => (await ex(w, 'document.getElementById("b-next").style.display')) !== 'none';
  const plain = [0, 1, 2, 3].filter((i) => i !== 0 && W[i] !== cw);
  check(await nextShown(A), 'the host gets Next Mission');
  check(await nextShown(cw), 'a co-host gets Next Mission too');
  for (const i of plain) check(!(await nextShown(W[i])), 'a normal player does not get Next Mission');
  await ex(cw, 'document.getElementById("b-next").click()');
  for (const w of W) check(await waitFor(w, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go && __tanksDebug.run().missionNo === 2', 15000), 'the co-host sent everybody to mission 2');
  await ex(D, 'document.getElementById("a-killall").click()');
  check(await waitFor(A, '__tanksDebug.screen() === "clear"', 30000), 'mission 2 can be cleared too');
  } else console.log('note: the mission was already cleared by shooting');
  // one player goes back to the party: everybody follows
  await ex(C, 'document.getElementById("b-clear-menu").click()');
  for (const w of W) check(await screenIs(w, 'party', 4000), 'everybody is back in the party');

  // ---------- co-op with chosen start tanks ----------
  await click(A, 'b-party-choose'); await clickText(A, '#gameList .btn', 'Co-op Pick Tanks');
  check(await screenIs(A, 'ptank', 2000), 'the owner picks start tanks');
  await ex(A, 'Array.prototype.slice.call(document.querySelectorAll("#tankRows .trow")).forEach(function(r,i){ r.querySelectorAll(".pick")[ i === 0 ? 5 : 3 ].click(); })');
  await shot(A, 'p11-pick-tanks');
  await click(A, 'b-ptank-go');
  for (const w of W) check(await waitFor(w, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 9000), 'a player starts the pick tanks game');
  const types = JSON.parse(await ex(B, 'JSON.stringify(__tanksDebug.sim().tanks.filter(function(t){return t.team==="player"}).map(function(t){return t.type}))'));
  check(types[0] === 'green' && types.slice(1).every((t) => t === 'yellow'), 'each player started as the chosen tank: ' + types.join(','));
  await shot(B, 'p12-pick-game');
  await ex(B, '__tanksDebug.togglePause()'); await ex(B, '__tanksDebug.hold("b-dp-party")');
  for (const w of W) check(await screenIs(w, 'party', 4000), 'holding Back to Party brings everyone back');

  // ---------- a team battle on a map from the editor ----------
  await click(A, 'b-party-choose'); await clickText(A, '#gameList .btn', '1v1: Custom');
  check(await screenIs(A, 'dmap', 2000), 'the map screen opens');
  check((await ex(A, 'document.querySelectorAll("#dmaps .mapcard").length')) === 8, 'a page has 8 maps');
  const p1 = await ex(A, 'document.getElementById("dm-page").textContent');
  await click(A, 'b-dm-next'); await click(A, 'b-dm-next'); await click(A, 'b-dm-next');
  check((await ex(A, 'document.getElementById("dm-page").textContent')) === 'Page 4 of 4' && /1 of 4/.test(p1), 'there are 4 pages of maps');
  await shot(A, 'p13-maps-page4');
  await click(A, 'b-dm-next');
  await ex(A, 'document.querySelectorAll("#dmaps .mapcard")[2].click()');
  // admin lifts the limits
  await click(A, 'b-dm-admin'); await ex(A, '__tanksDebug.tryPin("swiftnessez")');
  check(await screenIs(A, 'dmap', 2000), 'admin on the map screen returns to the map screen');
  check((await ex(A, 'document.getElementById("dm-rounds").max')) === '99' && (await ex(A, 'document.getElementById("dm-points").max')) === '500', 'admin raises the round and point limits');
  await ex(A, 'var r=document.getElementById("dm-rounds"); r.value=1; r.dispatchEvent(new Event("input"))');
  // map editor
  check((await ex(A, 'document.getElementById("b-dm-editor").style.display')) !== 'none', 'the custom map button is on the first page of maps');
  await click(A, 'b-dm-editor');
  check(await screenIs(A, 'editor', 2000), 'the map editor opens');
  const edClick = async (cx, cy) => ex(A, '(function(){var c=document.getElementById("edCanvas"), r=c.getBoundingClientRect(); var x=r.left+(' + cx + '+0.5)/22*r.width, y=r.top+(' + cy + '+0.5)/14*r.height; c.dispatchEvent(new MouseEvent("mousedown",{button:0,clientX:x,clientY:y,bubbles:true})); window.dispatchEvent(new MouseEvent("mouseup",{button:0}));})()');
  await clickText(A, '#edTools .abtn', 'Stone block'); await edClick(10, 6); await edClick(11, 6);
  await clickText(A, '#edTools .abtn', 'Oak block'); await edClick(10, 7); await edClick(11, 7);
  await clickText(A, '#edTools .abtn', 'Pit'); await edClick(5, 5);
  await ex(A, 'document.querySelectorAll("#edTanks .pick")[3].click()');   // yellow
  await edClick(3, 3);
  await click(A, 'b-ed-flag');   // the flag switches the side of the tanks placed next
  await edClick(18, 10);
  await shot(A, 'p14-editor');
  await click(A, 'b-ed-done');
  check(await screenIs(A, 'dmap', 2000), 'Use This Map returns to the map screen');
  check(/own map/.test(await ex(A, 'document.getElementById("dm-page").textContent')), 'the screen says your own map is used');
  await click(A, 'b-dmap-go');
  for (const w of W) check(await waitFor(w, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 10000), 'a player starts the team battle');
  const duelInfo = JSON.parse(await ex(C, 'JSON.stringify(__tanksDebug.duelInfo())'));
  check(duelInfo.teams.length === 4 && duelInfo.teams.includes('player') && duelInfo.teams.includes('enemy'), 'the 4 players are split into two teams: ' + duelInfo.teams.join(','));
  check((await ex(C, '__tanksDebug.sim().tanks.filter(function(t){return t.type==="yellow"}).length')) === 2, 'the tanks placed in the editor are in the game');
  check((await ex(C, '(function(){var s=__tanksDebug.sim(); return s.walls[(6+1)*24+(10+1)]===3 && s.walls[(7+1)*24+(10+1)]===1 && s.walls[(5+1)*24+(5+1)]===2;})()')), 'the editor stone, oak and pit are in the arena');
  await shot(A, 'p15-team-battle'); await shot(D, 'p16-team-battle-d');
  // admin kill all ends the round for the team that is left
  await ex(A, '__tanksDebug.togglePause(); __tanksDebug.openAdmin("pause"); __tanksDebug.tryPin("swiftnessez")');
  await click(A, 'a-killall');
  for (const w of W) check(await screenIs(w, 'dscore', 30000), 'the match ends for everyone');
  await shot(A, 'p17-score'); await shot(B, 'p18-score-b');
  check((await ex(A, 'document.getElementById("b-ds-rematch").style.display')) !== 'none' && (await ex(B, 'document.getElementById("b-ds-rematch").style.display')) === 'none', 'only the owner gets Rematch');
  await click(B, 'b-ds-party');
  for (const w of W) check(await screenIs(w, 'party', 4000), 'everybody returns to the party after the match');

  // ---------- statistics ----------
  await ex(A, '__tanksDebug.goMenu()');
  check(await screenIs(A, 'menu', 2000), 'leaving the party goes to the menu');
  const st = JSON.parse(await ex(A, 'JSON.stringify(__tanksDebug.save().stats)'));
  check(st.multi.duelMatches === 1 && st.multi.coopMissions >= 1, 'statistics counted the team match and the co-op mission');
  check(st.multi.shots > 0, 'shots were counted (' + st.multi.shots + ')');
  check(st.multi.bestParty === 4, 'the biggest party was counted');
  await ex(A, 'document.getElementById("b-stats").click(); document.querySelectorAll("#stTabs button")[1].click()');
  check((await ex(A, 'document.querySelectorAll("#statGrid .stat").length')) > 10, 'the multiplayer page shows lots of numbers');
  await shot(A, 'p19-stats-multi');

  // ---------- leaving: the next player becomes the owner, and the owner can remove someone ----------
  check(await waitFor(C, '__tanksDebug.coopInfo().members === 3', 4000), 'the others see the party shrink when the owner leaves');
  check(await waitFor(B, '__tanksDebug.coopInfo().owner === __tanksDebug.coopInfo().seat', 3000), 'the next player becomes the owner');
  check(await waitFor(C, '__tanksDebug.coopInfo().owner === 1', 3000), 'everybody agrees who the new owner is');
  const dn = (await info(D)).names.filter((n) => /Player 3/.test(n))[0] || 'Player 3';
  await cardBtn(B, dn, 'Remove');
  check(await screenIs(D, 'menu', 5000), 'a removed player is sent back to the menu');
  check(await waitFor(C, '__tanksDebug.coopInfo().members === 2', 4000), 'the party shrinks after a removal');

  const errs = game.consoleErrors.length;
  if (errs) console.log(JSON.stringify(game.consoleErrors.slice(0, 5)));
  check(errs === 0, 'no console errors (' + errs + ')');
  console.log(failures.length ? 'PARTY CHECK FAILED' : 'PARTY CHECK OK');
  relay.close(() => {});
  setTimeout(() => app.exit(failures.length ? 1 : 0), 300);
  } catch (e) { console.log('FAIL tool error: ' + (e && e.stack || e)); app.exit(1); }
});
