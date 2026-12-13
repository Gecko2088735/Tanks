/* Draws a simulation state onto a canvas. Read only: it never changes the state.
   Visual effects (smoke, sparks, track marks) live here, not in the simulation. */
(function () {
  'use strict';
  var TK = window.TK = window.TK || {};
  var CONFIG = TK.config, ART = TK.art;
  var T = CONFIG.tilePx, HUD = CONFIG.hudPx;
  var W = CONFIG.grid.w * T, H = CONFIG.grid.h * T + HUD;

  function Renderer(canvas) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d');
    canvas.width = W; canvas.height = H;
    this.arena = null; this.decals = null; this.dctx = null;
    this.particles = []; this.prev = {}; this.lastStamp = {}; this.trail = {};
    this.seed = 1; this.shake = 0; this.flash = 0;
  }

  function SIM_HUMAN(t) { return t.human !== undefined ? t.human : t.team === 'player'; }

  Renderer.prototype.setMission = function (state, seed) {
    this.seed = seed || 1;
    this.arena = ART.renderArena(state, this.seed);
    this.decals = document.createElement('canvas'); this.decals.width = state.w * T; this.decals.height = state.h * T;
    this.dctx = this.decals.getContext('2d');
    this.particles = []; this.prev = {}; this.lastStamp = {}; this.trail = {}; this.shake = 0;
    var self = this;
    state.wrecks.forEach(function (w) { ART.drawWreck(self.dctx, w, self.seed); });
  };

  // Redraw the floor and blocks from the current walls (used after a co-op state repair).
  Renderer.prototype.refreshArena = function (state) { this.arena = ART.renderArena(state, this.seed); };

  // Remember last tick positions so drawing can blend between ticks.
  Renderer.prototype.snapshot = function (state) {
    var p = {};
    state.tanks.forEach(function (t) { p['t' + t.id] = [t.x, t.y, t.body, t.turret]; });
    state.bullets.forEach(function (b) { p['b' + b.id] = [b.x, b.y]; });
    this.prev = p;
  };

  function lerpAng(a, b, f) { var d = ((b - a) % (Math.PI * 2) + Math.PI * 3) % (Math.PI * 2) - Math.PI; return a + d * f; }

  Renderer.prototype.fx = function (events, state) {
    var self = this, rebuild = false;
    events.forEach(function (e) {
      var x = e.x * T, y = e.y * T, i;
      if (e.type === 'explosion') {
        self.shake = Math.max(self.shake, 9);
        self.particles.push({ k: 'ring', x: x, y: y, age: 0, life: 26, r: CONFIG.mine.blastRadius * T });
        for (i = 0; i < 26; i++) self.puff(x, y, 'fire');
        for (i = 0; i < 14; i++) self.puff(x, y, 'smoke');
      } else if (e.type === 'blockBreak') {
        rebuild = true;
        for (i = 0; i < 10; i++) self.puff(x, y, 'spark');
        for (i = 0; i < 5; i++) self.puff(x, y, 'smoke');
      } else if (e.type === 'tankDestroyed') {
        self.shake = Math.max(self.shake, 6);
        self.particles.push({ k: 'ring', x: x, y: y, age: 0, life: 20, r: 1.3 * T });
        for (i = 0; i < 20; i++) self.puff(x, y, 'fire');
        for (i = 0; i < 16; i++) self.puff(x, y, 'smoke');
        ART.drawWreck(self.dctx, { x: e.x, y: e.y }, self.seed);
      } else if (e.type === 'shot') {
        for (i = 0; i < 4; i++) self.puff(x, y, 'spark');
      } else if (e.type === 'ricochet' || e.type === 'bulletWall' || e.type === 'bulletHit' || e.type === 'bulletCancel') {
        for (i = 0; i < 6; i++) self.puff(x, y, 'spark');
      }
    });
    if (rebuild) this.arena = ART.renderArena(state, this.seed);
  };

  Renderer.prototype.puff = function (x, y, kind) {
    var a = Math.random() * Math.PI * 2, s = kind === 'spark' ? 1.5 + Math.random() * 2.5 : 0.5 + Math.random() * 2.4;
    this.particles.push({
      k: kind, x: x, y: y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0,
      life: kind === 'smoke' ? 50 + Math.random() * 40 : kind === 'spark' ? 10 + Math.random() * 8 : 18 + Math.random() * 14,
      r: kind === 'smoke' ? 8 + Math.random() * 8 : kind === 'spark' ? 1.5 : 5 + Math.random() * 7
    });
  };

  Renderer.prototype.stampTracks = function (state) {
    var d = this.dctx;
    state.tanks.forEach(function (t) {
      if (!t.alive) return;
      var last = this.lastStamp[t.id];
      if (last === undefined) { this.lastStamp[t.id] = t.treadDist; return; }
      if (t.treadDist - last < 0.32) return;
      this.lastStamp[t.id] = t.treadDist;
      d.save(); d.translate(t.x * T, t.y * T); d.rotate(t.body);
      d.fillStyle = 'rgba(70,45,20,0.20)';
      d.fillRect(-4, -17, 6, 6); d.fillRect(-4, 11, 6, 6);
      d.restore();
    }, this);
  };

  Renderer.prototype.drawBackdrop = function (ctx) {
    ctx.fillStyle = '#2a1c10'; ctx.fillRect(0, 0, W, H);
  };

  // opts: {alpha, mouse:{x,y}|null, time, hud:{lives, mission, kills, mines}, showFps, fps, crosshair, dim}
  Renderer.prototype.draw = function (state, alpha, opts) {
    var ctx = this.ctx, self = this, i;
    opts = opts || {};
    this.drawBackdrop(ctx);
    ctx.save();
    ctx.translate(0, HUD);
    if (this.shake > 0.3) { ctx.translate((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake); this.shake *= 0.86; }
    ctx.drawImage(this.arena, 0, 0);
    if (state) this.stampTracks(state);
    ctx.drawImage(this.decals, 0, 0);

    if (state) {
      state.mines.forEach(function (m) { ART.drawMine(ctx, m, opts.time || 0); });
      // tanks
      var tanks = state.tanks.slice().sort(function (a, b) { return a.y - b.y; });
      tanks.forEach(function (t) {
        if (!t.alive) return;
        var p = self.prev['t' + t.id], x = t.x, y = t.y, bo = t.body, tu = t.turret;
        if (p && alpha < 1) { x = p[0] + (t.x - p[0]) * alpha; y = p[1] + (t.y - p[1]) * alpha; bo = lerpAng(p[2], t.body, alpha); tu = SIM_HUMAN(t) ? t.turret : lerpAng(p[3], t.turret, alpha); }
        var a = 1;
        if (t.invisible) {
          // White tank has faded out. Show a very faint shimmer so the eye can catch it up close.
          a = 0;
          var near = state.tanks.some(function (o) { return o.team !== t.team && o.alive && Math.hypot(o.x - t.x, o.y - t.y) < 1.6; });
          if (near) a = 0.07;
          if (a === 0) return;
        } else if (t.type === 'white' && state.clock > CONFIG.whiteInvisibleAfter - 60) {
          a = Math.max(0.05, (CONFIG.whiteInvisibleAfter - state.clock) / 60);
        }
        // On every screen you are blue and the other player is red.
        var ys = opts && opts.youSlot, look = t;
        if (ys !== undefined && t.type === 'player') look = { type: 'player', slot: opts.colorOf ? opts.colorOf(t) : t.slot === ys ? 0 : 1 };
        if (t.type !== 'player' && SIM_HUMAN(t) && opts && opts.colorOf) look = t;
        ART.drawTank(ctx, look, x * T, y * T, bo, tu, t.treadDist * T, a);
        if (state.duel && !SIM_HUMAN(t)) {   // bought tanks wear their team color underneath
          var myTeam = opts && opts.myTeam ? opts.myTeam : ys === 1 ? 'enemy' : 'player';
          ctx.strokeStyle = t.team === myTeam ? '#5b8cff' : '#ff6a5a'; ctx.lineWidth = 3;
          ctx.beginPath(); ctx.arc(x * T, y * T + 2, 22, 0, Math.PI * 2); ctx.stroke();
        }
        if (SIM_HUMAN(t) && state.slots && state.slots.length > 1) {   // name tags
          var you = opts && opts.youSlot === t.slot, tag = state.duel ? (you ? 'YOU' : 'OPP') : (you ? 'YOU' : 'P' + (t.slot + 1));
          if (opts && opts.names && opts.names[t.slot]) tag = you ? 'YOU' : opts.names[t.slot];
          ctx.font = '800 12px "Trebuchet MS", Verdana, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          var tw = Math.max(34, ctx.measureText(tag).width + 10);
          ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.fillRect(x * T - tw / 2, y * T - 40, tw, 15);
          var mine = opts && opts.teamOf && opts.teamOf(t) === 'mine';
          ctx.fillStyle = you ? '#9bff9b' : state.duel ? (mine ? '#bcd2ff' : '#ffb0a6') : '#f2dfb8'; ctx.fillText(tag, x * T, y * T - 32);
        }
      });
      // bullets and rocket trails
      state.bullets.forEach(function (b) {
        var p = self.prev['b' + b.id], x = b.x, y = b.y;
        if (p && alpha < 1) { x = p[0] + (b.x - p[0]) * alpha; y = p[1] + (b.y - p[1]) * alpha; }
        var tr = self.trail[b.id] || (self.trail[b.id] = []);
        tr.push([x, y]); if (tr.length > 9) tr.shift();
        if (b.kind === 'rocket') {
          for (var k = 0; k < tr.length - 1; k++) {
            ctx.fillStyle = 'rgba(255,170,60,' + (0.04 + 0.05 * k) + ')';
            ctx.beginPath(); ctx.arc(tr[k][0] * T, tr[k][1] * T, 2 + k * 0.5, 0, Math.PI * 2); ctx.fill();
          }
        }
        ART.drawBullet(ctx, { x: x, y: y, vx: b.vx, vy: b.vy, kind: b.kind });
      });
      var live = {}; state.bullets.forEach(function (b) { live[b.id] = 1; });
      for (var id in this.trail) if (!live[id]) delete this.trail[id];
    }

    // particles
    for (i = this.particles.length - 1; i >= 0; i--) {
      var p = this.particles[i];
      p.age++;
      if (p.age > p.life) { this.particles.splice(i, 1); continue; }
      var f = p.age / p.life;
      if (p.k === 'ring') {
        ctx.strokeStyle = 'rgba(255,' + Math.round(200 - 120 * f) + ',60,' + (0.8 * (1 - f)) + ')'; ctx.lineWidth = 6 * (1 - f) + 1;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.2 + 0.8 * Math.sqrt(f)), 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,200,90,' + (0.4 * (1 - f)) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (0.2 + 0.8 * Math.sqrt(f)), 0, Math.PI * 2); ctx.fill();
        continue;
      }
      p.x += p.vx; p.y += p.vy; p.vx *= 0.95; p.vy *= 0.95;
      if (p.k === 'smoke') { p.vy -= 0.02; ctx.fillStyle = 'rgba(70,64,60,' + (0.38 * (1 - f)) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 + f), 0, Math.PI * 2); ctx.fill(); }
      else if (p.k === 'fire') { ctx.fillStyle = 'rgba(255,' + Math.round(210 - 130 * f) + ',40,' + (0.9 * (1 - f)) + ')'; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * (1 - f * 0.6), 0, Math.PI * 2); ctx.fill(); }
      else { ctx.fillStyle = 'rgba(255,240,170,' + (1 - f) + ')'; ctx.fillRect(p.x - 1, p.y - 1, 2.2, 2.2); }
    }

    if (opts.debug && state) this.drawDebug(ctx, state);
    if (opts.crosshair && opts.mouse) ART.drawCrosshair(ctx, opts.mouse.x, opts.mouse.y - HUD, opts.time || 0);
    ctx.restore();

    this.drawHud(ctx, state, opts);
    if (opts.dim) { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fillRect(0, 0, W, H); }
  };

  // Admin debug overlay: hitboxes, who each enemy is aiming at, mine blast zones, tile grid.
  Renderer.prototype.drawDebug = function (ctx, state) {
    var x, y;
    ctx.save();
    ctx.strokeStyle = 'rgba(0,0,0,0.12)'; ctx.lineWidth = 1;
    for (x = 1; x < state.w; x++) { ctx.beginPath(); ctx.moveTo(x * T, 0); ctx.lineTo(x * T, state.h * T); ctx.stroke(); }
    for (y = 1; y < state.h; y++) { ctx.beginPath(); ctx.moveTo(0, y * T); ctx.lineTo(state.w * T, y * T); ctx.stroke(); }
    state.mines.forEach(function (m) {
      ctx.strokeStyle = m.hot ? 'rgba(255,40,20,0.9)' : 'rgba(255,160,40,0.7)'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(m.x * T, m.y * T, CONFIG.mine.blastRadius * T, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = '700 12px monospace'; ctx.textAlign = 'center'; ctx.fillText((m.fuse / 60).toFixed(1), m.x * T, m.y * T - 18);
    });
    state.tanks.forEach(function (t) {
      if (!t.alive) return;
      ctx.strokeStyle = t.team === 'player' ? '#3fa0ff' : '#ff4a3a'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(t.x * T, t.y * T, CONFIG.tankRadius * T, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(t.x * T, t.y * T); ctx.lineTo(t.x * T + Math.cos(t.turret) * 60, t.y * T + Math.sin(t.turret) * 60); ctx.stroke();
      if (t.team === 'enemy') { ctx.fillStyle = '#fff'; ctx.font = '700 11px monospace'; ctx.textAlign = 'center'; ctx.fillText(t.type + ' #' + t.id, t.x * T, t.y * T - 26); }
    });
    state.bullets.forEach(function (b) { ctx.strokeStyle = '#ffee55'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(b.x * T, b.y * T); ctx.lineTo((b.x + b.vx * 0.25) * T, (b.y + b.vy * 0.25) * T); ctx.stroke(); });
    ctx.restore();
  };

  Renderer.prototype.drawHud = function (ctx, state, o) {
    var hud = o.hud; if (!hud) return;
    ctx.fillStyle = '#3a2a1b'; ctx.fillRect(0, 0, W, HUD);
    ctx.fillStyle = '#241709'; ctx.fillRect(0, HUD - 3, W, 3);
    ctx.textBaseline = 'middle';
    var font = function (px, wt) { ctx.font = (wt || 700) + ' ' + px + 'px "Trebuchet MS", Verdana, sans-serif'; };
    var i, flash = hud.lifeFlash > 0 && Math.floor(hud.lifeFlash / 6) % 2 === 0;
    if (hud.duel) {
      var dd = hud.duel;
      ctx.textBaseline = 'middle'; font(22, 800);
      ctx.textAlign = 'left'; ctx.fillStyle = '#9db8ff'; ctx.fillText((dd.teams ? 'YOUR TEAM  ' : 'YOU  ') + dd.you, 20, HUD / 2 - 1);
      ctx.textAlign = 'right'; ctx.fillStyle = '#ff9d90'; ctx.fillText(dd.opp + (dd.teams ? '  OTHER TEAM' : '  OPPONENT'), W - 20, HUD / 2 - 1);
      ctx.textAlign = 'center'; ctx.fillStyle = '#fff3d6'; ctx.fillText('Round ' + dd.round + ' of ' + dd.rounds, W / 2, HUD / 2 - 1);
      if (o.showFps) { ctx.textAlign = 'right'; font(13); ctx.fillStyle = '#f2dfb8'; ctx.fillText(Math.round(o.fps || 0) + ' FPS', W - 190, HUD / 2 - 1); }
      if (hud.cheats) { ctx.textAlign = 'left'; font(11, 800); ctx.fillStyle = '#ff7b6b'; ctx.fillText('ADMIN: ' + hud.cheats, 16, HUD - 7); }
      return;
    }
    // lives: little blue tanks, then a plain number when there are many
    var shown = Math.min(hud.lives, 6);
    for (i = 0; i < shown; i++) ART.drawTank(ctx, { type: 'player', slot: 0 }, 30 + i * 30, HUD / 2 - 1, 0, 0, 0, 1, 0.5);
    if (hud.lives > 6 || flash) { ctx.fillStyle = flash ? '#9bff9b' : '#f2dfb8'; font(17, 800); ctx.textAlign = 'left'; ctx.fillText('x' + hud.lives, 30 + shown * 30 - 6, HUD / 2 - 1); }
    ctx.textAlign = 'center'; font(22, 800); ctx.fillStyle = '#fff3d6';
    ctx.fillText(hud.label || ('Mission ' + hud.mission), W / 2, HUD / 2 - 1);
    if (o.showFps) { ctx.textAlign = 'right'; font(15); ctx.fillStyle = '#f2dfb8'; ctx.fillText(Math.round(o.fps || 0) + ' FPS', W - 16, HUD / 2 - 1); }
    if (hud.cheats) { ctx.textAlign = 'left'; font(11, 800); ctx.fillStyle = '#ff7b6b'; ctx.fillText('ADMIN: ' + hud.cheats, 16, HUD - 7); }
  };

  Renderer.W = W; Renderer.H = H;
  TK.Renderer = Renderer;
})();
