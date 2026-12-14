'use strict';
const test = require('node:test');
const assert = require('node:assert');
const U = require('../src/shared/updates');

test('version numbers compare the way people expect', () => {
  assert.deepStrictEqual(U.parseVersion('v1.0.14'), [1, 0, 14]);
  assert.deepStrictEqual(U.parseVersion('1.2.3'), [1, 2, 3]);
  assert.strictEqual(U.parseVersion('banana'), null);
  assert.strictEqual(U.parseVersion('1.0'), null);
  assert.strictEqual(U.parseVersion(null), null);
  assert.ok(U.isNewer('v1.0.15', '1.0.14'));
  assert.ok(U.isNewer('1.0.100', '1.0.99'), 'numbers, not text');
  assert.ok(U.isNewer('1.1.0', '1.0.99'));
  assert.ok(!U.isNewer('1.0.14', '1.0.14'));
  assert.ok(!U.isNewer('1.0.13', '1.0.14'));
  assert.ok(!U.isNewer('junk', '1.0.14') && !U.isNewer('1.0.15', 'junk'));
});

test('a release reply is read safely', () => {
  const ok = JSON.stringify({ tag_name: 'v1.0.20', html_url: 'https://evil.example/x', draft: false });
  assert.deepStrictEqual(U.verdict('1.0.14', ok), { ok: true, latest: '1.0.20', newer: true, page: U.PAGE });
  assert.strictEqual(U.verdict('1.0.20', ok).newer, false);
  assert.strictEqual(U.verdict('1.0.14', 'not json').ok, false);
  assert.strictEqual(U.verdict('1.0.14', '{"tag_name":"nightly"}').ok, false);
  assert.strictEqual(U.verdict('1.0.14', '{"tag_name":"v9.0.0","prerelease":true}').ok, false);
  assert.ok(U.PAGE.startsWith('https://github.com/'), 'the page the game opens is fixed, not taken from the reply');
});
