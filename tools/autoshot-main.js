'use strict';
// Developer tool: launches the real app, drives it, and saves screenshots.
// Run with: npm run shots   (needs a display, e.g. xvfb-run)
const fs = require('fs');
const os = require('os');
const path = require('path');
process.env.TANKS_NO_AUTOSTART = '1';
process.env.TANKS_WINDOWED = '1';
process.env.TANKS_NO_LOCK = '1';
process.env.TANKS_USERDATA = fs.mkdtempSync(path.join(os.tmpdir(), 'tanks-shots-'));
const { app } = require('electron');
const game = require('../main.js');
const outDir = process.env.SHOT_DIR || path.join(__dirname, '..', 'shots');
fs.mkdirSync(outDir, { recursive: true });

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let win;
const ex = (code) => win.webContents.executeJavaScript(code, true);
async function shot(name) {
  await wait(250);
  const img = await win.webContents.capturePage();
  fs.writeFileSync(path.join(outDir, name + '.png'), img.toPNG());
  console.log('saved', name + '.png', img.getSize().width + 'x' + img.getSize().height);
}

app.whenReady().then(async () => {
  win = game.createWindow();
  win.setContentSize(1280, 720);
  await new Promise((r) => win.webContents.once('did-finish-load', r));
  await wait(900);
  const failures = [];
  const check = (cond, msg) => { console.log((cond ? 'PASS ' : 'FAIL ') + msg); if (!cond) failures.push(msg); };

  check(await ex('typeof window.__tanksDebug === "object"'), 'game booted and debug hook exists');
  check((await ex('__tanksDebug.screen()')) === 'menu', 'opens on the main menu');
  await shot('01-menu');

  await ex('__tanksDebug.openLevels()'); await wait(300);
  check((await ex('document.querySelectorAll("#levelGrid .cell").length')) === 100, 'level select shows 100 missions');
  check((await ex('document.querySelectorAll("#levelGrid .cell.locked").length')) === 80, '80 missions are locked at the start');
  await ex('document.querySelectorAll("#levelGrid .cell")[11].dispatchEvent(new MouseEvent("mouseenter"))');
  await shot('02-level-select');

  await ex('__tanksDebug.openOptions()'); await shot('03-options');

  await ex('__tanksDebug.startPractice(1)'); await wait(300);
  await shot('04-intro-mission-1');
  await ex('__tanksDebug.skipIntro()');
  await ex('__tanksDebug.advance(75, {moveX:1,moveY:0,aimAngle:0,fire:false,mine:false})');
  await ex('__tanksDebug.advance(1, {moveX:1,moveY:0,aimAngle:0,fire:true,mine:false})');
  await ex('__tanksDebug.advance(10, {moveX:1,moveY:0,aimAngle:0,fire:false,mine:true})');
  await ex('__tanksDebug.advance(24, {moveX:0,moveY:0,aimAngle:0.1,fire:false,mine:false})');
  await shot('05-mission-1');

  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(18)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  await ex('__tanksDebug.advance(100, {moveX:0.3,moveY:-1,aimAngle:0.1,fire:false,mine:false})');
  await ex('__tanksDebug.advance(1, {moveX:0.3,moveY:-1,aimAngle:0.1,fire:true,mine:false})');
  await ex('__tanksDebug.advance(30, {moveX:0.3,moveY:-1,aimAngle:0.1,fire:false,mine:false})');
  await shot('06-mission-18');

  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(40)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  await ex('__tanksDebug.advance(120, {moveX:0,moveY:1,aimAngle:0,fire:false,mine:false})');
  await shot('07-mission-40');

  // Mine blast: lay a mine, walk away, wait for the fuse.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(2)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  await ex('__tanksDebug.advance(75, {moveX:0,moveY:0,aimAngle:0,fire:false,mine:false})');
  await ex('__tanksDebug.advance(1, {moveX:0,moveY:0,aimAngle:0,fire:false,mine:true})');
  await ex('__tanksDebug.advance(8, {moveX:0,moveY:1,aimAngle:0,fire:false,mine:false})');
  await ex('__tanksDebug.advance(1, {moveX:0,moveY:0,aimAngle:0,fire:false,mine:true})');
  await ex('__tanksDebug.advance(70, {moveX:0.2,moveY:1,aimAngle:0,fire:false,mine:false})');
  await shot('12-two-mines');
  const boomed = await ex('(function(){for(var i=0;i<420;i++){__tanksDebug.advance(1,{moveX:0,moveY:0,aimAngle:0,fire:false,mine:false});if(__tanksDebug.sim().events.some(function(e){return e.type==="explosion"}))return true;}return false;})()');
  check(boomed, 'a mine blasts after its fuse in the real app');
  await ex('__tanksDebug.advance(6)');
  await shot('13-explosion');

  // Rockets.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(7)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  const rocket = await ex('(function(){for(var i=0;i<500;i++){__tanksDebug.advance(1,{moveX:0,moveY:0.4,aimAngle:0,fire:false,mine:false});if(__tanksDebug.sim().bullets.some(function(b){return b.kind==="rocket"}))return true;}return false;})()');
  check(rocket, 'teal tanks fire rockets in the real app');
  await ex('__tanksDebug.advance(3,{moveX:0,moveY:0.4,aimAngle:0,fire:false,mine:false})');
  await shot('14-rocket');

  // HUD with a medal: pretend a long run.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(18)'); await wait(200);
  await ex('__tanksDebug.skipIntro(); __tanksDebug.run().tanksDestroyed = 45;');
  await ex('__tanksDebug.advance(30)'); await wait(700);
  await shot('15-hud-silver');
  await ex('__tanksDebug.togglePause()'); await shot('08-pause');
  await ex('__tanksDebug.togglePause()');

  await ex('__tanksDebug.bannerTest(3)'); await wait(700); await shot('09-medal-banner');

  // Finish a mission to see the clear screen.
  await ex('(function(){var s=__tanksDebug.sim();s.tanks.filter(function(t){return t.team==="enemy"}).forEach(function(t){TK.sim.killTank(s,t,s.tanks[0].id)});})()');
  await ex('__tanksDebug.advance(120)');
  check((await ex('__tanksDebug.screen()')) === 'clear', 'clearing every enemy shows the mission clear screen');
  await shot('10-mission-clear');

  // Game over screen: lose the last life.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(3)'); await wait(200);
  await ex('__tanksDebug.skipIntro(); __tanksDebug.run().lives = 1;');
  await ex('(function(){var s=__tanksDebug.sim();TK.sim.killTank(s,s.tanks[0],s.tanks[1].id);})()');
  await ex('__tanksDebug.advance(220)');
  check((await ex('__tanksDebug.screen()')) === 'over', 'losing the last life shows game over');
  await shot('11-game-over');

  await ex('__tanksDebug.goMenu()'); await wait(300);
  check((await ex('__tanksDebug.screen()')) === 'menu', 'quit to menu works');

  const errs = game.consoleErrors;
  check(errs.length === 0, 'no console errors (' + errs.length + ')');
  errs.forEach((e) => console.log('  console error:', e));
  console.log(failures.length ? 'AUTOSHOT FAILED' : 'AUTOSHOT OK');
  app.exit(failures.length ? 1 : 0);
}).catch((e) => { console.error('autoshot crashed', e); app.exit(2); });
