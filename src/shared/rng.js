/* Seeded random numbers (mulberry32). The generator state is one uint32 stored
   on any plain object under the key "rng", so it can live inside game state. */
(function () {
  'use strict';
  var isNode = typeof module !== 'undefined' && module.exports;
  var TK = isNode ? null : (window.TK = window.TK || {});

  function next(o) {
    o.rng = (o.rng + 0x6D2B79F5) >>> 0;
    var t = o.rng;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  function range(o, lo, hi) { return lo + (hi - lo) * next(o); }
  function int(o, n) { return Math.floor(next(o) * n); }
  function chance(o, p) { return next(o) < p; }
  function pick(o, arr) { return arr[int(o, arr.length)]; }
  function shuffle(o, arr) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = int(o, i + 1);
      var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  }
  function hash(a, b) {
    var h = (Math.imul(a >>> 0, 0x9E3779B1) ^ Math.imul((b >>> 0) + 0x7F4A7C15, 0x85EBCA6B)) >>> 0;
    h ^= h >>> 16; h = Math.imul(h, 0x7FEB352D) >>> 0; h ^= h >>> 15;
    return h >>> 0;
  }
  function make(seed) { return { rng: seed >>> 0 }; }

  var api = { next: next, range: range, int: int, chance: chance, pick: pick, shuffle: shuffle, hash: hash, make: make };
  if (isNode) module.exports = api; else TK.rng = api;
})();
