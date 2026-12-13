/* Game controller: screens, input, the fixed timestep loop, saving.
   The simulation itself lives in src/shared and knows nothing about this file. */
(function () {
  'use strict';
  var TK = window.TK, LS = TK.lockstep, NET = TK.net, CONFIG = TK.config, LEVELS = TK.levels, SIM = TK.sim, CAMP = TK.campaign, SAVE = TK.save, DUEL = TK.duel, ART = TK.art, AUD = TK.audio, GEOM = TK.geom;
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
  var duelTimer = null, lobbyKind = 'coop';
  var scale = 1, acc = 0, lastT = performance.now(), fps = 60, layerCheck = 0;

  /* ---------- helpers ---------- */
  function persist() { try { api.writeSave(save); } catch (e) { /* ignore */ } }
  function copy(o) { return JSON.parse(JSON.stringify(o)); }
  function toast(msg, ms) { var t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.h); toast.h = setTimeout(function () { t.classList.remove('show'); }, ms || 1400); }
  function show(name) {
    ['menu', 'online', 'coop', 'dmode', 'dwait', 'dmap', 'ddraft', 'dscore', 'levels', 'options', 'intro', 'pause', 'clear', 'over', 'pin', 'admin'].forEach(function (s) { $('s-' + s).classList.toggle('show', s === name); });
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
      else if (screen === 'online') { AUD.play('back'); goMenu(); }
      else if (screen === 'dmap') { AUD.play('back'); showModeSelect(); }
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
    run = null; sim = null; paused = false; clearTimeout(introTimer); clearTimeout(failTimer); $('banner').classList.remove('show');
    ensureMenuScene(); updateMenu(); show('menu'); AUD.setLayers({}); AUD.startMusic('menu');
  }
  function updateMenu() {
    var st = $('menuStats'); st.innerHTML = '';
    if (save.progress.bestMedal) st.appendChild(medalCanvas(save.progress.bestMedal, 40));
    var span = document.createElement('span');
    span.textContent = 'Best medals: ' + save.progress.bestMedal + ' of ' + CONFIG.medals.length + '   |   Best run: ' + save.progress.bestTanks + ' tanks   |   Missions cleared: ' + save.progress.cleared.length + '/' + CONFIG.missions.total;
    st.appendChild(span);
  }
  $('b-play').onclick = function () { AUD.play('click'); startCampaign(); };
  $('b-options').onclick = function () { AUD.play('click'); loadOptionsUi(); show('options'); };
  $('b-options-back').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-levels-back').onclick = function () { AUD.play('back'); showAdminPanel(); };
  $('b-quit').onclick = function () { api.quit(); };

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
  function beginMission() {
    clearTimeout(failTimer); $('banner').classList.remove('show');
    paused = false;
    sim = CAMP.startMissionState(run);
    if (coop) { coopNewAttempt(); sim.cheats = { god: false, freezeAI: false, rapid: false, speed: 1 }; } else sim.cheats = cheats;
    renderer.setMission(sim, run.seed + run.missionNo);
    renderer.snapshot(sim);
    applied = false; hudMission = run.missionNo;
    var mt = CAMP.missionOf(run).title; hudLabel = 'Mission ' + run.missionNo + (mt ? ': ' + mt : '');
    var remaining = sim.tanks.filter(function (t) { return t.team === 'enemy'; });
    var cnt = {}; remaining.forEach(function (t) { cnt[t.type] = (cnt[t.type] || 0) + 1; });
    $('introMode').textContent = coop ? 'CO-OP LEVELS' : run.mode === 'campaign' ? 'LEVELS' : 'PRACTICE';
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
    clearTimeout(introTimer); introTimer = setTimeout(startPlay, 2400);
  }
  function startPlay() {
    if (screen !== 'intro') return;
    clearTimeout(introTimer);
    if (coop && !coop.go) {   // wait until the other player is ready too
      if (!coop.meReady) { coop.meReady = true; coopSend({ t: 'ready' }); }
      setNote('Waiting for the other player...'); coopTryGo();
      return;
    }
    setNote(null);
    show(null); screen = 'play'; document.body.classList.add('playing');
    acc = 0; AUD.startMusic('play');
  }

  /* ---------- pause ---------- */
  function togglePause() {
    if (screen === 'play') {
      // In co-op the game keeps running for the other player, so only the menu opens.
      paused = !coop; show('pause'); screen = 'pause';
      var d = !!duel;
      $('b-resume').style.display = d ? 'none' : ''; $('b-pause-quit').style.display = d ? 'none' : '';
      $('b-restart').style.display = coop ? 'none' : ''; $('b-admin-pause').style.display = coop ? 'none' : '';
      $('b-dp-game').style.display = d ? '' : 'none'; $('b-dp-party').style.display = d ? '' : 'none';
    }
    else if (screen === 'pause') { paused = false; show(null); screen = 'play'; document.body.classList.add('playing'); }
  }
  $('b-resume').onclick = function () { AUD.play('click'); togglePause(); };
  $('b-restart').onclick = function () {
    AUD.play('click');
    if (run && run.mode === 'practice') startPractice(run.startMission || 1); else startCampaign();
  };
  $('b-pause-quit').onclick = function () { AUD.play('back'); goMenu(); };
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
    var summary = CAMP.finishAttempt(run, sim);
    applied = true;
    SAVE.recordAttempt(save, run, summary); persist();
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
      $('b-next').style.display = canNext && (!coop || coop.role === 'host') ? 'block' : 'none';
      if (coop && coop.role !== 'host' && canNext) $('clearLines').innerHTML += '<br><span class="good">Waiting for the host to start the next mission...</span>';
      show('clear');
    } else if (summary.gameOver) {
      AUD.play('gameOver'); AUD.setLayers({});
      $('overLines').innerHTML = 'Tanks destroyed: ' + run.tanksDestroyed + '<br>Reached Mission ' + run.missionNo;
      medalRow($('overMedal'), run.medal);
      $('b-over-again').textContent = run.mode === 'campaign' ? 'Start Over' : 'Try Again';
      $('b-over-again').style.display = coop && coop.role !== 'host' ? 'none' : 'block';
      if (coop && coop.role !== 'host') $('overLines').innerHTML += '<br>Waiting for the host to start a new game...';
      show('over');
    } else {
      failTimer = setTimeout(beginMission, 700);
    }
  }
  $('b-next').onclick = function () { AUD.play('click'); if (coop) coopSend({ t: 'next' }); beginMission(); };
  $('b-clear-menu').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-over-again').onclick = function () { AUD.play('click'); if (coop) { startCoopRun(); return; } if (run && run.mode === 'practice') startPractice(run.startMission || 1); else startCampaign(); };
  $('b-over-menu').onclick = function () { AUD.play('back'); goMenu(); };

  /* ---------- admin panel (home screen and pause screen only, PIN protected) ---------- */
  function cheatText() {
    var a = [];
    if (cheats.god) a.push('god'); if (cheats.rapid) a.push('rapid'); if (cheats.freezeAI) a.push('frozen enemies');
    if (cheats.speed !== 1) a.push(cheats.speed + 'x speed'); if (run && run.cheated && !a.length) a.push('edited run');
    return a.join(', ');
  }
  function markCheated() { if (run) run.cheated = true; }

  function openAdmin(from) {
    adminFrom = from === 'pause' ? 'pause' : 'menu';
    if (adminFrom === 'pause' && !(run && sim)) adminFrom = 'menu';
    if (adminOK) { showAdminPanel(); return; }
    $('pinInput').value = ''; $('pinMsg').textContent = '';
    show('pin');
  }
  function submitPin() {
    var v = $('pinInput').value;
    $('pinInput').value = '';
    if (pinHash(v) === ADMIN_HASH) { adminOK = true; AUD.play('click'); showAdminPanel(); }
    else { AUD.play('back'); $('pinMsg').textContent = 'Wrong code'; $('pinInput').focus(); }
  }
  function closeAdmin() {
    AUD.play('back');
    if (adminFrom === 'pause' && run && sim) { show('pause'); screen = 'pause'; }
    else { goMenu(); }
  }
  $('b-pin-ok').onclick = submitPin;
  $('b-pin-cancel').onclick = closeAdmin;
  $('b-admin-back').onclick = closeAdmin;

  var medalSel = $('a-medal'), typeSel = $('a-type');
  CONFIG.medals.forEach(function (m, i) { var o = document.createElement('option'); o.value = i + 1; o.textContent = m.name; medalSel.appendChild(o); });
  CONFIG.enemyOrder.forEach(function (t) { var o = document.createElement('option'); o.value = t; o.textContent = CONFIG.enemies[t].name; typeSel.appendChild(o); });

  function showAdminPanel() {
    var inRun = adminFrom === 'pause' && run && sim;
    document.querySelectorAll('[data-needs-run-sec]').forEach(function (e) { e.style.display = inRun ? 'block' : 'none'; });
    $('a-skip').disabled = !inRun;
    $('a-unlock').checked = save.options.unlockAll;
    $('a-debug').checked = debugOverlay; $('a-fps').checked = save.options.showFps;
    $('a-god').checked = cheats.god; $('a-rapid').checked = cheats.rapid; $('a-freeze').checked = cheats.freezeAI; $('a-speed').value = String(cheats.speed);
    $('a-jump').max = CONFIG.missions.total; $('a-jump').value = inRun ? run.missionNo : 1;
    if (inRun) { $('a-lives').value = run.lives; $('a-kills').value = run.tanksDestroyed; }
    $('a-levels').style.display = inRun ? 'none' : '';
    $('a-jumpnote').textContent = inRun ? 'Moves your current run to that mission.' : 'Starts a practice run at that mission.';
    $('a-info').textContent = 'Code protected. Saved progress: ' + save.progress.cleared.length + ' of ' + CONFIG.missions.total + ' missions cleared.';
    $('a-reset').textContent = 'Reset all saved progress';
    show('admin');
  }
  function num(id, lo, hi) { var v = Math.floor(Number($(id).value)); if (!isFinite(v)) v = lo; return Math.max(lo, Math.min(hi, v)); }

  $('a-unlock').onchange = function (e) { save.options.unlockAll = e.target.checked; persist(); };
  $('a-debug').onchange = function (e) { debugOverlay = e.target.checked; };
  $('a-fps').onchange = function (e) { save.options.showFps = e.target.checked; persist(); };
  $('a-god').onchange = function (e) { cheats.god = e.target.checked; markCheated(); };
  $('a-rapid').onchange = function (e) { cheats.rapid = e.target.checked; markCheated(); };
  $('a-freeze').onchange = function (e) { cheats.freezeAI = e.target.checked; markCheated(); };
  $('a-speed').onchange = function (e) { cheats.speed = Number(e.target.value) || 1; markCheated(); };
  $('a-levels').onclick = function () { AUD.play('click'); openLevels(); };
  $('a-jump-go').onclick = function () {
    var n = num('a-jump', 1, CONFIG.missions.total);
    AUD.play('click');
    if (adminFrom === 'pause' && run && sim) { markCheated(); run.missionNo = n; run.killedSpawns = []; paused = false; beginMission(); }
    else { startPractice(n); run.cheated = true; }
  };
  $('a-skip').onclick = function () {
    if (!(run && sim)) return;
    markCheated(); SIM.adminKillAll(sim); AUD.play('click');
    show(null); screen = 'play'; paused = false; document.body.classList.add('playing');
  };
  $('a-clearall').onclick = function () {
    save.progress.cleared = []; for (var n = 1; n <= CONFIG.missions.total; n++) save.progress.cleared.push(n);
    persist(); toast('All missions marked as cleared'); AUD.play('click');
  };
  $('a-lives-set').onclick = function () { if (!run) return; markCheated(); run.lives = num('a-lives', 1, 99); AUD.play('click'); };
  $('a-life-plus').onclick = function () { if (!run) return; markCheated(); run.lives++; lifeFlash = 90; $('a-lives').value = run.lives; AUD.play('extraLife'); };
  $('a-kills-set').onclick = function () {
    if (!run) return; markCheated();
    run.tanksDestroyed = num('a-kills', 0, 9999); run.medal = CAMP.medalFor(run.tanksDestroyed); AUD.play('click');
  };
  $('a-medal-set').onclick = function () {
    if (!run) return; markCheated();
    var tier = Number(medalSel.value) || 0;
    if (tier) run.tanksDestroyed = Math.max(run.tanksDestroyed, CONFIG.medals[tier - 1].tanks);
    run.medal = Math.max(CAMP.medalFor(run.tanksDestroyed), tier); $('a-kills').value = run.tanksDestroyed; AUD.play('click');
  };
  $('a-killall').onclick = function () { if (!sim) return; markCheated(); SIM.adminKillAll(sim); AUD.play('explosion'); };
  $('a-spawn').onclick = function () {
    if (!sim) return; markCheated();
    var x = lastMouseTile ? lastMouseTile.x : sim.w - 4, y = lastMouseTile ? lastMouseTile.y : sim.h / 2;
    var p = GEOM.nearestFree(sim, x, y);
    SIM.adminSpawn(sim, typeSel.value, p.x, p.y); AUD.play('click'); toast('Spawned a ' + CONFIG.enemies[typeSel.value].name + ' tank');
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
    if (++layerCheck % 10 === 0) AUD.setLayers(aliveTypes());
    // Only once per attempt. Without this guard a single death was counted on every tick of the restart delay.
    if (sim.done && screen === 'play' && !applied) endAttempt();
  }

  /* ---------- co-op ---------- */
  function setNote(text) { var n = $('netNote'); if (text) { n.textContent = text; n.classList.add('show'); } else n.classList.remove('show'); }
  function coopMsg(text, bad) { var m = $('coopMsg'); m.textContent = text || ''; m.style.color = bad ? '#ff9a8a' : '#f2dfb8'; }
  function coopSend(d) { if (coop && coop.conn) { d.a = coop.attempt; coop.conn.send({ t: 'g', d: d }); } }
  function openCoop() {
    AUD.resume();
    $('coopServer').value = save.options.server || CONFIG.net.defaultServer || '';
    var wakeUrl = NET.cleanUrl($('coopServer').value);
    if (wakeUrl) NET.wake(wakeUrl);   // start waking a sleeping server while the player reads the screen
    $('coopJoinCode').value = '';
    $('coopHostBox').style.display = ''; $('coopWaitBox').style.display = 'none';
    $('b-coop-back').textContent = 'Back'; coopMsg('');
    $('coopTitle').textContent = lobbyKind === 'duel' ? '1V1' : 'CO-OP';
    show('coop');
  }
  function coopClose() {
    $('netLeaveBox').style.display = 'none';
    if (coop && coop.wakeTimer) clearInterval(coop.wakeTimer);
    if (coop && coop.conn) coop.conn.close();
    coop = null; setNote(null);
  }
  function coopLeave() { var inLobby = screen === 'coop'; coopClose(); if (inLobby) { duel = null; show('online'); } else goMenu(); }
  function coopEnd(msg) {
    coopClose(); goMenu(); toast(msg, 5000);
  }
  function coopConnect(role) {
    var url = NET.cleanUrl($('coopServer').value);
    if (!url) { coopMsg('Type the server address first.', true); return; }
    var code = $('coopJoinCode').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (role === 'guest' && code.length !== 5) { coopMsg('The code has 5 letters and numbers.', true); return; }
    save.options.server = $('coopServer').value.trim(); persist();
    if (coop) coopClose();
    coop = { kind: lobbyKind, role: role, slot: role === 'host' ? 0 : 1, attempt: 0, go: false, meReady: false, peerReady: {}, stalled: 0, ls: null, conn: null, code: '' };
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
  function onCoopMessage(m) {
    if (m.t === 'hosted') {
      coop.code = m.code; $('coopCode').textContent = m.code;
      $('coopHostBox').style.display = 'none'; $('coopWaitBox').style.display = ''; $('b-coop-back').textContent = 'Cancel';
      coopMsg('Waiting for your friend to join...');
    } else if (m.t === 'peer') {
      if (coop.kind === 'duel') hostDuelStart(); else startCoopRun();
    } else if (m.t === 'joined') {
      $('coopHostBox').style.display = 'none'; $('coopWaitBox').style.display = 'none';
      coopMsg('Joined! Waiting for the host to start...');
    } else if (m.t === 'error') {
      coopMsg(m.msg || 'Something went wrong.', true); coopClose();
    } else if (m.t === 'left') {
      coopEnd('The other player left the game.');
    } else if (m.t === 'g' && m.d && typeof m.d === 'object') {
      var d = m.d;
      if (d.t === 'dstart' && coop.role === 'guest') { coop.kind = 'duel'; duel = duelNew(); showModeSelect(); }
      else if (d.t === 'dsetup' && duel && coop.role === 'guest') { duelBeginMatch(DUEL.normalizeSetup(d.setup), d.seed >>> 0, d.base | 0); duelNextStage(); }
      else if (d.t === 'drematch' && duel && coop.role === 'guest') { duelBeginMatch(duel.setup, d.seed >>> 0, d.base | 0); duelNextStage(); }
      else if (d.t === 'dpick' && duel && duel.setup) { duel.peerPicks[d.n | 0] = DUEL.cleanPicks(d.list, duel.setup.points); tryStartRound(); }
      else if (d.t === 'dleave' && duel) { duelLeaveGame(false); }
      else if (d.t === 'start' && coop.role === 'guest' && Number.isInteger(d.seed)) {
        run = CAMP.newRun({ mode: 'campaign', seed: d.seed >>> 0, coop: true }); beginMission();
      } else if (d.t === 'next' && coop.role === 'guest' && run) {
        beginMission();
      } else if (d.t === 'ready') {
        if (Number.isInteger(d.a)) { coop.peerReady[d.a] = true; coopTryGo(); }
      } else if ((d.t === 'in' || d.t === 'h' || d.t === 'rs' || d.t === 'st') && d.a === coop.attempt && coop.ls) {
        coop.ls.receive(d);
      }
    }
  }
  function startCoopRun() {   // host only
    var seed = newSeed();
    coopSend({ t: 'start', seed: seed });
    run = CAMP.newRun({ mode: 'campaign', seed: seed, coop: true });
    beginMission();
  }
  // Called from beginMission: a fresh sync for this attempt.
  function coopNewAttempt() {
    coop.attempt++; coop.go = false; coop.meReady = false; coop.stalled = 0;
    Object.keys(coop.peerReady).forEach(function (k) { if (Number(k) < coop.attempt) delete coop.peerReady[k]; });
    var mine = coop;
    coop.ls = new LS.Lockstep({
      slot: coop.slot, delay: CONFIG.net.inputDelayTicks,
      send: function (msg) { if (coop === mine) coopSend(msg); }
    });
  }
  function coopTryGo() {
    if (!coop || coop.go || !coop.meReady || !coop.peerReady[coop.attempt] || screen !== 'intro') return;
    coop.go = true; setNote(null); startPlay();
  }
  function coopStep(simArg, cmds, replay) {
    sim = simArg;
    renderer.snapshot(sim);
    SIM.step(sim, cmds);
    if (replay) return;
    renderer.fx(sim.events, sim);
    playEvents(sim.events);
    if (++layerCheck % 10 === 0) AUD.setLayers(aliveTypes());
    if (sim.done && !applied && (screen === 'play' || screen === 'pause')) { if (duel) endDuelRound(); else endAttempt(); }
  }
  var NEUTRAL_CMD = { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false };
  function coopFrame(dt) {
    acc += dt;
    var n = 0, resyncs = coop.ls.stats.resyncs;
    while (acc >= 1 / 60 && n < 5 && coop && coop.go && (screen === 'play' || screen === 'pause')) {
      if (!sim.done && coop.ls.ahead(sim.tick) < CONFIG.net.inputDelayTicks + 12) {
        coop.ls.sample(screen === 'play' ? buildCommand() : NEUTRAL_CMD);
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
    coop.stallSec = coop.stalled > 0 ? (coop.stallSec || 0) + dt : 0;
    setNote(coop.stallSec > 1 ? 'Waiting for the other player...' : null);
    $('netLeaveBox').style.display = coop.stallSec >= 10 ? 'block' : 'none';
  }
  $('b-net-leave').onclick = function () { AUD.play('back'); leaveToParty(); };
  function leaveToParty() { coopLeave(); }
  $('b-coop').onclick = function () { AUD.play('click'); AUD.resume(); show('online'); };
  $('b-on-coop').onclick = function () { AUD.play('click'); lobbyKind = 'coop'; openCoop(); };
  $('b-on-duel').onclick = function () { AUD.play('click'); lobbyKind = 'duel'; openCoop(); };
  $('b-on-back').onclick = function () { AUD.play('back'); goMenu(); };
  $('b-coop-host').onclick = function () { AUD.play('click'); coopConnect('host'); };
  $('b-coop-join').onclick = function () { AUD.play('click'); coopConnect('guest'); };
  $('b-coop-back').onclick = function () { AUD.play('back'); coopLeave(); };
  $('coopJoinCode').addEventListener('keydown', function (e) { if (e.code === 'Enter') coopConnect('guest'); });

  /* ---------- 1v1 ---------- */
  function duelNew() { return { setup: null, match: null, counter: 0, seed: 1, final: [[], []], peerPicks: {}, draft: null, cfg: null, lastMap: 0 }; }
  function showWait(title, text) { $('dwaitTitle').textContent = title; $('dwaitText').textContent = text; show('dwait'); }
  function hostDuelStart() { duel = duelNew(); coopSend({ t: 'dstart' }); showModeSelect(); }
  function showModeSelect() {
    clearTimeout(duelTimer);
    if (coop && coop.role === 'host') show('dmode'); else showWait('PLEASE WAIT', 'The host is picking the game...');
  }
  // Leave Game: stop this match and go back to picking a mode. The party stays together.
  function duelLeaveGame(send) {
    if (!duel) return;
    if (send) coopSend({ t: 'dleave' });
    clearTimeout(duelTimer); clearTimeout(introTimer);
    var last = duel.lastMap;
    duel = duelNew(); duel.lastMap = last;
    sim = null; if (coop) { coop.go = false; coop.meReady = false; } paused = false; setNote(null);
    document.body.classList.remove('playing'); AUD.setLayers({}); AUD.startMusic('menu');
    showModeSelect();
  }
  function duelLeaveParty() { coopLeave(); }

  // mode buttons
  Array.prototype.forEach.call(document.querySelectorAll('#s-dmode [data-mode]'), function (b) {
    b.onclick = function () {
      AUD.play('click');
      var M = DUEL.MODES[b.getAttribute('data-mode')];
      duel.cfg = { mode: b.getAttribute('data-mode'), map: duel.lastMap, rounds: M.rounds, points: 10, draft: M.points, mines: true };
      openMapScreen();
    };
  });
  $('b-dmode-party').onclick = function () { AUD.play('back'); duelLeaveParty(); };
  $('b-dwait-party').onclick = function () { AUD.play('back'); duelLeaveParty(); };

  // map screen: sliders on top, map cards below
  var mapCards = [];
  function drawMapThumb(c, idx) {
    var m = DUEL.buildMap(idx), k = 8, x, y, g = c.getContext('2d');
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
  (function buildMapCards() {
    var box = $('dmaps');
    DUEL.MAPS.forEach(function (mp, i) {
      var b = document.createElement('button'); b.className = 'mapcard';
      var c = document.createElement('canvas'); drawMapThumb(c, i);
      b.appendChild(c); b.appendChild(document.createTextNode(mp.name));
      b.onclick = function () { AUD.play('click'); duel.cfg.map = i; duel.lastMap = i; markMap(); };
      box.appendChild(b); mapCards.push(b);
    });
  })();
  function markMap() { mapCards.forEach(function (b, i) { b.classList.toggle('on', i === duel.cfg.map); }); }
  function markSeg(el, val) { Array.prototype.forEach.call(el.children, function (b) { b.classList.toggle('on', b.getAttribute('data-v') === String(val)); }); }
  function refreshMapScreen() {
    var c = duel.cfg, M = DUEL.MODES[c.mode];
    $('dm-rounds-row').style.display = M.roundsFixed ? 'none' : '';
    $('dm-points-row').style.display = M.pointsOption && c.draft !== 'off' ? '' : 'none';
    $('dm-draft-row').style.display = M.custom ? '' : 'none';
    $('dm-mines-row').style.display = M.custom ? '' : 'none';
    $('dm-rounds').value = c.rounds; $('dm-rounds-v').textContent = c.rounds;
    $('dm-points').value = c.points; $('dm-points-v').textContent = c.points;
    markSeg($('dm-draft'), c.draft); markSeg($('dm-mines'), c.mines ? 1 : 0); markMap(); paintSliders();
  }
  function openMapScreen() { refreshMapScreen(); show('dmap'); }
  $('dm-rounds').addEventListener('input', function (e) { duel.cfg.rounds = +e.target.value; $('dm-rounds-v').textContent = e.target.value; });
  $('dm-points').addEventListener('input', function (e) { duel.cfg.points = +e.target.value; $('dm-points-v').textContent = e.target.value; });
  Array.prototype.forEach.call($('dm-draft').children, function (b) { b.onclick = function () { AUD.play('click'); duel.cfg.draft = b.getAttribute('data-v'); refreshMapScreen(); }; });
  Array.prototype.forEach.call($('dm-mines').children, function (b) { b.onclick = function () { AUD.play('click'); duel.cfg.mines = b.getAttribute('data-v') === '1'; refreshMapScreen(); }; });
  $('b-dmap-back').onclick = function () { AUD.play('back'); showModeSelect(); };
  $('b-dmap-go').onclick = function () {
    AUD.play('click');
    var setup = DUEL.normalizeSetup(duel.cfg), seed = newSeed(), base = coop.attempt + 4;
    coopSend({ t: 'dsetup', setup: setup, seed: seed, base: base });
    duelBeginMatch(setup, seed, base); duelNextStage();
  };

  function duelBeginMatch(setup, seed, base) {
    duel.setup = setup; duel.seed = seed; duel.match = DUEL.newMatch(setup); duel.lastMap = setup.map;
    duel.final = [[], []]; duel.peerPicks = {}; duel.draft = null;
    coop.attempt = Math.max(coop.attempt, base);   // both computers jump to the same attempt number
  }
  function duelNextStage() {
    var idx = duel.match.played;
    if (DUEL.needsDraft(duel.setup, idx)) openDraft(idx); else startDuelRound();
  }

  // draft screen: tanks with prices
  var shopBtns = {};
  (function buildShop() {
    var box = $('dd-shop');
    DUEL.ORDER.forEach(function (type) {
      var b = document.createElement('button'); b.className = 'pick';
      b.appendChild(tankIcon(type, 60));
      var c = document.createElement('span'); c.className = 'cost'; c.textContent = DUEL.COSTS[type]; b.appendChild(c);
      b.onclick = function () {
        var d = duel && duel.draft; if (!d || d.sent) return;
        if (DUEL.costOf(d.mine) + DUEL.COSTS[type] > duel.setup.points || d.mine.length >= DUEL.MAX_ALLIES) { AUD.play('back'); return; }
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
    var d = duel.draft, left = duel.setup.points - DUEL.costOf(d.mine);
    $('dd-points').textContent = 'Points left: ' + left;
    DUEL.ORDER.forEach(function (type) { shopBtns[type].classList.toggle('no', d.sent || DUEL.COSTS[type] > left || d.mine.length >= DUEL.MAX_ALLIES); });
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
    AUD.play('click'); d.sent = true; $('b-dd-ready').disabled = true; $('dd-wait').textContent = 'Waiting for the other player...';
    renderDraft();
    coopSend({ t: 'dpick', n: d.n, list: d.mine });
    tryStartRound();
  };
  function tryStartRound() {
    var d = duel && duel.draft;
    if (!d || !d.sent || screen !== 'ddraft' || duel.peerPicks[d.n] === undefined) return;
    duel.final[coop.slot] = DUEL.cleanPicks(d.mine, duel.setup.points);
    duel.final[1 - coop.slot] = duel.peerPicks[d.n];
    duel.draft = null;
    startDuelRound();
  }

  function startDuelRound() {
    clearTimeout(duelTimer); clearTimeout(introTimer);
    paused = false;
    var counter = duel.counter, M = duel.match;
    sim = DUEL.createRound({ setup: duel.setup, side: DUEL.hostSide(counter), picks: duel.final, seed: (duel.seed + counter * 7919) >>> 0 });
    sim.cheats = { god: false, freezeAI: false, rapid: false, speed: 1 };
    coopNewAttempt();
    renderer.setMission(sim, duel.seed + counter);
    renderer.snapshot(sim);
    applied = false;
    $('introMode').textContent = '1V1';
    $('introTitle').textContent = 'Round ' + (M.played + 1) + ' of ' + M.rounds;
    $('introName').textContent = DUEL.MAPS[duel.setup.map].name;
    $('introCount').textContent = 'You ' + M.wins[coop.slot] + '  :  ' + M.wins[1 - coop.slot] + ' Opponent';
    $('introIcons').innerHTML = ''; $('introReward').textContent = ''; $('introLives').textContent = '';
    fireHeld = fireLatch = mineLatch = false;
    show('intro'); AUD.play('intro'); AUD.setLayers({}); AUD.startMusic('menu');
    introTimer = setTimeout(startPlay, 2000);
  }

  function endDuelRound() {
    applied = true; document.body.classList.remove('playing');
    var res = sim.result, M = duel.match, me = coop.slot;
    DUEL.recordRound(M, res); duel.counter++;
    var winner = res === 'p0' ? 0 : res === 'p1' ? 1 : -1, won = winner === me;
    var over = DUEL.isOver(M), mw = DUEL.matchWinner(M);
    var title = over ? (mw < 0 ? 'DRAW' : mw === me ? 'YOU WIN!' : 'YOU LOSE') : (winner < 0 ? 'DRAW' : won ? 'ROUND WON' : 'ROUND LOST');
    $('ds-title').textContent = title;
    $('ds-score').textContent = 'You ' + M.wins[me] + '  :  ' + M.wins[1 - me] + ' Opponent';
    $('ds-btns').style.display = over ? '' : 'none';
    $('b-ds-rematch').style.display = coop.role === 'host' ? '' : 'none';
    AUD.play(over ? (mw === me ? 'missionClear' : 'gameOver') : (won ? 'missionClear' : 'tankDestroyed'));
    show('dscore');
    if (!over) { duelTimer = setTimeout(function () { if (duel && screen === 'dscore') duelNextStage(); }, 2600); }
  }
  $('b-ds-rematch').onclick = function () {
    AUD.play('click');
    var seed = newSeed(), base = coop.attempt + 4;
    coopSend({ t: 'drematch', seed: seed, base: base });
    duelBeginMatch(duel.setup, seed, base); duelNextStage();
  };
  $('b-ds-game').onclick = function () { AUD.play('back'); duelLeaveGame(true); };
  $('b-ds-party').onclick = function () { AUD.play('back'); duelLeaveParty(); };
  $('b-dp-game').onclick = function () { AUD.play('back'); duelLeaveGame(true); };
  $('b-dp-party').onclick = function () { AUD.play('back'); duelLeaveParty(); };

  /* ---------- main loop ---------- */
  // Frame rate limiter: draws only when the next frame is due (0 means as fast as the screen goes).
  var capDue = 0;
  // Moves the game forward by the real time that passed. It does not draw, so it can also run
  // while the window is hidden or minimized, and the other players never have to wait for us.
  function advance(now) {
    var dt = Math.min(0.1, (now - lastT) / 1000); lastT = now;
    if (coop && coop.go && (screen === 'play' || screen === 'pause')) {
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
        showFps: save.options.showFps, fps: fps, debug: debugOverlay, dim: screen !== 'play', youSlot: coop ? coop.slot : undefined,
        hud: duel && duel.match ? { duel: { slot: coop.slot, you: duel.match.wins[coop.slot], opp: duel.match.wins[1 - coop.slot], round: Math.min(duel.match.played + 1, duel.match.rounds), rounds: duel.match.rounds } } : { lives: run.lives, mission: hudMission, label: hudLabel, kills: run.tanksDestroyed + (applied ? 0 : sim.kills),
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
  AUD.init(); AUD.startMusic('menu');
  requestAnimationFrame(frame);
  warmUp();

  // Debug hooks used by the automated screenshot tool and tests.
  window.__tanksDebug = {
    screen: function () { return screen; },
    startPractice: startPractice, startCampaign: startCampaign, openLevels: openLevels, openOptions: function () { loadOptionsUi(); show('options'); },
    skipIntro: startPlay, togglePause: togglePause, goMenu: goMenu,
    advance: function (n, cmd) { for (var i = 0; i < n && !sim.done; i++) stepWith(cmd || { moveX: 0, moveY: 0, aimAngle: 0, fire: false, mine: false }); },
    sim: function () { return sim; }, run: function () { return run; },
    setSave: function (s) { save = SAVE.sanitize(s); updateMenu(); },
    openAdmin: openAdmin, tryPin: function (v) { $('pinInput').value = v; submitPin(); }, adminOK: function () { return adminOK; },
    warmMs: function () { return warmMs; },
    duelInfo: function () { return duel ? { setup: duel.setup, match: duel.match, counter: duel.counter, final: duel.final } : null; },
    coopInfo: function () { return coop ? { slot: coop.slot, role: coop.role, attempt: coop.attempt, go: coop.go, tick: sim ? sim.tick : -1, hashes: coop.ls ? coop.ls.myHash : {}, stats: coop.ls ? coop.ls.stats : null, stalled: coop.stalled, code: coop.code } : null; },
    cheats: function () { return cheats; }, lifeBanner: showLifeBanner, adminClick: function (id) { $(id).click(); }
  };
})();
