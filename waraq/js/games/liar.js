// «الكذّاب» on the engine interface. Rules: RULES-LIAR.md (owner-approved 2026-12-05).
// Deck: A K Q J from two packs (ids 'SA:1', 'SA:2' ...) + jokers 'XR', 'XB' = 34. Jokers count as the table card.
// Each round: 5 cards to every living seat, a random table rank (A/K/Q/J). Moves: {play:[1..3 ids]} (face down, claimed
// to be the table rank) | {call:true} (on the top play only). A seat with no cards is skipped; when nobody but the top
// player holds cards, the next living seat must call (its only legal move).
// Revolver: one per seat, 6 chambers, the bullet chamber set at create (seeded) and never re-spun. The bullet lives only
// in the state: view and events never carry it; a 'trigger' event says bang:true only on the shot itself.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, R = DW.rng;
  var HAND = 5, CHAMBERS = 6, RANKS = ['A', 'K', 'Q', 'J'], JOKERS = ['XR', 'XB'];
  var DECK = [];
  C.SUITS.forEach(function (s) { RANKS.forEach(function (r) { DECK.push(s + r + ':1', s + r + ':2'); }); });
  DECK = DECK.concat(JOKERS); // shared: never mutate (shuffle copies)

  function base(id) { return id.split(':')[0]; }
  function isTrue(id, rank) { return C.isJoker(id) || C.rank(base(id)) === rank; }
  function living(s) { return s.alive.filter(Boolean).length; }
  // Next living seat after `from` (not `from` itself); withCards: only seats that still hold cards. -1 if none.
  function nextSeat(s, from, withCards) {
    for (var k = 1; k < s.players; k++) {
      var q = (from + k) % s.players;
      if (s.alive[q] && (!withCards || s.hands[q].length)) return q;
    }
    return -1;
  }
  // The round's opening events, rebuilt from the state (tables use this for the first deal after create).
  function dealEvents(s) {
    var order = [];
    for (var k = 0; k < HAND; k++) for (var i = 0; i < s.players; i++) { var q = (s.starter + i) % s.players; if (s.alive[q]) order.push(q); }
    return [{ type: 'deal', round: s.round, starter: s.starter, order: order },
      { type: 'table-card', round: s.round, rank: s.tableRank }];
  }
  function dealRound(s, starter, ev) {
    var r = R.make(s.rng), d = C.shuffle(DECK, r);
    s.tableRank = RANKS[r.int(RANKS.length)]; s.rng = r.s;
    s.hands = s.alive.map(function () { return []; });
    s.round++; s.starter = starter; s.turn = starter; s.pile = [];
    var e = dealEvents(s);
    e[0].order.forEach(function (q) { s.hands[q].push(d.pop()); });
    ev.push.apply(ev, e);
  }
  function check(s, seat, m) {
    if (s.over || seat !== s.turn || !m) return 'not your turn';
    if (m.call === true) return s.pile.length ? null : 'nothing to call';
    var p = m.play;
    if (!Array.isArray(p) || p.length < 1 || p.length > 3) return 'play 1 to 3 cards';
    if (new Set(p).size !== p.length) return 'a card twice';
    return p.every(function (c) { return s.hands[seat].indexOf(c) >= 0; }) ? null : 'not in hand';
  }
  // A pull of `seat`'s trigger: the next chamber; the bullet only fires in its own chamber.
  function pull(s, seat, ev) {
    var chamber = s.pulls[seat]++, bang = chamber === s.bullet[seat];
    ev.push({ type: 'trigger', seat: seat, chamber: chamber, pulls: s.pulls[seat], bang: bang });
    if (bang) { s.alive[seat] = false; s.hands[seat] = []; ev.push({ type: 'eliminated', seat: seat }); }
    return bang;
  }

  var spec = {
    id: 'liar',
    // options: { players: 2..6, starter?: seat of the first round (default: random) }
    create: function (o, seed) {
      var n = o.players || 4;
      if (!(n >= 2 && n <= 6)) throw new Error('liar: players must be 2..6');
      var r = R.make(seed), s = { players: n, round: 0, over: false, winner: -1, loser: -1 };
      s.alive = []; s.pulls = []; s.bullet = [];
      for (var i = 0; i < n; i++) { s.alive.push(true); s.pulls.push(0); s.bullet.push(r.int(CHAMBERS)); }
      var starter = o.starter != null ? o.starter % n : r.int(n);
      s.rng = r.s;
      dealRound(s, starter, []);
      return s;
    },
    current: function (s) { return s.over ? -1 : s.turn; },
    isOver: function (s) { return s.over; },
    isLegal: function (s, seat, m) { return !check(s, seat, m); },
    legalMoves: function (s, seat) {
      if (s.over || seat !== s.turn) return [];
      var h = s.hands[seat], out = [];
      for (var a = 0; a < h.length; a++) {
        out.push({ play: [h[a]] });
        for (var b = a + 1; b < h.length; b++) {
          out.push({ play: [h[a], h[b]] });
          for (var c = b + 1; c < h.length; c++) out.push({ play: [h[a], h[b], h[c]] });
        }
      }
      if (s.pile.length) out.push({ call: true });
      return out;
    },
    step: function (s, seat, m) {
      var ev = [];
      if (m.play) {
        var h = s.hands[seat];
        m.play.forEach(function (c) { h.splice(h.indexOf(c), 1); });
        s.pile.push({ seat: seat, cards: m.play.slice() });
        ev.push({ type: 'play', seat: seat, count: m.play.length, rank: s.tableRank, left: h.length });
        var q = nextSeat(s, seat, true);
        s.turn = q >= 0 ? q : nextSeat(s, seat, false); // nobody else holds cards: the next living seat must call
        return ev;
      }
      var top = s.pile[s.pile.length - 1], truthful = top.cards.every(function (c) { return isTrue(c, s.tableRank); });
      var loser = truthful ? seat : top.seat;
      ev.push({ type: 'call', by: seat, against: top.seat, forced: !s.hands[seat].length });
      ev.push({ type: 'reveal', seat: top.seat, cards: top.cards.slice(), rank: s.tableRank, truthful: truthful });
      var out = pull(s, loser, ev);
      s.loser = loser;
      ev.push({ type: 'round-end', round: s.round, loser: loser, out: out });
      if (living(s) === 1) {
        s.over = true; s.winner = s.alive.indexOf(true); s.turn = -1; s.pile = [];
        ev.push({ type: 'game-over', winner: s.winner });
        return ev;
      }
      dealRound(s, s.alive[loser] ? loser : nextSeat(s, loser, false), ev);
      return ev;
    },
    view: function (s, seat) {
      return { seat: seat, seq: s.seq, players: s.players, round: s.round, tableRank: s.tableRank, starter: s.starter,
        turn: s.over ? -1 : s.turn, alive: s.alive.slice(), pulls: s.pulls.slice(), chambers: CHAMBERS,
        counts: s.hands.map(function (h) { return h.length; }), hand: (s.hands[seat] || []).slice(),
        pile: s.pile.map(function (p) { return { seat: p.seat, count: p.cards.length }; }),
        mustCall: !s.over && s.turn === seat && !s.hands[seat].length,
        over: s.over, winner: s.winner, loser: s.loser };
    }
  };

  DW.liarRules = { RANKS: RANKS, HAND: HAND, CHAMBERS: CHAMBERS, DECK: DECK, TRUE_CARDS: 10, base: base, isTrue: isTrue,
    check: check, dealEvents: dealEvents };
  DW.engine.games.liar = DW.engine.define(spec);
  if (typeof module !== 'undefined') module.exports = DW.engine.games.liar;
})(typeof window !== 'undefined' ? window : globalThis);
