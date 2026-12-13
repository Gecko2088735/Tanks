'use strict';
/* Tanks relay. It does not run the game. It keeps up to four players in a room (a party) and
   passes their messages along. Run it with:  node relay.js   (PORT sets the port, default 8080). */
const http = require('http');
const { WebSocketServer } = require('ws');

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   // no 0 O 1 I
const MAX_MESSAGE = 262144;            // 256 KB, a full game state is far smaller
const MAX_PER_SECOND = 400;            // messages per connection per second
const ROOM_IDLE_MS = 30 * 60 * 1000;
const PROTOCOL = 2;                    // clients check this so an old server is noticed
const JOIN_TRIES = 12;                 // wrong join tries allowed per address per minute

function makeCode(rooms) {
  for (let tries = 0; tries < 200; tries++) {
    let c = '';
    for (let i = 0; i < 5; i++) c += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    if (!rooms.has(c)) return c;
  }
  return null;
}

function createRelay(opts) {
  opts = opts || {};
  const rooms = new Map();             // code -> { seats: [ws|null x4], owner, last }
  const joinTries = new Map();         // address -> { n, at }
  const server = http.createServer((req, res) => {
    if (req.url === '/' || req.url === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('Tanks relay is running. Rooms: ' + rooms.size + '\n');
    } else { res.writeHead(404); res.end(); }
  });
  const wss = new WebSocketServer({ server, maxPayload: MAX_MESSAGE });

  function send(ws, obj) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); }
  function seatsOf(r) { const out = []; r.seats.forEach((w, i) => { if (w) out.push(i); }); return out; }
  function closeRoom(code, why) {
    const r = rooms.get(code); if (!r) return;
    rooms.delete(code);
    r.seats.forEach((w) => { if (w) { w.room = null; send(w, { t: 'closed', why: why || 'closed' }); } });
  }
  // One member leaves. Everyone else is told, and the lowest seat becomes owner if the owner left.
  function removeMember(ws, why) {
    const code = ws.room; if (!code) return;
    const r = rooms.get(code); ws.room = null;
    if (!r) return;
    r.seats[ws.seat] = null;
    const left = seatsOf(r);
    if (!left.length) { rooms.delete(code); return; }
    if (r.owner === ws.seat) r.owner = left[0];
    left.forEach((i) => send(r.seats[i], { t: 'left', seat: ws.seat, owner: r.owner, why: why || 'left' }));
  }
  function tooManyJoins(addr) {
    const now = Date.now(), e = joinTries.get(addr);
    if (!e || now - e.at > 60000) { joinTries.set(addr, { n: 1, at: now }); return false; }
    e.n++; return e.n > JOIN_TRIES;
  }

  wss.on('connection', (ws, req) => {
    const addr = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '?').toString().split(',')[0].trim();
    ws.alive = true; ws.room = null; ws.seat = -1; ws.count = 0; ws.second = Math.floor(Date.now() / 1000);
    ws.on('pong', () => { ws.alive = true; });
    ws.on('message', (data, isBinary) => {
      if (isBinary) return;
      const sec = Math.floor(Date.now() / 1000);
      if (sec !== ws.second) { ws.second = sec; ws.count = 0; }
      if (++ws.count > MAX_PER_SECOND) { ws.close(1008, 'too many messages'); return; }
      let m; try { m = JSON.parse(data.toString()); } catch (e) { return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;

      if (m.t === 'host') {
        if (ws.room) return;
        if (rooms.size >= 2000) { send(ws, { t: 'error', msg: 'The server is full. Try again later.' }); return; }
        const code = makeCode(rooms);
        if (!code) { send(ws, { t: 'error', msg: 'No room codes free. Try again.' }); return; }
        const r = { seats: [ws, null, null, null], owner: 0, last: Date.now() };
        rooms.set(code, r);
        ws.room = code; ws.seat = 0;
        send(ws, { t: 'hosted', code, seat: 0, v: PROTOCOL });
      } else if (m.t === 'join') {
        if (ws.room) return;
        if (tooManyJoins(addr)) { send(ws, { t: 'error', msg: 'Too many tries. Wait a minute.' }); return; }
        const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
        const r = rooms.get(code);
        if (!r) { send(ws, { t: 'error', msg: 'No game with that code.' }); return; }
        const seat = r.seats.indexOf(null);
        if (seat < 0) { send(ws, { t: 'error', msg: 'That party is full.' }); return; }
        r.seats[seat] = ws; r.last = Date.now(); ws.room = code; ws.seat = seat;
        send(ws, { t: 'joined', code, seat, owner: r.owner, seats: seatsOf(r), v: PROTOCOL });
        seatsOf(r).forEach((i) => { if (i !== seat) send(r.seats[i], { t: 'peer', seat }); });
      } else if (m.t === 'g') {
        // Game message: pass it on unchanged, tagged with who sent it. "to" sends it to one seat only.
        const r = ws.room && rooms.get(ws.room); if (!r) return;
        r.last = Date.now();
        const out = { t: 'g', from: ws.seat, d: m.d };
        if (Number.isInteger(m.to)) send(r.seats[m.to], out);
        else r.seats.forEach((w, i) => { if (w && i !== ws.seat) send(w, out); });
      } else if (m.t === 'owner') {
        // The owner hands the party to someone else.
        const r = ws.room && rooms.get(ws.room); if (!r || r.owner !== ws.seat) return;
        if (Number.isInteger(m.seat) && r.seats[m.seat]) {
          r.owner = m.seat;
          seatsOf(r).forEach((i) => send(r.seats[i], { t: 'owner', owner: r.owner }));
        }
      } else if (m.t === 'kick') {
        const r = ws.room && rooms.get(ws.room); if (!r || r.owner !== ws.seat) return;
        const victim = Number.isInteger(m.seat) ? r.seats[m.seat] : null;
        if (!victim || victim === ws) return;
        send(victim, { t: 'kicked' });
        removeMember(victim, 'kicked');
      } else if (m.t === 'bye') {
        removeMember(ws, 'left');
      }
    });
    ws.on('close', () => removeMember(ws, 'left'));
    ws.on('error', () => {});
  });

  const beat = setInterval(() => {
    wss.clients.forEach((ws) => { if (!ws.alive) { ws.terminate(); return; } ws.alive = false; try { ws.ping(); } catch (e) { /* ignore */ } });
    const now = Date.now();
    rooms.forEach((r, code) => { if (now - r.last > ROOM_IDLE_MS) closeRoom(code, 'idle'); });
    joinTries.forEach((e, a) => { if (now - e.at > 60000) joinTries.delete(a); });
  }, opts.beatMs || 25000);
  beat.unref && beat.unref();

  return {
    server, wss, rooms,
    listen(port, cb) { server.listen(port, cb); },
    close(cb) { clearInterval(beat); wss.clients.forEach((c) => c.terminate()); wss.close(() => server.close(cb)); }
  };
}

module.exports = { createRelay };

if (require.main === module) {
  const port = Number(process.env.PORT) || 8080;
  createRelay().listen(port, () => console.log('Tanks relay listening on port ' + port));
}
