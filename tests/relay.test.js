'use strict';
const test = require('node:test');
const assert = require('node:assert');
const WebSocket = require('ws');
const { createRelay } = require('../server/relay');

function start() {
  return new Promise((resolve) => { const r = createRelay({ beatMs: 100000 }); r.listen(0, () => resolve({ r, port: r.server.address().port })); });
}
function client(port) {
  return new Promise((resolve) => {
    const ws = new WebSocket('ws://127.0.0.1:' + port);
    ws.inbox = []; ws.waiters = [];
    ws.on('message', (d) => { const m = JSON.parse(d.toString()); const w = ws.waiters.shift(); if (w) w(m); else ws.inbox.push(m); });
    ws.on('open', () => resolve(ws));
  });
}
const next = (ws) => new Promise((res, rej) => {
  if (ws.inbox.length) return res(ws.inbox.shift());
  const t = setTimeout(() => rej(new Error('timeout')), 2000);
  ws.waiters.push((m) => { clearTimeout(t); res(m); });
});
const tx = (ws, m) => ws.send(JSON.stringify(m));

test('host gets a code, guest joins, and game messages pass both ways', async () => {
  const { r, port } = await start();
  const a = await client(port), b = await client(port);
  tx(a, { t: 'host' });
  const h = await next(a);
  assert.strictEqual(h.t, 'hosted');
  assert.match(h.code, /^[A-Z2-9]{5}$/);
  tx(b, { t: 'join', code: h.code.toLowerCase() });
  assert.strictEqual((await next(b)).t, 'joined');
  assert.strictEqual((await next(a)).t, 'peer');
  tx(a, { t: 'g', d: { t: 'in', k: 1 } });
  assert.deepStrictEqual((await next(b)).d, { t: 'in', k: 1 });
  tx(b, { t: 'g', d: { t: 'h', k: 60, h: 'ff' } });
  assert.deepStrictEqual((await next(a)).d, { t: 'h', k: 60, h: 'ff' });
  a.close(); b.close(); await new Promise((x) => r.close(x));
});

test('bad codes, full rooms and a leaving player are handled', async () => {
  const { r, port } = await start();
  const a = await client(port), b = await client(port), c = await client(port);
  tx(b, { t: 'join', code: 'ZZZZZ' });
  assert.match((await next(b)).msg, /No game/);
  tx(a, { t: 'host' });
  const code = (await next(a)).code;
  tx(b, { t: 'join', code }); await next(b); await next(a);
  tx(c, { t: 'join', code });
  assert.match((await next(c)).msg, /full/);
  b.close();
  const left = await next(a);
  assert.strictEqual(left.t, 'left');
  assert.strictEqual(r.rooms.size, 0, 'room is gone');
  a.close(); c.close(); await new Promise((x) => r.close(x));
});

test('junk and oversized messages do not crash the server', async () => {
  const { r, port } = await start();
  const a = await client(port);
  a.send('not json'); a.send(JSON.stringify([1, 2])); a.send(JSON.stringify({ t: 5 })); a.send(JSON.stringify({ t: 'g', d: 1 }));
  tx(a, { t: 'host' });
  assert.strictEqual((await next(a)).t, 'hosted');
  const big = await client(port);
  const closed = new Promise((res) => big.on('close', res));
  big.send('x'.repeat(300000));
  await closed;
  a.close(); await new Promise((x) => r.close(x));
});

test('too many wrong join tries are slowed down', async () => {
  const { r, port } = await start();
  const a = await client(port);
  let msg = '';
  for (let i = 0; i < 14; i++) { tx(a, { t: 'join', code: 'ABCDE' }); msg = (await next(a)).msg; }
  assert.match(msg, /Too many/);
  a.close(); await new Promise((x) => r.close(x));
});
