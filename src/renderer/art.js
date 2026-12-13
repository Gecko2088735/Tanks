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

  /* ---------- blocks: 16 by 16 pixel textures drawn at 3x ---------- */
  var PX = T / 16;
  function px(ctx, ox, oy, x, y, color) { ctx.fillStyle = color; ctx.fillRect(ox + x * PX, oy + y * PX, PX, PX); }
  function pick(rand, list) { return list[(rand() * list.length) | 0]; }

  // Oak planks in the style of the classic voxel game: four planks stacked, dark seams,
  // a vertical joint in each row, and speckled grain.
  var OAK = ['#a98348', '#a98348', '#a98348', '#b48d52', '#9c773f', '#97733c'];
  function drawOak(ctx, ox, oy, rand) {
    var row, x, y, i;
    for (row = 0; row < 4; row++) {
      var joint = 3 + ((rand() * 10) | 0), tone = pick(rand, OAK);
      for (y = 0; y < 4; y++) {
        for (x = 0; x < 16; x++) {
          var c = rand() < 0.28 ? pick(rand, OAK) : tone;
          if (y === 3) c = '#6c4d26';                                   // seam under each plank
          else if (x === joint) c = '#80602f';                           // vertical joint
          px(ctx, ox, oy, x, row * 4 + y, c);
        }
      }
      for (i = 0; i < 3; i++) {                                           // grain dashes
        var gx = (rand() * 12) | 0, gy = row * 4 + ((rand() * 3) | 0), gl = 2 + ((rand() * 3) | 0);
        for (x = 0; x < gl; x++) if (gx + x !== joint) px(ctx, ox, oy, gx + x, gy, '#926d38');
      }
    }
    ctx.fillStyle = 'rgba(255,235,190,0.22)'; ctx.fillRect(ox, oy, T, 2); ctx.fillRect(ox, oy, 2, T);   // top and left catch light
    ctx.fillStyle = 'rgba(40,24,6,0.35)'; ctx.fillRect(ox, oy + T - 3, T, 3); ctx.fillRect(ox + T - 3, oy, 3, T);
  }

  // Stone blocks: grey bricks with dark mortar. They look different on purpose: these never break.
  var STONE = ['#808080', '#808080', '#8a8a8a', '#767676', '#6e6e6e'];
  function drawStone(ctx, ox, oy, rand) {
    var row, x, y;
    for (row = 0; row < 2; row++) {
      var shift = row === 0 ? 4 : 12, tone = pick(rand, STONE);
      for (y = 0; y < 8; y++) {
        for (x = 0; x < 16; x++) {
          var c = rand() < 0.3 ? pick(rand, STONE) : tone;
          if (y === 7) c = '#4f4f4f';                                    // mortar line
          else if (x === shift % 16 || x === (shift + 8) % 16) c = '#5c5c5c';
          px(ctx, ox, oy, x, row * 8 + y, c);
        }
      }
    }
    ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(ox, oy, T, 2); ctx.fillRect(ox, oy, 2, T);
    ctx.fillStyle = 'rgba(0,0,0,0.38)'; ctx.fillRect(ox, oy + T - 3, T, 3); ctx.fillRect(ox + T - 3, oy, 3, T);
  }

  /* ---------- arena (floor, border, blocks, pits) pre-rendered once per mission ---------- */
  function renderArena(state, seed) {
    var w = state.w * T, h = state.h * T;
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var ctx = c.getContext('2d');
    var rand = rng(seed || 1);
    var x, y, i;
    // 1v1 arenas get their own look: cool steel floor and a dark metal border.
    var duel = !!state.duel, LIP = duel ? '#7b8794' : '#a89468';
    // Border ring: dark upright planks.
    for (y = 0; y < state.h; y++) {
      for (x = 0; x < state.w; x++) {
        if (x === 0 || y === 0 || x === state.w - 1 || y === state.h - 1) {
          ctx.fillStyle = duel ? ((x + y) % 2 ? '#3d4654' : '#363e4b') : ((x + y) % 2 ? '#5b3e24' : '#53371f'); ctx.fillRect(x * T, y * T, T, T);
          ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.fillRect(x * T + T / 2 | 0, y * T, 1, T); ctx.fillRect(x * T, y * T, 1, T);
          ctx.fillStyle = 'rgba(255,220,170,0.08)'; ctx.fillRect(x * T + 2, y * T + 4 + (rand() * 30 | 0), 1, 8 + (rand() * 10 | 0));
        }
      }
    }
    // Floor: two flat sandy tones in a checker, plus a few flat specks. Matte on purpose.
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        ctx.fillStyle = duel ? ((x + y) % 2 ? '#9aa5b1' : '#a2adb9') : ((x + y) % 2 ? '#d2c093' : '#d9c89c'); ctx.fillRect(x * T, y * T, T, T);
      }
    }
    for (i = 0; i < 260; i++) {
      var sx = T + rand() * (w - 2 * T), sy = T + rand() * (h - 2 * T);
      ctx.fillStyle = rand() < 0.5 ? 'rgba(110,85,50,0.10)' : 'rgba(255,248,225,0.12)';
      ctx.fillRect(sx | 0, sy | 0, 2 + (rand() * 3 | 0), 2);
    }
    // Hard edged shade along the inside of the border.
    ctx.fillStyle = 'rgba(40,25,8,0.18)'; ctx.fillRect(T, T, w - 2 * T, 6); ctx.fillRect(T, T, 6, h - 2 * T);
    // Pits: a dark void texture. Neighbouring pit tiles join up with no seams. Only the outer
    // edges get a lip: a shadow band on top and left, a lit dirt edge on the bottom and right.
    function isPit(gx, gy) { return gx >= 0 && gy >= 0 && gx < state.w && gy < state.h && state.walls[gy * state.w + gx] === 2; }
    var VOID = ['#1c1a20', '#1c1a20', '#1c1a20', '#25222b', '#17151b'];
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (!isPit(x, y)) continue;
        var hx = x * T, hy = y * T, pr = rng(((seed || 1) * 31 + y * 64 + x) >>> 0), qx, qy;
        for (qy = 0; qy < 16; qy++) for (qx = 0; qx < 16; qx++) px(ctx, hx, hy, qx, qy, pick(pr, VOID));
        if (!isPit(x, y - 1)) { ctx.fillStyle = '#0d0c10'; ctx.fillRect(hx, hy, T, 9); }
        if (!isPit(x - 1, y)) { ctx.fillStyle = '#0d0c10'; ctx.fillRect(hx, hy, 9, T); }
        if (!isPit(x, y + 1)) { ctx.fillStyle = LIP; ctx.fillRect(hx, hy + T - 3, T, 3); }
        if (!isPit(x + 1, y)) { ctx.fillStyle = LIP; ctx.fillRect(hx + T - 3, hy, 3, T); }
      }
    }
    // Block shadows on the floor (flat, offset), then the blocks. Each tile has its own seed,
    // so redrawing after a block breaks never changes how the other blocks look.
    function isBlock(v) { return v === 1 || v === 3; }
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        if (isBlock(state.walls[y * state.w + x])) { ctx.fillStyle = 'rgba(70,50,20,0.28)'; ctx.fillRect(x * T + 4, y * T + 6, T, T); }
      }
    }
    for (y = 1; y < state.h - 1; y++) {
      for (x = 1; x < state.w - 1; x++) {
        var v = state.walls[y * state.w + x];
        if (!isBlock(v)) continue;
        var br = rng(((seed || 1) * 977 + y * 64 + x) >>> 0);
        if (v === 1) drawOak(ctx, x * T, y * T, br); else drawStone(ctx, x * T, y * T, br);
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

  // A single block or pit as a small picture (used for profile pictures and the map editor).
  var tileCache = {};
  function tileCanvas(kind) {
    if (tileCache[kind]) return tileCache[kind];
    var c = document.createElement('canvas'); c.width = T; c.height = T;
    var g = c.getContext('2d'), r = rng(kind === 'oak' ? 11 : kind === 'stone' ? 22 : 33), x, y;
    if (kind === 'oak') drawOak(g, 0, 0, r);
    else if (kind === 'stone') drawStone(g, 0, 0, r);
    else {   // pit: a dark hole with a lighter rim
      g.fillStyle = '#3b352c'; g.fillRect(0, 0, T, T);
      g.fillStyle = '#0d0b10'; g.fillRect(4, 4, T - 8, T - 8);
      g.fillStyle = '#17141b'; for (y = 0; y < 3; y++) for (x = 0; x < 3; x++) if ((x + y) % 2 === 0) g.fillRect(6 + x * 12, 6 + y * 12, 12, 12);
    }
    tileCache[kind] = c; return c;
  }
  // avatar: { k: 'tank'|'block', id }. Draws it centered on x, y at a size in pixels.
  function drawAvatar(ctx, avatar, x, y, size) {
    if (avatar && avatar.k === 'block') {
      ctx.save(); ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tileCanvas(avatar.id), x - size / 2, y - size / 2, size, size);
      ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 2; ctx.strokeRect(x - size / 2, y - size / 2, size, size);
      ctx.restore();
    } else {
      drawTank(ctx, { type: avatar && avatar.id || 'player', slot: 0 }, x, y, 0.35, -0.5, 0, 1, size / 48 * 0.95);
    }
  }

  TK.art = { renderArena: renderArena, drawTank: drawTank, drawWreck: drawWreck, drawMine: drawMine, drawBullet: drawBullet, drawCrosshair: drawCrosshair, drawMedal: drawMedal, drawLifeIcon: drawLifeIcon, drawAvatar: drawAvatar, tileCanvas: tileCanvas, drawStar: drawStar, shade: shade, rr: rr, rng: rng };
})();
