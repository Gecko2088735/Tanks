'use strict';
// Developer tool: opens two real game windows, connects them through a local relay server,
// plays a bit with real key presses, and checks that both windows run the identical game.
// Run with: xvfb-run -a -s "-screen 0 1400x900x24" npx electron --no-sandbox tools/coop-check-main.js
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TANKS_NO_AUTOSTART = '1';
process.env.TANKS_WINDOWED = '1';
process.env.TANKS_NO_LOCK = '1';
process.env.TANKS_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-coop-'));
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
  const shot = async (w, name) => { await wait(200); const img = await w.webContents.capturePage(); fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG()); console.log('saved', name + '.png'); };
  const waitFor = async (w, code, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ex(w, code)) return true; await wait(100); } return false; };

  check((await ex(A, 'document.getElementById("b-coop").textContent')) === 'Online', 'the menu button says Online');
  await ex(A, 'document.getElementById("b-coop").click()');
  check((await ex(A, '__tanksDebug.screen()')) === 'online', 'Online opens the Co-op and 1v1 choice');
  await ex(A, 'document.getElementById("b-on-coop").click()');
  check((await ex(A, '__tanksDebug.screen()')) === 'coop', 'Co-op opens the lobby');
  // wrong address first
  await ex(A, 'document.getElementById("coopServer").value = ""; document.getElementById("b-coop-host").click()');
  check(/server address/i.test(await ex(A, 'document.getElementById("coopMsg").textContent')), 'an empty server address is explained');
  await ex(A, 'document.getElementById("coopServer").value = ' + JSON.stringify(url) + '; document.getElementById("b-coop-host").click()');
  check(await waitFor(A, 'document.getElementById("coopCode").textContent.length === 5 && document.getElementById("coopCode").textContent !== "-----"', 4000), 'the host gets a 5 letter code');
  const code = await ex(A, 'document.getElementById("coopCode").textContent');
  await shot(A, 'co1-host-waiting');

  await ex(B, 'document.getElementById("b-coop").click(); document.getElementById("b-on-coop").click()');
  await ex(B, 'document.getElementById("coopServer").value = ' + JSON.stringify(url));
  await ex(B, 'document.getElementById("coopJoinCode").value = "ZZZZZ"; document.getElementById("b-coop-join").click()');
  check(await waitFor(B, '/No game/.test(document.getElementById("coopMsg").textContent)', 3000), 'a wrong code says no game');
  await ex(B, 'document.getElementById("coopJoinCode").value = ' + JSON.stringify(code.toLowerCase()) + '; document.getElementById("b-coop-join").click()');
  check(await waitFor(A, '__tanksDebug.screen() === "intro"', 4000), 'the host sees the mission intro');
  check(await waitFor(B, '__tanksDebug.screen() === "intro"', 4000), 'the guest sees the mission intro');
  await shot(B, 'co2-guest-intro');

  // Both start playing together after the intro.
  check(await waitFor(A, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 8000), 'the host starts playing');
  check(await waitFor(B, '__tanksDebug.screen() === "play" && __tanksDebug.coopInfo().go', 8000), 'the guest starts playing');
  check((await ex(A, '__tanksDebug.coopInfo().slot')) === 0 && (await ex(B, '__tanksDebug.coopInfo().slot')) === 1, 'host is slot 0 and guest is slot 1');
  check((await ex(B, '__tanksDebug.sim().tanks.filter(function(t){return t.team==="player"}).length')) === 2, 'two player tanks are in the game');

  // Real key presses: host drives right, guest drives down, both fire and lay mines.
  const key = (w, type, code) => ex(w, 'window.dispatchEvent(new KeyboardEvent(' + JSON.stringify(type) + ', { code: ' + JSON.stringify(code) + ' }))');
  const mouse = (w, x, y) => ex(w, 'window.dispatchEvent(new MouseEvent("mousemove", { clientX: ' + x + ', clientY: ' + y + ' }))');
  const t0 = await ex(A, '__tanksDebug.sim().tick');
  await key(A, 'keydown', 'KeyD'); await key(B, 'keydown', 'KeyS');
  await mouse(A, 900, 300); await mouse(B, 900, 500);
  for (let i = 0; i < 12; i++) {
    await ex(A, 'window.dispatchEvent(new MouseEvent("mousedown", { button: 0, clientX: 900, clientY: 300 })); window.dispatchEvent(new MouseEvent("mouseup", { button: 0 }))');
    await key(B, 'keydown', 'KeyB'); await key(B, 'keyup', 'KeyB');
    await wait(200);
  }
  await key(A, 'keyup', 'KeyD'); await key(B, 'keyup', 'KeyS');
  await wait(600);
  const t1 = await ex(A, '__tanksDebug.sim().tick');
  check(t1 > t0 + 120, 'the game ran in real time on the host (' + (t1 - t0) + ' ticks)');
  const pos = async (w) => ex(w, 'JSON.stringify(__tanksDebug.sim().tanks.filter(function(t){return t.team==="player"}).map(function(t){return [Math.round(t.x*100)/100, Math.round(t.y*100)/100, t.alive]}))');
  const pa = JSON.parse(await pos(A)), pb = JSON.parse(await pos(B));
  check(pa[0][0] > 3.5 || !pa[0][2], 'the host tank moved right from its start');
  check(pa[1][1] > 7.5 || !pa[1][2], 'the guest tank moved down from its start');

  // Compare state hashes at every tick both windows have recorded.
  const hs = async (w) => JSON.parse(await ex(w, 'JSON.stringify(__tanksDebug.coopInfo().hashes)'));
  const ha = await hs(A), hb = await hs(B);
  const common = Object.keys(ha).filter((k) => hb[k] !== undefined);
  check(common.length >= 3, 'both windows checked their state ' + common.length + ' times');
  check(common.every((k) => ha[k] === hb[k]), 'every checked state was identical on both windows');
  const sa = await ex(A, 'JSON.stringify(__tanksDebug.coopInfo().stats)'), sb = await ex(B, 'JSON.stringify(__tanksDebug.coopInfo().stats)');
  console.log('host stats', sa, 'guest stats', sb);
  check(JSON.parse(sa).desyncs === 0 && JSON.parse(sb).desyncs === 0, 'no desync was ever detected');
  await shot(A, 'co3-host-playing'); await shot(B, 'co4-guest-playing');

  // Damage the guest on purpose and check it repairs itself.
  await ex(B, '(function(){var s=__tanksDebug.sim(); s.tanks[0].x += 0.9; s.rng = (s.rng + 77) >>> 0;})()');
  const repaired = await waitFor(B, '__tanksDebug.coopInfo().stats.resyncs >= 1', 6000);
  check(repaired, 'a damaged guest is repaired from the host copy');
  await wait(2500);
  const d1 = JSON.parse(await ex(B, 'JSON.stringify(__tanksDebug.coopInfo().stats)')).desyncs;
  await wait(2500);
  const d2 = JSON.parse(await ex(B, 'JSON.stringify(__tanksDebug.coopInfo().stats)')).desyncs;
  check(d1 === d2, 'the guest stays in sync after the repair');

  // Pause menu does not stop the game for the other player.
  const tp = await ex(A, '__tanksDebug.sim().tick');
  await ex(B, '__tanksDebug.togglePause()');
  await wait(700);
  check((await ex(A, '__tanksDebug.sim().tick')) > tp + 20, 'the host keeps playing while the guest has the pause menu open');
  check((await ex(B, 'document.getElementById("b-restart").style.display')) === 'none', 'Start Over is hidden in co-op');
  await ex(B, '__tanksDebug.togglePause()');

  // Leaving: the other side is told and goes back to the menu.
  await ex(B, 'document.getElementById("b-pause-quit") && __tanksDebug.togglePause(); document.getElementById("b-pause-quit").click()');
  check(await waitFor(A, '__tanksDebug.screen() === "menu"', 4000), 'when one player leaves the other goes back to the menu');
  check((await ex(A, '__tanksDebug.coopInfo()')) === null, 'the connection is cleaned up');

  const errs = game.consoleErrors.length;
  check(errs === 0, 'no console errors (' + errs + ')');
  console.log(failures.length ? 'COOP CHECK FAILED' : 'COOP CHECK OK');
  relay.close(() => {});
  setTimeout(() => app.exit(failures.length ? 1 : 0), 300);
});
