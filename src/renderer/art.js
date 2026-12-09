/* All art is drawn here with canvas code. Nothing is loaded from disk or copied. */
(function () {
  'use strict';
  var TK = window.TK = window.TK || {};
  var CONFIG = TK.config;
  var T = CONFIG.tilePx;

  function rng(seed) { var s = seed >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  /* ---------- arena (floor, border, blocks) pre-rendered once per mission ---------- */
  function renderArena(state, seed) {
    var w = state.w * T, h = state.h * T;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    var rand = rng(seed || 1);
    var x, y;
    // Border ring: dark wood planks.
    ctx.fillStyle = '#4a3220'; ctx.fillRect(0, 0, w, h);
    for (y = 0; y < state.h; y++) {
      for (x = 0; x < state.w; x++) {
        var border = x === 0 || y === 0 || x === state.w - 1 || y === state.h - 1;
        if (border) {
          ctx.fillStyle = (x + y) % 2 ? '#523725' : '#4a3220'; ctx.fillRect(x * T, y * T, T, T);
          ctx.strokeStyle = 'rgba(0,0,0,0.25)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x * T, y * T + T / 2); ctx.lineTo(x * T + T, y * T + T / 2); ctx.stroke();
        }
      }
    }
    // Floor: warm tan checker with soft speckles.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#d9bf8c' : '#e3cb9b';
        ctx.fillRect(x * T, y * T, T, T);
      }
    }
    for (var i = 0; i < 520; i++) {
      var sx = T + rand() * (w - 2 * T), sy = T + rand() * (h - 2 * T);
      ctx.fillStyle = rand() < 0.5 ? 'rgba(120,90,50,0.10)' : 'rgba(255,245,220,0.10)';
      ctx.fillRect(sx, sy, 2 + rand() * 3, 2 + rand() * 2);
    }
    // Inner shadow along the border.
    var g = ctx.createLinearGradient(0, T, 0, T + 14); g.addColorStop(0, 'rgba(0,0,0,0.28)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(T, T, w - 2 * T, 14);
    g = ctx.createLinearGradient(T, 0, T + 14, 0); g.addColorStop(0, 'rgba(0,0,0,0.22)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g; ctx.fillRect(T, T, 14, h - 2 * T);
    // Block drop shadows on the floor.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (state.walls[y * state.w + x]) { ctx.fillStyle = 'rgba(60,40,15,0.30)'; ctx.fillRect(x * T + 5, y * T + 8, T, T); }
      }
    }
    // Blocks: lighter top face, darker side, grain lines.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (!state.walls[y * state.w + x]) continue;
        var px = x * T, py = y * T, depth = 8;
        ctx.fillStyle = '#5c3a1c'; ctx.fillRect(px, py + depth, T, T - depth + 0);   // side face
        ctx.fillStyle = '#3f2711'; ctx.fillRect(px, py + T - 3, T, 3);
        var tg = ctx.createLinearGradient(px, py, px, py + T - depth);
        tg.addColorStop(0, '#b27a43'); tg.addColorStop(1, '#9a6633');
        ctx.fillStyle = tg; ctx.fillRect(px, py, T, T - depth);                      // top face
        ctx.strokeStyle = 'rgba(70,40,15,0.35)'; ctx.lineWidth = 1;
        for (var k = 0; k < 4; k++) {
          var gy = py + 6 + k * 8 + rand() * 2;
          ctx.beginPath(); ctx.moveTo(px + 2, gy); ctx.bezierCurveTo(px + 14, gy - 2, px + 30, gy + 2, px + T - 2, gy - 1); ctx.stroke();
        }
        ctx.fillStyle = 'rgba(255,230,180,0.35)'; ctx.fillRect(px, py, T, 2); ctx.fillRect(px, py, 2, T - depth);
        ctx.fillStyle = 'rgba(40,20,5,0.28)'; ctx.fillRect(px + T - 2, py, 2, T - depth);
        ctx.strokeStyle = 'rgba(50,28,10,0.55)'; ctx.strokeRect(px + 0.5, py + 0.5, T - 1, T - depth - 1);
      }
    }
    return c;
  }

  /* ---------- tanks ---------- */
  function colorsFor(tank) {
    if (tank.type === 'player') return CONFIG.player.colors[tank.slot] || CONFIG.player.colors[0];
    return CONFIG.enemies[tank.type].colors;
  }

  function drawTank(ctx, tank, x, y, body, turret, treadPhase, alpha, scale) {
    var col = colorsFor(tank);
    var s = (scale || 1) * T / 48;
    ctx.save();
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.translate(x, y);
    ctx.scale(s, s);
    // soft shadow
    ctx.fillStyle = 'rgba(40,25,5,0.28)';
    ctx.save(); ctx.translate(4, 6); ctx.rotate(body); rr(ctx, -19, -16, 38, 32, 6); ctx.fill(); ctx.restore();
    // body group
    ctx.save(); ctx.rotate(body);
    // treads
    ctx.fillStyle = '#26221e';
    rr(ctx, -20, -19, 40, 9, 3); ctx.fill();
    rr(ctx, -20, 10, 40, 9, 3); ctx.fill();
    ctx.strokeStyle = '#4d4741'; ctx.lineWidth = 2;
    var off = ((treadPhase * 0.6) % 6 + 6) % 6;
    for (var tx = -20 + off; tx < 20; tx += 6) {
      ctx.beginPath(); ctx.moveTo(tx, -19); ctx.lineTo(tx, -10); ctx.moveTo(tx, 10); ctx.lineTo(tx, 19); ctx.stroke();
    }
    // hull
    var hg = ctx.createLinearGradient(0, -12, 0, 12); hg.addColorStop(0, col.light); hg.addColorStop(0.35, col.body); hg.addColorStop(1, col.dark);
    ctx.fillStyle = hg; rr(ctx, -18, -12, 36, 24, 6); ctx.fill();
    ctx.strokeStyle = col.dark; ctx.lineWidth = 2; rr(ctx, -18, -12, 36, 24, 6); ctx.stroke();
    ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(-17, 3, 34, 3);
    ctx.restore();
    // turret group
    ctx.save(); ctx.rotate(turret);
    ctx.fillStyle = col.dark; rr(ctx, 4, -4.5, 24, 9, 3); ctx.fill();
    var bg = ctx.createLinearGradient(0, -4, 0, 4); bg.addColorStop(0, col.light); bg.addColorStop(1, col.body);
    ctx.fillStyle = bg; rr(ctx, 5, -3.2, 21, 6.4, 2.5); ctx.fill();
    ctx.fillStyle = col.dark; ctx.fillRect(25, -4.5, 4, 9);
    var tg = ctx.createRadialGradient(-3, -4, 1, 0, 0, 14); tg.addColorStop(0, col.light); tg.addColorStop(0.5, col.turret); tg.addColorStop(1, col.dark);
    ctx.fillStyle = tg; ctx.beginPath(); ctx.arc(0, 0, 11.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col.dark; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.beginPath(); ctx.arc(-3.5, -3.5, 3.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.restore();
  }

  function drawWreck(ctx, wk, seed) {
    var x = (wk.x) * T, y = wk.y * T, r = rng(Math.floor(wk.x * 97 + wk.y * 131) + seed);
    ctx.save(); ctx.translate(x, y);
    var g = ctx.createRadialGradient(0, 0, 2, 0, 0, 30);
    g.addColorStop(0, 'rgba(20,12,6,0.85)'); g.addColorStop(0.6, 'rgba(30,18,8,0.5)'); g.addColorStop(1, 'rgba(30,18,8,0)');
    ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(0, 0, 30, 26, r() * 3, 0, Math.PI * 2); ctx.fill();
    // charred hull pieces
    ctx.rotate(r() * 6);
    ctx.fillStyle = '#1c1714'; rr(ctx, -15, -11, 30, 22, 5); ctx.fill();
    ctx.fillStyle = '#2d2620'; ctx.fillRect(-12, -8, 12, 6);
    ctx.strokeStyle = '#0d0a08'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(-2, -3); ctx.lineTo(8, 5); ctx.stroke();
    ctx.fillStyle = '#2a211b'; ctx.beginPath(); ctx.arc(5, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#100c0a'; ctx.beginPath(); ctx.arc(5, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawMine(ctx, m, time) {
    var x = m.x * T, y = m.y * T;
    var lit = m.flash > 0;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(30,20,5,0.3)'; ctx.beginPath(); ctx.ellipse(2, 3, 12, 10, 0, 0, Math.PI * 2); ctx.fill();
    var g = ctx.createRadialGradient(-3, -3, 1, 0, 0, 12); g.addColorStop(0, '#8a8f95'); g.addColorStop(0.7, '#4b4f55'); g.addColorStop(1, '#2a2d31');
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 11, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#1b1d20'; ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = '#2d3034'; for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; ctx.beginPath(); ctx.arc(Math.cos(a) * 8, Math.sin(a) * 8, 1.6, 0, Math.PI * 2); ctx.fill(); }
    ctx.fillStyle = lit ? '#ff3b2a' : '#5a1511'; ctx.beginPath(); ctx.arc(0, 0, 4.2, 0, Math.PI * 2); ctx.fill();
    if (lit) { var gg = ctx.createRadialGradient(0, 0, 2, 0, 0, 16); gg.addColorStop(0, 'rgba(255,80,50,0.7)'); gg.addColorStop(1, 'rgba(255,80,50,0)'); ctx.fillStyle = gg; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore();
  }

  function drawBullet(ctx, b) {
    var x = b.x * T, y = b.y * T, a = Math.atan2(b.vy, b.vx);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    if (b.kind === 'rocket') {
      var g = ctx.createRadialGradient(0, 0, 1, 0, 0, 18); g.addColorStop(0, 'rgba(255,200,90,0.9)'); g.addColorStop(1, 'rgba(255,120,30,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(-6, 0, 16, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8e8ec'; rr(ctx, -9, -3, 18, 6, 3); ctx.fill();
      ctx.fillStyle = '#e24d2a'; ctx.beginPath(); ctx.moveTo(9, -3); ctx.lineTo(14, 0); ctx.lineTo(9, 3); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#ffd24a'; ctx.beginPath(); ctx.moveTo(-9, -2); ctx.lineTo(-15 - Math.random() * 3, 0); ctx.lineTo(-9, 2); ctx.closePath(); ctx.fill();
    } else {
      var g2 = ctx.createRadialGradient(0, 0, 1, 0, 0, 10); g2.addColorStop(0, 'rgba(255,240,170,0.9)'); g2.addColorStop(1, 'rgba(255,200,60,0)');
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fffbe8'; ctx.beginPath(); ctx.ellipse(0, 0, 5.5, 3.4, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffcf3a'; ctx.beginPath(); ctx.ellipse(1.5, 0, 3, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawCrosshair(ctx, x, y, t) {
    ctx.save(); ctx.translate(x, y);
    ctx.strokeStyle = 'rgba(255,255,255,0.95)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#1d2a44'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(-15, 0); ctx.lineTo(-5, 0); ctx.moveTo(15, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -15); ctx.lineTo(0, -5); ctx.moveTo(0, 15); ctx.lineTo(0, 5); ctx.stroke();
    ctx.strokeStyle = '#1d2a44'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-15, 0); ctx.lineTo(-5, 0); ctx.moveTo(15, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -15); ctx.lineTo(0, -5); ctx.moveTo(0, 15); ctx.lineTo(0, 5); ctx.stroke();
    ctx.restore();
  }

  function drawMedal(ctx, tier, x, y, size) {
    if (!tier) return;
    var m = CONFIG.medals[tier - 1], s = size || 24;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = '#b8322e'; ctx.beginPath(); ctx.moveTo(-s * 0.45, -s * 0.9); ctx.lineTo(-s * 0.1, 0); ctx.lineTo(-s * 0.7, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2a58c8'; ctx.beginPath(); ctx.moveTo(s * 0.45, -s * 0.9); ctx.lineTo(s * 0.1, 0); ctx.lineTo(s * 0.7, 0); ctx.closePath(); ctx.fill();
    var g = ctx.createRadialGradient(-s * 0.2, s * 0.15, 1, 0, s * 0.35, s * 0.7);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.35, m.color); g.addColorStop(1, shade(m.color, -0.45));
    ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, s * 0.35, s * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = shade(m.color, -0.55); ctx.lineWidth = 2; ctx.stroke();
    ctx.fillStyle = shade(m.color, -0.3); drawStar(ctx, 0, s * 0.35, s * 0.34, s * 0.15, 5); ctx.fill();
    ctx.restore();
  }
  function drawStar(ctx, x, y, ro, ri, n) {
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) { var r = i % 2 ? ri : ro, a = -Math.PI / 2 + i * Math.PI / n; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    ctx.closePath();
  }
  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function c(v) { return Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))); }
    return 'rgb(' + c(r) + ',' + c(g) + ',' + c(b) + ')';
  }

  TK.art = { renderArena: renderArena, drawTank: drawTank, drawWreck: drawWreck, drawMine: drawMine, drawBullet: drawBullet, drawCrosshair: drawCrosshair, drawMedal: drawMedal, drawStar: drawStar, shade: shade, rr: rr, rng: rng };
})();
