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

test('host gets a code, others join, and game messages are tagged with the sender', async () => {
  const { r, port } = await start();
  const a = await client(port), b = await client(port), c = await client(port);
  tx(a, { t: 'host' });
  const h = await next(a);
  assert.strictEqual(h.t, 'hosted'); assert.strictEqual(h.seat, 0); assert.strictEqual(h.v, 2);
  assert.match(h.code, /^[A-Z2-9]{5}$/);
  tx(b, { t: 'join', code: h.code.toLowerCase() });
  const jb = await next(b);
  assert.strictEqual(jb.t, 'joined'); assert.strictEqual(jb.seat, 1); assert.deepStrictEqual(jb.seats, [0, 1]);
  assert.deepStrictEqual(await next(a), { t: 'peer', seat: 1 });
  tx(c, { t: 'join', code: h.code });
  assert.strictEqual((await next(c)).seat, 2);
  assert.strictEqual((await next(a)).seat, 2); assert.strictEqual((await next(b)).seat, 2);
  // everyone else gets a broadcast, only the target gets a private message
  tx(a, { t: 'g', d: { t: 'in', k: 1 } });
  assert.deepStrictEqual(await next(b), { t: 'g', from: 0, d: { t: 'in', k: 1 } });
  assert.deepStrictEqual(await next(c), { t: 'g', from: 0, d: { t: 'in', k: 1 } });
  tx(b, { t: 'g', to: 2, d: { t: 'st' } });
  assert.deepStrictEqual(await next(c), { t: 'g', from: 1, d: { t: 'st' } });
  tx(c, { t: 'g', d: { t: 'h', k: 60, h: 'ff' } });
  assert.deepStrictEqual((await next(a)).d, { t: 'h', k: 60, h: 'ff' });
  assert.deepStrictEqual((await next(b)).d, { t: 'h', k: 60, h: 'ff' });
  a.close(); b.close(); c.close(); await new Promise((x) => r.close(x));
});

test('bad codes, a full party, leaving and the owner moving on are handled', async () => {
  const { r, port } = await start();
  const a = await client(port), b = await client(port), c = await client(port), d = await client(port), e = await client(port);
  tx(b, { t: 'join', code: 'ZZZZZ' });
  assert.match((await next(b)).msg, /No game/);
  tx(a, { t: 'host' });
  const code = (await next(a)).code;
  tx(b, { t: 'join', code }); await next(b); await next(a);
  tx(c, { t: 'join', code }); await next(c); await next(a); await next(b);
  tx(d, { t: 'join', code }); await next(d); await next(a); await next(b); await next(c);
  tx(e, { t: 'join', code });
  assert.match((await next(e)).msg, /full/);
  // the owner leaves: the lowest seat left becomes owner and everyone is told
  a.close();
  const left = await next(b);
  assert.strictEqual(left.t, 'left'); assert.strictEqual(left.seat, 0); assert.strictEqual(left.owner, 1);
  assert.strictEqual((await next(c)).owner, 1);
  assert.strictEqual((await next(d)).owner, 1);
  // only the owner can hand over the party or kick
  tx(c, { t: 'owner', seat: 2 }); tx(c, { t: 'kick', seat: 3 });
  tx(b, { t: 'owner', seat: 2 });
  assert.deepStrictEqual(await next(b), { t: 'owner', owner: 2 });
  assert.deepStrictEqual(await next(c), { t: 'owner', owner: 2 });
  assert.deepStrictEqual(await next(d), { t: 'owner', owner: 2 });
  tx(c, { t: 'kick', seat: 3 });
  assert.strictEqual((await next(d)).t, 'kicked');
  assert.strictEqual((await next(b)).seat, 3);
  b.close(); c.close();
  await new Promise((x) => setTimeout(x, 100));
  assert.strictEqual(r.rooms.size, 0, 'room is gone when nobody is left');
  d.close(); e.close(); await new Promise((x) => r.close(x));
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
