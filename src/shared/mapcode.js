/* Map codes: a map from the editor turned into a short piece of text a friend can paste in.
   Pure functions. The text starts with TKM1 and ends with a check character, so a typo is caught. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});
  var DUEL = isNode ? require('./duel') : TK.duel;

  var PREFIX = 'TKM1-';
  var ALPHA = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  var CELLS = '.+#o';

  function toText(bytes) {
    var out = '', i;
    for (i = 0; i < bytes.length; i += 3) {
      var b0 = bytes[i], b1 = i + 1 < bytes.length ? bytes[i + 1] : 0, b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
      out += ALPHA[b0 >> 2] + ALPHA[((b0 & 3) << 4) | (b1 >> 4)];
      if (i + 1 < bytes.length) out += ALPHA[((b1 & 15) << 2) | (b2 >> 6)];
      if (i + 2 < bytes.length) out += ALPHA[b2 & 63];
    }
    return out;
  }
  function fromText(text) {
    var vals = [], i;
    for (i = 0; i < text.length; i++) { var v = ALPHA.indexOf(text[i]); if (v < 0) return null; vals.push(v); }
    if (vals.length % 4 === 1) return null;
    var out = [];
    for (i = 0; i < vals.length; i += 4) {
      var n = vals.length - i;
      out.push(((vals[i] << 2) | (vals[i + 1] >> 4)) & 255);
      if (n > 2) out.push(((vals[i + 1] << 4) | (vals[i + 2] >> 2)) & 255);
      if (n > 3) out.push(((vals[i + 2] << 6) | vals[i + 3]) & 255);
    }
    return out;
  }
  function check(bytes) { var c = 7, i; for (i = 0; i < bytes.length; i++) c = (c * 31 + bytes[i]) % 64; return ALPHA[c]; }

  // Returns the code for a layout, or null when the layout is not usable.
  function encode(layout) {
    var lay = DUEL.cleanLayout(layout);
    if (!lay) return null;
    var bytes = [lay.a[0], lay.a[1], lay.b[0], lay.b[1], lay.units.length], i;
    lay.units.forEach(function (u) { bytes.push(u[0], DUEL.ORDER.indexOf(u[1]), u[2], u[3]); });
    var flat = lay.rows.join('');
    i = 0;
    while (i < flat.length) {
      var ch = flat[i], run = 1;
      while (i + run < flat.length && flat[i + run] === ch && run < 63) run++;
      bytes.push((run << 2) | CELLS.indexOf(ch));   // run length 1 to 63 in the top bits, cell kind in the low two
      i += run;
    }
    var text = toText(bytes);
    return PREFIX + text + check(bytes);
  }

  // Returns a clean layout, or null when the code is damaged or is not a map code.
  function decode(code) {
    if (typeof code !== 'string') return null;
    var t = code.replace(/\s+/g, '');
    if (t.indexOf(PREFIX) !== 0 || t.length < PREFIX.length + 4 || t.length > 1200) return null;
    t = t.slice(PREFIX.length);
    var bytes = fromText(t.slice(0, -1));
    if (!bytes || bytes.length < 6 || check(bytes) !== t.slice(-1)) return null;
    var n = bytes[4], pos = 5, units = [], i;
    if (n > 40 || bytes.length < 5 + n * 4) return null;
    for (i = 0; i < n; i++, pos += 4) {
      var type = DUEL.ORDER[bytes[pos + 1]];
      if (!type) return null;
      units.push([bytes[pos] === 1 ? 1 : 0, type, bytes[pos + 2], bytes[pos + 3]]);
    }
    var flat = '';
    for (; pos < bytes.length; pos++) {
      var run = bytes[pos] >> 2;
      if (run < 1) return null;
      flat += new Array(run + 1).join(CELLS[bytes[pos] & 3]);
      if (flat.length > DUEL.IW * DUEL.IH) return null;
    }
    if (flat.length !== DUEL.IW * DUEL.IH) return null;
    var rows = [], y;
    for (y = 0; y < DUEL.IH; y++) rows.push(flat.substr(y * DUEL.IW, DUEL.IW));
    return DUEL.cleanLayout({ rows: rows, a: [bytes[0], bytes[1]], b: [bytes[2], bytes[3]], units: units });
  }

  var api = { encode: encode, decode: decode, PREFIX: PREFIX };
  if (isNode) module.exports = api; else TK.mapcode = api;
})();
