/* Game controller: screens, input, the fixed timestep loop, saving.
   The simulation itself lives in src/shared and knows nothing about this file. */
(function () {
  'use strict';
  var TK = window.TK, LS = TK.lockstep, NET = TK.net, CONFIG = TK.config, LEVELS = TK.levels, SIM = TK.sim, CAMP = TK.campaign, SAVE = TK.save, DUEL = TK.duel, MC = TK.mapcode, ACH = TK.achievements, PARTY = TK.party, STATS = TK.stats, ART = TK.art, AUD = TK.audio, GEOM = TK.geom;
  var W = TK.Renderer.W, H = TK.Renderer.H, T = CONFIG.tilePx, HUD = CONFIG.hudPx;
  var api = window.tanksAPI || { loadSave: function () { return null; }, writeSave: function () {}, setFullscreen: function () {}, quit: function () { window.close(); } };
  function $(id) { return document.getElementById(id); }

  var save = SAVE.sanitize(api.loadSave());
  var stage = $('stage'), canvas = $('game');
  var renderer = new TK.Renderer(canvas);

  var screen = 'menu';         // menu, coop, levels, options, intro, play, pause, clear, over, pin, admin
  var duel = null;             // set during a 1v1 party: setup, match score, drafts
  var coop = null;             // set while two players are connected: { conn, ls, slot, role, attempt, ... }
  var run = null, sim = null, menuSim = null;
  var paused = false, introTimer = null, failTimer = null;
  var applied = false, hudMission = 1, hudLabel = 'Mission 1';
  var adminFrom = 'menu', adminOK = false, debugOverlay = false, lifeFlash = 0, lastMouseTile = null;
  var cheats = { god: false, freezeAI: false, rapid: false, speed: 1 };
  var ADMIN_HASH = 0x12ee17a4;
  function pinHash(str) { var h = 2166136261; for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); } return (h ^ (h >>> 15)) >>> 0; }
  var duelTimer = null;
  var scale = 1, acc = 0, lastT = performance.now(), fps = 60, layerCheck = 0;

  /* ---------- helpers ---------- */
  function persist() { try { api.writeSave(save); } catch (e) { /* ignore */ } }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg, ms) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, ms || 1400); }
  function show(name) {
    ['menu', 'profile', 'stats', 'coop', 'party', 'pgame', 'ptank', 'dmap', 'editor', 'mymaps', 'ddraft', 'dscore', 'levels', 'options', 'intro', 'pause', 'clear', 'over', 'pin', 'admin'].forEach(function (s) { $('s-' + s).classList.toggle('show', s === name); });
    screen = name || 'play';
    document.body.classList.toggle('playing', screen === 'play');
    var first = name === 'pin' ? $('pinInput') : document.querySelector('#s-' + name + ' .btn:not(.ghost), #s-' + name + ' .cell:not(.locked)');
    if (first && name && name !== 'intro' && name !== 'admin') first.focus({ preventScroll: true });
  }
  function medalCanvas(tier, size) {
    var c = document.createElement('canvas'); c.width = size; c.height = size; c.style.width = size + 'px'; c.style.height = size + 'px';
    if (tier) ART.drawMedal(c.getContext('2d'), tier, size / 2, size * 0.28, size * 0.62);
    return c;
  }
  function tankIcon(type, size) {
    var c = document.createElement('canvas'); c.width = 54; c.height = 54; c.style.width = size + 'px'; c.style.height = size + 'px';
    var x = c.getContext('2d'); ART.drawTank(x, { type: type, slot: 0 }, 27, 27, 0.35, -0.5, 0, 1, 0.95); return c;
  }
  function medalName(tier) { return tier ? CONFIG.medals[tier - 1].name : 'None'; }

  /* ---------- scaling and input ---------- */
  function fit() {
    scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    stage.style.transform = 'translate(' + (-W * scale / 2) + 'px,' + (-H * scale / 2) + 'px) scale(' + scale + ')';
  }
  window.addEventListener('resize', fit); fit();

  var keys = {}, mouse = { x: W / 2, y: H / 2 }, fireHeld = false, fireLatch = false, mineLatch = false;
  function setMouse(e) { var r = stage.getBoundingClientRect(); mouse.x = (e.clientX - r.left) * W / r.width; mouse.y = (e.clientY - r.top) * H / r.height; if (screen === 'play') lastMouseTile = { x: mouse.x / T, y: (mouse.y - HUD) / T }; }
  window.addEventListener('mousemove', setMouse);
  window.addEventListener('mousedown', function (e) {
    AUD.resume(); setMouse(e);
    if (e.button === 0 && screen === 'play' && !paused) { fireHeld = true; fireLatch = true; }
  });
  window.addEventListener('mouseup', function (e) { if (e.button === 0) fireHeld = false; });
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('blur', function () { keys = {}; fireHeld = false; if (screen === 'play' && !paused && !coop) togglePause(); });

  window.addEventListener('keydown', function (e) {
    AUD.resume();
    var typing = e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') && e.target.type !== 'checkbox' && e.target.type !== 'range';
    if (screen === 'pin') {
      if (e.code === 'Enter') submitPin(); else if (e.code === 'Escape') closeAdmin();
      return;
    }
    if (screen === 'admin') { if (e.code === 'Escape' && !typing) closeAdmin(); return; }
    // Typing in a box (the join code, a name) must never trigger game keys like P or M.
    if (typing && e.code !== 'Escape') return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
    if (e.repeat) { keys[e.code] = true; return; }
    keys[e.code] = true;
    if (e.code === 'KeyB' && screen === 'play' && !paused) mineLatch = true;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (screen === 'play' || screen === 'pause') togglePause();
      else if (screen === 'levels') { AUD.play('back'); showAdminPanel(); }
      else if (screen === 'coop') { AUD.play('back'); coopLeave(); }
      else if (screen === 'profile') { AUD.play('back'); closeProfile(); }
      else if (screen === 'stats') { AUD.play('back'); goMenu(); }
      else if (screen === 'pgame' || screen === 'ptank') { AUD.play('back'); showParty(); }
      else if (screen === 'dmap') { AUD.play('back'); openGameMenu(); }
      else if (screen === 'editor') { AUD.play('back'); refreshMapScreen(); show('dmap'); }
      else if (screen === 'mymaps') { AUD.play('back'); show('editor'); }
      else if (screen === 'options') { AUD.play('back'); goMenu(); }
    }
    if (e.code === 'KeyM') { save.options.muted = !save.options.muted; applyAudioOptions(); persist(); toast(save.options.muted ? 'Sound muted' : 'Sound on'); }
    if (e.code === 'F11') { e.preventDefault(); setFullscreen(!save.options.fullscreen); }
    if (e.code === 'Enter' && screen === 'intro') startPlay();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  $('s-intro').addEventListener('click', function () { if (screen === 'intro') startPlay(); });

  // The tank this computer controls (slot 0, or slot 1 for the guest in co-op).
  function myTank() {
    if (!sim) return null;
    var slot = coop ? coop.slot : 0;
    for (var i = 0; i < sim.tanks.length; i++) if (SIM.isHuman(sim.tanks[i]) && sim.tanks[i].slot === slot) return sim.tanks[i];
    return sim.tanks[0];
  }

  function buildCommand() {
    var cmd = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
    cmd.moveX = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    cmd.moveY = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    var me = myTank();
    if (me) cmd.aimAngle = Math.atan2((mouse.y - HUD) / T - me.y, mouse.x / T - me.x);
    cmd.fire = fireHeld || fireLatch;
    cmd.mine = !!keys.KeyB || mineLatch;
    return cmd;
  }

  /* ---------- options ---------- */
  function applyAudioOptions() { AUD.setVolumes(save.options.musicVolume, save.options.sfxVolume, save.options.muted); }
  function setFullscreen(v) { save.options.fullscreen = !!v; $('o-full').checked = !!v; try { api.setFullscreen(!!v); } catch (e) { /* ignore */ } persist(); }
  function loadOptionsUi() {
    $('o-music').value = Math.round(save.options.musicVolume * 100);
    $('o-sfx').value = Math.round(save.options.sfxVolume * 100);
    $('o-full').checked = save.options.fullscreen; $('o-fps').checked = save.options.showFps;
    markCap(); paintSliders();
  }
  function markCap() { Array.prototype.forEach.call($('o-cap').children, function (b) { b.classList.toggle('on', +b.getAttribute('data-v') === save.options.fpsCap); }); }
  Array.prototype.forEach.call($('o-cap').children, function (b) {
    b.onclick = function () { AUD.play('click'); save.options.fpsCap = +b.getAttribute('data-v'); markCap(); persist(); };
  });
  // every slider shows its fill; one place keeps them painted
  function paintSlider(el) { var lo = +el.min || 0, hi = +el.max || 100; el.style.setProperty('--p', ((el.value - lo) / (hi - lo) * 100) + '%'); }
  function paintSliders() { Array.prototype.forEach.call(document.querySelectorAll('input.sl'), paintSlider); }
  document.addEventListener('input', function (e) { if (e.target.classList && e.target.classList.contains('sl')) paintSlider(e.target); });
  $('o-music').addEventListener('input', function (e) { save.options.musicVolume = e.target.value / 100; applyAudioOptions(); });
  $('o-music').addEventListener('change', persist);
  $('o-sfx').addEventListener('input', function (e) { save.options.sfxVolume = e.target.value / 100; applyAudioOptions(); });
  $('o-sfx').addEventListener('change', function () { AUD.play('shot'); persist(); });
  $('o-full').addEventListener('change', function (e) { setFullscreen(e.target.checked); });
  $('o-fps').addEventListener('change', function (e) { save.options.showFps = e.target.checked; persist(); });

  /* ---------- menu scene (idle tanks behind the menus) ---------- */
  function ensureMenuScene() {
    if (!menuSim) menuSim = SIM.createState(LEVELS.getMission(7, 1), { freeze: 0 });
    renderer.setMission(menuSim, 7);
    renderer.snapshot(menuSim);
  }

  /* ---------- screens ---------- */
  function goMenu() {
    if (coop) coopClose();
    duel = null; clearTimeout(duelTimer);
    if (run && run.tutorial) { cheats.god = cheats.freezeAI = cheats.rapid = false; cheats.speed = 1; }
    tut = null; $('tutBox').classList.remove('show');
    run = null; sim = null; paused = false; clearTimeout(introTimer); clearTimeout(failTimer); $('banner').classList.remove('show');
    ensureMenuScene(); updateMenu(); show('menu'); AUD.setLayers({}); AUD.startMusic('menu');
  }
  function updateMenu() { paintChip(); }
  $('b-play').onclick = function () { AUD.play('click'); startCampaign(); };
  $('b-tutorial').onclick = function () { AUD.play('click'); startTutorial(); };
  $('b-options').onclick = function () { AUD.play('click'); loadOptionsUi(); show('options'); };
  $('b-options-back').onclick = function () { AUD.play('back'); goMenu(); };

  /* ---------- update check ---------- */
  // Asks GitHub whether a newer release exists. The game never installs anything itself: the button
  // opens the download page. If there is no internet, or this is a developer copy, it stays quiet.
  function showUpdate(r, fromButton) {
    var b = $('b-update'), m = $('updMsg');
    if (r && r.ok && r.newer) {
      b.textContent = 'New version ' + r.latest + ' is ready. Download'; b.classList.add('show');
      if (fromButton) m.textContent = 'Version ' + r.latest + ' is out. You have ' + r.current + '. Use the gold button on the main menu.';
    } else if (r && r.ok) {
      b.classList.remove('show'); if (fromButton) m.textContent = 'You have the newest version (' + r.current + ').';
    } else if (fromButton) {
      m.textContent = r && r.why === 'dev' ? 'This copy runs from source, so there is no version to check.' : 'Could not reach GitHub. Check your internet and try again.';
    }
  }
  function checkUpdate(fromButton) {
    try { api.checkUpdate().then(function (r) { showUpdate(r, fromButton); }, function () { showUpdate(null, fromButton); }); } catch (e) { showUpdate(null, fromButton); }
  }
  $('b-update').onclick = function () { AUD.play('click'); try { api.openUpdatePage(); } catch (e) { /* ignore */ } };
  $('b-upd-check').onclick = function () { AUD.play('click'); $('updMsg').textContent = 'Checking...'; checkUpdate(true); };
  setTimeout(function () { checkUpdate(false); }, 4000);
  $('b-levels-back').onclick = function () { AUD.play('back'); showAdminPanel(); };

  // Level select
  var cells = [];
  (function buildGrid() {
    var g = $('levelGrid');
    for (var n = 1; n <= CONFIG.missions.total; n++) {
      (function (n) {
        var b = document.createElement('button'); b.className = 'cell'; b.textContent = n; b.dataset.n = n;
        b.onclick = function () { AUD.play('click'); startPractice(n); run.cheated = true; };
        b.onmouseenter = b.onfocus = function () { levelInfo(n); };
        g.appendChild(b); cells.push(b);
      })(n);
    }
  })();
  function openLevels() {
    cells.forEach(function (b, i) {
      var n = i + 1;
      b.classList.toggle('done', save.progress.cleared.indexOf(n) >= 0);
      b.classList.toggle('reward', CAMP.isRewardMission(n));
    });
    var st = $('levelStats'); st.innerHTML = '';
    if (save.progress.bestMedal) st.appendChild(medalCanvas(save.progress.bestMedal, 34));
    var s = document.createElement('span'); s.textContent = 'Best medals: ' + save.progress.bestMedal + ' of ' + CONFIG.medals.length + '   |   Best run: ' + save.progress.bestTanks + ' tanks'; st.appendChild(s);
    $('levelInfo').textContent = 'Admin only. Pick any mission for a practice run with 3 lives. Practice runs never change your best scores. A star marks a hard mission that earns an extra life.';
    show('levels');
  }
  function levelInfo(n) {
    var box = $('levelInfo'); box.innerHTML = '';
    var m = LEVELS.getMission(n, 1);
    var label = document.createElement('span'); label.textContent = 'Mission ' + n + (m.title ? ' ' + m.title : '') + (CAMP.isRewardMission(n) ? ' (extra life)' : '') + ':  ';
    box.appendChild(label);
    if (m.kind === 'random') {
      var r = document.createElement('span'); r.textContent = m.enemyCount + ' tanks, random layout'; box.appendChild(r);
    } else {
      var cnt = {}; m.enemies.forEach(function (e) { cnt[e.type] = (cnt[e.type] || 0) + 1; });
      CONFIG.enemyOrder.forEach(function (t) {
        if (!cnt[t]) return;
        box.appendChild(tankIcon(t, 36));
        var x = document.createElement('span'); x.textContent = 'x' + cnt[t] + '  '; box.appendChild(x);
      });
    }
  }

  /* ---------- starting runs ---------- */
  function newSeed() { return (Math.random() * 4294967296) >>> 0; }
  // The campaign always starts at Mission 1. Nothing about a run is kept when you leave it.
  function startCampaign() {
    AUD.resume();
    run = CAMP.newRun({ mode: 'campaign', seed: newSeed() });
    beginMission();
  }
  function startPractice(n) {
    AUD.resume();
    run = CAMP.newRun({ mode: 'practice', startMission: n, seed: newSeed() });
    run.startMission = n;
    beginMission();
  }
  /* ---------- tutorial ---------- */
  // A guided practice round on mission 1. The player cannot die, and the lone tank comes back if it is
  // destroyed before the lesson is over. Nothing from the tutorial counts in the statistics.
  var tut = null;
  var TUT = [
    { text: 'Move with W A S D or the arrow keys', sub: 'Drive around the arena for a moment.' },
    { text: 'Aim with the mouse', sub: 'Your cannon follows the mouse pointer.' },
    { text: 'Click to fire', sub: 'Shots bounce off walls once. Try a bank shot.' },
    { text: 'Press B to drop a mine', sub: 'A mine blows up tanks and oak blocks after a short wait. Stay clear of it.' },
    { text: 'Destroy the enemy tank', sub: 'It shoots back, but you cannot lose in the tutorial.' }
  ];
  function startTutorial() {
    AUD.resume();
    run = CAMP.newRun({ mode: 'practice', startMission: 1, seed: newSeed() });
    run.startMission = 1; run.tutorial = true;
    tut = { step: 0, moveTicks: 0, lastAim: null, aimTotal: 0, hold: 0 };
    cheats.god = true; cheats.freezeAI = true; cheats.rapid = false; cheats.speed = 1;
    beginMission(false);
  }
  function paintTut() {
    var b = $('tutBox');
    if (!tut || screen !== 'play') { b.classList.remove('show'); return; }
    var s = TUT[Math.min(tut.step, TUT.length - 1)];
    b.querySelector('.tstep').textContent = 'TUTORIAL  STEP ' + (tut.step + 1) + ' OF ' + TUT.length;
    b.querySelector('.ttext').textContent = s.text; b.querySelector('.tsub').textContent = s.sub;
    b.classList.add('show'); b.classList.toggle('ok', tut.hold > 0);
  }
  function tutNext() {
    tut.step++; tut.hold = 40; AUD.play('click');
    if (tut.step === TUT.length - 1) cheats.freezeAI = false;   // the last lesson: the enemy fights back
    paintTut();
  }
  // Watches what the player does. Called once per tick with the command that was used.
  function tutorialTick(cmd) {
    if (!tut) return;
    if (tut.hold > 0) { tut.hold--; if (tut.hold === 0) paintTut(); }
    var ev = sim.events, i;
    if (tut.step === 0) { if (cmd.moveX || cmd.moveY) tut.moveTicks++; if (tut.moveTicks >= 40) tutNext(); }
    else if (tut.step === 1) {
      if (tut.lastAim !== null) { var d = Math.abs(cmd.aimAngle - tut.lastAim); tut.aimTotal += d > Math.PI ? 2 * Math.PI - d : d; }
      tut.lastAim = cmd.aimAngle; if (tut.aimTotal > 1.5) tutNext();
    }
    else if (tut.step === 2) { for (i = 0; i < ev.length; i++) if (ev[i].type === 'shot' && ev[i].slot === 0) { tutNext(); break; } }
    else if (tut.step === 3) { for (i = 0; i < ev.length; i++) if (ev[i].type === 'mineLaid' && ev[i].slot === 0) { tutNext(); break; } }
  }
  // The round ended. Returns true when the tutorial dealt with it.
  function tutorialEnded() {
    if (!run || !run.tutorial) return false;
    applied = true;
    if (tut && tut.step >= TUT.length - 1 && sim.result === 'cleared') {
      ACH.setFlag(save, 'tutorial'); persist(); checkAch();
      $('tutBox').classList.remove('show');
      AUD.play('missionClear');
      toast('Tutorial complete. Good luck out there!', 3200);
      goMenu(); return true;
    }
    // the lone tank was destroyed early: bring it back and carry on with the lesson
    toast('The tank is back. Carry on with the lesson.', 1800);
    failTimer = setTimeout(function () { beginMission(true); }, 500);
    return true;
  }
  function beginMission(quick) {
    clearTimeout(failTimer); $('banner').classList.remove('show');
    paused = false;
    sim = CAMP.startMissionState(run);
    if (inNet()) { coopNewAttempt(); assignColors(); } else sim.cheats = cheats;
    renderer.setMission(sim, run.seed + run.missionNo);
    renderer.snapshot(sim);
    applied = false; hudMission = run.missionNo;
    var mt = CAMP.missionOf(run).title; hudLabel = 'Mission ' + run.missionNo + (mt ? ': ' + mt : '');
    var remaining = sim.tanks.filter(function (t) { return t.team === 'enemy'; });
    var cnt = {}; remaining.forEach(function (t) { cnt[t.type] = (cnt[t.type] || 0) + 1; });
    $('introMode').textContent = inNet() ? (coop.game && coop.game.kind === 'coopPick' ? 'CO-OP PICK TANKS' : 'CO-OP LEVELS') : run.tutorial ? 'TUTORIAL' : run.mode === 'campaign' ? 'LEVELS' : 'PRACTICE';
    $('introTitle').textContent = 'Mission ' + run.missionNo;
    $('introName').textContent = CAMP.missionOf(run).title || '';
    $('introCount').textContent = 'Enemy tanks: ' + remaining.length;
    var ic = $('introIcons'); ic.innerHTML = '';
    CONFIG.enemyOrder.forEach(function (t) { for (var i = 0; i < (cnt[t] || 0); i++) ic.appendChild(tankIcon(t, 54)); });
    var rw = $('introReward'), nr = CAMP.nextReward(run);
    if (CAMP.isRewardMission(run.missionNo) && run.rewarded.indexOf(run.missionNo) < 0) { rw.innerHTML = '<span class="gold">\u2605 HARD MISSION: clear it to earn an EXTRA LIFE</span>'; }
    else if (nr) { rw.textContent = 'Next extra life: Mission ' + nr; }
    else rw.textContent = '';
    $('introLives').textContent = 'Lives: ' + run.lives + (run.killedSpawns.length ? '   |   ' + run.killedSpawns.length + ' already destroyed' : '');
    fireHeld = fireLatch = mineLatch = false;
    show('intro'); AUD.play('intro'); AUD.setLayers({}); AUD.startMusic('menu');
    clearTimeout(introTimer); introTimer = setTimeout(startPlay, quick === true ? 80 : 2400);
  }
  function startPlay() {
    if (screen !== 'intro') return;
    clearTimeout(introTimer);
    if (inNet() && !coop.go) {   // wait until the other players are ready too
      if (!coop.meReady) { coop.meReady = true; coop.introWait = 0; coopSend({ t: 'ready' }); }
      coopTryGo();
      return;
    }
    setNote(null);
    show(null); screen = 'play'; document.body.classList.add('playing');
    acc = 0; AUD.startMusic('play'); paintTut();
  }

  /* ---------- pause ---------- */
  function togglePause() {
    if (screen === 'play') {
      // In an online game the game keeps running for the others, so only the menu opens.
      var net = inNet();
      paused = !net; show('pause'); screen = 'pause';
      $('b-resume').style.display = '';
      $('b-pause-quit').style.display = net ? 'none' : ''; $('b-restart').style.display = net ? 'none' : '';
      $('b-dp-party').style.display = net ? '' : 'none';
    }
    else if (screen === 'pause') { paused = false; show(null); screen = 'play'; document.body.classList.add('playing'); }
    paintTut();
  }
  $('b-resume').onclick = function () { AUD.play('click'); togglePause(); };
  $('b-restart').onclick = function () {
    AUD.play('click');
    if (run && run.tutorial) { startTutorial(); return; }
    if (run && run.mode === 'practice') startPractice(run.startMission || 1); else startCampaign();
  };
  $('b-admin-pause').onclick = function () { AUD.play('click'); openAdmin('pause'); };
  $('b-admin-menu').onclick = function () { AUD.play('click'); openAdmin('menu'); };

  /* ---------- end of attempt ---------- */
  // Medals are only shown at the very end of a run: how many you earned.
  function medalRow(box, tier) {
    box.innerHTML = '';
    var line = document.createElement('div'); line.style.display = 'flex'; line.style.gap = '4px'; line.style.alignItems = 'center';
    for (var i = 1; i <= tier; i++) line.appendChild(medalCanvas(i, 56));
    box.appendChild(line);
    var t = document.createElement('span');
    t.textContent = tier === 0 ? 'No medals this time' : 'Medals earned: ' + tier + ' of ' + CONFIG.medals.length + '  (' + medalName(tier) + ')';
    box.appendChild(t);
  }

  function endAttempt() {
    if (tutorialEnded()) return;
    var summary = CAMP.finishAttempt(run, sim);
    applied = true;
    SAVE.recordAttempt(save, run, summary);
    if (!run.cheated) { if (inNet()) STATS.recordCoop(save.stats, run, summary, coop.roster.length, Date.now()); else STATS.recordSolo(save.stats, run, summary, Date.now()); }
    flushStatTime(); persist(); checkAch();
    document.body.classList.remove('playing');
    if (summary.result === 'cleared') {
      AUD.play('missionClear');
      var lines = [];
      if (summary.extraLife) {
        lifeFlash = 150;
        lines.push('<span class="good">EXTRA LIFE earned!</span>');
        lines.push('Lives: ' + summary.livesBefore + ' → ' + summary.livesAfter);
        setTimeout(function () { AUD.play('extraLife'); }, 900);
        showLifeBanner(summary.livesAfter);
      } else lines.push('Lives: ' + run.lives);
      lines.push('Tanks destroyed: ' + run.tanksDestroyed);
      var nr = CAMP.nextReward(run);
      if (nr && !summary.completed) lines.push('<span class="sub" style="font-size:20px">Next extra life: Mission ' + nr + '</span>');
      if (run.mode === 'campaign' && summary.missionNo === CONFIG.missions.actOne) lines.push('<span class="good">First act beaten! All ' + CONFIG.missions.total + ' missions unlocked!</span>');
      $('clearLines').innerHTML = lines.join('<br>');
      $('clearTitle').textContent = summary.completed ? 'ALL LEVELS COMPLETE!' : 'MISSION ' + summary.missionNo + ' CLEAR!';
      var mc = $('clearMedal'); mc.innerHTML = '';
      if (summary.completed) medalRow(mc, run.medal);
      var canNext = !summary.completed && (run.mode === 'campaign' || SAVE.isUnlocked(save, run.missionNo));
      $('b-next').style.display = canNext && (!inNet() || canChoose()) ? 'block' : 'none';
      $('b-clear-menu').textContent = inNet() ? 'Back to Party' : 'Main Menu';
      if (inNet() && !canChoose() && canNext) $('clearLines').innerHTML += '<br><span class="good">Waiting for the host or a co-host to start the next mission...</span>';
      show('clear');
    } else if (summary.gameOver) {
      AUD.play('gameOver'); AUD.setLayers({});
      $('overLines').innerHTML = 'Tanks destroyed: ' + run.tanksDestroyed + '<br>Reached Mission ' + run.missionNo;
      medalRow($('overMedal'), run.medal);
      $('b-over-again').textContent = run.mode === 'campaign' ? 'Start Over' : 'Try Again';
      $('b-over-again').style.display = inNet() && !isOwner() ? 'none' : 'block';
      $('b-over-menu').textContent = inNet() ? 'Back to Party' : 'Main Menu';
      if (inNet() && !isOwner()) $('overLines').innerHTML += '<br>Waiting for the host to start a new game...';
      show('over');
    } else {
      failTimer = setTimeout(beginMission, 700);
    }
  }
  $('b-next').onclick = function () { AUD.play('click'); if (inNet()) coopSend({ t: 'next' }); beginMission(); };
  $('b-clear-menu').onclick = function () { AUD.play('back'); if (inNet()) backToParty(true); else goMenu(); };
  $('b-over-again').onclick = function () { AUD.play('click'); if (inNet()) { launchGame(coop.game); return; } if (run && run.mode === 'practice') startPractice(run.startMission || 1); else startCampaign(); };
  $('b-over-menu').onclick = function () { AUD.play('back'); if (inNet()) backToParty(true); else goMenu(); };

  /* ---------- admin panel (home screen and pause screen only, PIN protected) ---------- */
  function cheatText() {
    var a = [], c = inNet() && sim && sim.cheats ? sim.cheats : cheats;
    if (run && run.tutorial) return '';
    if (c.god) a.push('god'); if (c.rapid) a.push('rapid'); if (c.freezeAI) a.push('frozen enemies');
    if (c.speed !== 1) a.push(c.speed + 'x speed'); if (run && run.cheated && !a.length) a.push('edited run');
    return a.join(', ');
  }
  function markCheated() { if (run) run.cheated = true; }

  function openAdmin(from) {
    adminFrom = from === 'pause' ? 'pause' : from === 'dmap' ? 'dmap' : 'menu';
    if (adminFrom === 'pause' && !sim) adminFrom = 'menu';
    if (adminOK) { adminGranted(); return; }
    $('pinInput').value = ''; $('pinMsg').textContent = '';
    show('pin');
  }
  // The code was right (now or earlier): open the panel, or just lift the limits on the map screen.
  function adminGranted() {
    if (adminFrom === 'dmap') { dsetup.cfg.admin = true; refreshMapScreen(); show('dmap'); } else showAdminPanel();
  }
  function submitPin() {
    var v = $('pinInput').value;
    $('pinInput').value = '';
    if (pinHash(v) === ADMIN_HASH) { adminOK = true; AUD.play('click'); adminGranted(); }
    else { AUD.play('back'); $('pinMsg').textContent = 'Wrong code'; $('pinInput').focus(); }
  }
  function closeAdmin() {
    AUD.play('back');
    if (adminFrom === 'dmap') { show('dmap'); return; }
    if (adminFrom === 'pause' && sim) { show('pause'); screen = 'pause'; }
    else { goMenu(); }
  }
  $('b-pin-ok').onclick = submitPin;
  $('b-pin-cancel').onclick = closeAdmin;
  $('b-admin-back').onclick = closeAdmin;

  var medalSel = $('a-medal'), typeSel = $('a-type');
  CONFIG.medals.forEach(function (m, i) { var o = document.createElement('option'); o.value = i + 1; o.textContent = m.name; medalSel.appendChild(o); });
  CONFIG.enemyOrder.forEach(function (t) { var o = document.createElement('option'); o.value = t; o.textContent = CONFIG.enemies[t].name; typeSel.appendChild(o); });

  function showAdminPanel() {
    var inSim = adminFrom === 'pause' && !!sim, inRun = inSim && !!run;
    document.querySelectorAll('[data-needs-run-sec]').forEach(function (e) { e.style.display = inSim ? 'block' : 'none'; });
    document.querySelectorAll('[data-run-sec]').forEach(function (e) { e.style.display = inRun ? 'block' : 'none'; });
    $('a-sec-missions').style.display = inSim && !run ? 'none' : 'block';
    $('a-skip').disabled = !inSim;
    $('a-unlock').checked = save.options.unlockAll;
    $('a-debug').checked = debugOverlay; $('a-fps').checked = save.options.showFps;
    $('a-god').checked = cheats.god; $('a-rapid').checked = cheats.rapid; $('a-freeze').checked = cheats.freezeAI; $('a-speed').value = String(cheats.speed);
    $('a-jump').max = CONFIG.missions.total; $('a-jump').value = inRun ? run.missionNo : 1;
    if (inRun) { $('a-lives').value = run.lives; $('a-kills').value = run.tanksDestroyed; }
    $('a-levels').style.display = inRun ? 'none' : '';
    if (inNet()) $('a-levels').style.display = 'none';
    $('a-jumpnote').textContent = inRun ? 'Moves your current run to that mission.' : 'Starts a practice run at that mission.';
    $('a-info').textContent = 'Code protected. Saved progress: ' + save.progress.cleared.length + ' of ' + CONFIG.missions.total + ' missions cleared.';
    $('a-reset').textContent = 'Reset all saved progress';
    show('admin');
  }
  function num(id, lo, hi) { var v = Math.floor(Number($(id).value)); if (!isFinite(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }

  $('a-unlock').onchange = function (e) { save.options.unlockAll = e.target.checked; persist(); };
  $('a-debug').onchange = function (e) { debugOverlay = e.target.checked; };
  $('a-fps').onchange = function (e) { save.options.showFps = e.target.checked; persist(); };
  // In an online game a cheat goes out with my next command, so every computer turns it on at the same tick.
  function cheatChanged() { markCheated(); if (inNet()) queueAdm({ k: 'cheat', god: cheats.god, rapid: cheats.rapid, freezeAI: cheats.freezeAI, speed: cheats.speed }); }
  $('a-god').onchange = function (e) { cheats.god = e.target.checked; cheatChanged(); };
  $('a-rapid').onchange = function (e) { cheats.rapid = e.target.checked; cheatChanged(); };
  $('a-freeze').onchange = function (e) { cheats.freezeAI = e.target.checked; cheatChanged(); };
  $('a-speed').onchange = function (e) { cheats.speed = Number(e.target.value) || 1; cheatChanged(); };
  $('a-levels').onclick = function () { AUD.play('click'); openLevels(); };
  $('a-jump-go').onclick = function () {
    var n = num('a-jump', 1, CONFIG.missions.total);
    AUD.play('click');
    if (inNet() && adminFrom === 'pause' && run) {
      if (!isOwner()) { toast('Only the party owner can jump to another level.'); return; }
      psend({ t: 'adm', op: 'jump', n: n }); markCheated(); run.missionNo = n; run.killedSpawns = []; paused = false; beginMission();
    }
    else if (adminFrom === 'pause' && run && sim) { markCheated(); run.missionNo = n; run.killedSpawns = []; paused = false; beginMission(); }
    else { startPractice(n); run.cheated = true; }
  };
  $('a-skip').onclick = function () {
    if (!sim) return;
    markCheated(); if (inNet()) queueAdm({ k: 'kill' }); else SIM.adminKillAll(sim); AUD.play('click');
    show(null); screen = 'play'; paused = false; document.body.classList.add('playing');
  };
  $('a-clearall').onclick = function () {
    save.progress.cleared = []; for (var n = 1; n <= CONFIG.missions.total; n++) save.progress.cleared.push(n);
    persist(); toast('All missions marked as cleared'); AUD.play('click');
  };
  function shareRun() { if (inNet() && run) psend({ t: 'adm', op: 'run', lives: run.lives, kills: run.tanksDestroyed }); }
  $('a-lives-set').onclick = function () { if (!run) return; markCheated(); run.lives = num('a-lives', 1, 99); shareRun(); AUD.play('click'); };
  $('a-life-plus').onclick = function () { if (!run) return; markCheated(); run.lives++; lifeFlash = 90; $('a-lives').value = run.lives; shareRun(); AUD.play('extraLife'); };
  $('a-kills-set').onclick = function () {
    if (!run) return; markCheated();
    run.tanksDestroyed = num('a-kills', 0, 9999); run.medal = CAMP.medalFor(run.tanksDestroyed); shareRun(); AUD.play('click');
  };
  $('a-medal-set').onclick = function () {
    if (!run) return; markCheated();
    var tier = Number(medalSel.value) || 0;
    if (tier) run.tanksDestroyed = Math.max(run.tanksDestroyed, CONFIG.medals[tier - 1].tanks);
    run.medal = Math.max(CAMP.medalFor(run.tanksDestroyed), tier); $('a-kills').value = run.tanksDestroyed; shareRun(); AUD.play('click');
  };
  $('a-killall').onclick = function () { if (!sim) return; markCheated(); if (inNet()) queueAdm({ k: 'kill' }); else SIM.adminKillAll(sim); AUD.play('explosion'); };
  $('a-spawn').onclick = function () {
    if (!sim) return; markCheated();
    var x = lastMouseTile ? lastMouseTile.x : sim.w - 4, y = lastMouseTile ? lastMouseTile.y : sim.h / 2;
    var p = GEOM.nearestFree(sim, x, y);
    if (inNet()) queueAdm({ k: 'spawn', type: typeSel.value, x: p.x, y: p.y }); else SIM.adminSpawn(sim, typeSel.value, p.x, p.y);
    AUD.play('click'); toast('Spawned a ' + CONFIG.enemies[typeSel.value].name + ' tank');
  };
  $('a-reset').onclick = function () {
    var b = $('a-reset');
    if (b.dataset.armed !== '1') { b.dataset.armed = '1'; b.textContent = 'Click again to erase everything'; setTimeout(function () { b.dataset.armed = '0'; b.textContent = 'Reset all saved progress'; }, 4000); return; }
    b.dataset.armed = '0'; save.progress = SAVE.defaultSave().progress; persist(); updateMenu(); b.textContent = 'Progress erased'; AUD.play('gameOver');
  };

  /* ---------- events to sound ---------- */
  function playEvents(events) {
    var me = myTank();
    for (var i = 0; i < events.length; i++) {
      var e = events[i];
      switch (e.type) {
        case 'shot': AUD.play(e.kind === 'rocket' ? 'rocket' : 'shot', { x: e.x }); break;
        case 'ricochet': AUD.play('ricochet', { x: e.x }); break;
        case 'bulletWall': AUD.play('bulletWall', { x: e.x }); break;
        case 'bulletHit': break;
        case 'bulletCancel': AUD.play('bulletCancel', { x: e.x }); break;
        case 'mineLaid': AUD.play('mineLaid', { x: e.x }); break;
        case 'mineBeep': AUD.play('mineBeep', { x: e.x, urgent: e.urgent }); break;
        case 'explosion': AUD.play('explosion', { x: e.x }); break;
        case 'suddenDeath': AUD.play('intro'); toast('SUDDEN DEATH! Everyone can see each other and bullets never stop bouncing.', 4500); break;
        case 'tankDestroyed': AUD.play('tankDestroyed', { x: e.x }); break;
        case 'whiteHum': {
          var d = me && me.alive ? Math.hypot(me.x - e.x, me.y - e.y) : 20;
          if (d < 9) AUD.play('whiteHum', { x: e.x, vol: 0.02 + 0.07 * (1 - d / 9) });
          break;
        }
      }
    }
  }

  function aliveTypes() {
    var o = {};
    if (duel) return o;
    sim.tanks.forEach(function (t) { if (t.team === 'enemy' && t.alive) o[t.type] = true; });
    return o;
  }

  function showLifeBanner(lives) {
    var c = $('bannerMedal'), x = c.getContext('2d'); x.clearRect(0, 0, 90, 90); ART.drawLifeIcon(x, 45, 45, 70);
    $('bannerT1').textContent = 'EXTRA LIFE'; $('bannerT1').style.color = '#9bff9b';
    $('bannerT2').textContent = 'You now have ' + lives + (lives === 1 ? ' life' : ' lives');
    var b = $('banner'); b.classList.add('show');
    clearTimeout(showLifeBanner.h); showLifeBanner.h = setTimeout(function () { b.classList.remove('show'); }, 3200);
  }

  /* ---------- one simulation tick ---------- */
  function stepWith(cmd) {
    renderer.snapshot(sim);
    SIM.step(sim, { 0: cmd });
    renderer.fx(sim.events, sim);
    playEvents(sim.events);
    if (run && run.tutorial) tutorialTick(cmd); else STATS.addEvents(save.stats.solo, sim.events, 0);
    if (++layerCheck % 10 === 0) AUD.setLayers(aliveTypes());
    // Only once per attempt. Without this guard a single death was counted on every tick of the restart delay.
    if (sim.done && screen === 'play' && !applied) endAttempt();
  }

  /* ---------- hold to confirm buttons ---------- */
  // Hold the button down for a few seconds (a bar fills up) to do something you cannot undo.
  var holdActions = {};
  function makeHold(btn, ms, cb) {
    var fill = btn.querySelector('.fill'), t0 = 0, raf = 0, down = false;
    btn.title = 'Hold for ' + Math.round(ms / 1000) + ' seconds';
    function tick(now) {
      var p = Math.min(1, (now - t0) / ms);
      fill.style.width = (p * 100) + '%';
      if (p >= 1) { stop(); AUD.play('click'); cb(); } else raf = requestAnimationFrame(tick);
    }
    function start() { if (down) return; down = true; fill.style.transition = 'none'; t0 = performance.now(); raf = requestAnimationFrame(tick); }
    function stop() { down = false; cancelAnimationFrame(raf); fill.style.transition = 'width 0.2s'; fill.style.width = '0'; }
    btn.addEventListener('mousedown', function (e) { if (e.button === 0) start(); });
    ['mouseup', 'mouseleave', 'blur'].forEach(function (ev) { btn.addEventListener(ev, stop); });
    btn.addEventListener('keydown', function (e) { if ((e.code === 'Enter' || e.code === 'Space') && !e.repeat) { e.preventDefault(); start(); } });
    btn.addEventListener('keyup', function (e) { if (e.code === 'Enter' || e.code === 'Space') stop(); });
    btn.addEventListener('click', function (e) { e.preventDefault(); });
    holdActions[btn.id] = cb;
  }

  /* ---------- profile ---------- */
  function myProfile() { return { name: save.profile.name || 'Player', avatar: save.profile.avatar }; }
  function avatarCanvas(av, size) {
    var c = document.createElement('canvas'); c.width = 88; c.height = 88; c.style.width = size + 'px'; c.style.height = size + 'px';
    ART.drawAvatar(c.getContext('2d'), av, 44, 44, 76); return c;
  }
  function paintChip() {
    var c = $('chipAv'), g = c.getContext('2d'); g.clearRect(0, 0, 88, 88);
    ART.drawAvatar(g, save.profile.avatar, 44, 44, 76);
    $('chipName').textContent = save.profile.name || 'Player';
  }
  var AVATARS = PARTY.AVATAR_TANKS.map(function (id) { return { k: 'tank', id: id }; }).concat(PARTY.AVATAR_BLOCKS.map(function (id) { return { k: 'block', id: id }; }));
  function avatarLabel(a) { return a.k === 'tank' ? (a.id === 'player' ? 'Blue' : CONFIG.enemies[a.id].name) : (a.id === 'oak' ? 'Oak' : a.id === 'stone' ? 'Stone' : 'Pit'); }
  var pfDraft = null, pfFrom = 'menu';
  function paintAvatarGrid() {
    var g = $('avGrid'); g.innerHTML = '';
    AVATARS.forEach(function (a) {
      var b = document.createElement('button'); b.className = 'pick' + (pfDraft.avatar.k === a.k && pfDraft.avatar.id === a.id ? ' on' : '');
      b.appendChild(avatarCanvas(a, 54));
      var s = document.createElement('span'); s.textContent = avatarLabel(a); b.appendChild(s);
      b.onclick = function () { AUD.play('click'); pfDraft.avatar = a; paintAvatarGrid(); };
      g.appendChild(b);
    });
  }
  function openProfile(from) {
    pfFrom = from; pfDraft = { name: save.profile.name, avatar: { k: save.profile.avatar.k, id: save.profile.avatar.id } };
    $('pfName').value = pfDraft.name; paintAvatarGrid(); show('profile'); $('pfName').focus();
  }
  function closeProfile() { if (pfFrom === 'party' && coop && coop.party) showParty(); else goMenu(); }
  $('b-profile').onclick = function () { AUD.play('click'); openProfile('menu'); };
  $('b-party-profile').onclick = function () { AUD.play('click'); openProfile('party'); };
  $('b-pf-back').onclick = function () { AUD.play('back'); closeProfile(); };
  $('b-pf-save').onclick = function () {
    AUD.play('click');
    save.profile = { name: PARTY.cleanName($('pfName').value, ''), avatar: PARTY.cleanAvatar(pfDraft.avatar) };
    persist(); paintChip(); sendProfile(); toast('Profile saved'); closeProfile();
  };

  /* ---------- statistics ---------- */
  var stTab = 'solo';
  function statTile(label, value) { var d = document.createElement('div'); d.className = 'stat'; d.innerHTML = '<b></b><span></span>'; d.firstChild.textContent = value; d.lastChild.textContent = label; return d; }
  function ratio(a, b) { return b > 0 ? (a / b).toFixed(2) : (a > 0 ? String(a) : '0'); }
  // Unlocks anything newly earned and says so. Called after games end, maps are saved and so on.
  function checkAch() {
    var fresh = ACH.evaluate(save, Date.now());
    if (!fresh.length) return;
    persist();
    var t = $('achToast'); t.textContent = '\u2605 Achievement unlocked: ' + fresh.map(function (a) { return a.name; }).join(', '); t.classList.add('show');
    clearTimeout(checkAch.h); checkAch.h = setTimeout(function () { t.classList.remove('show'); }, 3800);
    try { AUD.play('missionClear'); } catch (e) { /* ignore */ }
  }
  function renderAch() {
    $('achCount').textContent = ACH.count(save) + ' OF ' + ACH.LIST.length + ' UNLOCKED';
    var grid = $('achGrid'); grid.innerHTML = '';
    ACH.LIST.forEach(function (a) {
      var d = document.createElement('div'), got = save.achievements[a.id] !== undefined;
      d.className = 'ach' + (got ? ' got' : '');
      var b = document.createElement('b'); b.textContent = (got ? '\u2605 ' : '') + a.name;
      var sp = document.createElement('span'); sp.textContent = a.desc;
      d.appendChild(b); d.appendChild(sp); grid.appendChild(d);
    });
  }
  function renderStats() {
    $('statNormal').style.display = stTab === 'ach' ? 'none' : '';
    $('achBox').style.display = stTab === 'ach' ? 'block' : 'none';
    if (stTab === 'ach') { renderAch(); Array.prototype.forEach.call($('stTabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === stTab); }); return; }
    var S = save.stats, g = S[stTab], tiles = [];
    if (stTab === 'solo') {
      tiles = [['Runs finished', g.runs], ['Missions cleared', g.missionsCleared], ['Best mission', g.bestMission], ['Tanks destroyed', g.kills],
        ['Times destroyed', g.deaths], ['Kills per death', ratio(g.kills, g.deaths)], ['Shots fired', g.shots], ['Mines laid', g.mines],
        ['Game overs', g.gameOvers], ['All levels beaten', g.completed], ['Best run (tanks)', g.bestRunKills], ['Time played', STATS.formatTime(g.seconds)]];
    } else {
      var played = g.duelWins + g.duelLosses + g.duelDraws;
      tiles = [['Co-op runs', g.coopRuns], ['Co-op missions cleared', g.coopMissions], ['Best co-op mission', g.coopBestMission], ['Biggest party', g.bestParty],
        ['1v1 matches', g.duelMatches], ['Wins', g.duelWins], ['Losses', g.duelLosses], ['Win rate', played ? Math.round(g.duelWins / played * 100) + '%' : '0%'],
        ['Rounds won', g.roundsWon], ['Rounds lost', g.roundsLost], ['Tanks destroyed', g.kills], ['Times destroyed', g.deaths],
        ['Kills per death', ratio(g.kills, g.deaths)], ['Shots fired', g.shots], ['Mines laid', g.mines], ['Time played', STATS.formatTime(g.seconds)]];
    }
    var grid = $('statGrid'); grid.innerHTML = '';
    tiles.forEach(function (t) { grid.appendChild(statTile(t[0], t[1])); });
    var ty = $('statTypes'); ty.innerHTML = '';
    var any = false;
    CONFIG.enemyOrder.forEach(function (t) {
      var n = g.byType[t]; if (!n) return; any = true;
      var d = document.createElement('div'); d.appendChild(tankIcon(t, 40)); d.appendChild(document.createTextNode(n)); ty.appendChild(d);
    });
    if (!any) ty.innerHTML = '<span class="sub" style="font-size:16px;align-self:center">Nothing yet</span>';
    var h = $('statHist'); h.innerHTML = '';
    var list = S.history.filter(function (x) { return stTab === 'solo' ? x.kind === 'solo' : x.kind !== 'solo'; }).slice().reverse();
    if (!list.length) h.innerHTML = '<div>No games recorded yet.</div>';
    list.slice(0, 12).forEach(function (x) { var d = document.createElement('div'); d.textContent = x.text; h.appendChild(d); });
    Array.prototype.forEach.call($('stTabs').children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === stTab); });
  }
  function openStats() { checkAch(); renderStats(); show('stats'); }
  Array.prototype.forEach.call($('stTabs').children, function (b) { b.onclick = function () { AUD.play('click'); stTab = b.getAttribute('data-v'); renderStats(); }; });
  $('b-stats').onclick = function () { AUD.play('click'); openStats(); };
  $('b-st-back').onclick = function () { AUD.play('back'); goMenu(); };
  // play time is counted while a round is running and added to the statistics now and then
  var statSec = 0;
  function statGroup() { return coop && coop.inRound ? save.stats.multi : save.stats.solo; }
  function flushStatTime() { if (statSec >= 1) { STATS.addSeconds(statGroup(), statSec); statSec = 0; } }

  /* ---------- online party ---------- */
  function setNote(text) { var n = $('netNote'); if (text) { n.textContent = text; n.classList.add('show'); } else n.classList.remove('show'); }
  function coopMsg(text, bad) { var m = $('coopMsg'); m.textContent = text || ''; m.style.color = bad ? '#ff9a8a' : '#f2dfb8'; }
  function psend(d, to) { if (coop && coop.conn) { var m = { t: 'g', d: d }; if (to !== undefined) m.to = to; coop.conn.send(m); } }
  // Game messages carry the attempt number so a late message from an old round is ignored.
  function coopSend(d, to) { if (coop && coop.conn) { d.a = coop.attempt; psend(d, to); } }
  function isOwner() { return !!(coop && coop.party && coop.party.owner === coop.seat); }
  function canChoose() { return !!(coop && coop.party && PARTY.canChooseGame(coop.party, coop.seat)); }
  function inNet() { return !!(coop && coop.inRound); }
  function memberName(seat) { var m = coop && coop.party && coop.party.members[seat]; return m ? m.name : 'Someone'; }
  function broadcastParty() { if (!isOwner()) return; psend({ t: 'party', p: PARTY.pack(coop.party) }); refreshParty(); }
  function sendProfile() {
    if (!coop || !coop.party) return;
    var p = myProfile();
    if (isOwner()) { PARTY.setMember(coop.party, coop.seat, p); broadcastParty(); }
    else psend({ t: 'prof', name: p.name, avatar: p.avatar }, coop.party.owner);
  }
  function openCoop() {
    AUD.resume();
    $('coopServer').value = save.options.server || CONFIG.net.defaultServer || '';
    var wakeUrl = NET.cleanUrl($('coopServer').value);
    if (wakeUrl) NET.wake(wakeUrl);   // start waking a sleeping server while the player reads the screen
    $('coopJoinCode').value = '';
    $('coopHostBox').style.display = ''; coopMsg('');
    show('coop');
  }
  function coopClose() {
    $('netLeaveBox').style.display = 'none';
    if (coop && coop.wakeTimer) clearInterval(coop.wakeTimer);
    if (coop && coop.conn) coop.conn.close();
    flushStatTime();
    coop = null; duel = null; setNote(null);
  }
  // Leave the party for good and go back to the menu (or the connect screen if we never got in).
  function coopLeave() { var inLobby = screen === 'coop'; coopClose(); if (inLobby) show('coop'); else goMenu(); }
  function coopEnd(msg) { coopClose(); goMenu(); toast(msg, 5000); }
  function coopConnect(role) {
    var url = NET.cleanUrl($('coopServer').value);
    if (!url) { coopMsg('Type the server address first.', true); return; }
    var code = $('coopJoinCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (role === 'guest' && code.length !== 5) { coopMsg('The code has 5 letters and numbers.', true); return; }
    save.options.server = $('coopServer').value.trim(); persist();
    if (coop) coopClose();
    coop = { seat: -1, code: '', party: null, roster: [], slot: 0, attempt: 0, go: false, inRound: false, meReady: false, peerReady: {}, stalled: 0, stallSec: 0, introWait: 0, ls: null, conn: null, game: null, proposal: null, names: [], duelCounter: 0 };
    coopMsg('Connecting...');
    var me = coop, waited = 0;
    // The free server falls asleep when nobody uses it. Tell the player it is waking up.
    me.wakeTimer = setInterval(function () {
      if (coop !== me || screen !== 'coop') { clearInterval(me.wakeTimer); return; }
      waited++;
      if (waited >= 3) coopMsg('The server is waking up. This can take a minute or more, please wait... (' + waited + 's)');
    }, 1000);
    me.conn = NET.connect(url, {
      open: function () { clearInterval(me.wakeTimer); me.conn.send(role === 'host' ? { t: 'host' } : { t: 'join', code: code }); },
      message: function (m) { if (coop === me) onCoopMessage(m); },
      close: function (why) { clearInterval(me.wakeTimer); if (coop === me) { if (screen === 'coop') { coop = null; coopMsg(why, true); } else coopEnd(why); } }
    });
  }
  function oldServer() { coopMsg('This server is out of date. Whoever set it up needs to update it (see the README), then try again.', true); coopClose(); }
  function onCoopMessage(m) {
    if (m.t === 'hosted') {
      if (m.v !== 2) { oldServer(); return; }
      coop.seat = m.seat | 0; coop.code = m.code;
      coop.party = PARTY.create(coop.seat, myProfile());
      showParty();
    } else if (m.t === 'joined') {
      if (m.v !== 2) { oldServer(); return; }
      coop.seat = m.seat | 0; coop.code = m.code;
      // A first guess until the owner sends the real party.
      coop.party = PARTY.create(m.owner | 0, { name: 'Player' });
      (Array.isArray(m.seats) ? m.seats : []).forEach(function (s) { if (s !== coop.party.owner) PARTY.setMember(coop.party, s | 0, { name: s === coop.seat ? myProfile().name : 'Player' }); });
      sendProfile(); showParty();
    } else if (m.t === 'peer') {
      if (isOwner() && PARTY.setMember(coop.party, m.seat | 0, { name: 'Player' })) broadcastParty();
    } else if (m.t === 'error') {
      coopMsg(m.msg || 'Something went wrong.', true); coopClose();
    } else if (m.t === 'kicked') {
      coopEnd('The party owner removed you from the party.');
    } else if (m.t === 'closed') {
      coopEnd('The party was closed.');
    } else if (m.t === 'owner') {
      if (coop.party && coop.party.members[m.owner] && coop.party.owner !== m.owner) { coop.party.owner = m.owner; coop.party.cohosts = coop.party.cohosts.filter(function (s) { return s !== m.owner; }); refreshParty(); }
    } else if (m.t === 'left') {
      onPartyLeft(m);
    } else if (m.t === 'g' && m.d && typeof m.d === 'object' && Number.isInteger(m.from)) {
      onGameMessage(m.from, m.d);
    }
  }
  function onPartyLeft(m) {
    var seat = m.seat | 0, name = memberName(seat), wasOwner = isOwner(), inRoster = coop.inRound && coop.roster.indexOf(seat) >= 0;
    PARTY.memberLeft(coop.party, seat, m.owner | 0);
    if (coop.proposal && coop.proposal.from === seat) coop.proposal = null;
    if (!wasOwner && isOwner()) toast('You are now the party owner.', 3500);
    if (inRoster) { endRound(name + ' left the game.'); return; }
    if (isOwner()) broadcastParty(); else refreshParty();
    if (screen === 'party') toast(name + ' left the party.', 2500);
  }
  // Everything players send each other once they are in a party.
  function onGameMessage(from, d) {
    var P = coop.party, ownerSeat = P ? P.owner : -1;
    if (d.t === 'party') {
      if (from !== ownerSeat) return;
      var np = PARTY.unpack(d.p); if (!np || !np.members[coop.seat]) return;
      coop.party = np; refreshParty();
    } else if (d.t === 'prof') {
      if (isOwner() && PARTY.setMember(P, from, { name: d.name, avatar: d.avatar })) broadcastParty();
    } else if (d.t === 'team') {
      if (isOwner() && PARTY.setTeam(P, from, d.seat | 0, d.team)) broadcastParty();
    } else if (d.t === 'propose') {
      if (!isOwner() || !PARTY.canChooseGame(P, from)) return;
      var g = PARTY.cleanGame(d.game, P, DUEL); if (!g) return;
      coop.proposal = { from: from, game: g }; refreshParty(); AUD.play('intro');
    } else if (d.t === 'declined') {
      if (from === ownerSeat) { toast('The host said no to that game.', 3500); coop.waitingApproval = false; refreshParty(); }
    } else if (d.t === 'begin') {
      if (from !== ownerSeat) return;
      var game = PARTY.cleanGame(d.game, P, DUEL);
      var ros = Array.isArray(d.roster) ? d.roster.filter(function (s, i, a) { return Number.isInteger(s) && P.members[s] && a.indexOf(s) === i; }) : [];
      if (!game || ros.length < 2 || ros[0] !== ownerSeat) return;
      startGame({ game: game, seed: d.seed >>> 0, base: d.base | 0, roster: ros, teams: Array.isArray(d.teams) ? d.teams : null });
    } else if (d.t === 'back') {
      if (coop.inRound && coop.roster.indexOf(from) >= 0) endRound(memberName(from) + ' went back to the party.');
    } else if (d.t === 'adm') {
      if (!inNet()) return;
      if (d.op === 'run' && run) { run.lives = Math.max(0, Math.min(99, d.lives | 0)); run.tanksDestroyed = Math.max(0, Math.min(9999, d.kills | 0)); run.medal = CAMP.medalFor(run.tanksDestroyed); markCheated(); }
      else if (d.op === 'jump' && run && from === ownerSeat) { markCheated(); run.missionNo = Math.max(1, Math.min(CONFIG.missions.total, d.n | 0)); run.killedSpawns = []; beginMission(); }
    } else if (!inNet()) {
      return;
    } else if (d.t === 'next') {
      // the host and any co-host can send everybody to the next mission
      if (run && (from === ownerSeat || PARTY.canChooseGame(coop.party, from))) beginMission();
    } else if (d.t === 'ready') {
      var s = coop.roster.indexOf(from);
      if (s >= 0 && Number.isInteger(d.a)) { (coop.peerReady[d.a] = coop.peerReady[d.a] || {})[s] = true; coopTryGo(); }
    } else if (d.t === 'dpick') {
      var sl = coop.roster.indexOf(from);
      if (duel && duel.setup && sl >= 0 && Number.isInteger(d.n)) { (duel.picks[d.n] = duel.picks[d.n] || {})[sl] = DUEL.cleanPicks(d.list, duel.setup.points, DUEL.maxAllies(duel.setup)); tryStartRound(); }
    } else if ((d.t === 'in' || d.t === 'h' || d.t === 'rs' || d.t === 'st') && d.a === coop.attempt && coop.ls) {
      var fs = coop.roster.indexOf(from);
      if (fs >= 0) coop.ls.receive(d, fs);
    }
  }

  /* ---------- the party screen ---------- */
  function showParty() {
    $('partyCode').textContent = coop.code || '-----';
    $('netLeaveBox').style.display = 'none'; setNote(null);
    refreshParty(); show('party');
  }
  function partyButton(label, cls, fn) { var b = document.createElement('button'); b.className = 'abtn' + (cls ? ' ' + cls : ''); b.textContent = label; b.onclick = function () { AUD.play('click'); fn(); }; return b; }
  function refreshParty() {
    if (!coop || !coop.party) return;
    var P = coop.party, box = $('partyRoster'), me = coop.seat, owner = isOwner(), chooser = canChoose(), list = PARTY.roster(P), i;
    box.innerHTML = '';
    list.forEach(function (seat) {
      var mem = P.members[seat], card = document.createElement('div'); card.className = 'pcard' + (seat === me ? ' me' : '');
      card.appendChild(avatarCanvas(mem.avatar, 64));
      var nm = document.createElement('div'); nm.className = 'nm'; nm.textContent = mem.name + (seat === me ? ' (you)' : ''); card.appendChild(nm);
      var bd = document.createElement('div'); bd.className = 'bd'; bd.textContent = PARTY.isOwner(P, seat) ? 'HOST' : PARTY.isCohost(P, seat) ? 'CO-HOST' : ''; card.appendChild(bd);
      if (seat === me) { var pe = partyButton('Edit profile', '', function () { openProfile('party'); }); card.appendChild(pe); }
      if (owner && seat !== me) {
        card.appendChild(partyButton('Make host', '', function () {
          if (!PARTY.giveOwner(P, me, seat)) return;
          psend({ t: 'party', p: PARTY.pack(P) }); coop.conn.send({ t: 'owner', seat: seat }); coop.proposal = null; refreshParty(); toast(mem.name + ' is the host now.');
        }));
        card.appendChild(partyButton(PARTY.isCohost(P, seat) ? 'Remove co-host' : 'Make co-host', '', function () { PARTY.setCohost(P, me, seat, !PARTY.isCohost(P, seat)); broadcastParty(); }));
        card.appendChild(partyButton('Remove', 'red', function () { coop.conn.send({ t: 'kick', seat: seat }); }));
      }
      if (chooser) {
        var tm = document.createElement('div'); tm.className = 'team';
        ['player', 'enemy'].forEach(function (team, k) {
          var tb = document.createElement('button'); tb.textContent = k === 0 ? 'A' : 'B';
          var cur = P.teams[seat] || (list.indexOf(seat) % 2 === 0 ? 'player' : 'enemy');
          tb.className = (cur === team ? 'on ' : '') + (k === 0 ? 'a' : 'b');
          tb.onclick = function () { AUD.play('click'); if (owner) { PARTY.setTeam(P, me, seat, team); broadcastParty(); } else psend({ t: 'team', seat: seat, team: team }, P.owner); };
          tm.appendChild(tb);
        });
        card.appendChild(tm);
      }
      box.appendChild(card);
    });
    for (i = list.length; i < 4; i++) { var e = document.createElement('div'); e.className = 'pcard empty'; e.textContent = 'Waiting for a player...'; box.appendChild(e); }
    // what the owner has to approve
    var pr = $('partyProposal'); pr.className = ''; pr.innerHTML = '';
    if (owner && coop.proposal) {
      pr.className = 'show';
      var t = document.createElement('div'); t.textContent = memberName(coop.proposal.from) + ' wants to start: ' + gameLabel(coop.proposal.game); pr.appendChild(t);
      var ok = partyButton('Approve and start', '', function () { var g = coop.proposal.game; coop.proposal = null; launchGame(g); });
      var no = partyButton('Decline', 'red', function () { psend({ t: 'declined' }, coop.proposal.from); coop.proposal = null; refreshParty(); });
      ok.style.display = no.style.display = 'inline-block'; ok.style.margin = no.style.margin = '6px 6px 0';
      pr.appendChild(ok); pr.appendChild(no);
    }
    var msg = '';
    if (P.phase === 'playing' && !inNet()) msg = 'A game is running. You will be back in the party when it ends.';
    else if (list.length < 2) msg = owner ? 'Share the code. You need at least 2 players.' : 'Waiting for more players...';
    else if (owner) msg = 'Press Choose Game to pick what to play. Click A or B to set teams for 1v1.';
    else if (chooser) msg = coop.waitingApproval ? 'Waiting for the host to approve your game...' : 'You are a co-host. Pick a game and the host approves it.';
    else msg = 'Waiting for the host to pick a game...';
    $('partyMsg').textContent = msg;
    $('b-party-choose').style.display = chooser && P.phase !== 'playing' ? '' : 'none';
    $('b-party-choose').disabled = list.length < 2;
  }
  $('b-party-leave').onclick = function () { AUD.play('back'); coopClose(); show('coop'); coopMsg(''); };
  $('b-party-choose').onclick = function () { AUD.play('click'); openGameMenu(); };

  /* ---------- choosing a game ---------- */
  function gameLabel(g) {
    if (g.kind === 'coop') return 'Co-op Levels';
    if (g.kind === 'coopPick') return 'Co-op Pick Tanks';
    var s = g.setup, M = DUEL.MODES[s.mode];
    return M.name + ' on ' + (s.layout ? 'a custom map' : DUEL.MAPS[s.map].name) + ', ' + (M.roundsFixed ? M.rounds : s.rounds) + ' rounds';
  }
  var dsetup = null;      // the 1v1 settings being chosen: { cfg, lastMap, layout, useLayout }
  var ptank = null;       // start tank picked for each seat in Co-op Pick Tanks
  function openGameMenu() {
    if (!coop || !coop.party || PARTY.seats(coop.party).length < 2) { toast('You need at least 2 players.'); return; }
    var box = $('gameList'); box.innerHTML = '';
    function add(label, info, fn) {
      var b = document.createElement('button'); b.className = 'btn'; b.innerHTML = '<span></span><span class="sub"></span>';
      b.firstChild.textContent = label; b.lastChild.textContent = info; b.onclick = function () { AUD.play('click'); fn(); }; box.appendChild(b);
    }
    add(PARTY.KINDS.coop.name, PARTY.KINDS.coop.info, function () { finishGame({ kind: 'coop' }); });
    add(PARTY.KINDS.coopPick.name, PARTY.KINDS.coopPick.info, openTankPicks);
    Object.keys(DUEL.MODES).forEach(function (k) {
      var M = DUEL.MODES[k];
      add('1v1: ' + M.name.replace(/^Classic 1v1$/, 'Classic'), M.info, function () { openDuelSetup(k); });
    });
    show('pgame');
  }
  $('b-pgame-back').onclick = function () { AUD.play('back'); showParty(); };
  // The owner starts a game at once. A co-host sends it to the owner, who has to approve it.
  function finishGame(g) {
    if (isOwner()) { launchGame(g); return; }
    var clean = PARTY.cleanGame(g, coop.party, DUEL); if (!clean) { toast('That game cannot start now.'); return; }
    psend({ t: 'propose', game: clean }, coop.party.owner);
    coop.waitingApproval = true; showParty(); toast('Sent to the host to approve.', 2500);
  }
  function launchGame(g) {
    var P = coop.party, clean = PARTY.cleanGame(g, P, DUEL);
    if (!clean) { toast('You need at least 2 players.'); return; }
    var roster = PARTY.roster(P), teams = clean.kind === 'duel' ? PARTY.teamList(P, roster) : null;
    var msg = { t: 'begin', game: clean, seed: newSeed(), base: coop.attempt + 10, roster: roster, teams: teams };
    P.phase = 'playing'; psend({ t: 'party', p: PARTY.pack(P) });
    psend(msg);
    startGame({ game: clean, seed: msg.seed, base: msg.base, roster: roster, teams: teams });
  }
  function startGame(d) {
    var P = coop.party, g = d.game;
    P.phase = 'playing'; coop.waitingApproval = false;
    coop.roster = d.roster.slice(); coop.slot = coop.roster.indexOf(coop.seat); coop.game = g; coop.attempt = d.base;
    coop.names = coop.roster.map(memberName);
    if (coop.slot < 0) { coop.inRound = false; refreshParty(); show('party'); return; }   // came in late: wait in the party
    coop.inRound = true; coop.peerReady = {}; coop.go = false; coop.meReady = false;
    statSec = 0; paused = false;
    $('banner').classList.remove('show');
    if (g.kind === 'duel') {
      duel = duelNew(); duel.teams = DUEL.cleanTeams(d.teams, coop.roster.length); duel.counter = coop.duelCounter;
      duelBeginMatch(g.setup, d.seed); duelNextStage();
    } else {
      var types = null;
      if (g.kind === 'coopPick') { types = {}; coop.roster.forEach(function (seat, i) { types[i] = g.types[seat]; }); }
      run = CAMP.newRun({ mode: 'campaign', seed: d.seed >>> 0, coop: true, slots: coop.roster.length, types: types });
      beginMission();
    }
  }
  // Back to the party screen: after a game, or when somebody leaves the game.
  function backToParty(notify) { if (!coop) return; if (notify) psend({ t: 'back' }); endRound(''); }
  function endRound(msg) {
    if (!coop) return;
    clearTimeout(duelTimer); clearTimeout(introTimer); clearTimeout(failTimer);
    flushStatTime(); persist();
    coop.inRound = false; coop.go = false; coop.meReady = false; coop.ls = null; coop.roster = []; coop.waitingApproval = false;
    duel = null; run = null; sim = null; paused = false; applied = false;
    setNote(null); $('netLeaveBox').style.display = 'none'; $('banner').classList.remove('show');
    document.body.classList.remove('playing'); AUD.setLayers({}); AUD.startMusic('menu');
    ensureMenuScene();
    coop.party.phase = 'lobby';
    if (isOwner()) psend({ t: 'party', p: PARTY.pack(coop.party) });
    showParty(); if (msg) toast(msg, 4000);
  }

  // Co-op Pick Tanks: choose the start tank of every player
  function openTankPicks() {
    var P = coop.party; ptank = {};
    PARTY.seats(P).forEach(function (s) { ptank[s] = 'player'; });
    paintTankPicks(); show('ptank');
  }
  function paintTankPicks() {
    var P = coop.party, box = $('tankRows'); box.innerHTML = '';
    PARTY.roster(P).forEach(function (seat) {
      var row = document.createElement('div'); row.className = 'trow';
      var who = document.createElement('div'); who.className = 'who'; who.appendChild(avatarCanvas(P.members[seat].avatar, 36));
      var nm = document.createElement('span'); nm.textContent = P.members[seat].name; who.appendChild(nm); row.appendChild(who);
      PARTY.PICKABLE.forEach(function (type) {
        var b = document.createElement('button'); b.className = 'pick' + (ptank[seat] === type ? ' on' : ''); b.appendChild(tankIcon(type, 44));
        b.title = type === 'player' ? 'Normal blue tank' : CONFIG.enemies[type].name;
        b.onclick = function () { AUD.play('click'); ptank[seat] = type; paintTankPicks(); };
        row.appendChild(b);
      });
      box.appendChild(row);
    });
  }
  $('b-ptank-go').onclick = function () { AUD.play('click'); finishGame({ kind: 'coopPick', types: copy(ptank) }); };
  $('b-ptank-back').onclick = function () { AUD.play('back'); openGameMenu(); };
  $('b-coop').onclick = function () { AUD.play('click'); openCoop(); };
  $('b-coop-host').onclick = function () { AUD.play('click'); coopConnect('host'); };
  $('b-coop-join').onclick = function () { AUD.play('click'); coopConnect('guest'); };
  $('b-coop-back').onclick = function () { AUD.play('back'); if (coop) coopClose(); goMenu(); };
  $('coopJoinCode').addEventListener('keydown', function (e) { if (e.code === 'Enter') coopConnect('guest'); });
  $('b-net-leave').onclick = function () { AUD.play('back'); backToParty(true); };

  /* ---------- 1v1 and team games ---------- */
  function duelNew() { return { setup: null, match: null, counter: 0, seed: 1, final: [], picks: {}, draft: null, teams: [] }; }
  function myTeamIdx() { return duel && duel.teams[coop.slot] === 'enemy' ? 1 : 0; }
  function teamGame() { return duel && duel.teams.length > 2; }
  function openDuelSetup(mode) {
    var M = DUEL.MODES[mode], last = dsetup ? dsetup.lastMap : 0;
    dsetup = { cfg: { mode: mode, map: last, rounds: M.rounds, points: 10, draft: M.points, mines: true, admin: !!(dsetup && dsetup.cfg && dsetup.cfg.admin) }, lastMap: last, layout: dsetup ? dsetup.layout : null, useLayout: false, page: Math.floor(last / DUEL.PER_PAGE) };
    refreshMapScreen(); show('dmap');
  }

  // map screen: sliders on top, map cards below, four pages of eight
  var thumbCache = {};
  function drawThumb(c, m) {
    var k = 8, x, y, g = c.getContext('2d');
    c.width = DUEL.IW * k; c.height = DUEL.IH * k;
    for (y = 0; y < DUEL.IH; y++) for (x = 0; x < DUEL.IW; x++) {
      var v = m.walls[(y + 1) * m.w + x + 1];
      g.fillStyle = v === 1 ? '#b9833f' : v === 3 ? '#5d6671' : v === 2 ? '#1c1a20' : ((x + y) % 2 ? '#9aa5b1' : '#a2adb9');
      g.fillRect(x * k, y * k, k, k);
    }
    [['#2a5bd7', m.spawns[0]], ['#d93a3a', m.spawns[1]]].forEach(function (p) {
      g.fillStyle = p[0]; g.beginPath(); g.arc((p[1].x - 1) * k, (p[1].y - 1) * k, k * 0.9, 0, Math.PI * 2); g.fill();
    });
  }
  function paintMapCards() {
    var box = $('dmaps'); box.innerHTML = '';
    var first = dsetup.page * DUEL.PER_PAGE, i;
    for (i = first; i < first + DUEL.PER_PAGE && i < DUEL.MAPS.length; i++) {
      (function (i) {
        var b = document.createElement('button'); b.className = 'mapcard' + (!dsetup.useLayout && dsetup.cfg.map === i ? ' on' : '');
        var c = document.createElement('canvas');
        if (!thumbCache[i]) { thumbCache[i] = document.createElement('canvas'); drawThumb(thumbCache[i], DUEL.buildMap(i)); }
        c.width = thumbCache[i].width; c.height = thumbCache[i].height; c.getContext('2d').drawImage(thumbCache[i], 0, 0);
        b.appendChild(c); b.appendChild(document.createTextNode(DUEL.MAPS[i].name));
        b.onclick = function () { AUD.play('click'); dsetup.cfg.map = i; dsetup.lastMap = i; dsetup.useLayout = false; refreshMapScreen(); };
        box.appendChild(b);
      })(i);
    }
    paintEditorBtn();
    $('dm-page').textContent = dsetup.useLayout ? 'Using your own map. Click any map to switch back.' : 'Page ' + (dsetup.page + 1) + ' of ' + DUEL.PAGES;
  }
  function markSeg(el, val) { Array.prototype.forEach.call(el.children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === String(val)); }); }
  // Every mode can use your own map. The button sits on the first page of maps (and on every page in Custom mode).
  function paintEditorBtn() {
    var M = DUEL.MODES[dsetup.cfg.mode];
    $('b-dm-editor').style.display = (M.custom || dsetup.page === 0) ? '' : 'none';
    $('b-dm-editor').textContent = dsetup.layout ? 'Edit My Map' : 'Custom Map';
  }
  function refreshMapScreen() {
    var c = dsetup.cfg, M = DUEL.MODES[c.mode], L = c.admin ? DUEL.ADMIN_LIMITS : DUEL.LIMITS;
    $('dm-rounds').max = L.rounds[1]; $('dm-points').max = L.points[1];
    c.rounds = Math.min(c.rounds, L.rounds[1]); c.points = Math.min(c.points, L.points[1]);
    $('dm-rounds-row').style.display = M.roundsFixed ? 'none' : '';
    $('dm-points-row').style.display = M.pointsOption && c.draft !== 'off' ? '' : 'none';
    $('dm-draft-row').style.display = M.custom ? '' : 'none';
    $('dm-mines-row').style.display = M.custom ? '' : 'none';
    paintEditorBtn();
    $('b-dm-admin').textContent = c.admin ? 'ADMIN ON' : 'ADMIN';
    $('b-dmap-go').textContent = isOwner() ? 'Start' : 'Send to Host';
    $('dm-rounds').value = c.rounds; $('dm-rounds-v').textContent = c.rounds;
    $('dm-points').value = c.points; $('dm-points-v').textContent = c.points;
    markSeg($('dm-draft'), c.draft); markSeg($('dm-mines'), c.mines ? 1 : 0); paintMapCards(); paintSliders();
  }
  $('dm-rounds').addEventListener('input', function (e) { dsetup.cfg.rounds = +e.target.value; $('dm-rounds-v').textContent = e.target.value; });
  $('dm-points').addEventListener('input', function (e) { dsetup.cfg.points = +e.target.value; $('dm-points-v').textContent = e.target.value; });
  Array.prototype.forEach.call($('dm-draft').children, function (b) { b.onclick = function () { AUD.play('click'); dsetup.cfg.draft = b.getAttribute('data-v'); refreshMapScreen(); }; });
  Array.prototype.forEach.call($('dm-mines').children, function (b) { b.onclick = function () { AUD.play('click'); dsetup.cfg.mines = b.getAttribute('data-v') === '1'; refreshMapScreen(); }; });
  $('b-dm-prev').onclick = function () { AUD.play('click'); dsetup.page = (dsetup.page + DUEL.PAGES - 1) % DUEL.PAGES; paintMapCards(); };
  $('b-dm-next').onclick = function () { AUD.play('click'); dsetup.page = (dsetup.page + 1) % DUEL.PAGES; paintMapCards(); };
  $('b-dm-editor').onclick = function () { AUD.play('click'); openEditor(); };
  $('b-dmap-back').onclick = function () { AUD.play('back'); openGameMenu(); };
  $('b-dm-admin').onclick = function () {
    AUD.play('click');
    if (dsetup.cfg.admin) { dsetup.cfg.admin = false; refreshMapScreen(); return; }
    openAdmin('dmap');
  };
  $('b-dmap-go').onclick = function () {
    AUD.play('click');
    var cfg = copy(dsetup.cfg); if (dsetup.useLayout && dsetup.layout) cfg.layout = dsetup.layout;
    finishGame({ kind: 'duel', setup: DUEL.normalizeSetup(cfg) });
  };

  /* ---------- map editor (Custom mode) ---------- */
  var ed = null, edDown = false, EDT = 32;
  var ED_TOOLS = [['oak', 'Oak block'], ['stone', 'Stone block'], ['pit', 'Pit'], ['erase', 'Erase'], ['a', 'Start 1'], ['b', 'Start 2'], ['unit', 'Place tank'], ['unitErase', 'Remove tank']];
  function edBlank() { ed.rows = []; for (var y = 0; y < DUEL.IH; y++) ed.rows.push(new Array(DUEL.IW).fill('.')); ed.a = [1, 1]; ed.b = [DUEL.IW - 2, DUEL.IH - 2]; ed.units = []; }
  function openEditor() {
    ed = { rows: [], a: [1, 1], b: [20, 12], units: [], tool: 'oak', type: 'red', side: 0 };
    if (dsetup.layout) { ed.rows = dsetup.layout.rows.map(function (r) { return r.split(''); }); ed.a = dsetup.layout.a.slice(); ed.b = dsetup.layout.b.slice(); ed.units = dsetup.layout.units.map(function (u) { return u.slice(); }); }
    else edBlank();
    $('edName').value = ''; paintEdTools(); drawEditor(); show('editor');
  }
  function paintEdTools() {
    var box = $('edTools'); box.innerHTML = '';
    ED_TOOLS.forEach(function (t) {
      var b = document.createElement('button'); b.className = 'abtn' + (ed.tool === t[0] ? ' on' : ''); b.textContent = t[1];
      b.onclick = function () { AUD.play('click'); ed.tool = t[0]; paintEdTools(); };
      box.appendChild(b);
    });
    var tb = $('edTanks'); tb.innerHTML = '';
    DUEL.ORDER.forEach(function (type) {
      var b = document.createElement('button'); b.className = 'pick' + (ed.type === type ? ' on' : ''); b.appendChild(tankIcon(type, 32)); b.title = CONFIG.enemies[type].name;
      b.onclick = function () { AUD.play('click'); ed.type = type; ed.tool = 'unit'; paintEdTools(); };
      tb.appendChild(b);
    });
    drawEdFlag();
  }
  // The flag shows which side the tanks you place will fight for. Click it to switch.
  function drawEdFlag() {
    var c = $('edFlag'), g = c.getContext('2d'), col = ed.side === 0 ? '#2a5bd7' : '#d93a3a';
    g.clearRect(0, 0, c.width, c.height);
    g.fillStyle = '#3f2c15'; g.fillRect(9, 3, 4, 29);
    g.fillStyle = col; g.beginPath(); g.moveTo(13, 4); g.lineTo(40, 11); g.lineTo(13, 19); g.closePath(); g.fill();
    g.strokeStyle = '#fff3d6'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff'; g.font = '800 11px "Trebuchet MS", Verdana, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(ed.side + 1), 22, 11);
  }
  $('b-ed-flag').onclick = function () { AUD.play('click'); ed.side = ed.side ? 0 : 1; ed.tool = 'unit'; paintEdTools(); };
  function unitAt(x, y) { for (var i = 0; i < ed.units.length; i++) if (ed.units[i][2] === x && ed.units[i][3] === y) return i; return -1; }
  function isStart(x, y) { return (ed.a[0] === x && ed.a[1] === y) || (ed.b[0] === x && ed.b[1] === y); }
  function edPaint(x, y) {
    if (x < 0 || y < 0 || x >= DUEL.IW || y >= DUEL.IH) return;
    var t = ed.tool, ui = unitAt(x, y);
    if (t === 'oak' || t === 'stone' || t === 'pit') {
      if (isStart(x, y) || ui >= 0) return;
      ed.rows[y][x] = t === 'oak' ? '+' : t === 'stone' ? '#' : 'o';
    } else if (t === 'erase') { ed.rows[y][x] = '.'; if (ui >= 0) ed.units.splice(ui, 1); }
    else if (t === 'a' || t === 'b') {
      var other = t === 'a' ? ed.b : ed.a;
      if (other[0] === x && other[1] === y) return;
      ed.rows[y][x] = '.'; if (ui >= 0) ed.units.splice(ui, 1);
      if (t === 'a') ed.a = [x, y]; else ed.b = [x, y];
    } else if (t === 'unit') {
      if (ed.rows[y][x] !== '.' || isStart(x, y)) return;
      if (ui >= 0) ed.units.splice(ui, 1);
      if (ed.units.length >= 40) { toast('That is the most tanks a map can have.'); return; }
      ed.units.push([ed.side, ed.type, x, y]);
    } else if (t === 'unitErase') { if (ui >= 0) ed.units.splice(ui, 1); }
    drawEditor();
  }
  function drawEditor() {
    var c = $('edCanvas'), g = c.getContext('2d'), x, y, S = EDT;
    g.imageSmoothingEnabled = false;
    for (y = 0; y < DUEL.IH; y++) for (x = 0; x < DUEL.IW; x++) {
      g.fillStyle = (x + y) % 2 ? '#9aa5b1' : '#a2adb9'; g.fillRect(x * S, y * S, S, S);
      var ch = ed.rows[y][x];
      if (ch !== '.') g.drawImage(ART.tileCanvas(ch === '+' ? 'oak' : ch === '#' ? 'stone' : 'pit'), x * S, y * S, S, S);
    }
    [[ed.a, '#2a5bd7', '1'], [ed.b, '#d93a3a', '2']].forEach(function (s) {
      g.fillStyle = s[1]; g.beginPath(); g.arc(s[0][0] * S + S / 2, s[0][1] * S + S / 2, S * 0.42, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#fff'; g.font = '800 18px "Trebuchet MS", Verdana, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s[2], s[0][0] * S + S / 2, s[0][1] * S + S / 2 + 1);
    });
    ed.units.forEach(function (u) {
      var cx = u[2] * S + S / 2, cy = u[3] * S + S / 2;
      ART.drawTank(g, { type: u[1], slot: 0 }, cx, cy, 0, -0.6, 0, 1, S / 48 * 0.92);
      g.strokeStyle = u[0] === 0 ? '#5b8cff' : '#ff6a5a'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, S * 0.5, 0, Math.PI * 2); g.stroke();
    });
  }
  function edCell(e) { var c = $('edCanvas'), r = c.getBoundingClientRect(); return [Math.floor((e.clientX - r.left) / r.width * DUEL.IW), Math.floor((e.clientY - r.top) / r.height * DUEL.IH)]; }
  $('edCanvas').addEventListener('mousedown', function (e) { if (e.button !== 0) return; edDown = true; var p = edCell(e); edPaint(p[0], p[1]); });
  $('edCanvas').addEventListener('mousemove', function (e) { if (!edDown) return; if (['unit', 'a', 'b'].indexOf(ed.tool) >= 0) return; var p = edCell(e); edPaint(p[0], p[1]); });
  window.addEventListener('mouseup', function () { edDown = false; });
  // Saved maps: up to SAVE.MAX_MAPS, kept in the save file for good.
  function edLayoutNow() { return { rows: ed.rows.map(function (r) { return r.join(''); }), a: ed.a, b: ed.b, units: ed.units }; }
  function paintSavedMaps() {
    var box = $('mmSlots'); box.innerHTML = '';
    $('mmTitle').textContent = 'MY MAPS (' + save.maps.length + ' OF ' + SAVE.MAX_MAPS + ')';
    for (var i = 0; i < SAVE.MAX_MAPS; i++) {
      var m = save.maps[i], d = document.createElement('div');
      if (!m) { d.className = 'empty'; d.textContent = 'Empty'; box.appendChild(d); continue; }
      d.className = 'slot';
      var ld = document.createElement('button'); ld.className = 'abtn load'; ld.textContent = m.name; ld.title = 'Load ' + m.name;
      var cd = document.createElement('button'); cd.className = 'abtn code'; cd.textContent = 'Code'; cd.title = 'Copy the code for ' + m.name + ' to share it';
      var dl = document.createElement('button'); dl.className = 'abtn red del'; dl.textContent = 'X'; dl.title = 'Delete ' + m.name;
      (function (idx) {
        cd.onclick = function () {
          var code = MC.encode(save.maps[idx].layout); if (!code) return;
          AUD.play('click'); $('mmCode').value = code;
          ACH.setFlag(save, 'shared'); persist(); checkAch();
          var done = function (ok) { toast(ok ? 'Code copied. Send it to a friend.' : 'Code is in the box. Copy it from there.', 2200); if (!ok) { $('mmCode').focus(); $('mmCode').select(); } };
          try { navigator.clipboard.writeText(code).then(function () { done(true); }, function () { done(false); }); } catch (e) { done(false); }
        };
        ld.onclick = function () {
          AUD.play('click'); var mm = save.maps[idx];
          ed.rows = mm.layout.rows.map(function (r) { return r.split(''); }); ed.a = mm.layout.a.slice(); ed.b = mm.layout.b.slice();
          ed.units = mm.layout.units.map(function (u) { return u.slice(); });
          $('edName').value = mm.name; paintEdTools(); drawEditor(); show('editor'); toast('Loaded ' + mm.name);
        };
        dl.onclick = function () {
          var nm = save.maps[idx].name;
          if (dl.getAttribute('data-sure') !== '1') { dl.setAttribute('data-sure', '1'); dl.textContent = 'Sure?'; setTimeout(function () { dl.setAttribute('data-sure', ''); dl.textContent = 'X'; }, 2500); return; }
          AUD.play('back'); SAVE.deleteMap(save, idx); persist(); paintSavedMaps(); toast('Deleted ' + nm);
        };
      })(i);
      d.appendChild(ld); d.appendChild(cd); d.appendChild(dl); box.appendChild(d);
    }
  }
  $('b-ed-save').onclick = function () {
    var r = SAVE.saveMap(save, $('edName').value, edLayoutNow());
    if (r === 'full') { AUD.play('back'); toast('You can save up to ' + SAVE.MAX_MAPS + ' maps. Delete one first.'); return; }
    if (r === 'bad') { AUD.play('back'); toast('That map cannot be saved.'); return; }
    AUD.play('click'); ACH.setFlag(save, 'mapSaved'); if (save.maps.length >= SAVE.MAX_MAPS) ACH.setFlag(save, 'mapsFull'); persist(); checkAch();
    toast(r === 'replaced' ? 'Map replaced' : 'Map saved');
  };
  $('b-ed-load').onclick = function () { AUD.play('click'); paintSavedMaps(); show('mymaps'); };
  $('b-mm-import').onclick = function () {
    var lay = MC.decode($('mmCode').value);
    if (!lay) { AUD.play('back'); toast('That is not a good map code. Check that you copied all of it.', 2400); return; }
    AUD.play('click');
    ed.rows = lay.rows.map(function (r) { return r.split(''); }); ed.a = lay.a.slice(); ed.b = lay.b.slice(); ed.units = lay.units.map(function (u) { return u.slice(); });
    $('edName').value = ''; $('mmCode').value = ''; paintEdTools(); drawEditor(); show('editor');
    toast('Map imported. Press Save Map to keep it.', 2400);
  };
  $('b-mm-blank').onclick = function () { AUD.play('click'); edBlank(); $('edName').value = ''; paintEdTools(); drawEditor(); show('editor'); };
  $('b-mm-back').onclick = function () { AUD.play('back'); show('editor'); };
  $('b-ed-cancel').onclick = function () { AUD.play('back'); refreshMapScreen(); show('dmap'); };
  $('b-ed-done').onclick = function () {
    var lay = DUEL.cleanLayout({ rows: ed.rows.map(function (r) { return r.join(''); }), a: ed.a, b: ed.b, units: ed.units });
    if (!lay) { toast('That map cannot be used.'); return; }
    AUD.play('click'); dsetup.layout = lay; dsetup.useLayout = true; refreshMapScreen(); show('dmap');
  };

  /* ---------- drafts, rounds and scores ---------- */
  function duelBeginMatch(setup, seed) {
    duel.setup = setup; duel.seed = seed; duel.match = DUEL.newMatch(setup);
    duel.final = []; duel.picks = {}; duel.draft = null;
  }
  function duelNextStage() {
    var idx = duel.match.played;
    if (DUEL.needsDraft(duel.setup, idx)) openDraft(idx); else startDuelRound();
  }
  var shopBtns = {};
  (function buildShop() {
    var box = $('dd-shop');
    DUEL.ORDER.forEach(function (type) {
      var b = document.createElement('button'); b.className = 'pick';
      b.appendChild(tankIcon(type, 60));
      var c = document.createElement('span'); c.className = 'cost'; c.textContent = DUEL.COSTS[type]; b.appendChild(c);
      b.onclick = function () {
        var d = duel && duel.draft; if (!d || d.sent) return;
        if (DUEL.costOf(d.mine) + DUEL.COSTS[type] > duel.setup.points || d.mine.length >= DUEL.maxAllies(duel.setup)) { AUD.play('back'); return; }
        AUD.play('click'); d.mine.push(type); renderDraft();
      };
      box.appendChild(b); shopBtns[type] = b;
    });
  })();
  function openDraft(idx) {
    duel.draft = { n: idx, mine: [], sent: false };
    $('b-dd-ready').disabled = false; $('dd-wait').textContent = '';
    renderDraft(); show('ddraft');
  }
  function renderDraft() {
    var d = duel.draft, left = duel.setup.points - DUEL.costOf(d.mine), max = DUEL.maxAllies(duel.setup);
    $('dd-points').textContent = 'Points left: ' + left;
    DUEL.ORDER.forEach(function (type) { shopBtns[type].classList.toggle('no', d.sent || DUEL.COSTS[type] > left || d.mine.length >= max); });
    var army = $('dd-army'); army.innerHTML = '';
    if (!d.mine.length) { var h = document.createElement('span'); h.className = 'hint'; h.textContent = 'Click a tank to add it'; army.appendChild(h); }
    d.mine.forEach(function (type, i) {
      var b = document.createElement('button'); b.className = 'pick';
      b.appendChild(tankIcon(type, 44));
      var c = document.createElement('span'); c.className = 'cost'; c.textContent = DUEL.COSTS[type]; b.appendChild(c);
      b.onclick = function () { if (d.sent) return; AUD.play('back'); d.mine.splice(i, 1); renderDraft(); };
      army.appendChild(b);
    });
  }
  $('b-dd-ready').onclick = function () {
    var d = duel && duel.draft; if (!d || d.sent) return;
    AUD.play('click'); d.sent = true; $('b-dd-ready').disabled = true; $('dd-wait').textContent = 'Waiting for the others...';
    renderDraft();
    var list = DUEL.cleanPicks(d.mine, duel.setup.points, DUEL.maxAllies(duel.setup));
    (duel.picks[d.n] = duel.picks[d.n] || {})[coop.slot] = list;
    coopSend({ t: 'dpick', n: d.n, list: list });
    tryStartRound();
  };
  function tryStartRound() {
    var d = duel && duel.draft;
    if (!d || !d.sent || screen !== 'ddraft') return;
    var got = duel.picks[d.n] || {}, final = [], s;
    for (s = 0; s < coop.roster.length; s++) { if (got[s] === undefined) return; final.push(got[s]); }
    duel.final = final; duel.draft = null;
    startDuelRound();
  }

  // colors: me is always blue. Team mates and opponents get the others.
  function assignColors() {
    var cols = [], n = coop.roster.length, s;
    for (s = 0; s < n; s++) cols.push(-1);
    cols[coop.slot] = 0;
    if (duel) {
      var used = { 0: 1 }, mates = [], foes = [];
      for (s = 0; s < n; s++) if (s !== coop.slot) (duel.teams[s] === duel.teams[coop.slot] ? mates : foes).push(s);
      mates.forEach(function (m) { [2, 3, 1].some(function (c) { if (!used[c]) { used[c] = 1; cols[m] = c; return true; } return false; }); });
      foes.forEach(function (f) { [1, 3, 2].some(function (c) { if (!used[c]) { used[c] = 1; cols[f] = c; return true; } return false; }); });
    } else {
      for (s = 0; s < n; s++) if (s !== coop.slot) cols[s] = s < coop.slot ? s + 1 : s;
    }
    coop.colors = cols;
  }

  function startDuelRound() {
    clearTimeout(duelTimer); clearTimeout(introTimer);
    paused = false;
    var counter = duel.counter, M = duel.match;
    sim = DUEL.createRound({ setup: duel.setup, side: DUEL.hostSide(counter), picks: duel.final, seed: (duel.seed + counter * 7919) >>> 0, humans: duel.teams });
    sim.cheats = { god: false, freezeAI: false, rapid: false, speed: 1 };
    coopNewAttempt(); assignColors();
    renderer.setMission(sim, duel.seed + counter);
    renderer.snapshot(sim);
    applied = false;
    var mine = M.wins[myTeamIdx()], theirs = M.wins[1 - myTeamIdx()];
    $('introMode').textContent = teamGame() ? 'TEAM BATTLE' : '1V1';
    $('introTitle').textContent = 'Round ' + (M.played + 1) + ' of ' + M.rounds;
    $('introName').textContent = duel.setup.layout ? 'Custom map' : DUEL.MAPS[duel.setup.map].name;
    $('introCount').textContent = teamGame() ? 'Your team ' + mine + '  :  ' + theirs + ' Other team' : 'You ' + mine + '  :  ' + theirs + ' Opponent';
    $('introIcons').innerHTML = ''; $('introReward').textContent = ''; $('introLives').textContent = '';
    fireHeld = fireLatch = mineLatch = false;
    show('intro'); AUD.play('intro'); AUD.setLayers({}); AUD.startMusic('menu');
    introTimer = setTimeout(startPlay, 2000);
  }

  function endDuelRound() {
    applied = true; document.body.classList.remove('playing');
    var res = sim.result, M = duel.match, mt = myTeamIdx(), st = save.stats;
    DUEL.recordRound(M, res); duel.counter++; coop.duelCounter = duel.counter;
    var winner = res === 'p0' ? 0 : res === 'p1' ? 1 : -1, won = winner === mt;
    STATS.recordDuelRound(st, won, winner < 0);
    var over = DUEL.isOver(M), mw = DUEL.matchWinner(M), team = teamGame();
    var title = over ? (mw < 0 ? 'DRAW' : mw === mt ? (team ? 'YOUR TEAM WINS!' : 'YOU WIN!') : (team ? 'YOUR TEAM LOSES' : 'YOU LOSE')) : (winner < 0 ? 'DRAW' : won ? 'ROUND WON' : 'ROUND LOST');
    $('ds-title').textContent = title;
    $('ds-score').textContent = (team ? 'Your team ' : 'You ') + M.wins[mt] + '  :  ' + M.wins[1 - mt] + (team ? ' Other team' : ' Opponent');
    $('ds-btns').style.display = over ? '' : 'none';
    $('b-ds-rematch').style.display = isOwner() ? '' : 'none';
    AUD.play(over ? (mw === mt ? 'missionClear' : 'gameOver') : (won ? 'missionClear' : 'tankDestroyed'));
    if (over) {
      STATS.recordDuelMatch(st, mw < 0 ? 'draw' : mw === mt ? 'win' : 'loss', coop.roster.length,
        (team ? 'Team battle (' + coop.roster.length + ' players): ' : '1v1: ') + (mw < 0 ? 'draw ' : mw === mt ? 'won ' : 'lost ') + M.wins[mt] + ' to ' + M.wins[1 - mt], Date.now());
    }
    flushStatTime(); persist(); checkAch();
    show('dscore');
    if (!over) { duelTimer = setTimeout(function () { if (duel && screen === 'dscore') duelNextStage(); }, 2600); }
  }
  $('b-ds-rematch').onclick = function () { AUD.play('click'); if (coop && coop.game) launchGame(coop.game); };
  $('b-ds-party').onclick = function () { AUD.play('back'); backToParty(true); };

  /* ---------- the online game loop ---------- */
  var admQueue = [];          // admin actions waiting to go out, one with each of my next commands
  function queueAdm(op) { admQueue.push(op); if (admQueue.length > 20) admQueue.shift(); }
  // Called from beginMission and startDuelRound: a fresh sync for this attempt.
  function coopNewAttempt() {
    coop.attempt++; coop.go = false; coop.meReady = false; coop.stalled = 0; coop.stallSec = 0; coop.introWait = 0;
    cheats.god = cheats.rapid = cheats.freezeAI = false; cheats.speed = 1;
    Object.keys(coop.peerReady).forEach(function (k) { if (Number(k) < coop.attempt) delete coop.peerReady[k]; });
    var mine = coop;
    coop.ls = new LS.Lockstep({
      slot: coop.slot, slots: coop.roster.length, delay: CONFIG.net.inputDelayTicks,
      send: function (msg, toSlot) { if (coop === mine) coopSend(msg, toSlot === undefined ? undefined : coop.roster[toSlot]); }
    });
  }
  function coopTryGo() {
    if (!coop || coop.go || !coop.meReady || screen !== 'intro') return;
    var r = coop.peerReady[coop.attempt] || {};
    for (var s = 0; s < coop.roster.length; s++) if (s !== coop.slot && !r[s]) return;
    coop.go = true; setNote(null); startPlay();
  }
  function coopStep(simArg, cmds, replay) {
    sim = simArg;
    renderer.snapshot(sim);
    SIM.step(sim, cmds);
    if (replay) return;
    renderer.fx(sim.events, sim);
    playEvents(sim.events);
    STATS.addEvents(save.stats.multi, sim.events, coop.slot);
    if (++layerCheck % 10 === 0) AUD.setLayers(aliveTypes());
    if (sim.done && !applied && inNetScreen()) { if (duel) endDuelRound(); else endAttempt(); }
  }
  var NEUTRAL_CMD = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
  function inNetScreen() { return screen === 'play' || screen === 'pause' || ((screen === 'pin' || screen === 'admin') && adminFrom === 'pause'); }
  function coopFrame(dt) {
    acc += dt;
    var n = 0, resyncs = coop.ls.stats.resyncs;
    while (acc >= 1 / 60 && n < 5 && coop && coop.go && inNetScreen()) {
      if (!sim.done && coop.ls.ahead(sim.tick) < CONFIG.net.inputDelayTicks + 12) {
        var c = screen === 'play' ? buildCommand() : copy(NEUTRAL_CMD);
        if (admQueue.length) c.adm = admQueue.shift();
        coop.ls.sample(c);
        fireLatch = false; mineLatch = false;
      }
      var before = sim.tick;
      sim = coop.ls.pump(sim, coopStep, 2);
      coop.stalled = (sim.tick === before && !sim.done) ? coop.stalled + 1 : 0;
      acc -= 1 / 60; n++;
    }
    if (n === 5) acc = 0;
    if (!coop) return;
    if (coop.ls.stats.resyncs !== resyncs) { renderer.refreshArena(sim); renderer.snapshot(sim); }
    // Only say we are waiting when the game really is stuck, for example when somebody tabs out or quits.
    coop.stallSec = coop.stalled > 0 ? (coop.stallSec || 0) + dt : 0;
    setNote(coop.stallSec > 1 ? 'Waiting for the other player...' : null);
    $('netLeaveBox').style.display = coop.stallSec >= 10 ? 'block' : 'none';
  }

  /* ---------- main loop ---------- */
  // Frame rate limiter: draws only when the next frame is due (0 means as fast as the screen goes).
  var capDue = 0;
  // Moves the game forward by the real time that passed. It does not draw, so it can also run
  // while the window is hidden or minimized, and the other players never have to wait for us.
  function advance(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (screen === 'play' && !paused && !(run && run.tutorial)) statSec += dt;
    if (statSec > 20) flushStatTime();
    if (coop && coop.inRound && !coop.go && screen === 'intro' && coop.meReady) {
      // everyone else is still loading, or has left: say so after a moment and offer the way out
      coop.introWait += dt;
      setNote(coop.introWait > 1 ? 'Waiting for the other player...' : null);
      $('netLeaveBox').style.display = coop.introWait >= 10 ? 'block' : 'none';
    }
    if (coop && coop.go && inNetScreen()) {
      coopFrame(dt);
    } else if (screen === 'play') {
      acc += dt;
      var n = 0;
      while (acc >= 1 / 60 && n < 5 && screen === 'play') {
        stepWith(buildCommand());
        fireLatch = false; mineLatch = false;
        acc -= 1 / 60; n++;
      }
      if (n === 5) acc = 0;
    }
    return dt;
  }
  // When the window is hidden the browser stops calling frame(), so a timer keeps online games running.
  setInterval(function () { if (document.hidden && coop && coop.go) advance(performance.now()); }, 16);
  function colorOf(t) { var c = coop.colors[t.slot]; return c >= 0 ? c : 1; }
  function teamOf(t) { return duel.teams[t.slot] === duel.teams[coop.slot] ? 'mine' : 'theirs'; }
  function frame(now) {
    var cap = save.options.fpsCap;
    if (cap > 0) {
      var period = 1000 / cap;
      if (now + 1 < capDue) { requestAnimationFrame(frame); return; }
      capDue = (now - capDue > period) ? now + period : capDue + period;
    }
    var gap = Math.max(0.001, (now - lastT) / 1000);
    fps = fps * 0.92 + (1 / gap) * 0.08;
    var dt = advance(now);
    var t = now / 1000;
    if (lifeFlash > 0) lifeFlash--;
    var inGame = (screen === 'play' || screen === 'dscore' || screen === 'pause' || screen === 'clear' || screen === 'over' || screen === 'intro' || ((screen === 'pin' || screen === 'admin') && adminFrom === 'pause')) && sim;
    if (inGame) {
      var me = myTank();
      $('ready').classList.toggle('show', screen === 'play' && sim.freeze > 0);
      renderer.draw(sim, screen === 'play' ? Math.min(1, acc * 60) : 1, {
        mouse: mouse, time: t, crosshair: screen === 'play' || screen === 'pause',
        showFps: save.options.showFps, fps: fps, debug: debugOverlay, dim: screen !== 'play', youSlot: inNet() ? coop.slot : undefined,
        names: inNet() ? coop.names : undefined, colorOf: inNet() && coop.colors ? colorOf : undefined,
        teamOf: inNet() && duel ? teamOf : undefined, myTeam: inNet() && duel ? duel.teams[coop.slot] : undefined,
        hud: duel && duel.match ? { cheats: cheatText(), duel: { slot: coop.slot, teams: teamGame(), you: duel.match.wins[myTeamIdx()], opp: duel.match.wins[1 - myTeamIdx()], round: Math.min(duel.match.played + 1, duel.match.rounds), rounds: duel.match.rounds } } : { lives: run.lives, mission: hudMission, label: hudLabel, kills: run.tanksDestroyed + (applied ? 0 : sim.kills),
          nextReward: CAMP.nextReward(run), lifeFlash: lifeFlash, cheats: cheatText(),
          mines: Math.max(0, CONFIG.player.maxMines - SIM.countMines(sim, me.id)), minesMax: CONFIG.player.maxMines }
      });
    } else if (menuSim) {
      $('ready').classList.remove('show');
      menuSim.tanks.forEach(function (tk, i) { tk.turret = tk.team === 'player' ? -0.4 : Math.sin(t * 0.6 + i * 1.7) * 1.2 + (tk.x > 12 ? Math.PI : 0); });
      renderer.draw(menuSim, 1, { time: t, dim: true, showFps: save.options.showFps, fps: fps, debug: debugOverlay && screen === 'admin' });
    }
    requestAnimationFrame(frame);
  }

  /* ---------- boot ---------- */
  // The first rounds used to stutter while the browser compiled the game code. Playing a short
  // hidden round at startup gets that out of the way before anyone sees the menu.
  // It runs in small slices on a hidden canvas after the menu is up, and stops the moment a game starts.
  var warmMs = 0;
  function warmUp() {
    var t0 = performance.now(), ws, wr, i = 0, n = 0, phase = 0;
    try {
      ws = SIM.createState(LEVELS.getMission(111, 1), { freeze: 0, seed: 7 });
      ws.cheats = { god: true, freezeAI: false, rapid: true, speed: 1 };
      wr = new TK.Renderer(document.createElement('canvas'));
      wr.setMission(ws, 3); wr.snapshot(ws);
    } catch (e) { return; }
    function slice() {
      if (screen !== 'menu') return;
      var s0 = performance.now();
      try {
        while (performance.now() - s0 < 12) {
          if (phase === 0) {
            wr.snapshot(ws);
            SIM.step(ws, { 0: { moveX: Math.sin(i / 20), moveY: Math.cos(i / 30), aimAngle: i / 10, fire: i % 5 === 0, mine: i % 40 === 0 } });
            wr.fx(ws.events, ws);
            if (i % 3 === 0) wr.draw(ws, 0.5, { time: i / 60, crosshair: true, mouse: mouse, hud: { lives: 3, mission: 1, label: 'Mission 1', kills: 0, nextReward: 0, lifeFlash: 0, cheats: '', mines: 0, minesMax: 2 } });
            if (++i >= 300) phase = 1;
          } else {
            LEVELS.getMission(++n, 1);
            if (n >= CONFIG.missions.total) { warmMs = performance.now() - t0; return; }
          }
        }
      } catch (e) { return; }
      setTimeout(slice, 8);
    }
    setTimeout(slice, 400);
  }
  applyAudioOptions();
  loadOptionsUi();
  ensureMenuScene();
  updateMenu();
  show('menu');
  makeHold($('b-quit'), 3000, function () { api.quit(); });
  makeHold($('b-pause-quit'), 3000, function () { goMenu(); });
  makeHold($('b-dp-party'), 3000, function () { backToParty(true); });
  AUD.init(); AUD.startMusic('menu');
  requestAnimationFrame(frame);
  warmUp();

  // Debug hooks used by the automated screenshot tool and tests.
  window.__tanksDebug = {
    screen: function () { return screen; },
    startTutorial: function () { startTutorial(); }, tut: function () { return tut; }, startPractice: startPractice, startCampaign: startCampaign, openLevels: openLevels, openOptions: function () { loadOptionsUi(); show('options'); },
    skipIntro: startPlay, togglePause: togglePause, goMenu: goMenu,
    openDuelSetup: function (m) { openDuelSetup(m); },
    openEditor: function () { if (!dsetup) dsetup = { cfg: {}, layout: null, useLayout: false, page: 0 }; openEditor(); },
    advance: function (n, cmd) { for (var i = 0; i < n && sim && !sim.done; i++) stepWith(cmd || { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false }); },
    sim: function () { return sim; }, run: function () { return run; },
    setSave: function (s) { save = SAVE.sanitize(s); updateMenu(); },
    openAdmin: openAdmin, tryPin: function (v) { $('pinInput').value = v; submitPin(); }, adminOK: function () { return adminOK; },
    warmMs: function () { return warmMs; },
    duelInfo: function () { return duel ? { setup: duel.setup, match: duel.match, counter: duel.counter, final: duel.final, teams: duel.teams } : null; },
    coopInfo: function () { return coop ? { slot: coop.slot, seat: coop.seat, owner: coop.party ? coop.party.owner : -1, members: coop.party ? PARTY.seats(coop.party).length : 0, cohosts: coop.party ? coop.party.cohosts : [], names: coop.party ? PARTY.seats(coop.party).map(function (s) { return coop.party.members[s].name; }) : [], phase: coop.party ? coop.party.phase : '', inRound: coop.inRound, attempt: coop.attempt, go: coop.go, tick: sim ? sim.tick : -1, hashes: coop.ls ? coop.ls.myHash : {}, stats: coop.ls ? coop.ls.stats : null, stalled: coop.stalled, code: coop.code, roster: coop.roster } : null; },
    admQueue: function () { return admQueue.length; }, save: function () { return save; }, closeAdminForTest: closeAdmin, hold: function (id) { if (holdActions[id]) holdActions[id](); }, tankCount: function () { return sim ? sim.tanks.length : 0; },
    cheats: function () { return cheats; }, lifeBanner: showLifeBanner, adminClick: function (id) { $(id).click(); }
  };
})();
