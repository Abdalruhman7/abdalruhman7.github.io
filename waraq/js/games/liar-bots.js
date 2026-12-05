// «الكذّاب» bots. They read only the seat's view (own hand, table rank, face-down pile counts, pulls).
//   DW.bot.liar.easy   - plays table cards when it has them (else 1-2 random cards), calls 30 % of the time at random.
//   DW.bot.liar.medium - counts how many table cards can still be unseen, calls when the top claim is probably a lie
//                        (hypergeometric chance the player held that many), more careful as its own revolver fills and
//                        far readier to call when it holds no table card (it would have to lie); plays one table card
//                        a turn and lies with a single card only when it has none.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var L = DW.liarRules;

  var LF = [0];
  for (var i = 1; i <= 64; i++) LF[i] = LF[i - 1] + Math.log(i);
  function lc(a, b) { return b < 0 || b > a ? -Infinity : LF[a] - LF[b] - LF[a - b]; }
  // P(X >= need), X = hits among n cards drawn from N cards of which K are hits.
  function atLeast(N, K, n, need) {
    if (need <= 0) return 1;
    var p = 0;
    for (var x = need; x <= Math.min(n, K); x++) p += Math.exp(lc(K, x) + lc(N - K, n - x) - lc(N, n));
    return Math.min(1, p);
  }
  function split(v) { // [table cards (jokers last: kept for later), the rest]
    var t = v.hand.filter(function (c) { return L.isTrue(c, v.tableRank); }), junk = v.hand.filter(function (c) { return !L.isTrue(c, v.tableRank); });
    t.sort(function (a, b) { return (a[0] === 'X') - (b[0] === 'X'); });
    return [t, junk];
  }
  // Chance the top play is honest, from what this seat can see.
  function truthChance(v) {
    var me = v.seat, top = v.pile[v.pile.length - 1], k = top.count, mine = split(v)[0].length;
    var U = L.DECK.length - v.hand.length, T = L.TRUE_CARDS - mine, S = 0;
    v.pile.slice(0, -1).forEach(function (x) { if (x.seat !== me) S += x.count; });
    var T2 = Math.max(0, T - Math.round(S * 0.7)), U2 = Math.max(1, U - S); // earlier claims: mostly honest
    return atLeast(U2, Math.min(T2, U2), Math.min(v.counts[top.seat] + k, U2), k);
  }
  function risk(v, seat) { return 1 / (v.chambers - v.pulls[seat]); }

  function easy(v, rng) {
    if (!v.hand.length) return { call: true };
    if (v.pile.length && rng.next() < 0.3) return { call: true };
    var t = split(v)[0];
    if (t.length) return { play: t.slice(0, 1 + rng.int(Math.min(3, t.length))) };
    var h = v.hand.slice(); h.sort(function () { return rng.next() - 0.5; });
    return { play: h.slice(0, 1 + rng.int(Math.min(2, h.length))) };
  }
  // Tuned by a sweep (3 and 6 players, vs easy and vs the first medium): holding a table card, an honest play costs
  // nothing, so call only on a near-sure lie; with none, I would have to lie myself, so call much more readily.
  // One table card per turn keeps honest plays for later turns.
  function medium(v, rng) {
    if (!v.hand.length) return { call: true };
    var sp = split(v), t = sp[0], junk = sp[1];
    if (v.pile.length) {
      var lie = 1 - truthChance(v), thr = (t.length ? 0.85 : 0.15) + 0.3 * risk(v, v.seat); // careful as the chambers run out
      if (lie > thr) return { call: true };
    }
    return { play: t.length ? t.slice(0, 1) : junk.slice(0, 1) };
  }

  DW.bot = DW.bot || {};
  DW.bot.liar = {
    easy: { chooseMove: function (v, legal, rng) { return easy(v, rng); } },
    medium: { chooseMove: function (v, legal, rng) { return medium(v, rng); } },
    truthChance: truthChance, atLeast: atLeast
  };
  if (typeof module !== 'undefined') module.exports = DW.bot.liar;
})(typeof window !== 'undefined' ? window : globalThis);
