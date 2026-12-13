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

  const K = (n, o) => '__tanksDebug.advance(' + n + ', ' + JSON.stringify(Object.assign({ moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false }, o || {})) + ')';
  const killAllEnemies = '(function(){var s=__tanksDebug.sim();s.tanks.filter(function(t){return t.team==="enemy"}).forEach(function(t){TK.sim.killTank(s,t,s.tanks[0].id)});})()';

  await ex('__tanksDebug.openLevels()'); await wait(300);
  check((await ex('document.querySelectorAll("#levelGrid .cell").length')) === 120, 'level select shows 120 missions');
  check((await ex('!!document.getElementById("b-levels")')) === false, 'the main menu has no Level Select button');
  check((await ex('document.querySelector("#s-pause #b-restart").textContent')) === 'Start Over', 'pause shows Start Over');
  check((await ex('document.querySelectorAll("#levelGrid .cell.locked").length')) === 0, 'level select (admin only) has no locks');
  check((await ex('document.querySelectorAll("#levelGrid .cell.reward").length')) === 8, '8 hard missions are starred');
  await ex('document.querySelectorAll("#levelGrid .cell")[8].dispatchEvent(new MouseEvent("mouseenter"))');
  await shot('02-level-select');

  await ex('__tanksDebug.openOptions()'); await shot('03-options');

  await ex('__tanksDebug.startPractice(1)'); await wait(300);
  await shot('04-intro-mission-1');
  await ex('__tanksDebug.skipIntro()');
  await ex(K(75, { moveX: 1 }));
  await ex(K(1, { moveX: 1, fire: true }));
  await ex(K(10, { moveX: 1, mine: true }));
  await ex(K(24, { aimAngle: 0.1 }));
  await shot('05-mission-1');

  // The pit mission and its intro card.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(11)'); await wait(300);
  await shot('06-intro-rocket-duel');
  await ex('__tanksDebug.skipIntro()');
  const rocket = await ex('(function(){for(var i=0;i<600;i++){__tanksDebug.advance(1,{moveX:0,moveY:0.4,aimAngle:0,fire:false,mine:false});if(__tanksDebug.sim().bullets.some(function(b){return b.kind==="rocket"}))return true;}return false;})()');
  check(rocket, 'teal tanks fire rockets in the real app');
  await ex(K(3, { moveY: 0.4 }));
  await shot('07-rocket-duel');

  for (const [n, name] of [[25, 'maze-25'], [43, 'random-43'], [18, 'grey-swarm'], [32, 'chaos'], [107, 'total-chaos'], [111, 'fortress-111'], [40, 'ghost-40']]) {
    await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(' + n + ')'); await wait(200);
    await ex('__tanksDebug.skipIntro()');
    await ex(K(150, { moveY: -0.2 }));
    await shot('08-' + name);
  }

  // Mines: 12 second fuse, shortened to 3 seconds when an enemy comes close.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(2)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  await ex(K(75));
  await ex('__tanksDebug.cheats().god = true');
  await ex(K(1, { mine: true }));
  await ex(K(22, { moveY: 1 }));
  await ex(K(1, { mine: true }));
  await ex(K(40, { moveX: 0.2, moveY: 1 }));
  await shot('09-two-mines');
  const mineFuse = await ex('__tanksDebug.sim().mines.map(function(m){return m.fuse})');
  check(mineFuse.length === 2 && mineFuse.every((f) => f > 560 && f <= 720), 'fresh mines start on the 12 second timer ' + JSON.stringify(mineFuse));
  const boomed = await ex('(function(){for(var i=0;i<900;i++){__tanksDebug.advance(1,{moveX:0,moveY:0,aimAngle:0,fire:false,mine:false});if(__tanksDebug.sim().events.some(function(e){return e.type==="explosion"}))return true;}return false;})()');
  check(boomed, 'a mine blasts after its fuse in the real app');
  await ex('__tanksDebug.advance(6)');
  await shot('10-explosion');
  await ex('__tanksDebug.cheats().god = false');

  // Extra life: clear the hard mission 9 from 2 lives and watch the counter go to 3.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(13)'); await wait(300);
  await shot('11-intro-reward-mission');
  await ex('__tanksDebug.skipIntro(); __tanksDebug.run().lives = 2;');
  await ex('__tanksDebug.advance(80)');
  await ex(killAllEnemies);
  await ex('__tanksDebug.advance(120)');
  check((await ex('__tanksDebug.screen()')) === 'clear', 'clearing every enemy shows the mission clear screen');
  check((await ex('__tanksDebug.run().lives')) === 3, 'the extra life really arrives: 2 lives became 3');
  await wait(700);
  await shot('12-extra-life');

  // Pause, PIN prompt (masked), admin panel from the pause screen.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startPractice(18)'); await wait(200);
  await ex('__tanksDebug.skipIntro()');
  await ex('__tanksDebug.advance(30)');
  await ex('__tanksDebug.togglePause()'); await shot('13-pause');
  await ex('__tanksDebug.openAdmin("pause")'); await wait(150);
  await ex('document.getElementById("pinInput").value = "swiftnessez"');
  check((await ex('document.getElementById("pinInput").type')) === 'password', 'the code field is masked');
  await shot('14-pin-masked');
  await ex('__tanksDebug.tryPin("nope")'); await wait(100);
  check((await ex('__tanksDebug.screen()')) === 'pin', 'a wrong code keeps the admin panel shut');
  check(!(await ex('__tanksDebug.adminOK()')), 'admin stays locked after a wrong code');
  await ex('__tanksDebug.tryPin("swiftnessez")'); await wait(200);
  check((await ex('__tanksDebug.screen()')) === 'admin', 'the right code opens the admin panel');
  check((await ex('document.getElementById("a-levels").offsetParent !== null')) === false, 'admin opened from a run hides Open level select');
  await shot('15-admin-pause');
  await ex('document.getElementById("a-god").click(); document.getElementById("a-life-plus").click();'); await wait(100);
  check((await ex('__tanksDebug.cheats().god')) === true, 'god mode switches on');
  await ex('document.getElementById("a-spawn").click()');
  check((await ex('__tanksDebug.sim().tanks.some(function(t){return t.spawnIdx>=900})')), 'admin can spawn an enemy');
  await ex('document.getElementById("a-god").click()');
  await ex('document.getElementById("b-admin-back").click()'); await wait(100);
  check((await ex('__tanksDebug.screen()')) === 'pause', 'back returns to the pause screen');
  await ex('__tanksDebug.togglePause()');
  await ex('__tanksDebug.advance(20)'); await shot('16-hud-admin');

  // Blocks: oak breaks from a mine, stone never does.
  await ex('__tanksDebug.startPractice(4)'); await wait(300); await ex('__tanksDebug.skipIntro()'); await wait(200);
  await shot('19-mission4-ponds');
  await ex('__tanksDebug.startPractice(7)'); await wait(300); await ex('__tanksDebug.skipIntro()'); await wait(200);
  await ex('__tanksDebug.cheats().god = true');
  await shot('20-oak-and-stone');
  const pick = await ex('(function(){var s=__tanksDebug.sim(),o=null,st=null;for(var i=0;i<s.walls.length;i++){var x=i%s.w,y=(i-x)/s.w;if(x<2||y<2||x>s.w-3||y>s.h-3)continue;if(s.walls[i]===1&&!o)o={x:x,y:y};if(s.walls[i]===3&&!st)st={x:x,y:y};}return {o:o,st:st};})()');
  check(!!(pick.o && pick.st), 'mission 7 has both oak and stone blocks');
  const before = await ex('(function(){var s=__tanksDebug.sim();return s.walls.filter(function(v){return v===1}).length+","+s.walls.filter(function(v){return v===3}).length;})()');
  await ex('(function(){var s=__tanksDebug.sim();s.freeze=0;s.tanks[0].x=1.5;s.tanks[0].y=1.5;s.mines.push({id:9990,owner:s.tanks[0].id,ownerTeam:"player",x:' + (pick.o.x + 0.5) + ',y:' + (pick.o.y + 0.5) + ',fuse:1,hot:false,beep:40,flash:0,dead:false});})()');
  await ex(K(4)); await wait(200);
  const after = await ex('(function(){var s=__tanksDebug.sim();return s.walls.filter(function(v){return v===1}).length+","+s.walls.filter(function(v){return v===3}).length;})()');
  check(Number(before.split(',')[0]) > Number(after.split(',')[0]), 'a mine blast broke oak blocks in the real app: ' + before + ' to ' + after);
  check(before.split(',')[1] === after.split(',')[1], 'stone count did not change');
  await shot('21-after-blast');
  await ex('__tanksDebug.cheats().god = false');

  // Real time lives check: each death must remove exactly one life (3, 2, 1, then game over).
  const killPlayer = () => ex('(function(){var s=__tanksDebug.sim();s.freeze=0;TK.sim.killTank(s,s.tanks[0],s.tanks[1].id);})()');
  const waitFor = async (code, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ex(code)) return true; await wait(100); } return false; };
  await ex('__tanksDebug.goMenu(); __tanksDebug.startCampaign()'); await wait(300);
  await ex('__tanksDebug.skipIntro()');
  check((await ex('__tanksDebug.run().lives')) === 3, 'a new campaign starts with 3 lives');
  for (const want of [2, 1]) {
    await killPlayer();
    check(await waitFor("__tanksDebug.screen() === 'intro'", 8000), 'after a death the next try starts');
    await wait(300);
    check((await ex('__tanksDebug.run().lives')) === want, 'one death leaves exactly ' + want + ' lives (real time)');
    check((await ex('__tanksDebug.run().tanksDestroyed')) === 0, 'a death does not add kills');
    check(!(await ex('document.getElementById("toast").classList.contains("show")')), 'no popup about lives left after a death');
    if (want === 2) await shot('18-two-lives-left');
    await ex('__tanksDebug.skipIntro()'); await wait(200);
  }
  await killPlayer();
  check(await waitFor("__tanksDebug.screen() === 'over'", 8000), 'the third death ends the game');
  check((await ex('__tanksDebug.run().lives')) === 0, 'game over leaves 0 lives');

  // Instant clear: killing the last enemy ends the mission right away.
  await ex('__tanksDebug.goMenu(); __tanksDebug.startCampaign()'); await wait(300);
  await ex('__tanksDebug.skipIntro()'); await wait(100);
  await ex('(function(){var s=__tanksDebug.sim();s.freeze=0;TK.sim.adminKillAll(s);})()');
  check(await waitFor("__tanksDebug.screen() === 'clear'", 1200), 'the clear screen shows right after the last tank dies');

  // Options: frame rate choice defaults to 60.
  await ex('__tanksDebug.goMenu(); __tanksDebug.openOptions()'); await wait(300);
  check((await ex('document.querySelector("#o-cap .on").textContent')) === '60', 'frame rate defaults to 60');
  await ex('document.querySelector("#o-cap [data-v=\\"30\\"]").click()'); await wait(200);
  check((await ex('document.querySelector("#o-cap .on").textContent')) === '30', 'frame rate can be set to 30');
  await shot('19-options');
  await ex('document.querySelector("#o-cap [data-v=\\"60\\"]").click()'); await wait(100);

  // Quitting resets the campaign: a new one always starts at mission 1.
  await ex('__tanksDebug.goMenu()'); await wait(200);
  await ex('__tanksDebug.startCampaign()'); await wait(200);
  check((await ex('__tanksDebug.run().missionNo')) === 1, 'the campaign starts at mission 1');
  await ex('__tanksDebug.run().missionNo = 6; __tanksDebug.goMenu(); __tanksDebug.startCampaign()'); await wait(200);
  check((await ex('__tanksDebug.run().missionNo')) === 1, 'after quitting to the menu the campaign starts over at mission 1');
  check((await ex('__tanksDebug.run().lives')) === 3, 'a new campaign starts with 3 lives');
  check((await ex('document.getElementById("b-new") === null')), 'there is no Continue or New Campaign button on the menu');
  await ex('__tanksDebug.goMenu()'); await wait(300);
  await ex('__tanksDebug.openAdmin("menu")'); await wait(200);
  await shot('17-admin-menu');
  check((await ex('document.getElementById("a-levels").offsetParent !== null')) === true, 'admin from the menu has Open level select');
  await ex('document.getElementById("a-levels").click()'); await wait(200);
  check((await ex('__tanksDebug.screen()')) === 'levels', 'Open level select shows the level grid');
  await ex('document.getElementById("b-levels-back").click()'); await wait(200);
  check((await ex('document.getElementById("s-admin").classList.contains("show")')) === true, 'Back from level select returns to the admin panel');
  await ex('document.getElementById("b-admin-back").click()'); await wait(200);
  check((await ex('__tanksDebug.screen()')) === 'menu', 'back returns to the menu');
  await shot('01b-menu');

  // Game over screen with the medal count: pretend a long run.
  await ex('__tanksDebug.startPractice(3)'); await wait(200);
  await ex('__tanksDebug.skipIntro(); __tanksDebug.run().lives = 1; __tanksDebug.run().tanksDestroyed = 95; __tanksDebug.run().medal = 2;');
  await ex('(function(){var s=__tanksDebug.sim();TK.sim.killTank(s,s.tanks[0],s.tanks[1].id);})()');
  await ex('__tanksDebug.advance(220)');
  check((await ex('__tanksDebug.screen()')) === 'over', 'losing the last life shows game over');
  await shot('18-game-over-medals');

  await ex('__tanksDebug.goMenu()'); await wait(300);
  check((await ex('__tanksDebug.screen()')) === 'menu', 'quit to menu works');

  const errs = game.consoleErrors;
  check(errs.length === 0, 'no console errors (' + errs.length + ')');
  errs.forEach((e) => console.log('  console error:', e));
  console.log(failures.length ? 'AUTOSHOT FAILED' : 'AUTOSHOT OK');
  app.exit(failures.length ? 1 : 0);
}).catch((e) => { console.error('autoshot crashed', e); app.exit(2); });
