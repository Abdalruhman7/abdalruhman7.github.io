// «مداقش» bots. They read only the seat's view (own hand, balances, entries, offers, debts).
// Strength = exact chance the hand beats one random hand from the cards it cannot see (ties count half), memoised.
//   DW.bot.madaqish.easy   - enters at random with random sizes, offers/accepts at random, never counters.
//   DW.bot.madaqish.medium - enters when its equity against the expected field is good (size grows with it, small bluff
//                            rate), buys entrants out only when that costs less than its expected loss, accepts an offer
//                            worth more than its equity in the pot, counters at that value, refuses with a strong hand.
// Both lend small amounts sometimes and demand repayment when the borrower is rich.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var M = DW.madaqish, STEP = 1000;
  var memo = {}, tables = {};

  function score(e) { return (10 - e.cat) * 65536 + e.key[0] * 4096 + e.key[1] * 256 + e.key[2] * 16 + e.key[3]; }
  function table(nr) { // every 4-card hand of this deck: [bitmask, score], built once per deck size
    if (tables[nr]) return tables[nr];
    var d = M.deckFor(nr), t = [];
    for (var a = 0; a < d.length; a++) for (var b = a + 1; b < d.length; b++) for (var c = b + 1; c < d.length; c++) for (var x = c + 1; x < d.length; x++)
      t.push([(1 << a) | (1 << b) | (1 << c) | (1 << x), score(M.evaluate([d[a], d[b], d[c], d[x]]))]);
    return (tables[nr] = { deck: d, hands: t });
  }
  function strength(v) {
    var nr = v.ranks.length, k = nr + ':' + v.hand.slice().sort().join();
    if (memo[k] != null) return memo[k];
    var T = table(nr), mask = 0, win = 0, all = 0;
    v.hand.forEach(function (c) { mask |= 1 << T.deck.indexOf(c); });
    var mine = score(M.evaluate(v.hand));
    T.hands.forEach(function (h) {
      if (h[0] & mask) return;
      win += h[1] < mine ? 1 : h[1] === mine ? 0.5 : 0; all++;
    });
    return (memo[k] = win / all);
  }
  function round(a) { return Math.floor(a / STEP) * STEP; }
  function seats(v, fn) { var o = []; for (var q = 0; q < v.players; q++) if (fn(q)) o.push(q); return o; }
  function pot(v) { return v.entries.reduce(function (t, e, q) { return t + (v.status[q] === 'in' || v.status[q] === 'refused' ? e : 0); }, 0); }

  // Debts, loans: shared by both levels.
  function debtMove(v) {
    var me = v.seat;
    for (var q = 0; q < v.players; q++) {
      var d = v.debts[me][q];
      if (d > 0 && v.alive[q] && v.balance[q] >= Math.max(2 * d, 150000)) return { demand: q };
    }
    return null;
  }
  function loanMove(v, rng, rate) {
    if (v.seat === v.loan.seat) return { ask: true };
    var b = v.loan.seat, bal = v.balance[v.seat];
    if (v.debts[v.seat][b] > 0 || bal < 20000 || rng.next() >= rate) return { pass: true };
    return { lend: Math.max(STEP, round(bal * (0.03 + 0.05 * rng.next()))) };
  }

  function easy(v, rng) {
    var me = v.seat, bal = v.balance[me];
    if (v.phase === 'loan') return loanMove(v, rng, 0.15);
    if (v.phase === 'enter') {
      var dm = debtMove(v); if (dm) return dm;
      if (!bal || rng.next() < 0.4) return { skip: true };
      return { enter: Math.max(STEP, round(bal * 0.3 * rng.next())) };
    }
    var n = v.neg;
    if (me === v.boss) {
      if (n.counter) return rng.next() < 0.5 ? { accept: true } : { refuse: true };
      var open = seats(v, function (q) { return q !== me && v.status[q] === 'in' && n.haggles[q] < v.haggles; });
      if (!open.length || rng.next() < 0.5 || bal < STEP) return { showdown: true };
      var to = open[0];
      return { offer: { to: to, amount: Math.min(bal, Math.max(STEP, round(v.entries[to] * rng.next()))) } };
    }
    if (n.offer >= v.entries[me] * 0.5) return rng.next() < 0.6 ? { accept: true } : { refuse: true };
    return { refuse: true };
  }

  function medium(v, rng) {
    var me = v.seat, bal = v.balance[me];
    if (v.phase === 'loan') return loanMove(v, rng, 0.25);
    var p1 = strength(v);
    if (v.phase === 'enter') {
      var dm = debtMove(v); if (dm) return dm;
      if (!bal) return { skip: true }; // a demand can empty a balance before its turn
      var inNow = seats(v, function (q) { return v.status[q] === 'in'; }).length;
      var toAct = seats(v, function (q) { return q !== me && v.status[q] === ''; }).length;
      var eq = Math.pow(p1, Math.max(1, inNow + 0.4 * toAct));
      var P = DW.bot.madaqish.tune;
      if (eq > P.hi) return { enter: Math.min(bal, Math.max(STEP, round(bal * Math.min(P.cap, P.size * (eq - P.lo))))) };
      if (eq > P.lo || rng.next() < 0.08) return { enter: Math.min(bal, Math.max(STEP, round(bal * 0.05))) }; // small bluff
      return { skip: true };
    }
    var n = v.neg, field = seats(v, function (q) { return q !== me && (v.status[q] === 'in' || v.status[q] === 'refused' || q === v.boss); }).length;
    var eqAll = Math.pow(p1, Math.max(1, field));
    if (me === v.boss) {
      var mE = v.entries[me];
      var fair = function (q) { return round((1 - p1) * mE - 2 * p1 * v.entries[q]); }; // most worth paying to send q home (a win pays double: house bonus)
      if (n.counter) {
        if (n.counter <= fair(n.to)) return { accept: true };
        var again = round((n.counter + n.offer) / 2);
        if (n.haggles[n.to] < v.haggles && again > n.offer && again <= Math.min(bal, fair(n.to) * 1.2)) return { offer: { to: n.to, amount: again } };
        return { refuse: true };
      }
      var open = seats(v, function (q) { return q !== me && v.status[q] === 'in' && n.haggles[q] < v.haggles; });
      for (var i = 0; i < open.length; i++) {
        var f = fair(open[i]);
        if (f >= STEP && bal >= STEP && p1 < 0.5) return { offer: { to: open[i], amount: Math.min(bal, Math.max(STEP, round(f * 0.6))) } };
      }
      return { showdown: true };
    }
    // offered: accept if the offer beats my share of the pot
    var worth = eqAll * 2 * (pot(v) - v.entries[me]) - (1 - eqAll) * v.entries[me]; // a win nets (pot - entry) twice
    if (n.offer >= worth) return { accept: true };
    if (eqAll > 0.6) return { refuse: true };
    var ask = Math.ceil(worth / STEP) * STEP;
    if (n.haggles[me] < v.haggles && ask > n.offer && ask <= v.balance[v.boss]) return { counter: ask };
    return { refuse: true };
  }

  DW.bot = DW.bot || {};
  DW.bot.madaqish = {
    easy: { chooseMove: function (v, legal, rng) { return easy(v, rng); } },
    medium: { chooseMove: function (v, legal, rng) { return medium(v, rng); } },
    strength: strength,
    tune: { hi: 0.6, lo: 0.4, size: 1.5, cap: 0.4 } // entry thresholds + stake: swept head-to-head at 2, 4, 6 players (2026-12-05)
  };
  if (typeof module !== 'undefined') module.exports = DW.bot.madaqish;
})(typeof window !== 'undefined' ? window : globalThis);
