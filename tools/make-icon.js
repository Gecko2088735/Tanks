'use strict';
// Draws the app icon with code (a blue tank on a tan floor) and writes build/icon.png.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const N = 512, SS = 3;

function sdRoundRect(px, py, cx, cy, hw, hh, r) {
  const qx = Math.abs(px - cx) - hw + r, qy = Math.abs(py - cy) - hh + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
}
function mix(a, b, t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }

function shade(x, y) {
  // outer rounded square
  const d0 = sdRoundRect(x, y, 256, 256, 248, 248, 96);
  if (d0 > 0) return null;
  let col;
  const tile = ((Math.floor(x / 64) + Math.floor(y / 64)) % 2) ? [217, 191, 140] : [227, 203, 155];
  col = tile;
  if (d0 > -16) col = mix(col, [74, 50, 32], 1);
  else if (d0 > -26) col = mix(col, [74, 50, 32], 0.45);

  // rotate into tank space
  const a = -0.5, ca = Math.cos(a), sa = Math.sin(a);
  const dx = x - 256, dy = y - 256;
  const tx = dx * ca - dy * sa, ty = dx * sa + dy * ca;
  // shadow
  const sx = (dx - 16) * ca - (dy - 22) * sa, sy = (dx - 16) * sa + (dy - 22) * ca;
  if (sdRoundRect(sx, sy, 0, 0, 150, 112, 26) < 0) col = mix(col, [40, 25, 5], 0.35);
  // treads
  const tread = Math.min(sdRoundRect(tx, ty, 0, -112, 160, 28, 12), sdRoundRect(tx, ty, 0, 112, 160, 28, 12));
  if (tread < 0) {
    col = [38, 34, 30];
    if (Math.floor((tx + 400) / 26) % 2 === 0) col = [58, 52, 46];
  }
  // hull
  const hull = sdRoundRect(tx, ty, 0, 0, 140, 92, 26);
  if (hull < 0) {
    const g = (ty + 92) / 184;
    col = mix([111, 152, 245], [22, 52, 138], g);
    if (hull > -7) col = [22, 52, 138];
  }
  // barrel
  const barrel = sdRoundRect(tx, ty, 120, 0, 100, 20, 8);
  if (barrel < 0) { col = mix([111, 152, 245], [30, 60, 160], (ty + 20) / 40); if (barrel > -5) col = [22, 52, 138]; }
  if (sdRoundRect(tx, ty, 222, 0, 14, 28, 4) < 0) col = [22, 52, 138];
  // turret
  const tr = Math.hypot(tx, ty);
  if (tr < 74) {
    const t = Math.min(1, Math.hypot(tx + 20, ty + 24) / 90);
    col = mix([146, 182, 255], [34, 78, 190], t);
    if (tr > 67) col = [22, 52, 138];
    if (Math.hypot(tx + 24, ty + 24) < 18) col = mix(col, [255, 255, 255], 0.5);
  }
  return col;
}

const raw = Buffer.alloc((N * 4 + 1) * N);
for (let y = 0; y < N; y++) {
  raw[y * (N * 4 + 1)] = 0;
  for (let x = 0; x < N; x++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < SS; j++) for (let i = 0; i < SS; i++) {
      const c = shade(x + (i + 0.5) / SS, y + (j + 0.5) / SS);
      if (c) { r += c[0]; g += c[1]; b += c[2]; a += 1; }
    }
    const o = y * (N * 4 + 1) + 1 + x * 4;
    if (a > 0) { raw[o] = r / a; raw[o + 1] = g / a; raw[o + 2] = b / a; raw[o + 3] = Math.round(255 * a / (SS * SS)); }
  }
}

const crcTable = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xFFFFFFFF; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(N, 0); ihdr.writeUInt32BE(N, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
const out = path.join(__dirname, '..', 'build', 'icon.png');
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, png);
console.log('wrote', out, png.length, 'bytes');
