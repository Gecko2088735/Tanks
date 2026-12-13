/* Co-op connection to the relay server. Only talks; it knows nothing about the game. */
(function () {
  'use strict';
  var TK = window.TK = window.TK || {};

  // Turn what a person typed into a websocket address, or return null if it is not usable.
  function cleanUrl(text) {
    var s = String(text || '').trim();
    if (!s) return null;
    if (/^https:\/\//i.test(s)) s = 'wss://' + s.slice(8);
    else if (/^http:\/\//i.test(s)) s = 'ws://' + s.slice(7);
    else if (!/^wss?:\/\//i.test(s)) s = (/^(localhost|127\.|192\.168\.|10\.)/.test(s) ? 'ws://' : 'wss://') + s;
    if (s.length > 200 || /\s/.test(s)) return null;
    try { var u = new URL(s); if (u.protocol !== 'ws:' && u.protocol !== 'wss:') return null; return u.toString(); } catch (e) { return null; }
  }

  // handlers: open(), message(obj), close(reason). Returns { send, close }.
  function connect(url, handlers) {
    var ws, closed = false, opened = false, timer;
    try { ws = new WebSocket(url); } catch (e) { setTimeout(function () { handlers.close('Could not connect.'); }, 0); return { send: function () {}, close: function () {} }; }
    // A sleeping free server can need a minute or two to wake up, so be patient.
    timer = setTimeout(function () { if (!opened && !closed) { closed = true; try { ws.close(); } catch (e) { /* ignore */ } handlers.close('The server did not answer. Wait a minute and try again.'); } }, 150000);
    ws.onopen = function () { opened = true; clearTimeout(timer); handlers.open(); };
    ws.onmessage = function (e) { var m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && typeof m === 'object') handlers.message(m); };
    ws.onclose = function () { clearTimeout(timer); if (!closed) { closed = true; handlers.close(opened ? 'The connection was lost.' : 'Could not connect to that server.'); } };
    ws.onerror = function () { /* onclose follows */ };
    return {
      send: function (obj) { if (ws.readyState === 1) ws.send(JSON.stringify(obj)); },
      close: function () { closed = true; clearTimeout(timer); try { ws.send(JSON.stringify({ t: 'bye' })); } catch (e) { /* ignore */ } try { ws.close(); } catch (e) { /* ignore */ } }
    };
  }

  // Poke a sleeping server awake. Fire and forget: nothing is read from the answer.
  function wake(wsUrl) {
    try { fetch(wsUrl.replace(/^ws/i, 'http'), { mode: 'no-cors', cache: 'no-store' }).catch(function () { /* ignore */ }); } catch (e) { /* ignore */ }
  }

  TK.net = { cleanUrl: cleanUrl, connect: connect, wake: wake };
})();
