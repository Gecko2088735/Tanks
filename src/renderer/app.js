/* Game controller: screens, input, the fixed timestep loop, saving.
   The simulation itself lives in src/shared and knows nothing about this file. */
(function () {
  'use strict';
  var TK = window.TK, CONFIG = TK.config, LEVELS = TK.levels, SIM = TK.sim, CAMP = TK.campaign, SAVE = TK.save, ART = TK.art, AUD = TK.audio;
  var W = TK.Renderer.W, H = TK.Renderer.H, T = CONFIG.tilePx, HUD = CONFIG.hudPx;
  var api = window.tanksAPI || { loadSave: function () { return null; }, writeSave: function () {}, setFullscreen: function () {}, quit: function () { window.close(); } };
  function $(id) { return document.getElementById(id); }

  var save = SAVE.sanitize(api.loadSave());
  var stage = $('stage'), canvas = $('game');
  var renderer = new TK.Renderer(canvas);

  var screen = 'menu';         // menu, levels, options, confirm, intro, play, pause, clear, over
  var run = null, sim = null, menuSim = null;
  var paused = false, shownMedal = 0, introTimer = null, failTimer = null;
  var applied = false, hudMission = 1;
  var scale = 1, acc = 0, lastT = performance.now(), fps = 60, layerCheck = 0;

  /* ---------- helpers ---------- */
  function persist() { try { api.writeSave(save); } catch (e) { /* ignore */ } }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, 1400); }
  function show(name) {
    ['menu', 'levels', 'options', 'confirm', 'intro', 'pause', 'clear', 'over'].forEach(function (s) { $('s-' + s).classList.toggle('show', s === name); });
    screen = name || 'play';
    document.body.classList.toggle('playing', screen === 'play');
    var first = document.querySelector('#s-' + name + ' .btn, #s-' + name + ' .cell:not(.locked)');
    if (first && name && name !== 'intro') first.focus({ preventScroll: true });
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
  function setMouse(e) { var r = stage.getBoundingClientRect(); mouse.x = (e.clientX - r.left) * W / r.width; mouse.y = (e.clientY - r.top) * H / r.height; }
  window.addEventListener('mousemove', setMouse);
  window.addEventListener('mousedown', function (e) {
    AUD.resume(); setMouse(e);
    if (e.button === 0 && screen === 'play' && !paused) { fireHeld = true; fireLatch = true; }
  });
  window.addEventListener('mouseup', function (e) { if (e.button === 0) fireHeld = false; });
  window.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  window.addEventListener('blur', function () { keys = {}; fireHeld = false; if (screen === 'play' && !paused) togglePause(); });

  window.addEventListener('keydown', function (e) {
    AUD.resume();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
    if (e.repeat) { keys[e.code] = true; return; }
    keys[e.code] = true;
    if (e.code === 'KeyB' && screen === 'play' && !paused) mineLatch = true;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (screen === 'play' || screen === 'pause') togglePause();
      else if (screen === 'levels' || screen === 'options' || screen === 'confirm') { AUD.play('back'); goMenu(); }
    }
    if (e.code === 'KeyM') { save.options.muted = !save.options.muted; applyAudioOptions(); persist(); toast(save.options.muted ? 'Sound muted' : 'Sound on'); }
    if (e.code === 'F11') { e.preventDefault(); setFullscreen(!save.options.fullscreen); }
    if (e.code === 'Enter' && screen === 'intro') startPlay();
  });
  window.addEventListener('keyup', function (e) { keys[e.code] = false; });
  $('s-intro').addEventListener('click', function () { if (screen === 'intro') startPlay(); });

  function buildCommand() {
    var cmd = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
    cmd.moveX = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0);
    cmd.moveY = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
    var me = sim && sim.tanks[0];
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
    $('o-full').checked = save.options.fullscreen; $('o-fps').checked = save.options.showFps; $('o-unlock').checked = save.options.unlockAll;
  }
  $('o-music').addEventListener('input', function (e) { save.options.musicVolume = e.target.value / 100; applyAudioOptions(); });
  $('o-music').addEventListener('change', persist);
  $('o-sfx').addEventListener('input', function (e) { save.options.sfxVolume = e.target.value / 100; applyAudioOptions(); });
  $('o-sfx').addEventListener('change', function () { AUD.play('shot'); persist(); });
  $('o-full').addEventListener('change', function (e) { setFullscreen(e.target.checked); });
  $('o-fps').addEventListener('change', function (e) { save.options.showFps = e.target.checked; persist(); });
  $('o-unlock').addEventListener('change', function (e) { save.options.unlockAll = e.target.checked; persist(); });

  /* ---------- menu scene (idle tanks behind the menus) ---------- */
  function ensureMenuScene() {
    if (!menuSim) menuSim = SIM.createState(LEVELS.getMission(7, 1), { freeze: 0 });
    renderer.setMission(menuSim, 7);
    renderer.snapshot(menuSim);
  }

  /* ---------- screens ---------- */
  function goMenu() {
    run = null; sim = null; paused = false; clearTimeout(introTimer); clearTimeout(failTimer); $('banner').classList.remove('show');
    ensureMenuScene(); updateMenu(); show('menu'); AUD.setLayers({}); AUD.startMusic('menu');
  }
  function updateMenu() {
    var c = save.campaign, b = $('b-play');
    if (c) {
      b.innerHTML = 'Continue Campaign<span class="sub">Mission ' + c.missionNo + '  |  ' + c.lives + (c.lives === 1 ? ' life' : ' lives') + '  |  ' + c.tanksDestroyed + ' tanks</span>';
      $('b-new').style.display = 'block';
    } else { b.textContent = 'Play Campaign'; $('b-new').style.display = 'none'; }
    var st = $('menuStats'); st.innerHTML = '';
    if (save.progress.bestMedal) st.appendChild(medalCanvas(save.progress.bestMedal, 40));
    var span = document.createElement('span');
    span.textContent = 'Best medal: ' + medalName(save.progress.bestMedal) + '   |   Best run: ' + save.progress.bestTanks + ' tanks   |   Missions cleared: ' + save.progress.cleared.length + '/100';
    st.appendChild(span);
  }
  $('b-play').onclick = function () { AUD.play('click'); startCampaign(false); };
  $('b-new').onclick = function () { AUD.play('click'); show('confirm'); };
  $('b-confirm-yes').onclick = function () { AUD.play('click'); startCampaign(true); };
  $('b-confirm-no').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-levels').onclick = function () { AUD.play('click'); openLevels(); };
  $('b-options').onclick = function () { AUD.play('click'); loadOptionsUi(); show('options'); };
  $('b-options-back').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-levels-back').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-quit').onclick = function () { api.quit(); };

  // Level select
  var cells = [];
  (function buildGrid() {
    var g = $('levelGrid');
    for (var n = 1; n <= CONFIG.missions.total; n++) {
      (function (n) {
        var b = document.createElement('button'); b.className = 'cell'; b.textContent = n; b.dataset.n = n;
        b.onclick = function () { if (SAVE.isUnlocked(save, n)) { AUD.play('click'); startPractice(n); } else { AUD.play('back'); toast('Clear Mission 20 in the campaign to unlock this mission'); } };
        b.onmouseenter = b.onfocus = function () { levelInfo(n); };
        g.appendChild(b); cells.push(b);
      })(n);
    }
  })();
  function openLevels() {
    cells.forEach(function (b, i) {
      var n = i + 1;
      b.classList.toggle('locked', !SAVE.isUnlocked(save, n));
      b.classList.toggle('done', save.progress.cleared.indexOf(n) >= 0);
    });
    var st = $('levelStats'); st.innerHTML = '';
    if (save.progress.bestMedal) st.appendChild(medalCanvas(save.progress.bestMedal, 34));
    var s = document.createElement('span'); s.textContent = 'Best medal: ' + medalName(save.progress.bestMedal) + '   |   Best run: ' + save.progress.bestTanks + ' tanks'; st.appendChild(s);
    $('levelInfo').textContent = 'Pick a mission. Practice runs start with 3 lives and never touch your campaign save.';
    show('levels');
  }
  function levelInfo(n) {
    var box = $('levelInfo'); box.innerHTML = '';
    var m = LEVELS.getMission(n, 1);
    var label = document.createElement('span'); label.textContent = 'Mission ' + n + (SAVE.isUnlocked(save, n) ? '' : ' (locked)') + ':  ';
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
  function startCampaign(fresh) {
    AUD.resume();
    if (!fresh && save.campaign) run = copy(save.campaign);
    else { run = CAMP.newRun({ mode: 'campaign', seed: newSeed() }); save.campaign = copy(run); persist(); }
    beginMission();
  }
  function startPractice(n) {
    AUD.resume();
    run = CAMP.newRun({ mode: 'practice', startMission: n, seed: newSeed() });
    run.startMission = n;
    beginMission();
  }
  function beginMission() {
    clearTimeout(failTimer); $('banner').classList.remove('show');
    paused = false;
    sim = CAMP.startMissionState(run);
    renderer.setMission(sim, run.seed + run.missionNo);
    renderer.snapshot(sim);
    shownMedal = run.medal; applied = false; hudMission = run.missionNo;
    var remaining = sim.tanks.filter(function (t) { return t.team === 'enemy'; });
    var cnt = {}; remaining.forEach(function (t) { cnt[t.type] = (cnt[t.type] || 0) + 1; });
    $('introMode').textContent = run.mode === 'campaign' ? 'CAMPAIGN' : 'PRACTICE';
    $('introTitle').textContent = 'Mission ' + run.missionNo;
    $('introCount').textContent = 'Enemy tanks: ' + remaining.length;
    var ic = $('introIcons'); ic.innerHTML = '';
    CONFIG.enemyOrder.forEach(function (t) { for (var i = 0; i < (cnt[t] || 0); i++) ic.appendChild(tankIcon(t, 54)); });
    $('introLives').textContent = 'Lives: ' + run.lives + (run.killedSpawns.length ? '   |   ' + run.killedSpawns.length + ' already destroyed' : '');
    fireHeld = fireLatch = mineLatch = false;
    show('intro'); AUD.play('intro'); AUD.setLayers({}); AUD.startMusic('menu');
    clearTimeout(introTimer); introTimer = setTimeout(startPlay, 2400);
  }
  function startPlay() {
    if (screen !== 'intro') return;
    clearTimeout(introTimer);
    show(null); screen = 'play'; document.body.classList.add('playing');
    acc = 0; AUD.startMusic('play');
  }

  /* ---------- pause ---------- */
  function togglePause() {
    if (screen === 'play') { paused = true; show('pause'); screen = 'pause'; }
    else if (screen === 'pause') { paused = false; show(null); screen = 'play'; document.body.classList.add('playing'); }
  }
  $('b-resume').onclick = function () { AUD.play('click'); togglePause(); };
  $('b-restart').onclick = function () { AUD.play('click'); beginMission(); };
  $('b-pause-quit').onclick = function () { AUD.play('back'); goMenu(); };

  /* ---------- end of attempt ---------- */
  function endAttempt() {
    var summary = CAMP.finishAttempt(run, sim);
    applied = true;
    SAVE.recordAttempt(save, run, summary); persist();
    document.body.classList.remove('playing');
    if (summary.result === 'cleared') {
      AUD.play('missionClear');
      if (summary.extraLife) setTimeout(function () { AUD.play('extraLife'); }, 1100);
      var lines = [];
      lines.push('Lives: ' + run.lives);
      lines.push('Tanks destroyed: ' + run.tanksDestroyed);
      $('clearLines').innerHTML = lines.join('<br>') + (summary.extraLife ? '<br><span class="good">EXTRA LIFE earned!</span>' : '') +
        (run.mode === 'campaign' && summary.missionNo === 20 ? '<br><span class="good">GOLD medal! All 100 missions unlocked!</span>' : '');
      $('clearTitle').textContent = summary.completed ? 'CAMPAIGN COMPLETE!' : 'MISSION ' + summary.missionNo + ' CLEAR!';
      var mc = $('clearMedal'); mc.innerHTML = ''; if (run.medal) { mc.appendChild(medalCanvas(run.medal, 46)); var sp = document.createElement('span'); sp.textContent = medalName(run.medal) + ' medal'; mc.appendChild(sp); }
      var canNext = !summary.completed && (run.mode === 'campaign' || SAVE.isUnlocked(save, run.missionNo));
      $('b-next').style.display = canNext ? 'block' : 'none';
      show('clear');
    } else if (summary.gameOver) {
      AUD.play('gameOver'); AUD.setLayers({});
      $('overLines').innerHTML = 'Tanks destroyed: ' + run.tanksDestroyed + '<br>Medal earned: ' + medalName(run.medal);
      var om = $('overMedal'); om.innerHTML = ''; if (run.medal) om.appendChild(medalCanvas(run.medal, 56));
      $('b-over-again').textContent = run.mode === 'campaign' ? 'New Campaign' : 'Try Again';
      $('b-over-levels').style.display = run.mode === 'campaign' ? 'none' : 'block';
      show('over');
    } else {
      toast('Tank destroyed. Lives left: ' + run.lives);
      failTimer = setTimeout(beginMission, 700);
    }
  }
  $('b-next').onclick = function () { AUD.play('click'); beginMission(); };
  $('b-clear-menu').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-over-again').onclick = function () { AUD.play('click'); if (run && run.mode === 'practice') startPractice(run.startMission || 1); else startCampaign(true); };
  $('b-over-levels').onclick = function () { AUD.play('back'); openLevels(); };
  $('b-over-menu').onclick = function () { AUD.play('back'); goMenu(); };

  /* ---------- events to sound ---------- */
  function playEvents(events) {
    var me = sim.tanks[0];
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
    sim.tanks.forEach(function (t) { if (t.team === 'enemy' && t.alive) o[t.type] = true; });
    return o;
  }

  function showBanner(tier) {
    var m = CONFIG.medals[tier - 1];
    var c = $('bannerMedal'), x = c.getContext('2d'); x.clearRect(0, 0, 90, 90); ART.drawMedal(x, tier, 45, 22, 56);
    $('bannerT1').textContent = m.name.toUpperCase() + ' MEDAL';
    $('bannerT1').style.color = m.color;
    $('bannerT2').textContent = m.tanks + ' tanks destroyed';
    var b = $('banner'); b.classList.add('show'); AUD.play('medal');
    clearTimeout(showBanner.h); showBanner.h = setTimeout(function () { b.classList.remove('show'); }, 3600);
  }

  /* ---------- one simulation tick ---------- */
  function stepWith(cmd) {
    renderer.snapshot(sim);
    SIM.step(sim, { 0: cmd });
    renderer.fx(sim.events, sim);
    playEvents(sim.events);
    var total = run.tanksDestroyed + (applied ? 0 : sim.kills), tier = CAMP.medalFor(total);
    if (tier > shownMedal) { shownMedal = tier; showBanner(tier); }
    if (++layerCheck % 10 === 0) AUD.setLayers(aliveTypes());
    if (sim.done && screen === 'play') endAttempt();
  }

  /* ---------- main loop ---------- */
  function frame(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    fps = fps * 0.92 + (1 / Math.max(dt, 0.001)) * 0.08;
    var t = now / 1000;
    if (screen === 'play') {
      acc += dt;
      var n = 0;
      while (acc >= 1 / 60 && n < 5 && screen === 'play') {
        stepWith(buildCommand());
        fireLatch = false; mineLatch = false;
        acc -= 1 / 60; n++;
      }
      if (n === 5) acc = 0;
    }
    var inGame = (screen === 'play' || screen === 'pause' || screen === 'clear' || screen === 'over' || screen === 'intro') && sim;
    if (inGame) {
      var me = sim.tanks[0];
      $('ready').classList.toggle('show', screen === 'play' && sim.freeze > 0);
      renderer.draw(sim, screen === 'play' ? Math.min(1, acc * 60) : 1, {
        mouse: mouse, time: t, crosshair: screen === 'play' || screen === 'pause',
        showFps: save.options.showFps, fps: fps, dim: screen === 'pause' || screen === 'clear' || screen === 'over' || screen === 'intro',
        hud: { lives: run.lives, mission: hudMission, kills: run.tanksDestroyed + (applied ? 0 : sim.kills), medal: shownMedal,
          mines: Math.max(0, CONFIG.player.maxMines - SIM.countMines(sim, me.id)), minesMax: CONFIG.player.maxMines }
      });
    } else if (menuSim) {
      $('ready').classList.remove('show');
      menuSim.tanks.forEach(function (tk, i) { tk.turret = tk.team === 'player' ? -0.4 : Math.sin(t * 0.6 + i * 1.7) * 1.2 + (tk.x > 12 ? Math.PI : 0); });
      renderer.draw(menuSim, 1, { time: t, dim: true, showFps: save.options.showFps, fps: fps });
    }
    requestAnimationFrame(frame);
  }

  /* ---------- boot ---------- */
  applyAudioOptions();
  loadOptionsUi();
  ensureMenuScene();
  updateMenu();
  show('menu');
  AUD.init(); AUD.startMusic('menu');
  requestAnimationFrame(frame);

  // Debug hooks used by the automated screenshot tool and tests.
  window.__tanksDebug = {
    screen: function () { return screen; },
    startPractice: startPractice, startCampaign: startCampaign, openLevels: openLevels, openOptions: function () { loadOptionsUi(); show('options'); },
    skipIntro: startPlay, togglePause: togglePause, goMenu: goMenu,
    advance: function (n, cmd) { for (var i = 0; i < n && !sim.done; i++) stepWith(cmd || { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false }); },
    sim: function () { return sim; }, run: function () { return run; },
    setSave: function (s) { save = SAVE.sanitize(s); updateMenu(); },
    bannerTest: showBanner
  };
})();
