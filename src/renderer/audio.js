/* Every sound and the music are synthesized with the Web Audio API.
   No audio files are loaded or shipped. */
(function () {
  'use strict';
  var TK = window.TK = window.TK || {};
  var CONFIG = TK.config;

  var ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
  var vol = { music: 0.6, sfx: 0.8, muted: false };
  var music = { on: false, mode: 'menu', timer: null, step: 0, next: 0, layers: {}, seed: 1 };

  function init() {
    if (ctx) return true;
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain(); master.connect(ctx.destination);
      sfxBus = ctx.createGain(); sfxBus.connect(master);
      musicBus = ctx.createGain(); musicBus.connect(master);
      var len = ctx.sampleRate * 1.5, b = ctx.createBuffer(1, len, ctx.sampleRate), d = b.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      noiseBuf = b;
      applyVolumes();
      return true;
    } catch (e) { ctx = null; return false; }
  }
  function resume() { if (init() && ctx.state === 'suspended') ctx.resume().catch(function () {}); }
  function applyVolumes() {
    if (!ctx) return;
    master.gain.value = vol.muted ? 0 : 1;
    sfxBus.gain.value = vol.sfx * 0.8;
    musicBus.gain.value = vol.music * 0.5;
  }
  function setVolumes(m, s, muted) { vol.music = m; vol.sfx = s; vol.muted = !!muted; applyVolumes(); }

  function env(g, t, a, peak, d) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  }
  function out(bus, pan) {
    if (ctx.createStereoPanner && pan) { var p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); p.connect(bus); return p; }
    return bus;
  }
  function tone(type, f0, f1, t, dur, peak, dest) {
    var o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    env(g, t, 0.004, peak, dur); o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(t, dur, peak, f0, f1, ftype, dest) {
    var s = ctx.createBufferSource(); s.buffer = noiseBuf;
    var f = ctx.createBiquadFilter(); f.type = ftype || 'lowpass'; f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    var g = ctx.createGain(); env(g, t, 0.004, peak, dur);
    s.connect(f); f.connect(g); g.connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  var SFX = {
    shot: function (t, d) { tone('square', 620, 160, t, 0.13, 0.35, d); noise(t, 0.06, 0.25, 3000, 800, 'highpass', d); },
    rocket: function (t, d) { noise(t, 0.4, 0.4, 2400, 300, 'bandpass', d); tone('sawtooth', 260, 70, t, 0.35, 0.22, d); },
    ricochet: function (t, d) { tone('sine', 2200, 1200, t, 0.16, 0.3, d); tone('triangle', 3300, 1800, t, 0.08, 0.12, d); noise(t, 0.04, 0.12, 6000, 3000, 'highpass', d); },
    bulletWall: function (t, d) { noise(t, 0.07, 0.25, 1800, 400, 'lowpass', d); },
    bulletHit: function (t, d) { noise(t, 0.08, 0.2, 2200, 500, 'lowpass', d); },
    bulletCancel: function (t, d) { tone('triangle', 900, 300, t, 0.12, 0.3, d); noise(t, 0.06, 0.2, 5000, 1500, 'highpass', d); },
    mineLaid: function (t, d) { tone('triangle', 260, 110, t, 0.1, 0.35, d); tone('square', 90, 70, t + 0.05, 0.08, 0.15, d); },
    mineBeep: function (t, d, o) { tone('square', o && o.urgent ? 1500 : 1000, o && o.urgent ? 1500 : 1000, t, 0.06, 0.12, d); },
    explosion: function (t, d) { noise(t, 1.0, 0.9, 2200, 90, 'lowpass', d); tone('sine', 110, 28, t, 0.7, 0.8, d); noise(t, 0.12, 0.5, 6000, 800, 'highpass', d); },
    tankDestroyed: function (t, d) { noise(t, 0.7, 0.8, 2600, 120, 'lowpass', d); tone('sawtooth', 420, 55, t, 0.55, 0.3, d); tone('sine', 90, 30, t, 0.5, 0.6, d); },
    whiteHum: function (t, d, o) { var p = o && o.vol != null ? o.vol : 0.05; var os = tone('sine', 150, 150, t, 0.3, p, d); var l = ctx.createOscillator(), lg = ctx.createGain(); l.frequency.value = 9; lg.gain.value = 6; l.connect(lg); lg.connect(os.frequency); l.start(t); l.stop(t + 0.35); },
    click: function (t, d) { tone('square', 700, 500, t, 0.05, 0.18, d); },
    back: function (t, d) { tone('square', 500, 350, t, 0.06, 0.18, d); },
    missionClear: function (t, d) { [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5].forEach(function (f, i) { tone('square', f, f, t + i * 0.13, 0.22, 0.2, d); tone('triangle', f / 2, f / 2, t + i * 0.13, 0.25, 0.2, d); }); },
    gameOver: function (t, d) { [392, 349.23, 311.13, 261.63, 196].forEach(function (f, i) { tone('sawtooth', f, f * 0.98, t + i * 0.28, 0.36, 0.22, d); }); },
    extraLife: function (t, d) { [659.25, 783.99, 987.77, 1318.5, 1567.98].forEach(function (f, i) { tone('triangle', f, f, t + i * 0.07, 0.16, 0.3, d); }); },
    medal: function (t, d) { [523.25, 523.25, 659.25, 783.99, 1046.5].forEach(function (f, i) { tone('sawtooth', f, f, t + i * 0.12, 0.3, 0.16, d); tone('square', f * 2, f * 2, t + i * 0.12, 0.2, 0.05, d); }); },
    intro: function (t, d) { [220, 329.63, 440].forEach(function (f, i) { tone('square', f, f, t + i * 0.11, 0.16, 0.16, d); }); }
  };

  function play(name, o) {
    if (vol.muted || !init() || !SFX[name]) return;
    if (ctx.state === 'suspended') return;
    try {
      var pan = o && o.x != null ? (o.x / CONFIG.grid.w * 2 - 1) * 0.7 : 0;
      SFX[name](ctx.currentTime + 0.001, out(sfxBus, pan), o);
    } catch (e) { /* never let audio break the game */ }
  }

  /* ---------- music ---------- */
  var A = 220;
  function hz(semi) { return A * Math.pow(2, semi / 12); }
  var BPM = 124, STEP = 60 / BPM / 4;

  // Patterns are 16 steps. Values are semitones above A3, null is a rest.
  var BASS = [-24, null, -24, null, -21, null, -24, null, -26, null, -26, null, -29, null, -26, null];
  var LAYERS = {
    brown: function (s, t, d) { if (s % 4 === 2) pluck(hz(s % 8 === 2 ? 12 : 7), t, 0.22, 0.2, d); },
    grey: function (s, t, d) { if (s === 0 || s === 8) { [0, 3, 7].forEach(function (n) { tone('triangle', hz(n), hz(n), t, 0.5, 0.1, d); }); } },
    teal: function (s, t, d) { var m = { 3: 19, 7: 24, 11: 22, 15: 17 }; if (m[s] != null) bell(hz(m[s]), t, d); },
    yellow: function (s, t, d) { if (s % 2 === 1) tone('square', hz(s % 4 === 1 ? 12 : 15), hz(s % 4 === 1 ? 12 : 15), t, 0.05, 0.08, d); },
    red: function (s, t, d) { var m = { 0: 12, 3: 15, 6: 17, 8: 19, 11: 17, 14: 15 }; if (m[s] != null) tone('sawtooth', hz(m[s]), hz(m[s]), t, 0.16, 0.09, d); },
    green: function (s, t, d) { if (s % 4 === 0) { tone('sine', hz(-36), hz(-36) * 0.98, t, 0.3, 0.5, d); } },
    purple: function (s, t, d) { var arp = [0, 3, 7, 12]; tone('square', hz(arp[s % 4] + 12), hz(arp[s % 4] + 12), t, 0.07, 0.045, d); },
    white: function (s, t, d) { if (s === 0 || s === 8) { var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(hz(19), t); o.frequency.linearRampToValueAtTime(hz(24), t + 0.9); env(g, t, 0.3, 0.07, 0.8); o.connect(g); g.connect(d); o.start(t); o.stop(t + 1.2); } },
    black: function (s, t, d) { if (s === 0 || s === 6 || s === 10) { var o = tone('sawtooth', hz(s === 6 ? -21 : -24), hz(s === 6 ? -21 : -24), t, 0.2, 0.22, d); } }
  };
  function pluck(f, t, dur, peak, d) {
    var o = ctx.createOscillator(), g = ctx.createGain(), bp = ctx.createBiquadFilter();
    o.type = 'triangle'; o.frequency.value = f; bp.type = 'bandpass'; bp.frequency.value = f * 2; bp.Q.value = 2;
    env(g, t, 0.003, peak, dur); o.connect(bp); bp.connect(g); g.connect(d); o.start(t); o.stop(t + dur + 0.05);
  }
  function bell(f, t, d) { tone('sine', f, f, t, 0.7, 0.1, d); tone('sine', f * 2.01, f * 2.01, t, 0.4, 0.04, d); }

  /* Long form music. Every bar has its own chord, bass line and melody, picked from lists with a
     seeded hash, and every 8 bar phrase picks a new chord progression. It would take many minutes
     before the same bars come back in the same order. */
  var PROGS = [
    [0, -4, 3, -2], [0, 3, -2, -4], [0, 5, -4, -2], [0, -4, -2, 7], [0, 7, -4, 3],
    [5, -2, 3, 0], [0, -2, -4, 7], [3, -2, 0, 5], [0, 5, 7, -4], [-4, 3, 0, -2]
  ];
  var MINOR_ROOTS = { 0: 1, 5: 1, 7: 1 };
  var SCALE = [-4, -2, 0, 2, 3, 5, 7, 8, 10, 12, 14, 15, 17, 19, 20, 22, 24];   // A natural minor over two octaves
  var BASS_PATTERNS = [
    [[0, 0], [3, 0], [6, 7], [8, 0], [11, 0], [14, 7]],
    [[0, 0], [2, 0], [4, 12], [8, 0], [10, 7], [12, 5]],
    [[0, 0], [4, 0], [8, 7], [12, 4]],
    [[0, 0], [6, 0], [8, 12], [14, 7]],
    [[0, 0], [2, 7], [4, 0], [6, 7], [8, 0], [10, 7], [12, 12], [14, 7]],
    [[0, 0], [3, 12], [8, 0], [11, 7], [12, 5], [14, 3]]
  ];
  var CALM_ARPS = [[0, 1, 2, 1], [0, 2, 1, 2], [2, 1, 0, 1], [0, 1, 2, 3], [3, 2, 1, 0], [0, 2, 3, 2]];
  function hash(a, b) {
    var h = (a * 374761393 + b * 668265263 + music.seed * 2246822519) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
    return (h >>> 0);
  }
  function chordAt(bar) {
    var phrase = Math.floor(bar / 8), inPhrase = bar % 8;
    var prog = PROGS[hash(phrase, 11) % PROGS.length];
    var root = prog[inPhrase % 4];
    // the last bar of a phrase sometimes leans on the fifth to lead into the next one
    if (inPhrase === 7 && hash(phrase, 12) % 3 === 0) root = 7;
    return { root: root, minor: !!MINOR_ROOTS[root], phrase: phrase, inPhrase: inPhrase };
  }
  function triad(c) { return c.minor ? [0, 3, 7, 12] : [0, 4, 7, 12]; }
  function nearScale(n) {
    var best = SCALE[0];
    SCALE.forEach(function (v) { if (Math.abs(v - n) < Math.abs(best - n)) best = v; });
    return best;
  }

  function scheduleStep(gs, t) {
    var d = musicBus, s = gs % 16, bar = Math.floor(gs / 16), c = chordAt(bar), hb = hash(bar, 3);
    var tri = triad(c);
    if (music.mode === 'play') {
      var fill = c.inPhrase % 4 === 3;
      if (s % 4 === 0) { tone('sine', 140, 45, t, 0.16, 0.5, d); }
      if (s % 4 === 2 || (fill && s >= 12)) noise(t, 0.04, 0.07, 7000, 5000, 'highpass', d);
      if (s % 8 === 4 || (fill && s === 14)) noise(t, 0.09, 0.1, 2500, 1200, 'bandpass', d);
      if (hb % 5 === 0 && s === 15) noise(t, 0.05, 0.06, 7000, 5000, 'highpass', d);
      // bass follows the chord root
      var bp = BASS_PATTERNS[hb % BASS_PATTERNS.length];
      for (var i = 0; i < bp.length; i++) {
        if (bp[i][0] === s) { var bn = c.root - 24 + (bp[i][1] === 4 ? tri[1] : bp[i][1] === 3 ? tri[1] : bp[i][1]); tone('triangle', hz(bn), hz(bn), t, STEP * 1.8, 0.28, d); }
      }
      // soft chord pad on the first step of a bar
      if (s === 0) tri.slice(0, 3).forEach(function (n) { tone('triangle', hz(c.root + n - 12), hz(c.root + n - 12), t, STEP * 14, 0.035, d); });
      // a quiet lead melody on most bars, a different tune each time
      if (hb % 4 !== 0 && (s % 2 === 0) && hash(bar * 16 + s, 5) % 3 !== 0) {
        var idx = hash(bar * 16 + s, 7) % tri.length;
        var note = nearScale(c.root + tri[idx] + (hash(bar, 9) % 2 ? 12 : 0));
        if (hash(bar * 16 + s, 13) % 5 === 0) note = nearScale(note + 2);
        tone('square', hz(note), hz(note), t, STEP * 1.6, 0.03, d);
      }
      Object.keys(music.layers).forEach(function (k) { if (music.layers[k] && LAYERS[k]) LAYERS[k](s, t, d); });
    } else {
      // calm menu music: a slow chord, a soft bass and a wandering arpeggio that changes every bar
      if (s === 0) tri.slice(0, 3).forEach(function (n) { tone('triangle', hz(c.root + n - 12), hz(c.root + n - 12), t, STEP * 15, 0.09, d); });
      if (s % 8 === 0) tone('sine', hz(c.root - 24), hz(c.root - 24), t, STEP * 7, 0.25, d);
      if (s % 2 === 0) {
        var arp = CALM_ARPS[hb % CALM_ARPS.length], n2 = c.root + tri[arp[(s / 2) % 4]] + 12;
        tone('sine', hz(n2), hz(n2), t, 0.28, 0.05, d);
      }
      if (c.inPhrase % 2 === 1 && s === 8 && hash(bar, 21) % 2 === 0) bell(hz(nearScale(c.root + tri[2] + 12)), t, d);
    }
  }
  function tick() {
    if (!ctx || !music.on) return;
    while (music.next < ctx.currentTime + 0.18) {
      scheduleStep(music.step, music.next);
      music.step++; music.next += STEP;
    }
  }
  function startMusic(mode) {
    if (!init()) return;
    if (music.on && music.mode === mode) return;
    music.mode = mode; music.step = 0; music.seed = (Math.random() * 1e9) | 0;
    if (!music.on) {
      music.on = true; music.next = ctx.currentTime + 0.05;
      music.timer = setInterval(tick, 40);
    } else { music.next = ctx.currentTime + 0.05; }
  }
  function stopMusic() { music.on = false; if (music.timer) { clearInterval(music.timer); music.timer = null; } }
  // set is an object like {red:true, green:true} of enemy types still alive
  function setLayers(set) { music.layers = set || {}; }

  TK.audio = { init: init, resume: resume, setVolumes: setVolumes, play: play, startMusic: startMusic, stopMusic: stopMusic, setLayers: setLayers };
})();
