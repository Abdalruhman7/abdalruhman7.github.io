// «الهند» bots. They read only the seat's view. One move per call (the engine's moves are single actions).
//   DW.bot.hand.easy   - always draws, goes down as soon as it can, lays off, discards a random spare card.
//   DW.bot.hand.medium - plans melds; takes the discard when it makes a new meld; waits for «هند» when close and safe;
//                        lays off and swaps jokers; keeps jokers; dumps high cards when someone is about to go out.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, H = DW.hand;

  function inPlan(plan) { var o = {}; plan.melds.forEach(function (m) { m.forEach(function (c) { o[c] = 1; }); }); return o; }
  // A plan that leaves at least one card to discard (drop a card from a long meld, or the smallest meld).
  function keepOne(hand, plan) {
    if (plan.covered < hand.length) return plan.melds;
    var ms = plan.melds.map(function (m) { return m.slice(); });
    for (var i = 0; i < ms.length; i++) {
      if (ms[i].length < 4) continue;
      var a = H.analyze(ms[i].slice(0, -1)) ? ms[i].slice(0, -1) : H.analyze(ms[i].slice(1)) ? ms[i].slice(1) : null;
      if (a) { ms[i] = a; return ms; }
    }
    ms.sort(function (a, b) { return H.analyze(a).total - H.analyze(b).total; });
    return ms.slice(1);
  }
  function total(melds) { return melds.reduce(function (t, m) { return t + H.analyze(m).total; }, 0); }
  function opponents(v) {
    var out = [];
    for (var q = 0; q < v.players; q++) if (q !== v.seat && H.side(v, q) !== H.side(v, v.seat)) out.push(q);
    return out;
  }
  function danger(v) { // someone on the other side is close to going out, or the stock is thin
    return v.stock < 10 || opponents(v).some(function (q) { return v.down[q] && v.counts[q] <= 4; });
  }
  // Spare card to throw: no joker unless nothing else; the least connected; high ones first when in danger or down.
  function pickDiscard(v, plan, rng, random) {
    var used = inPlan(plan), hand = v.hand;
    var spare = hand.filter(function (c) { return !used[c] && !H.isJoker(c); });
    if (!spare.length) spare = hand.filter(function (c) { return !H.isJoker(c); });
    if (!spare.length) spare = hand.slice();
    if (random) return rng.pick(spare);
    var dumpHigh = danger(v) || v.down[v.seat];
    function link(c) { // pairs and near neighbours in the same suit make a card worth keeping
      var b = H.base(c), r = C.rankValue(b), s = C.suit(b), k = 0;
      hand.forEach(function (d) {
        if (d === c || H.isJoker(d)) return;
        var e = H.base(d);
        if (C.rank(e) === C.rank(b) && C.suit(e) !== s) k += 2;
        else if (C.suit(e) === s && Math.abs(C.rankValue(e) - r) <= 2 && e !== b) k += 1;
      });
      return k;
    }
    return spare.slice().sort(function (a, b) {
      return link(a) - link(b) || (dumpHigh ? H.cardValue(b) - H.cardValue(a) : H.cardValue(a) - H.cardValue(b));
    })[0];
  }
  function layoffMove(v, plan, jokersToo) {
    var used = inPlan(plan), cards = v.hand.filter(function (c) { return !used[c] && (jokersToo || !H.isJoker(c)); });
    if (v.hand.length < 2) return null;
    cards.sort(function (a, b) { return H.cardValue(b) - H.cardValue(a); });
    for (var i = 0; i < cards.length; i++)
      for (var k = 0; k < v.melds.length; k++) if (H.layoff(v.melds[k], cards[i])) return { layoff: { card: cards[i], meld: v.melds[k].id } };
    return null;
  }
  function swapMove(v) {
    for (var k = 0; k < v.melds.length; k++) {
      var m = v.melds[k];
      if (!m.joker) continue;
      var nat = v.hand.filter(function (c) { return !H.isJoker(c); });
      for (var i = 0; i < nat.length; i++) {
        if (H.swap(m, [nat[i]])) return { swap: { meld: m.id, cards: [nat[i]] } };
        for (var j = i + 1; j < nat.length; j++) if (H.swap(m, [nat[i], nat[j]]) && v.hand.length > 2) return { swap: { meld: m.id, cards: [nat[i], nat[j]] } };
      }
    }
    return null;
  }

  function play(v, rng, smart) {
    var me = v.seat, hand = v.hand;
    if (v.phase === 'draw') {
      var top = v.discard[v.discard.length - 1];
      if (smart && top) {
        var p = H.bestPlan(hand.concat([top]), top);
        if (v.down[me]) {
          var m = p.melds.filter(function (x) { return x.indexOf(top) >= 0; })[0];
          if (m && hand.length + 1 - m.length >= 1) return { take: { melds: [m] } };
        } else if (p.covered && p.covered <= hand.length && total(p.melds) >= v.need && !waitForHand(v, hand.length + 1 - p.covered)) {
          return { take: { melds: p.melds } };
        }
      }
      return { draw: true };
    }
    var plan = H.bestPlan(hand), left = hand.length - plan.covered;
    if (!v.down[me]) {
      if (plan.melds.length) {
        var ms = keepOne(hand, plan), rest = hand.length - [].concat.apply([], ms).length;
        var allowed = ms.length && (rest === 1 || total(ms) >= v.need); // «هند» (one card left) goes down whatever its total
        if (allowed && (rest === 1 || !(smart && waitForHand(v, left)))) return { meld: ms };
      }
      return { discard: pickDiscard(v, plan, rng, !smart) };
    }
    for (var i = 0; i < plan.melds.length; i++) if (hand.length - plan.melds[i].length >= 1) return { meld: [plan.melds[i]] };
    var lo = layoffMove(v, plan, !smart); if (lo) return lo;
    if (smart) { var sw = swapMove(v); if (sw) return sw; }
    return { discard: pickDiscard(v, plan, rng, !smart) };
  }
  // Close to «هند» (double score) and nobody about to go out: keep the cards a little longer.
  function waitForHand(v, left) { return left <= 3 && v.turns < 4 * v.players && !danger(v); }

  DW.bot = DW.bot || {};
  DW.bot.hand = {
    easy: { chooseMove: function (v, legal, rng) { return play(v, rng, false); } },
    medium: { chooseMove: function (v, legal, rng) { return play(v, rng, true); } }
  };
  if (typeof module !== 'undefined') module.exports = DW.bot.hand;
})(typeof window !== 'undefined' ? window : globalThis);
