// Seeded RNG (mulberry32). The whole generator state is one uint32 (`r.s`), so it can sit in a
// JSON game state: rebuild with DW.rng.make(state.rng), draw, then store r.s back.
(function (root) {
  var DW = root.DW || (root.DW = {});

  function make(seed) {
    var r = { s: seed >>> 0 };
    r.next = function () { // float in [0, 1)
      var t = (r.s = (r.s + 0x6D2B79F5) >>> 0);
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    r.int = function (n) { return Math.floor(r.next() * n); }; // 0 .. n-1
    r.pick = function (arr) { return arr[r.int(arr.length)]; };
    return r;
  }

  DW.rng = { make: make };
  if (typeof module !== 'undefined') module.exports = DW.rng;
})(typeof window !== 'undefined' ? window : globalThis);
