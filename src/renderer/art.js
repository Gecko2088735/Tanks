/* All art is drawn here with canvas code. Nothing is loaded from disk or copied.
   Style: flat, matte shapes with hard edges. No gradients and no glow, so nothing looks glossy. */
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

  function shade(hex, f) {
    var n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    function c(v) { return Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))); }
    return 'rgb(' + c(r) + ',' + c(g) + ',' + c(b) + ')';
  }

  /* ---------- wood ---------- */
  var WOOD = ['#a8763f', '#9c6c38', '#b08048', '#a07040'];

  // A wood block: three flat planks on top, a darker front face, grain, a knot, and four nails.
  function drawBlock(ctx, px, py, rand) {
    var depth = 8, th = T - depth, i;
    ctx.fillStyle = '#5a3a1c'; ctx.fillRect(px, py + th, T, depth);               // front face
    ctx.fillStyle = '#46290f'; ctx.fillRect(px, py + T - 2, T, 2);
    ctx.fillStyle = '#4f3217'; ctx.fillRect(px + T / 2 | 0, py + th, 1, depth);    // front seam
    var ph = th / 3;
    for (i = 0; i < 3; i++) {                                                      // planks
      ctx.fillStyle = WOOD[(rand() * WOOD.length) | 0];
      ctx.fillRect(px, py + i * ph, T, ph);
      ctx.fillStyle = 'rgba(60,32,10,0.30)';                                        // grain lines
      for (var g = 0; g < 3; g++) {
        var gy = py + i * ph + 3 + g * 4 + rand() * 1.5;
        ctx.fillRect(px + 2 + rand() * 6, gy, 10 + rand() * 22, 1);
      }
      ctx.fillStyle = '#5d3b18'; ctx.fillRect(px, py + (i + 1) * ph - 1, T, 1);     // seam between planks
    }
    if (rand() < 0.6) {                                                            // knot
      var kx = px + 8 + rand() * (T - 22), ky = py + 4 + rand() * (th - 10);
      ctx.fillStyle = '#6c4521'; ctx.beginPath(); ctx.ellipse(kx + 3, ky + 3, 3.6, 2.6, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#4c2e12'; ctx.beginPath(); ctx.ellipse(kx + 3, ky + 3, 1.6, 1.1, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#3a2410';                                                     // nails
    [[4, 4], [T - 6, 4], [4, th - 6], [T - 6, th - 6]].forEach(function (n) { ctx.fillRect(px + n[0], py + n[1], 2, 2); });
    ctx.fillStyle = 'rgba(255,230,180,0.30)'; ctx.fillRect(px, py, T, 1); ctx.fillRect(px, py, 1, th);  // top edge catch
    ctx.fillStyle = 'rgba(40,20,5,0.35)'; ctx.fillRect(px + T - 1, py, 1, th);
  }

  /* ---------- arena (floor, border, blocks, pits) pre-rendered once per mission ---------- */
  function renderArena(state, seed) {
    var w = state.w * T, h = state.h * T;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    var rand = rng(seed || 1);
    var x, y, i;
    // Border ring: dark upright planks.
    for (y = 0; y < state.h; y++) {
      for (x = 0; x < state.w; x++) {
        if (x === 0 || y === 0 || x === state.w - 1 || y === state.h - 1) {
          ctx.fillStyle = (x + y) % 2 ? '#5b3e24' : '#53371f'; ctx.fillRect(x * T, y * T, T, T);
          ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x * T + T / 2 | 0, y * T, 1, T); ctx.fillRect(x * T, y * T, 1, T);
          ctx.fillStyle = 'rgba(255,220,170,0.08)'; ctx.fillRect(x * T + 2, y * T + 4 + (rand() * 30 | 0), 1, 8 + (rand() * 10 | 0));
        }
      }
    }
    // Floor: two flat sandy tones in a checker, plus a few flat specks. Matte on purpose.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        ctx.fillStyle = (x + y) % 2 ? '#d2c093' : '#d9c89c'; ctx.fillRect(x * T, y * T, T, T);
      }
    }
    for (i = 0; i < 260; i++) {
      var sx = T + rand() * (w - 2 * T), sy = T + rand() * (h - 2 * T);
      ctx.fillStyle = rand() < 0.5 ? 'rgba(110,85,50,0.10)' : 'rgba(255,248,225,0.12)';
      ctx.fillRect(sx | 0, sy | 0, 2 + (rand() * 3 | 0), 2);
    }
    // Hard edged shade along the inside of the border.
    ctx.fillStyle = 'rgba(40,25,8,0.18)'; ctx.fillRect(T, T, w - 2 * T, 6); ctx.fillRect(T, T, 6, h - 2 * T);
    // Pits: a flat dark hole with a lit rim on the top and left.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (state.walls[y * state.w + x] !== 2) continue;
        var hx = x * T, hy = y * T;
        ctx.fillStyle = '#7a6a48'; ctx.fillRect(hx, hy, T, T);
        ctx.fillStyle = '#2b2118'; ctx.fillRect(hx + 3, hy + 3, T - 6, T - 6);
        ctx.fillStyle = '#1b140d'; ctx.fillRect(hx + 3, hy + 3, T - 6, 5); ctx.fillRect(hx + 3, hy + 3, 5, T - 6);
        ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.fillRect(hx + T - 3, hy, 3, T); ctx.fillRect(hx, hy + T - 3, T, 3);
      }
    }
    // Block shadows on the floor (flat, offset).
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (state.walls[y * state.w + x] === 1) { ctx.fillStyle = 'rgba(70,50,20,0.28)'; ctx.fillRect(x * T + 4, y * T + 6, T, T); }
      }
    }
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (state.walls[y * state.w + x] === 1) drawBlock(ctx, x * T, y * T, rand);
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
    ctx.fillStyle = 'rgba(40,25,5,0.22)';                                   // flat shadow
    ctx.save(); ctx.translate(4, 5); ctx.rotate(body); ctx.fillRect(-20, -18, 40, 36); ctx.restore();
    ctx.save(); ctx.rotate(body);
    ctx.fillStyle = '#2b2824';                                              // treads
    ctx.fillRect(-20, -19, 40, 9); ctx.fillRect(-20, 10, 40, 9);
    ctx.fillStyle = '#4a453f';
    var off = ((treadPhase * 0.6) % 6 + 6) % 6;
    for (var tx = -20 + off; tx < 19; tx += 6) { ctx.fillRect(tx, -19, 2, 9); ctx.fillRect(tx, 10, 2, 9); }
    ctx.fillStyle = col.dark; ctx.fillRect(-18, -12, 36, 24);              // hull outline
    ctx.fillStyle = col.body; ctx.fillRect(-16, -10, 32, 20);              // hull
    ctx.fillStyle = col.dark; ctx.fillRect(-16, 4, 32, 2);                 // a flat stripe, no shine
    ctx.restore();
    ctx.save(); ctx.rotate(turret);
    ctx.fillStyle = col.dark; ctx.fillRect(4, -4.5, 25, 9);                // barrel
    ctx.fillStyle = col.turret; ctx.fillRect(5, -3, 21, 6);
    ctx.fillStyle = col.dark; ctx.fillRect(25, -4.5, 4, 9);                // muzzle
    ctx.fillStyle = col.dark; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();   // turret
    ctx.fillStyle = col.turret; ctx.beginPath(); ctx.arc(0, 0, 9.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col.dark; ctx.fillRect(-2, -2, 4, 4);                  // hatch
    ctx.restore();
    ctx.restore();
  }

  function drawWreck(ctx, wk, seed) {
    var x = wk.x * T, y = wk.y * T, r = rng(Math.floor(wk.x * 97 + wk.y * 131) + seed);
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(25,15,8,0.55)'; ctx.beginPath(); ctx.ellipse(0, 0, 26, 22, r() * 3, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(r() * 6);
    ctx.fillStyle = '#211c18'; ctx.fillRect(-15, -11, 30, 22);
    ctx.fillStyle = '#2f2923'; ctx.fillRect(-12, -8, 12, 6);
    ctx.strokeStyle = '#0f0c0a'; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(-14, 4); ctx.lineTo(-2, -3); ctx.lineTo(8, 5); ctx.stroke();
    ctx.fillStyle = '#2f2923'; ctx.beginPath(); ctx.arc(5, 0, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#120e0b'; ctx.beginPath(); ctx.arc(5, 0, 4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawMine(ctx, m, time) {
    var x = m.x * T, y = m.y * T;
    var lit = m.flash > 0;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = 'rgba(30,20,5,0.25)'; ctx.beginPath(); ctx.arc(3, 4, 11, 0, Math.PI * 2); ctx.fill();
    if (m.hot) { ctx.strokeStyle = lit ? '#ff4a36' : '#a82a1e'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, 16, 0, Math.PI * 2); ctx.stroke(); }
    ctx.fillStyle = '#2d3034'; ctx.beginPath(); ctx.arc(0, 0, 12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#6b7077'; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3c4046'; for (var i = 0; i < 6; i++) { var a = i * Math.PI / 3; ctx.fillRect(Math.cos(a) * 7 - 1.5, Math.sin(a) * 7 - 1.5, 3, 3); }
    ctx.fillStyle = lit ? '#ff3b2a' : '#6a1b15'; ctx.beginPath(); ctx.arc(0, 0, 4.2, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  function drawBullet(ctx, b) {
    var x = b.x * T, y = b.y * T, a = Math.atan2(b.vy, b.vx);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    if (b.kind === 'rocket') {
      ctx.fillStyle = '#f0a030'; ctx.beginPath(); ctx.moveTo(-9, -2.5); ctx.lineTo(-16 - (Math.random() * 3 | 0), 0); ctx.lineTo(-9, 2.5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#d9d9de'; ctx.fillRect(-9, -3, 18, 6);
      ctx.fillStyle = '#b8b8c0'; ctx.fillRect(-9, 0, 18, 3);
      ctx.fillStyle = '#d6402a'; ctx.beginPath(); ctx.moveTo(9, -3); ctx.lineTo(14, 0); ctx.lineTo(9, 3); ctx.closePath(); ctx.fill();
    } else {
      ctx.fillStyle = '#2b2824'; ctx.beginPath(); ctx.ellipse(0, 0, 6.5, 4.2, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#f4efe0'; ctx.beginPath(); ctx.ellipse(0, 0, 5, 3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e0a42c'; ctx.beginPath(); ctx.ellipse(1.5, 0, 2.6, 1.8, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawCrosshair(ctx, x, y) {
    ctx.save(); ctx.translate(x, y);
    function marks() { ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.moveTo(-15, 0); ctx.lineTo(-5, 0); ctx.moveTo(15, 0); ctx.lineTo(5, 0); ctx.moveTo(0, -15); ctx.lineTo(0, -5); ctx.moveTo(0, 15); ctx.lineTo(0, 5); ctx.stroke(); }
    ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4; marks();
    ctx.strokeStyle = '#1d2a44'; ctx.lineWidth = 1.6; marks();
    ctx.restore();
  }

  function drawStar(ctx, x, y, ro, ri, n) {
    ctx.beginPath();
    for (var i = 0; i < n * 2; i++) { var r = i % 2 ? ri : ro, a = -Math.PI / 2 + i * Math.PI / n; ctx[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); }
    ctx.closePath();
  }

  function drawMedal(ctx, tier, x, y, size) {
    if (!tier) return;
    var m = CONFIG.medals[tier - 1], s = size || 24;
    ctx.save(); ctx.translate(x, y);
    ctx.fillStyle = '#b8322e'; ctx.beginPath(); ctx.moveTo(-s * 0.45, -s * 0.9); ctx.lineTo(-s * 0.1, 0); ctx.lineTo(-s * 0.7, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2a58c8'; ctx.beginPath(); ctx.moveTo(s * 0.45, -s * 0.9); ctx.lineTo(s * 0.1, 0); ctx.lineTo(s * 0.7, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(m.color, -0.5); ctx.beginPath(); ctx.arc(0, s * 0.35, s * 0.64, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = m.color; ctx.beginPath(); ctx.arc(0, s * 0.35, s * 0.54, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shade(m.color, -0.3); drawStar(ctx, 0, s * 0.35, s * 0.34, s * 0.15, 5); ctx.fill();
    ctx.restore();
  }

  // A small tank-shaped extra life icon for banners.
  function drawLifeIcon(ctx, x, y, size) {
    drawTank(ctx, { type: 'player', slot: 0 }, x, y, 0, -0.4, 0, 1, size / 48);
  }

  TK.art = { renderArena: renderArena, drawTank: drawTank, drawWreck: drawWreck, drawMine: drawMine, drawBullet: drawBullet, drawCrosshair: drawCrosshair, drawMedal: drawMedal, drawLifeIcon: drawLifeIcon, drawStar: drawStar, shade: shade, rr: rr, rng: rng };
})();
