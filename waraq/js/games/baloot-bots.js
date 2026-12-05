// Baloot bots. They read only the seat's view (own hand + public table), never the state.
//   DW.bot.baloot.easy   - any card the rules allow, plain buying (hokm with the trump J/9, sun with two aces), never doubles,
//                          declares projects half the time; cheats now and then (3 %), calls a provable cheat 30 % of the time.
//   DW.bot.baloot.medium - default: buys by hand strength (sun with aces and tens, hokm with J / 9 / length), declares its
//                          projects, doubles only with strong hands, counts trumps and voids, pulls trumps as buyer, feeds
//                          points to a partner who holds the trick; cheats only when a revoke wins a trick it would lose and at
//                          most one card in hand could prove it (cheatRate of such chances), calls 75 %.
//   bot.accuse(view[, chance]) -> {accuse:{...}} or null: only calls that public info PROVES (never a false call); whether a bot
//   takes a given chance is a hash of the chance, so asking again never re-rolls it.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, B = DW.baloot, team = B.team;

  // ---- hand strength ----
  function sunScore(cards) {
    var sc = 0;
    C.SUITS.forEach(function (x) {
      var r = cards.filter(function (c) { return C.suit(c) === x; }).map(C.rank), n = r.length;
      var A = r.indexOf('A') >= 0, T = r.indexOf('10') >= 0, K = r.indexOf('K') >= 0;
      if (A) sc += 2;
      if (T) sc += A ? 1.5 : n >= 3 ? 0.6 : 0.1;
      if (K) sc += A && T ? 0.8 : A || T ? 0.4 : n >= 3 ? 0.2 : 0;
      if (A && n >= 4) sc += (n - 3) * 0.6;
    });
    return sc;
  }
  var TRUMP_VAL = { J: 3, '9': 2.2, A: 1.3, '10': 1, K: 0.6, Q: 0.5, '8': 0.4, '7': 0.4 };
  function hokmScore(cards, T) {
    var sc = 0, n = 0;
    cards.forEach(function (c) {
      var r = C.rank(c);
      if (C.suit(c) === T) { n++; sc += TRUMP_VAL[r]; }
      else if (r === 'A') sc += 1.1;
      else if (r === '10' && cards.indexOf(C.suit(c) + 'A') >= 0) sc += 0.6;
    });
    return sc + Math.max(0, n - 3) * 0.6;
  }
  // Thresholds from head-to-head self-play against the previous values (hokm 5.4 -> 4.8 won 53 % of 1500 matches).
  // Doubles on 5 cards (2026-12-05): hokm 6.5 -> 8 and jLen 4 -> 5 (x 5/8 in chooseDouble) brought doubled hokm back to the
  // 8-card numbers - about 1 round in 360, the buyer makes ~53 % (6.5/4 on 5 cards: 1 in 27, buyer made 65 %).
  var T = { sun: 5.2, hokm: 4.8, double: { hokm: 8, sun: 7 }, three: 9, four: 10, qahwa: 11, jLen: 5 };

  function find(legal, f) { return legal.filter(f)[0]; }
  function chooseBid(v, legal) {
    var has = function (b) { return find(legal, function (m) { return m.bid === b && !m.suit; }); };
    var h = v.hand, buy = v.buyCard, withBuy = h.concat([buy]), sun = sunScore(withBuy);
    if (v.stage === 'confirm') return sun >= T.sun + 0.5 ? has('sun') : has('hokm');
    if (v.stage === 'sun' && team(v.sunBy) === team(v.seat)) return has('pass'); // partner's sun is ours already
    if (has('sun') && sun >= T.sun) return has('sun');
    if (has('ashkal') && sunScore(h) >= T.sun - 0.3) return has('ashkal'); // strong without the buy card: partner takes it
    if (v.bidRound === 1) return has('hokm') && hokmScore(withBuy, C.suit(buy)) >= T.hokm ? has('hokm') : has('pass');
    var best = null;
    legal.forEach(function (m) { if (m.suit) { var e = hokmScore(withBuy, m.suit); if (!best || e > best.e) best = { m: m, e: e }; } });
    return best && best.e >= T.hokm ? best.m : has('pass');
  }
  // Doubles are said on the first 5 cards (6 for the buyer): the 8-card thresholds scale with the hand.
  function chooseDouble(v, legal) {
    var e = v.mode === 'hokm' ? hokmScore(v.hand, v.trump) : sunScore(v.hand), f = v.hand.length / 8;
    var need = (v.level === 1 ? T.double[v.mode] : v.level === 2 ? T.three : v.level === 3 ? T.four : T.qahwa) * f;
    // the buyer lacks the trump J and we hold length: measured 66 % buyer failure (doubling pays above ~64 %)
    var nt = v.hand.filter(function (c) { return C.suit(c) === v.trump; }).length;
    if (v.level === 1 && v.mode === 'hokm' && team(v.seat) !== team(v.buyer) && v.hand.indexOf(v.trump + 'J') >= 0 && nt >= Math.ceil(T.jLen * f)) need = 0;
    var take = legal.filter(function (m) { return m.double !== 'pass' && m.locked !== false; })[0]; // a doubler locks
    return e >= need && take ? take : legal[0];
  }

  // ---- table knowledge ----
  function makeTable(v) {
    var known = {}, me = v.seat, P = v.plays;
    P.forEach(function (p) { known[p.card] = 1; });
    v.hand.forEach(function (c) { known[c] = 1; });
    var unseen = B.DECK.filter(function (c) { return !known[c]; });
    var trumpsOut = unseen.filter(function (c) { return B.isTrump(c, v); }).length;
    var voids = [{}, {}, {}, {}];
    P.forEach(function (p, i) {
      var start = i - i % 4;
      if (i === start) return;
      var lead = C.suit(P[start].card);
      if (C.suit(p.card) === lead) return;
      voids[p.seat][lead] = 1;
      // off-suit and no trump where the rules wanted ANY trump: he has none (cheats aside). The lowest trump as the test
      // card, so a skipped under-ruff (allowed) proves nothing.
      if (v.mode === 'hokm' && !B.isTrump(p.card, v) && B.ruleCards(v, p.seat, [p.card, v.trump + '7'], i).indexOf(p.card) < 0) voids[p.seat][v.trump] = 1;
    });
    var others = [1, 2, 3].map(function (k) { return (me + k) % 4; });
    var later = others.slice(0, 3 - v.trick.length);
    function isOpp(st) { return team(st) !== team(me); }
    function mayRuff(st, suit) { return v.mode === 'hokm' && suit !== v.trump && voids[st][suit] && !voids[st][v.trump] && trumpsOut > 0; }
    // Nothing unseen beats c in a trick led with `lead`, and no opponent in `seats` can trump it.
    function isBoss(c, lead, seats) {
      var p = B.power(c, v, lead), su = C.suit(c);
      if (!B.isTrump(c, v) && seats.some(function (st) { return isOpp(st) && mayRuff(st, lead); })) return false;
      var opps = seats.filter(function (st) { return isOpp(st) && !voids[st][su]; });
      if (!opps.length) return true;
      return !unseen.some(function (u) { return C.suit(u) === su && B.power(u, v, lead) > p; });
    }
    return { unseen: unseen, trumpsOut: trumpsOut, voids: voids, others: others, later: later, isOpp: isOpp, mayRuff: mayRuff, isBoss: isBoss };
  }
  // Cheapest card to give away: low side cards first, high trumps last.
  function cost(c, v) {
    return (B.isTrump(c, v) ? 300 + B.TRUMP_ORDER.indexOf(C.rank(c)) * 10 : 0) + B.points(c, v) * 10 + B.SUN_ORDER.indexOf(C.rank(c));
  }
  function cheapest(cards, v) { return cards.slice().sort(function (a, b) { return cost(a, v) - cost(b, v); })[0]; }

  function leadCard(v, cards, Tb) {
    var hokm = v.mode === 'hokm', buyers = team(v.buyer) === team(v.seat);
    var trumps = cards.filter(function (c) { return B.isTrump(c, v); }), side = cards.filter(function (c) { return !B.isTrump(c, v); });
    var opps = Tb.others.filter(Tb.isOpp), mates = Tb.others.filter(function (s) { return !Tb.isOpp(s); });
    var oppTrumps = hokm && Tb.trumpsOut > 0 && opps.some(function (o) { return !Tb.voids[o][v.trump]; });
    var hiFirst = function (arr) { return arr.slice().sort(function (a, b) { return B.power(b, v, C.suit(b)) - B.power(a, v, C.suit(a)); }); };
    var bossT = hiFirst(trumps).filter(function (c) { return Tb.isBoss(c, v.trump, Tb.others); });
    if (buyers && oppTrumps && bossT.length) return bossT[0]; // pull their trumps
    var bossS = side.filter(function (c) { return Tb.isBoss(c, C.suit(c), Tb.others); })
      .sort(function (a, b) { return B.points(b, v) - B.points(a, v); });
    if (bossS.length) return bossS[0];
    var oppRuffs = function (x) { return opps.some(function (o) { return Tb.mayRuff(o, x); }); };
    var feed = side.filter(function (c) { return mates.some(function (o) { return Tb.mayRuff(o, C.suit(c)); }) && !oppRuffs(C.suit(c)); });
    if (feed.length) return cheapest(feed, v); // partner trumps it
    if (buyers && oppTrumps && trumps.length >= 3) return cheapest(trumps, v); // long trumps: draw theirs
    var safe = side.filter(function (c) { return !oppRuffs(C.suit(c)); });
    return cheapest(safe.length ? safe : side.length ? side : cards, v);
  }

  function followCard(v, cards, Tb) {
    var lead = C.suit(v.trick[0].card), best = v.trick[B.trickWinner(v.trick, v)], last = v.trick.length === 3;
    var pw = function (c) { return B.power(c, v, lead); }, bp = pw(best.card);
    var mateWins = team(best.seat) === team(v.seat);
    if (mateWins && (last || Tb.isBoss(best.card, lead, Tb.later))) { // partner has it: give him points, keep our winners
      var give = cards.filter(function (c) { return !B.isTrump(c, v) && !Tb.isBoss(c, C.suit(c), Tb.others); })
        .sort(function (a, b) { return B.points(b, v) - B.points(a, v); });
      return give.length ? give[0] : cheapest(cards, v);
    }
    var winners = cards.filter(function (c) { return pw(c) > bp; }).sort(function (a, b) { return pw(a) - pw(b); });
    if (winners.length) {
      if (last) return winners[0];
      var boss = winners.filter(function (c) { return Tb.isBoss(c, lead, Tb.later); });
      if (boss.length) return boss[0];
      var onTable = v.trick.reduce(function (n, t) { return n + B.points(t.card, v); }, 0);
      if (!mateWins && (onTable >= 10 || B.isTrump(winners[0], v))) return winners[0];
    }
    return cheapest(cards, v);
  }

  // A revoke that wins a trick no legal card wins, when at most one card in hand could prove it.
  function cheatCard(v, rule, rng, rate) {
    if (!v.trick.length) return null;
    var illegal = v.hand.filter(function (c) { return rule.indexOf(c) < 0; });
    if (!illegal.length) return null;
    var lead = C.suit(v.trick[0].card), best = v.trick[B.trickWinner(v.trick, v)];
    if (team(best.seat) === team(v.seat)) return null;
    var pw = function (c) { return B.power(c, v, lead); }, bp = pw(best.card);
    if (rule.some(function (c) { return pw(c) > bp; })) return null;
    var pick = illegal.filter(function (c) {
      return pw(c) > bp && v.hand.filter(function (p) { return p !== c && B.ruleCards(v, v.seat, [c, p]).indexOf(c) < 0; }).length <= 1;
    });
    if (!pick.length || rng.next() >= rate) return null;
    return cheapest(pick, v);
  }

  // Calls this seat can PROVE from public info: [{play, proof} | {play, proofCard}].
  function provable(v) {
    var out = [], P = v.plays || [], ctx = v;
    if (v.settled || (v.phase !== 'play' && v.phase !== 'review')) return out;
    P.forEach(function (p, i) {
      if (team(p.seat) === team(v.seat)) return;
      var lead = p.follow;
      // following a side suit is always legal, and so is a lead unless trumps are locked
      if (lead === null ? !(v.mode === 'hokm' && v.locked && B.isTrump(p.card, v)) : C.suit(p.card) === lead && !B.isTrump(p.card, ctx)) return;
      var cands = [];
      for (var j = i + 1; j < P.length; j++) if (P[j].seat === p.seat) cands.push({ play: i, proof: j, c: P[j].card });
      (v.revealed ? v.revealed[p.seat] : []).forEach(function (c) { cands.push({ play: i, proofCard: c, c: c }); });
      for (var k = 0; k < cands.length; k++) {
        if (B.ruleCards(ctx, p.seat, [p.card, cands[k].c], i).indexOf(p.card) >= 0) continue;
        var call = cands[k].proof != null ? { play: i, proof: cands[k].proof } : { play: i, proofCard: cands[k].c };
        out.push(call); break;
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
  function withDeclare(legal, card, declare) {
    return find(legal, function (m) { return m.card === card && !!m.declare === declare; }) || find(legal, function (m) { return m.card === card; });
  }

  var medium = {
    chooseMove: function (v, legal, rng) {
      if (v.phase === 'bid') return chooseBid(v, legal);
      if (v.phase === 'double') return chooseDouble(v, legal);
      if (v.phase === 'review') return legal[0];
      var rule = B.ruleCards(v, v.seat, v.hand), Tb = makeTable(v);
      var card = (rng && cheatCard(v, rule, rng, DW.bot.baloot.cheatRate)) ||
        (v.trick.length ? followCard(v, rule, Tb) : leadCard(v, rule, Tb));
      return find(legal, function (m) { return m.card === card && m.eka; }) || withDeclare(legal, card, true); // a true «إكّة» frees the partner: always say it
    },
    accuse: makeAccuse(0.75)
  };

  var easy = {
    chooseMove: function (v, legal, rng) {
      if (v.phase === 'bid') {
        var has = function (b) { return find(legal, function (m) { return m.bid === b && !m.suit; }); };
        var withBuy = v.hand.concat([v.buyCard]), aces = withBuy.filter(function (c) { return C.rank(c) === 'A'; }).length;
        if (v.stage === 'confirm') return has('hokm');
        if (has('sun') && aces >= 3) return has('sun');
        var bs = C.suit(v.buyCard), tr = withBuy.filter(function (c) { return C.suit(c) === bs; });
        if (has('hokm') && tr.length >= 3 && (tr.indexOf(bs + 'J') >= 0 || tr.indexOf(bs + '9') >= 0)) return has('hokm');
        return has('pass');
      }
      if (v.phase === 'double') return legal[0];
      if (v.phase === 'review') return legal[0];
      var rule = B.ruleCards(v, v.seat, v.hand), illegal = v.hand.filter(function (c) { return rule.indexOf(c) < 0; });
      var card = illegal.length && rng.next() < 0.03 ? rng.pick(illegal) : rng.pick(rule);
      return (rng.next() < 0.5 && find(legal, function (m) { return m.card === card && m.eka; })) || withDeclare(legal, card, rng.next() < 0.5);
    },
    accuse: makeAccuse(0.3)
  };

  DW.bot = DW.bot || {};
  DW.bot.baloot = { easy: easy, medium: medium, sunScore: sunScore, hokmScore: hokmScore, provable: provable, thresholds: T,
    cheatRate: 0.12 }; // medium: share of winning-revoke chances it takes
  if (typeof module !== 'undefined') module.exports = DW.bot.baloot;
})(typeof window !== 'undefined' ? window : globalThis);
