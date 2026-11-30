// Kout bots. They read only the seat's view (own hand + public table), never the state.
//   DW.bot.kout.easy   - any card the rules allow, bids only with 3+ jokers/aces; cheats now and then (3 %),
//                        calls a provable cheat 30 % of the time.
//   DW.bot.kout.medium - default: bids by hand strength, picks the best trump, counts fallen trumps and
//                        jokers, lets a winning partner have the trick, saves jokers for tricks that matter;
//                        cheats only when a revoke wins the trick (12 % of such chances), calls 75 %.
//   bot.accuse(view[, chance]) -> {accuse:{...}} or null. Bots call only what public info PROVES (no false calls);
//   whether a bot takes a given chance is a hash of the chance, so asking again never re-rolls it.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, K = DW.kout;

  function isTrumpish(c, trump) { return C.isJoker(c) || C.suit(c) === trump; }

  // Expected tricks from this hand if `trump` is the trump suit.
  function handValue(hand, trump, n) {
    var e = 0, len = 0;
    hand.forEach(function (c) {
      var r = C.rank(c);
      if (c === 'XR') e += 1;
      else if (c === 'XB') e += 0.85;
      else if (C.suit(c) === trump) { len++; e += r === 'A' ? 1 : r === 'K' ? 0.75 : r === 'Q' ? 0.5 : r === 'J' ? 0.3 : 0.1; }
      else if (r === 'A') e += n === 6 ? 0.7 : 0.85;
      else if (r === 'K') e += hand.indexOf(C.suit(c) + 'A') >= 0 ? 0.5 : 0.25;
    });
    return e + Math.max(0, len - 3) * 0.6;
  }
  function bestTrump(hand, n) {
    var best = null;
    C.SUITS.forEach(function (t) { var e = handValue(hand, t, n); if (!best || e > best.e) best = { t: t, e: e }; });
    return best;
  }
  var PARTNER_SHARE = { 4: 1.6, 6: 1.8 }; // what the partner(s) add on average, in tricks
  // A failed bid costs double, so a bid pays only when made > 2/3 of the time: high bids need room.
  var MARGIN = { 4: { 5: 0, 6: 0.3, 7: 0.8, 8: 1.2, 9: 1.4 }, 6: { 5: 0, 6: 0.5, 7: 1.5, 8: 2, 9: 2 } };

  function chooseBid(v, legal) {
    var mine = bestTrump(v.hand, v.players).e, share = PARTNER_SHARE[v.players];
    var partnerHigh = v.bidder >= 0 && K.team(v.bidder) === K.team(v.seat);
    // A partner's bid says what he holds: count it instead of the average share.
    var teamEst = partnerHigh ? mine + (v.high - share) + (v.players === 6 ? share / 2 : 0) : mine + share;
    var want = Math.min(9, Math.floor(teamEst));
    while (want > 5 && teamEst < want + MARGIN[v.players][want]) want--;
    var canPass = legal.some(function (m) { return m.pass; });
    if (!canPass) return { bid: teamEst >= 7 ? Math.max(want, legal[0].bid) : legal[0].bid }; // ملزوم: 5 is cheap
    if (want >= Math.max(5, v.high + 1)) return { bid: want };
    return { pass: true };
  }

  function makeTable(v) {
    var known = {}, n = v.players, me = v.seat, trump = v.trump;
    v.played.concat(v.hand).forEach(function (c) { known[c] = 1; });
    var unseen = K.deckFor(n).filter(function (c) { return !known[c]; });
    var trumpsOut = unseen.filter(function (u) { return isTrumpish(u, trump); }).length;
    // Voids: a plain card off the suit he had to follow means he has none of that suit left.
    var voids = [];
    for (var i = 0; i < n; i++) voids.push({});
    v.plays.forEach(function (p) {
      if (p.follow && !C.isJoker(p.card) && C.suit(p.card) !== p.follow) voids[p.seat][p.follow] = 1;
    });
    function pow(c, lead) { return K.power(c, trump, lead); }
    function isOpp(seat) { return K.team(seat) !== K.team(me); }
    // Seat may trump a lead of `suit`: he has none of it and may still hold a trump.
    function mayRuff(seat, suit) { return suit !== trump && voids[seat][suit] && !voids[seat][trump] && trumpsOut > 0; }
    // No unseen card can beat it, and no opponent still to play (`later`) can trump it.
    function isBoss(c, lead, later) {
      var p = pow(c, lead), cs = C.isJoker(c) ? trump : C.suit(c);
      if (later && later.some(function (st) { return isOpp(st) && mayRuff(st, lead); })) return false;
      return !unseen.some(function (u) {
        return (C.suit(u) === cs || (cs === trump && C.isJoker(u))) && pow(u, lead) > p;
      });
    }
    var others = [];
    for (var k = 1; k < n; k++) others.push((me + k) % n);
    var later = others.slice(0, n - 1 - v.trick.length); // seats after me in this trick
    return { unseen: unseen, trumpsOut: trumpsOut, voids: voids, pow: pow, isOpp: isOpp, mayRuff: mayRuff,
      isBoss: isBoss, others: others, later: later };
  }

  // Cheapest card to throw away: low side cards first, then low trumps, jokers last.
  function cost(c, trump) {
    if (C.isJoker(c)) return 1000 + (c === 'XR' ? 2 : 1);
    return (C.suit(c) === trump ? 100 : 0) + C.rankValue(c);
  }
  function cheapest(cards, trump) {
    return cards.slice().sort(function (a, b) { return cost(a, trump) - cost(b, trump); })[0];
  }

  function leadCard(v, cards, T) {
    var trump = v.trump, bidTeam = K.team(v.bidder) === K.team(v.seat);
    var lead = function (c) { return C.isJoker(c) ? trump : C.suit(c); };
    var opps = T.others.filter(T.isOpp), mates = T.others.filter(function (s) { return !T.isOpp(s); });
    var oppRuffs = function (s) { return opps.some(function (o) { return T.mayRuff(o, s); }); };
    var mateRuffs = function (s) { return mates.some(function (o) { return T.mayRuff(o, s); }); };
    var oppsHaveTrump = opps.some(function (o) { return !T.voids[o][trump]; });
    var bosses = cards.filter(function (c) { return T.isBoss(c, lead(c), T.others); });
    var bossTrumps = bosses.filter(function (c) { return isTrumpish(c, trump); });
    var low = function (arr) { return arr.slice().sort(function (a, b) { return T.pow(a, lead(a)) - T.pow(b, lead(b)); })[0]; };
    if (bidTeam && T.trumpsOut > 0 && oppsHaveTrump && bossTrumps.length) return low(bossTrumps); // pull their trumps
    var sideBoss = bosses.filter(function (c) { return !isTrumpish(c, trump); });
    if (sideBoss.length) return sideBoss[0];
    var side = cards.filter(function (c) { return !isTrumpish(c, trump); });
    var feed = side.filter(function (c) { return mateRuffs(C.suit(c)) && !oppRuffs(C.suit(c)); });
    if (feed.length) return cheapest(feed, trump); // partner trumps it
    if (bossTrumps.length && (bidTeam || T.trumpsOut === 0)) return low(bossTrumps);
    if (side.length) { // low card from the shortest side suit no opponent can trump: makes a void for later ruffs
      var count = function (s) { return v.hand.filter(function (c) { return C.suit(c) === s; }).length; };
      var safe = side.filter(function (c) { return !oppRuffs(C.suit(c)); });
      var pool = safe.length ? safe : side;
      return pool.slice().sort(function (a, b) { return count(C.suit(a)) - count(C.suit(b)) || C.rankValue(a) - C.rankValue(b); })[0];
    }
    var plain = cards.filter(function (c) { return !C.isJoker(c); });
    return plain.length ? low(plain) : cheapest(cards, trump);
  }

  function followCard(v, cards, T) {
    var trump = v.trump, myTeam = K.team(v.seat), last = !T.later.length;
    var best = null;
    v.trick.forEach(function (t) {
      if (t.void) return;
      var p = T.pow(t.card, v.lead);
      if (!best || p > best.p) best = { seat: t.seat, card: t.card, p: p };
    });
    // My card's power; if no suit is set yet (void joker lead), a plain card sets it and a joker is nothing.
    var myPow = function (c) { return v.lead ? T.pow(c, v.lead) : (C.isJoker(c) ? -1 : T.pow(c, C.suit(c))); };
    var partnerWins = best && K.team(best.seat) === myTeam;
    if (partnerWins && (last || T.isBoss(best.card, v.lead, T.later))) return cheapest(cards, trump);
    // A partner still to play who will trump this lead: leave it to him.
    var mateRuffsLater = v.lead && T.later.some(function (s) { return !T.isOpp(s) && T.mayRuff(s, v.lead); }) &&
      !T.later.some(function (s) { return T.isOpp(s) && T.mayRuff(s, v.lead); });
    var winners = cards.filter(function (c) { return myPow(c) > (best ? best.p : -1); })
      .sort(function (a, b) { return myPow(a) - myPow(b); });
    var plainW = winners.filter(function (c) { return !C.isJoker(c); });
    if (plainW.length) {
      if (last) return plainW[0];
      var safe = plainW.filter(function (c) { return T.isBoss(c, v.lead || C.suit(c), T.later); });
      if (safe.length) return safe[0];
      if (!partnerWins && !mateRuffsLater) return plainW[0];
    } else if (winners.length && !partnerWins && !mateRuffsLater) return winners[0]; // only a joker wins: worth it here
    return cheapest(cards, trump);
  }

  // A revoke that wins the trick, when we hold at most one card of the led suit (less to be caught with).
  function cheatCard(v, rule, T, rng) {
    if (!v.trick.length || !v.lead) return null;
    var illegal = v.hand.filter(function (c) { return rule.indexOf(c) < 0; });
    var held = v.hand.filter(function (c) { return C.suit(c) === v.lead; }).length;
    if (!illegal.length || held > 1) return null;
    var best = null;
    v.trick.forEach(function (t) { if (!t.void) { var p = T.pow(t.card, v.lead); if (!best || p > best.p) best = { seat: t.seat, p: p }; } });
    if (best && K.team(best.seat) === K.team(v.seat)) return null;
    var wins = illegal.filter(function (c) { return T.pow(c, v.lead) > (best ? best.p : -1); });
    if (!wins.length || rng.next() >= DW.bot.kout.cheatRate) return null;
    return cheapest(wins, v.trump);
  }

  // Calls this seat can PROVE from public info: [{play, proof} | {play, proofCard} | {play}].
  function provable(v) {
    var out = [], P = v.plays || [];
    if (v.settled || (v.phase !== 'play' && v.phase !== 'review')) return out;
    P.forEach(function (p, i) {
      if (K.team(p.seat) === K.team(v.seat)) return;
      var revoke = p.follow && !C.isJoker(p.card) && C.suit(p.card) !== p.follow, jlead = p.follow === null && C.isJoker(p.card);
      if (!revoke && !jlead) return; // most plays: nothing to check
      var later = P.slice(i + 1).map(function (q, k) { return { q: q, j: i + 1 + k }; }).filter(function (x) { return x.q.seat === p.seat; });
      var rest = v.revealed ? v.revealed[p.seat] : [];
      if (p.follow && !C.isJoker(p.card) && C.suit(p.card) !== p.follow) { // he did not follow: did he have the suit?
        var has = function (c) { return !C.isJoker(c) && C.suit(c) === p.follow; };
        var pj = later.filter(function (x) { return has(x.q.card); })[0];
        if (pj) out.push({ play: i, proof: pj.j });
        else { var pc = rest.filter(has)[0]; if (pc) out.push({ play: i, proofCard: pc }); }
      }
      if (p.follow === null && C.isJoker(p.card)) { // a joker lead: was it allowed, and did he hold other cards?
        var before = { bidder: v.bidder, bid: v.bid, trump: v.trump, played: P.slice(0, i).map(function (q) { return q.card; }) };
        var plain = function (c) { return !C.isJoker(c); };
        if (!K.jokerLeadOk(before, p.seat, p.card) && (later.some(function (x) { return plain(x.q.card); }) || rest.some(plain)))
          out.push({ play: i });
      }
    });
    return out;
  }
  function chanceOf(v, call) { // a fixed number in [0,1) per (seat, round, play): repeated asks give the same answer
    var h = (v.seat + 1) * 374761393 + (v.round + 1) * 668265263 + (call.play + 1) * 2246822519;
    var first = v.plays && v.plays[0] ? v.plays[0].card : '';
    for (var k = 0; k < first.length; k++) h = Math.imul(h ^ first.charCodeAt(k), 3266489917);
    h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  }
  function makeAccuse(p) {
    return function (v, chance) {
      var calls = provable(v), c = chance == null ? p : chance;
      for (var k = 0; k < calls.length; k++) if (chanceOf(v, calls[k]) < c) {
        var a = { round: v.round }; for (var f in calls[k]) a[f] = calls[k][f]; // the round pins the indexes to this round
        return { accuse: a };
      }
      return null;
    };
  }

  var medium = {
    chooseMove: function (v, legal, rng) {
      if (v.phase === 'bid') return chooseBid(v, legal);
      if (v.phase === 'trump') return { trump: bestTrump(v.hand, v.players).t };
      if (v.phase === 'review') return legal[0];
      var rule = K.ruleCards(v, v.seat, v.hand), T = makeTable(v), cheat = rng && cheatCard(v, rule, T, rng);
      if (cheat) return { card: cheat };
      return { card: v.trick.length ? followCard(v, rule, T) : leadCard(v, rule, T) };
    },
    accuse: makeAccuse(0.75)
  };

  var easy = {
    chooseMove: function (v, legal, rng) {
      if (v.phase === 'bid') {
        var strong = v.hand.filter(function (c) { return C.isJoker(c) || C.rank(c) === 'A'; }).length;
        var bids = legal.filter(function (m) { return m.bid; });
        var canPass = legal.some(function (m) { return m.pass; });
        return (!canPass || (strong >= 3 && bids[0].bid === 5)) ? bids[0] : { pass: true };
      }
      if (v.phase === 'trump') {
        var len = function (s) { return v.hand.filter(function (c) { return C.suit(c) === s; }).length; };
        return { trump: C.SUITS.slice().sort(function (a, b) { return len(b) - len(a); })[0] };
      }
      if (v.phase === 'review') return legal[0];
      var rule = K.ruleCards(v, v.seat, v.hand), illegal = v.hand.filter(function (c) { return rule.indexOf(c) < 0; });
      if (illegal.length && rng.next() < 0.03) return { card: rng.pick(illegal) };
      return { card: rng.pick(rule) };
    },
    accuse: makeAccuse(0.3)
  };

  DW.bot = DW.bot || {};
  DW.bot.kout = { easy: easy, medium: medium, handValue: handValue, provable: provable,
    cheatRate: 0.12 }; // medium: share of winning-revoke chances it takes (tests/browser/play.mjs --cheat sets 1)
  if (typeof module !== 'undefined') module.exports = DW.bot.kout;
})(typeof window !== 'undefined' ? window : globalThis);
