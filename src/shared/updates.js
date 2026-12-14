/* Update check rules. Pure functions. The game asks GitHub for the newest release and compares
   its number with its own. It never installs anything: it only tells the player and opens the download page. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  var PAGE = 'https://github.com/Gecko2088735/Tanks/releases/latest';

  // "v1.0.14" or "1.0.14" to [1, 0, 14]. Anything else is null.
  function parseVersion(v) {
    var m = /^v?(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/.exec(String(v === undefined || v === null ? '' : v).trim());
    return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
  }
  function isNewer(latest, current) {
    var a = parseVersion(latest), b = parseVersion(current), i;
    if (!a || !b) return false;
    for (i = 0; i < 3; i++) { if (a[i] !== b[i]) return a[i] > b[i]; }
    return false;
  }
  // Reads the text GitHub sent back. Returns { tag } or null when it is not a normal release.
  function readRelease(text) {
    var d;
    try { d = JSON.parse(text); } catch (e) { return null; }
    if (!d || typeof d !== 'object' || d.draft === true || d.prerelease === true) return null;
    if (!parseVersion(d.tag_name)) return null;
    return { tag: String(d.tag_name).replace(/^v/, '') };
  }
  // What the menu needs to know: is there something newer?
  function verdict(current, releaseText) {
    var r = readRelease(releaseText);
    if (!r) return { ok: false };
    return { ok: true, latest: r.tag, newer: isNewer(r.tag, current), page: PAGE };
  }

  var api = { parseVersion: parseVersion, isNewer: isNewer, readRelease: readRelease, verdict: verdict, PAGE: PAGE };
  if (isNode) module.exports = api; else TK.updates = api;
})();
