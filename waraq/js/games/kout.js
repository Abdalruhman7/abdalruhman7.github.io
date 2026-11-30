// Kuwaiti Kout (بو أربعة / بو ستة) on the engine interface. Rules: RULES-KOUT.md (owner-approved 2026-11-30).
// Seats 0..n-1 in play order (counter-clockwise); team = seat % 2, so every player sits between two opponents.
// Moves: {pass:true} | {bid:5..9} | {trump:'S'|'H'|'D'|'C'} | {card:id} | {accuse:{play, proof|proofCard}} | {next:true}.
// Cheating is allowed (owner's rule, RULES-KOUT.md «القيد / الكشف»): in play any card of your hand goes; a rule break is
// recorded in the hidden s.cheats and only an opponent's accusation can punish it. After a round: phase 'review' (hands
// public, calls still open) until {next:true}.
// Events never carry a card that is still in someone's hand, so they are safe to send to every seat.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, R = DW.rng;
  var TRICKS = 9, TARGETS = [51, 71, 101], FACES = ['A', 'K', 'Q', 'J'];

  function team(seat) { return seat % 2; }
  var DECKS = { 6: C.buildDeck({ jokers: ['XR', 'XB'] }),
    4: C.buildDeck({ minRank: 6, remove: ['H6', 'D6'], jokers: ['XR', 'XB'] }) };
  function deckFor(n) { return DECKS[n]; } // shared array: never mutate (shuffle copies)
  // Higher wins the trick. Red joker > trump ace > black joker > other trumps > led suit > the rest (0).
  function power(card, trump, lead) {
    if (card === 'XR') return 100;
    if (card === 'XB') return 98;
    var s = C.suit(card), v = C.rankValue(card);
    if (s === trump) return v === 14 ? 99 : 50 + v;
    return s === lead ? 20 + v : 0;
  }
  // Works on the state and on a seat's view (same field names): bidder, bid, trump, played.
  function jokerLeadOk(s, seat, card) {
    if (team(seat) === team(s.bidder) && (s.bid === 9 || (s.bid === 8 && card === 'XR'))) return true;
    return FACES.every(function (f) { return s.played.indexOf(s.trump + f) >= 0; });
  }
  // The cards the rules allow (cheating aside). s = state or view (trick, lead + the jokerLeadOk fields).
  function ruleCards(s, seat, hand) {
    if (!s.trick.length) {
      var c = hand.filter(function (x) { return !C.isJoker(x) || jokerLeadOk(s, seat, x); });
      return c.length ? c : hand.slice(); // only jokers left: may lead one, it counts as nothing
    }
    if (s.lead) {
      var f = hand.filter(function (x) { return C.suit(x) === s.lead; });
      return f.length ? f.concat(hand.filter(C.isJoker)) : hand.slice(); // jokers go any time
    }
    return hand.slice();
  }
  // Points when `loser` team loses the round (by tricks or by a «كشف» call).
  function roundPoints(s, loser) {
    var bt = team(s.bidder), pts = [0, 0];
    if (loser !== bt) pts[bt] = s.bid === 9 ? 36 : s.bid;
    else pts[1 - bt] = s.malzoom ? 5 : 2 * s.bid;
    return pts;
  }
  function accuseOk(s, seat, a) {
    if ((s.phase !== 'play' && s.phase !== 'review') || s.settled || !a || typeof a.play !== 'number') return false;
    if (a.round != null && a.round !== s.round) return false; // a call made for another round: its indexes mean other plays here
    var p = s.plays[a.play];
    if (!p || team(p.seat) === team(seat)) return false;
    if (a.proof != null) { var q = s.plays[a.proof]; return typeof a.proof === 'number' && a.proof > a.play && !!q && q.seat === p.seat; }
    if (a.proofCard != null) return s.phase === 'review' && s.revealed[p.seat].indexOf(a.proofCard) >= 0;
    return p.follow === null && C.isJoker(p.card); // a joker lead needs no proof
  }
  function dealEvent(s) {
    var order = [];
    for (var k = 0; k < s.players * TRICKS; k++) order.push((s.dealer + 1 + k) % s.players);
    return { type: 'deal', round: s.round, dealer: s.dealer, order: order }; // order[k] = seat getting card k
  }
  function dealRound(s) {
    var r = R.make(s.rng), n = s.players;
    var dealt = C.deal(C.shuffle(deckFor(n), r), n, TRICKS);
    s.rng = r.s;
    s.hands = [];
    for (var p = 0; p < n; p++) s.hands[(s.dealer + 1 + p) % n] = dealt[p];
    s.phase = 'bid'; s.bids = []; s.high = 0; s.bidder = -1; s.bid = 0; s.malzoom = false; s.trump = null;
    s.trick = []; s.lead = null; s.tricks = [0, 0]; s.played = [];
    s.plays = []; // public log of the round: {seat, card, follow: suit he had to follow or null}
    s.cheats = {}; // HIDDEN: play index -> 'revoke' | 'joker'. Never in a view or an event before a call.
    s.settled = false; s.revealed = null; s.result = null;
    s.turn = (s.dealer + 1) % n;
  }

  // The round is decided (by tricks or by a call during play): score it, reveal the hands, open the review window.
  function endRound(s, loser, ev, byCall) {
    var bt = team(s.bidder), pts = roundPoints(s, loser), made = loser !== bt;
    ev.push({ type: 'bid-decided', team: bt, bid: s.bid, made: made, tricks: s.tricks.slice(), by: byCall ? 'accuse' : 'tricks' });
    if (made && s.bid === 9 && !byCall) ev.push({ type: 'kout', team: bt }); // «كوّت!»
    s.scores[0] += pts[0]; s.scores[1] += pts[1];
    s.result = { pts: pts, made: made };
    s.revealed = s.hands.map(function (h) { return h.slice(); });
    s.phase = 'review'; s.turn = s.dealer; s.trick = []; s.lead = null;
    ev.push(roundEndEvent(s));
  }
  function roundEndEvent(s) {
    return { type: 'round-end', round: s.round, bidder: s.bidder, bid: s.bid, malzoom: s.malzoom, made: s.result.made,
      points: s.result.pts.slice(), scores: s.scores.slice(), tricks: s.tricks.slice(), hands: DW.engine.clone(s.revealed) };
  }
  function nextRound(s, ev) {
    var win = -1, reason = '', bt = team(s.bidder);
    if (s.result.made && s.bid === 9 && s.round === 0) { win = bt; reason = 'first-round-bawan'; }
    for (var t = 0; t < 2 && win < 0; t++) {
      if (s.scores[t] >= s.target) { win = t; reason = 'target'; }
      else if (s.scores[t] >= 51 && s.scores[1 - t] === 0) { win = t; reason = '51-zero'; }
    }
    if (win >= 0) {
      s.over = true; s.winner = win; s.phase = 'over'; s.turn = -1;
      ev.push({ type: 'game-over', winner: win, reason: reason, scores: s.scores.slice() });
      return;
    }
    s.round++;
    s.dealer = (s.dealer + 1) % s.players;
    dealRound(s);
    ev.push(dealEvent(s));
  }
  function accuse(s, seat, a, ev) {
    var p = s.plays[a.play], proof = a.proof != null ? s.plays[a.proof].card : a.proofCard, kind = s.cheats[a.play];
    var correct = proof != null ? kind === 'revoke' && !C.isJoker(proof) && C.suit(proof) === p.follow : kind === 'joker';
    var loser = correct ? team(p.seat) : team(seat), pts = roundPoints(s, loser);
    s.settled = true;
    ev.push({ type: 'accuse', by: seat, against: p.seat, play: a.play, card: p.card, follow: p.follow,
      proof: a.proof != null ? a.proof : null, proofCard: proof || null, correct: correct, loser: loser, points: pts });
    if (s.phase === 'play') { endRound(s, loser, ev, true); return; }
    s.scores[0] += pts[0] - s.result.pts[0]; s.scores[1] += pts[1] - s.result.pts[1]; // review: the call replaces the result
    s.result = { pts: pts, made: loser !== team(s.bidder) };
    ev.push(roundEndEvent(s));
  }

  var spec = {
    id: 'kout',
    // options: { players: 4 | 6, target: 51 | 71 | 101, dealer?: seat }
    create: function (o, seed) {
      var n = o.players || 4, target = o.target || 101;
      if (n !== 4 && n !== 6) throw new Error('kout: players must be 4 or 6');
      if (TARGETS.indexOf(target) < 0) throw new Error('kout: target must be 51, 71 or 101');
      var r = R.make(seed);
      var s = { players: n, target: target, round: 0, scores: [0, 0], over: false, winner: -1,
        dealer: o.dealer != null ? o.dealer % n : r.int(n) };
      s.rng = r.s;
      dealRound(s);
      return s;
    },
    current: function (s) { return s.over ? -1 : s.turn; },
    isLegal: function (s, seat, m) {
      if (m && m.accuse) return accuseOk(s, seat, m.accuse);
      return spec.legalMoves(s, seat).some(function (x) { return DW.engine.same(x, m); });
    },
    isOver: function (s) { return s.over; },
    legalMoves: function (s, seat) {
      if (s.over || seat !== s.turn) return [];
      if (s.phase === 'bid') {
        var m = [];
        if (!(seat === s.dealer && s.high === 0)) m.push({ pass: true }); // dealer is ملزوم when all passed
        for (var b = Math.max(5, s.high + 1); b <= 9; b++) m.push({ bid: b });
        return m;
      }
      if (s.phase === 'trump') return C.SUITS.map(function (x) { return { trump: x }; });
      if (s.phase === 'review') return [{ next: true }];
      return s.hands[seat].map(function (c) { return { card: c }; }); // any card: cheating is allowed, calls punish it
    },
    step: function (s, seat, m) {
      var n = s.players, ev = [];
      if (s.phase === 'bid') {
        var forcedCall = seat === s.dealer && s.high === 0;
        ev.push({ type: 'bid', seat: seat, bid: m.pass ? 0 : m.bid, pass: !!m.pass, malzoom: forcedCall });
        s.bids.push({ seat: seat, bid: m.pass ? 0 : m.bid });
        if (!m.pass) { s.high = m.bid; s.bidder = seat; }
        if (seat !== s.dealer && s.high < 9) { s.turn = (seat + 1) % n; return ev; } // one pass round
        s.bid = s.high; s.malzoom = forcedCall && s.bid === 5;
        s.phase = 'trump'; s.turn = s.bidder;
        ev.push({ type: 'contract', seat: s.bidder, team: team(s.bidder), bid: s.bid, malzoom: s.malzoom });
        return ev;
      }
      if (s.phase === 'trump') {
        s.trump = m.trump; s.phase = 'play'; s.turn = s.bidder;
        ev.push({ type: 'trump', seat: seat, suit: m.trump });
        return ev;
      }
      if (m.accuse) { accuse(s, seat, m.accuse, ev); return ev; }
      if (m.next) { nextRound(s, ev); return ev; }
      var hand = s.hands[seat], leading = !s.trick.length;
      var cheat = ruleCards(s, seat, hand).indexOf(m.card) < 0;
      hand.splice(hand.indexOf(m.card), 1);
      var entry = { seat: seat, card: m.card };
      if (cheat) s.cheats[s.plays.length] = leading && C.isJoker(m.card) ? 'joker' : 'revoke';
      s.plays.push({ seat: seat, card: m.card, follow: leading ? null : s.lead });
      if (C.isJoker(m.card)) {
        if (leading && (cheat || jokerLeadOk(s, seat, m.card))) s.lead = s.trump; // a joker lead (even a cheated one) = trump led
        else if (!s.lead) entry.void = true; // forced joker lead, or a joker before the suit is set
      } else if (!s.lead) s.lead = C.suit(m.card);
      s.trick.push(entry); s.played.push(m.card);
      ev.push({ type: 'play', seat: seat, card: m.card, void: !!entry.void, lead: s.lead });
      if (s.trick.length < n) { s.turn = (seat + 1) % n; return ev; }

      var best = null;
      s.trick.forEach(function (t) {
        if (t.void) return;
        var p = power(t.card, s.trump, s.lead);
        if (!best || p > best.p) best = { seat: t.seat, p: p };
      });
      var w = best.seat;
      s.tricks[team(w)]++;
      ev.push({ type: 'trick-won', seat: w, team: team(w), cards: DW.engine.clone(s.trick), tricks: s.tricks.slice() });
      s.trick = []; s.lead = null; s.turn = w;
      var bt = team(s.bidder);
      var made = s.tricks[bt] >= s.bid, failed = s.tricks[1 - bt] > TRICKS - s.bid;
      if (made || failed) endRound(s, made ? 1 - bt : bt, ev, false); // loser team
      return ev;
    },
    view: function (s, seat) {
      var cl = DW.engine.clone;
      return { seat: seat, seq: s.seq, players: s.players, target: s.target, round: s.round, dealer: s.dealer,
        phase: s.phase, turn: s.turn, bids: cl(s.bids), high: s.high, bidder: s.bidder, bid: s.bid,
        malzoom: s.malzoom, trump: s.trump, trick: cl(s.trick), lead: s.lead, tricks: s.tricks.slice(),
        played: s.played.slice(), plays: cl(s.plays), scores: s.scores.slice(), over: s.over, winner: s.winner,
        settled: s.settled, revealed: s.phase === 'review' ? cl(s.revealed) : null, // never s.cheats
        hand: s.hands[seat].slice(), counts: s.hands.map(function (h) { return h.length; }) };
    }
  };

  DW.kout = { TRICKS: TRICKS, TARGETS: TARGETS, team: team, deckFor: deckFor, power: power, dealEvent: dealEvent,
    ruleCards: ruleCards, jokerLeadOk: jokerLeadOk, roundPoints: roundPoints };
  DW.engine.games.kout = DW.engine.define(spec);
  if (typeof module !== 'undefined') module.exports = DW.engine.games.kout;
})(typeof window !== 'undefined' ? window : globalThis);
