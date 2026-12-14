'use strict';
const test = require('node:test');
const assert = require('node:assert');
const D = require('../src/shared/duel');
const MC = require('../src/shared/mapcode');

function sample() {
  const lay = D.blankLayout();
  lay.rows[5] = lay.rows[5].substr(0, 5) + '##+o' + lay.rows[5].substr(9);
  lay.rows[8] = '+'.repeat(22);
  lay.a = [2, 2]; lay.b = [19, 11];
  lay.units = [[0, 'yellow', 3, 3], [1, 'black', 18, 10], [1, 'brown', 10, 12]];
  return D.cleanLayout(lay);
}

test('a map code round trips to the same map', () => {
  const lay = sample(), code = MC.encode(lay);
  assert.ok(code.startsWith('TKM1-'));
  assert.deepStrictEqual(MC.decode(code), lay);
  const blank = D.cleanLayout(D.blankLayout());
  assert.deepStrictEqual(MC.decode(MC.encode(blank)), blank);
  assert.ok(MC.encode(blank).length < 60, 'a blank map is a short code');
});

test('every built in map survives a code', () => {
  for (let i = 0; i < D.MAPS.length; i++) {
    const m = D.buildMap(i), rows = [];
    for (let y = 0; y < D.IH; y++) {
      let r = '';
      for (let x = 0; x < D.IW; x++) { const v = m.walls[(y + 1) * m.w + x + 1]; r += v === 1 ? '+' : v === 2 ? 'o' : v === 3 ? '#' : '.'; }
      rows.push(r);
    }
    const lay = D.cleanLayout({ rows, a: [1, 1], b: [20, 12], units: [] });
    assert.deepStrictEqual(MC.decode(MC.encode(lay)), lay, 'map ' + i);
  }
});

test('damaged, short or foreign codes are refused', () => {
  const code = MC.encode(sample());
  assert.strictEqual(MC.decode(''), null);
  assert.strictEqual(MC.decode('hello'), null);
  assert.strictEqual(MC.decode(null), null);
  assert.strictEqual(MC.decode(code.slice(0, -3)), null);
  const flip = code.slice(0, 12) + (code[12] === 'A' ? 'B' : 'A') + code.slice(13);
  assert.strictEqual(MC.decode(flip), null, 'one wrong letter is caught');
  assert.strictEqual(MC.decode('TKM1-' + 'A'.repeat(2000)), null);
  assert.deepStrictEqual(MC.decode('  ' + code.slice(0, 20) + '\n ' + code.slice(20) + ' '), sample(), 'spaces and line breaks are ignored');
});
