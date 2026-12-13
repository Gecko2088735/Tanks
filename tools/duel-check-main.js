'use strict';
// Developer tool: opens two real game windows, connects them through a local relay server,
// plays a full 1v1 party (points mode, with bought tanks) and checks both windows stay identical.
// Run with: xvfb-run -a -s "-screen 0 1400x900x24" npx electron --no-sandbox tools/duel-check-main.js
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TANKS_NO_AUTOSTART = '1';
process.env.TANKS_WINDOWED = '1';
process.env.TANKS_NO_LOCK = '1';
process.env.TANKS_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-duel-'));
const { app } = require('electron');
const game = require('../main.js');
const { createRelay } = require('../server/relay');
const outDir = process.env.SHOT_DIR || path.join(__dirname, '..', 'shots');
fs.mkdirSync(outDir, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const failures = [];
const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures.push(msg); };

app.whenReady().then(async () => {
  const relay = createRelay();
  await new Promise((r) => relay.listen(0, r));
  const url = 'ws://127.0.0.1:' + relay.server.address().port;
  const mk = async () => {
    const w = game.createWindow();
    w.setContentSize(1280, 720);
    w.webContents.setBackgroundThrottling(false);
    await new Promise((r) => w.webContents.once('did-finish-load', r));
    return w;
  };
  const A = await mk(), B = await mk();
  A.setPosition(0, 0); B.setPosition(60, 40);
  await wait(900);
  const ex = (w, code) => w.webContents.executeJavaScript(code, true);
  const shot = async (w, name) => { await wait(250); const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG()); console.log('saved', name + '.png'); };
  const waitFor = async (w, code, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ex(w, code)) return true; await wait(100); } return false; };
  const scr = (w) => ex(w, '__tanksDebug.screen()');
  const click = (w, id) => ex(w, 'document.getElementById(' + JSON.stringify(id) + ').click()');

  // Connect: Online, 1v1, host and join.
  await click(A, 'b-coop'); await click(A, 'b-on-duel');
  await ex(A, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("b-coop-host").click()');
  check(await waitFor(A, 'document.getElementById("coopCode").textContent.length === 5 && document.getElementById("coopCode").textContent !== "-----"', 4000), 'host gets a code');
  check((await ex(A, 'document.getElementById("coopTitle").textContent')) === '1V1', 'the lobby says 1V1');
  const code = await ex(A, 'document.getElementById("coopCode").textContent');
  await click(B, 'b-coop'); await click(B, 'b-on-duel');
  await ex(B, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("coopJoinCode").value = ' + JSON.stringify(code) + '; document.getElementById("b-coop-join").click()');
  check(await waitFor(A, '__tanksDebug.screen() === "dmode"', 4000), 'the host picks a game mode');
  check(await waitFor(B, '__tanksDebug.screen() === "dwait"', 4000), 'the guest waits for the host');
  await shot(A, 'du1-modes'); await shot(B, 'du2-wait');

  // Points: Every Round with a small round count.
  await ex(A, 'document.querySelector("#s-dmode [data-mode=pointsN]").click()');
  check((await scr(A)) === 'dmap', 'the map screen opens');
  check((await ex(A, 'document.getElementById("dm-rounds-row").style.display')) === '', 'rounds slider is shown');
  check((await ex(A, 'document.getElementById("dm-draft-row").style.display')) === 'none', 'custom only options are hidden');
  await ex(A, 'var r=document.getElementById("dm-rounds"); r.value=2; r.dispatchEvent(new Event("input",{bubbles:true}))');
  await ex(A, 'document.querySelectorAll(".mapcard")[2].click()');
  await shot(A, 'du3-map');
  await click(A, 'b-dmap-go');
  check(await waitFor(A, '__tanksDebug.screen() === "ddraft"', 3000), 'the host drafts tanks');
  check(await waitFor(B, '__tanksDebug.screen() === "ddraft"', 3000), 'the guest drafts tanks');
  check((await ex(B, 'document.getElementById("dd-points").textContent')) === 'Points left: 10', 'ten points to spend');
  await ex(A, 'document.querySelectorAll("#dd-shop .pick")[1].click(); document.querySelectorAll("#dd-shop .pick")[0].click(); document.querySelectorAll("#dd-shop .pick")[2].click()');
  check((await ex(A, 'document.getElementById("dd-points").textContent')) === 'Points left: 4', 'buying grey, brown and teal costs 6');
  await ex(A, 'document.querySelectorAll("#dd-shop .pick")[8].click()');
  check((await ex(A, 'document.getElementById("dd-points").textContent')) === 'Points left: 4', 'a black tank (8) is too expensive');
  await shot(A, 'du4-draft');
  await click(A, 'b-dd-ready');
  await wait(400);
  check((await scr(A)) === 'ddraft', 'the host waits until the guest is ready');
  await ex(B, 'document.querySelectorAll("#dd-shop .pick")[4].click()');
  await click(B, 'b-dd-ready');
  check(await waitFor(A, '__tanksDebug.screen() === "intro"', 4000), 'round 1 intro (host)');
  check(await waitFor(B, '__tanksDebug.screen() === "intro"', 4000), 'round 1 intro (guest)');
  await shot(B, 'du5-intro');
  check(await waitFor(A, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 8000), 'the host starts playing');
  check(await waitFor(B, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 8000), 'the guest starts playing');
  const tanks = JSON.parse(await ex(A, 'JSON.stringify(__tanksDebug.sim().tanks.map(function(t){return [t.team,t.type,t.human]}))'));
  check(tanks.length === 6, 'six tanks: two players plus 3 and 1 bought (' + tanks.length + ')');
  const info0 = JSON.parse(await ex(A, 'JSON.stringify(__tanksDebug.sim().tanks.slice(0,2).map(function(t){return [Math.round(t.x*10),Math.round(t.y*10)]}))'));

  // Fight with real keys until the round ends.
  const key = (w, type, c) => ex(w, 'window.dispatchEvent(new KeyboardEvent(' + JSON.stringify(type) + ', { code: ' + JSON.stringify(c) + ' }))');
  const mouse = (w, x, y) => ex(w, 'window.dispatchEvent(new MouseEvent("mousemove", { clientX: ' + x + ', clientY: ' + y + ' }))');
  await key(A, 'keydown', 'KeyD'); await key(B, 'keydown', 'KeyA');
  await mouse(A, 900, 300); await mouse(B, 300, 400);
  await wait(1200);
  await shot(A, 'du6-fight-host');
  await shot(B, 'du7-fight-guest');
  for (let i = 0; i < 20; i++) {
    await ex(A, 'window.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 900, clientY: 300 })); window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }))');
    await ex(B, 'window.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 300, clientY: 400 })); window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }))');
    await wait(150);
  }
  await key(A, 'keyup', 'KeyD'); await key(B, 'keyup', 'KeyA');
  const hs = async (w) => JSON.parse(await ex(w, 'JSON.stringify(__tanksDebug.coopInfo() ? __tanksDebug.coopInfo().hashes : {})'));
  const ha = await hs(A), hb = await hs(B);
  const common = Object.keys(ha).filter((k) => hb[k] !== undefined);
  check(common.length >= 3 && common.every((k) => ha[k] === hb[k]), 'both windows checked ' + common.length + ' times and always matched');
  const pauseTick = await ex(A, '__tanksDebug.sim().tick');
  await ex(B, '__tanksDebug.togglePause()');
  check((await ex(B, 'document.getElementById("b-dp-game").style.display')) === '', 'pause shows Leave Game');
  check((await ex(B, 'document.getElementById("b-resume").style.display')) === 'none' && (await ex(B, 'document.getElementById("b-pause-quit").style.display')) === 'none', 'pause only has Leave Game and Leave Party');
  await shot(B, 'du8-pause');
  await wait(500);
  check((await ex(A, '__tanksDebug.sim().tick')) > pauseTick + 10, 'the other player keeps playing while one pauses');
  await ex(B, '__tanksDebug.togglePause()');
  // Take out every tank on the guest's side on the host (the host is the master copy).
  await ex(A, '(function(){var s=__tanksDebug.sim(); s.tanks.forEach(function(t){ if(t.team==="enemy") t.alive=false; });})()');
  const ended = await waitFor(A, '__tanksDebug.screen() === "dscore" || __tanksDebug.screen() === "ddraft"', 45000);
  check(ended, 'a round finished by itself');
  await shot(A, 'du9-score');
  const m1 = JSON.parse(await ex(A, 'JSON.stringify(__tanksDebug.duelInfo().match)')), m2 = JSON.parse(await ex(B, 'JSON.stringify(__tanksDebug.duelInfo().match)'));
  check(m1.played === 1 && m2.played === 1 && JSON.stringify(m1.wins) === JSON.stringify(m2.wins), 'both windows agree on the score ' + JSON.stringify(m1.wins));
  // Round two: the starts are swapped.
  check(await waitFor(A, '__tanksDebug.screen() === "ddraft"', 6000), 'round 2 drafts again (every round mode)');
  await click(A, 'b-dd-ready'); await click(B, 'b-dd-ready');
  check(await waitFor(A, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 12000), 'round 2 starts');
  const info1 = JSON.parse(await ex(A, 'JSON.stringify(__tanksDebug.sim().tanks.slice(0,2).map(function(t){return [Math.round(t.x*10),Math.round(t.y*10)]}))'));
  check(Math.abs(info1[0][0] - info0[1][0]) < 30 && Math.abs(info1[0][1] - info0[1][1]) < 30 && Math.abs(info1[1][0] - info0[0][0]) < 30, 'in round 2 each player starts where the other one started in round 1');
  await shot(A, 'du10-round2');

  // Leave Game sends both back to the mode screen, party stays.
  await ex(A, '__tanksDebug.togglePause()');
  await click(A, 'b-dp-game');
  check(await waitFor(A, '__tanksDebug.screen() === "dmode"', 3000), 'Leave Game returns the host to the mode screen');
  check(await waitFor(B, '__tanksDebug.screen() === "dwait"', 3000), 'and the guest waits for a new game');
  // Leave Party sends the other one to the main menu.
  await ex(A, 'document.querySelector("#s-dmode [data-mode=classic]").click()');
  await click(A, 'b-dmap-go');
  check(await waitFor(A, '__tanksDebug.screen() === "intro"', 4000), 'classic mode starts with no drafting');
  check(await waitFor(B, '__tanksDebug.screen() === "intro"', 4000), 'classic intro on the guest');
  check(await waitFor(A, '__tanksDebug.screen() === "play"', 8000) && await waitFor(B, '__tanksDebug.screen() === "play"', 8000), 'classic round begins');
  check((await ex(A, '__tanksDebug.sim().tanks.length')) === 2, 'classic has only the two players');
  await ex(B, '__tanksDebug.togglePause()'); await click(B, 'b-dp-party');
  check(await waitFor(B, '__tanksDebug.screen() === "menu"', 3000), 'Leave Party returns to the main menu');
  check(await waitFor(A, '__tanksDebug.screen() === "menu"', 4000), 'the other player is sent to the main menu too');

  check(game.consoleErrors.length === 0, 'no console errors (' + game.consoleErrors.length + ') ' + game.consoleErrors.slice(0, 3).join(' | '));
  console.log(failures.length ? 'DUEL CHECK FAILED' : 'DUEL CHECK OK');
  relay.close(() => {});
  setTimeout(() => app.exit(failures.length ? 1 : 0), 300);
});
