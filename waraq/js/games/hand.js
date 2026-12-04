// «الهند» (Hand) on the engine interface. Rules: RULES-HAND.md (owner-approved 2026-11-30). No cheating: every move is checked.
// Cards: two packs + two jokers. Physical ids carry the pack: 'SA:1', 'H10:2'; jokers 'XR', 'XB'. base('SA:1') = 'SA'.
// Seats 0..n-1 in play order. Solo: one score per seat. Partners (4 players): team = seat % 2, one score per team.
// Turn: phase 'draw' -> {draw:true} | {take:{melds:[[ids]..]}} (top discard, used at once in a new meld);
//       phase 'play' -> {meld:[[ids]..]} | {layoff:{card, meld}} | {swap:{meld, cards:[ids]}} | {discard:id}.
// A meld is an array of ids; a run lists its cards low to high (a joker at index 0 of an open-ended run sits at the low end).
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, R = DW.rng;
  var HAND = 14, JOKERS = ['XR', 'XB'];

  function base(id) { return id.split(':')[0]; }
  function isJ(id) { return id === 'XR' || id === 'XB'; }
  function rnum(b, low) { var r = C.rank(b); return r === 'A' ? (low ? 1 : 14) : r === 'K' ? 13 : r === 'Q' ? 12 : r === 'J' ? 11 : +r; }
  function vnum(n) { return n === 14 ? 11 : n === 1 ? 1 : n >= 11 ? 10 : n; } // value of a run position
  function cardValue(id) { // left in hand at the end of a round
    if (isJ(id)) return 15;
    var r = C.rank(base(id)); return r === 'A' ? 11 : 'KQJ'.indexOf(r) >= 0 ? 10 : +r;
  }
  function deck() {
    var d = [];
    C.buildDeck().forEach(function (c) { d.push(c + ':1', c + ':2'); });
    return d.concat(JOKERS);
  }

  // A meld's shape, or null. Run: same suit, consecutive, ace low (A-2-3) or high (Q-K-A), no wrap, <= 13 long.
  // Set: same rank, all suits different, 3-4 cards. At most one joker, at least two natural cards.
  function analyze(cards) {
    if (!cards || cards.length < 3) return null;
    var J = cards.filter(isJ), N = cards.filter(function (c) { return !isJ(c); });
    if (J.length > 1 || new Set(cards).size !== cards.length) return null;
    var B = N.map(base), r0 = C.rank(B[0]);
    if (B.every(function (b) { return C.rank(b) === r0; })) {
      var su = B.map(C.suit);
      if (cards.length > 4 || new Set(su).size !== su.length) return null;
      return { type: 'set', rank: r0, total: vnum(rnum(B[0], false)) * cards.length, cards: cards.slice(), joker: J[0] || null };
    }
    var s = C.suit(B[0]);
    if (!B.every(function (b) { return C.suit(b) === s; })) return null;
    for (var k = 0; k < 2; k++) {
      var low = k === 1, nums = B.map(function (b) { return rnum(b, low); }).sort(function (a, b) { return a - b; });
      if (new Set(nums).size !== nums.length) continue;
      var lo = nums[0], hi = nums[nums.length - 1], gaps = hi - lo + 1 - nums.length, rep = null;
      if (gaps > J.length) continue;
      if (gaps === 1) { for (var x = lo; x <= hi; x++) if (nums.indexOf(x) < 0) rep = x; }
      else if (J.length) { // open-ended: the joker sits where it was put (index 0 = low end), else wherever it fits
        if (cards[0] === J[0] && lo > 1) rep = --lo;
        else if (hi < 14) rep = ++hi;
        else if (lo > 1) rep = --lo;
        else continue;
      }
      if (hi - lo + 1 > 13) continue;
      var total = 0, pos = {};
      for (var y = lo; y <= hi; y++) total += vnum(y);
      N.forEach(function (c) { pos[c] = rnum(base(c), low); });
      if (J.length) pos[J[0]] = rep;
      var ordered = cards.slice().sort(function (a, b) { return pos[a] - pos[b]; });
      return { type: 'run', suit: s, lo: lo, hi: hi, rep: rep, total: total, cards: ordered, joker: J[0] || null };
    }
    return null;
  }

  // Lay one card on a meld: the new meld or null. The joker never moves (a run is only extended at its ends).
  function layoff(m, card) {
    if (m.type === 'set') { var t = analyze(m.cards.concat([card])); return t && t.type === 'set' && t.rank === m.rank ? t : null; }
    var tries = [[card].concat(m.cards), m.cards.concat([card])];
    for (var i = 0; i < 2; i++) {
      var r = analyze(tries[i]);
      if (r && r.type === 'run' && r.suit === m.suit && r.cards.length === m.cards.length + 1 && (!m.joker || r.rep === m.rep) &&
        ((r.lo === m.lo - 1 && r.hi === m.hi) || (r.hi === m.hi + 1 && r.lo === m.lo))) return r;
    }
    return null;
  }
  // Take the joker off a meld by putting the natural card(s) it stands for: the new meld or null.
  // Run or a 4-card set: one card. A 3-card set (2 naturals + joker): both missing suits.
  function swap(m, nat) {
    if (!m.joker || !nat || !nat.length || nat.some(isJ) || new Set(nat).size !== nat.length) return null;
    var rest = m.cards.filter(function (c) { return c !== m.joker; });
    if (m.type === 'run') {
      if (nat.length !== 1) return null;
      var b = base(nat[0]);
      if (C.suit(b) !== m.suit || rnum(b, m.rep === 1) !== m.rep) return null;
      var r = analyze(rest.concat(nat));
      return r && r.lo === m.lo && r.hi === m.hi ? r : null;
    }
    if (nat.length !== (m.cards.length === 4 ? 1 : 2)) return null;
    var s = analyze(rest.concat(nat));
    return s && s.type === 'set' && s.cards.length === rest.length + nat.length && s.rank === m.rank ? s : null;
  }

  // ---------- move builder (UI + bots): every meld this hand can make, and the best set of melds ----------
  var POS = [null, 'A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A']; // run positions 1..14
  function findMelds(hand) { // -> arrays of BASES ('J' = a joker), runs low to high; one card per base
    var have = {}, j = hand.some(isJ), out = [];
    hand.forEach(function (c) { if (!isJ(c)) have[base(c)] = true; });
    ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'].forEach(function (r) {
      var cs = C.SUITS.filter(function (s) { return have[s + r]; }).map(function (s) { return s + r; });
      for (var mask = 1; mask < 1 << cs.length; mask++) { // every subset of the suits held
        var pick = cs.filter(function (c, i) { return mask & (1 << i); });
        if (pick.length >= 3) out.push(pick);
        if (j && pick.length >= 2 && pick.length <= 3) out.push(pick.concat(['J']));
      }
    });
    C.SUITS.forEach(function (s) {
      for (var lo = 1; lo <= 12; lo++) for (var hi = lo + 2; hi <= Math.min(14, lo + 12); hi++) {
        var miss = 0, cards = [];
        for (var p = lo; p <= hi; p++) { if (have[s + POS[p]]) cards.push(s + POS[p]); else { miss++; cards.push('J'); } }
        if (miss === 0 || (miss === 1 && j)) out.push(cards);
      }
    });
    return out;
  }
  // Disjoint melds covering the most cards (then the most points). must: a card id that has to be in the plan.
  // -> {melds:[[ids]], covered, total}
  function bestPlan(hand, must) {
    var cands = findMelds(hand), byBase = {}, jokers = hand.filter(isJ), best = { melds: [], covered: 0, total: 0, score: -1 }, nodes = 0;
    hand.forEach(function (c) { if (!isJ(c)) (byBase[base(c)] = byBase[base(c)] || []).push(c); });
    var mustBase = must ? (isJ(must) ? 'J' : base(must)) : null;
    cands = cands.map(function (c) {
      var ids = c.map(function (b) { return b === 'J' ? jokers[0] : byBase[b][0]; }), a = analyze(ids);
      return a && { bases: c, total: a.total };
    }).filter(Boolean).sort(function (a, b) { return b.bases.length - a.bases.length || b.total - a.total; });
    var used = {}, chosen = [];
    function take(b) { var k = b === 'J' ? 'J' : b; used[k] = (used[k] || 0) + 1; }
    function fits(bases) {
      var need = {};
      for (var i = 0; i < bases.length; i++) {
        var b = bases[i]; need[b] = (need[b] || 0) + 1;
        var have = b === 'J' ? jokers.length : (byBase[b] || []).length;
        if ((used[b] || 0) + need[b] > have) return false;
      }
      return true;
    }
    function dfs(i, covered, total) {
      if (++nodes > 3000) return;
      var score = covered * 12 + total;
      if (score > best.score && (!mustBase || chosen.some(function (c) { return c.bases.indexOf(mustBase) >= 0; })))
        best = { plan: chosen.slice(), covered: covered, total: total, score: score };
      for (var k = i; k < cands.length; k++) {
        var c = cands[k];
        if (!fits(c.bases)) continue;
        c.bases.forEach(take); chosen.push(c);
        dfs(k + 1, covered + c.bases.length, total + c.total);
        chosen.pop(); c.bases.forEach(function (b) { used[b]--; });
      }
    }
    dfs(0, 0, 0);
    // bases -> physical ids (the must card first, so it is the copy that gets used)
    var pool = {}, melds = [];
    hand.forEach(function (c) { var k = isJ(c) ? 'J' : base(c); (pool[k] = pool[k] || []).push(c); });
    if (must) { var k0 = isJ(must) ? 'J' : base(must); pool[k0].splice(pool[k0].indexOf(must), 1); pool[k0].unshift(must); }
    (best.plan || []).forEach(function (c) { melds.push(c.bases.map(function (b) { return pool[b].shift(); })); });
    return { melds: melds, covered: best.covered || 0, total: best.total || 0 };
  }

  // ---------- rules ----------
  function side(s, seat) { return s.partners ? seat % 2 : seat; }
  function need(s) { return s.firstDown === '51' ? 51 : Math.max(51, s.lastDown + 1); }
  function dealRound(s) {
    var r = R.make(s.rng), n = s.players, d = C.shuffle(deck(), r);
    s.rng = r.s;
    s.hands = []; for (var p = 0; p < n; p++) s.hands.push([]);
    var first = (s.dealer + 1) % n;
    for (var k = 0; k < HAND * n + 1; k++) s.hands[(first + k) % n].push(d.pop());
    s.stock = d; s.discard = []; s.melds = []; s.meldId = 0;
    s.down = s.hands.map(function () { return false; }); s.lastDown = 0; s.reshuffles = 0; s.turns = 0;
    s.turn = first; s.phase = 'play'; // the 15-card player opens by discarding
    s.turnInfo = { startDown: false, laidOff: false };
  }
  function dealEvent(s) {
    var order = [], first = (s.dealer + 1) % s.players;
    for (var k = 0; k < HAND * s.players + 1; k++) order.push((first + k) % s.players);
    return { type: 'deal', round: s.round, dealer: s.dealer, order: order, stock: s.stock.length };
  }
  function has(hand, ids) { var h = hand.slice(); return ids.every(function (c) { var i = h.indexOf(c); if (i < 0) return false; h.splice(i, 1); return true; }); }

  // Melds put down in one move: an error string or null. extra = a card that joins from outside the hand (the taken discard).
  function meldError(s, seat, melds, extra) {
    if (!Array.isArray(melds) || !melds.length) return 'no melds';
    var all = [].concat.apply([], melds), hand = s.hands[seat].concat(extra ? [extra] : []), total = 0;
    if (!has(hand, all)) return 'cards not in hand';
    for (var i = 0; i < melds.length; i++) { var a = analyze(melds[i]); if (!a) return 'not a meld'; total += a.total; }
    var left = hand.length - all.length;
    if (left < 1) return 'keep a card to discard';
    if (!s.down[seat] && total < need(s) && left !== 1) return 'first down needs ' + need(s); // a «هند» goes down whatever its total
    return null;
  }
  function check(s, seat, m) {
    if (s.over || seat !== s.turn || !m) return 'not your turn';
    var hand = s.hands[seat];
    if (s.phase === 'draw') {
      if (m.draw === true) return null;
      if (m.take) {
        var top = s.discard[s.discard.length - 1];
        if (!top) return 'no discard';
        var ms = m.take.melds, e = meldError(s, seat, ms, top);
        if (e) return e;
        var withTop = (ms || []).filter(function (x) { return x.indexOf(top) >= 0; })[0];
        return withTop ? null : 'the taken card must go into a new meld';
      }
      return 'draw first';
    }
    if (m.discard != null) return hand.indexOf(m.discard) >= 0 ? null : 'not in hand';
    if (m.meld) return meldError(s, seat, m.meld, null);
    if (m.layoff) {
      var lm = s.melds.filter(function (x) { return x.id === m.layoff.meld; })[0];
      if (!s.down[seat]) return 'go down first';
      if (!lm || hand.indexOf(m.layoff.card) < 0) return 'no such card or meld';
      if (hand.length < 2) return 'keep a card to discard';
      return layoff(lm, m.layoff.card) ? null : 'does not fit';
    }
    if (m.swap) {
      var sm = s.melds.filter(function (x) { return x.id === m.swap.meld; })[0], cs = m.swap.cards || [];
      if (!s.down[seat]) return 'go down first';
      if (!sm || !has(hand, cs)) return 'no such card or meld';
      return swap(sm, cs) ? null : 'does not free the joker';
    }
    return 'unknown move';
  }

  function putMelds(s, seat, melds, ev) {
    var wasDown = s.down[seat], total = 0;
    melds.forEach(function (ids) {
      var a = analyze(ids);
      ids.forEach(function (c) { var h = s.hands[seat], i = h.indexOf(c); if (i >= 0) h.splice(i, 1); });
      a.id = ++s.meldId; a.owner = seat; total += a.total;
      s.melds.push(a);
      ev.push({ type: 'meld', seat: seat, meld: DW.engine.clone(a) });
    });
    if (!wasDown) {
      ev.push({ type: 'down', seat: seat, total: total, need: need(s) });
      s.down[seat] = true; s.lastDown = total;
    }
  }
  function refill(s, ev) { // empty stock: shuffle the discards (all but the top) back, twice at most
    if (s.stock.length || s.reshuffles >= 2 || s.discard.length < 2) return false;
    var r = R.make(s.rng), top = s.discard.pop();
    s.stock = C.shuffle(s.discard, r); s.rng = r.s; s.discard = [top]; s.reshuffles++;
    ev.push({ type: 'reshuffle', stock: s.stock.length });
    return true;
  }
  function endRound(s, winner, isHand, ev) {
    var n = s.players, mult = isHand ? 2 : 1, pts = s.scores.map(function () { return 0; });
    pts[side(s, winner)] += -30 * mult;
    for (var q = 0; q < n; q++) {
      if (q === winner || (s.partners && side(s, q) === side(s, winner))) continue; // the partner's cards do not count
      var v = s.down[q] ? s.hands[q].reduce(function (a, c) { return a + cardValue(c); }, 0) : 100;
      pts[side(s, q)] += v * mult;
    }
    for (var i = 0; i < pts.length; i++) s.scores[i] += pts[i];
    ev.push({ type: 'round-end', round: s.round, winner: winner, hand: isHand, points: pts, scores: s.scores.slice(),
      hands: DW.engine.clone(s.hands) });
    finish(s, ev);
  }
  function finish(s, ev) {
    s.played++;
    if (s.played >= s.rounds) {
      var lo = Math.min.apply(null, s.scores), who = [];
      s.scores.forEach(function (v, i) { if (v === lo) who.push(i); });
      if (who.length === 1) {
        s.over = true; s.winner = who[0]; s.phase = 'over'; s.turn = -1;
        ev.push({ type: 'game-over', winner: who[0], scores: s.scores.slice() });
        return;
      }
    }
    s.round++; s.dealer = (s.dealer + 1) % s.players;
    dealRound(s); ev.push(dealEvent(s));
  }

  var spec = {
    id: 'hand',
    // options: { players: 2..6, partners: bool (4 players), firstDown: 'rising' | '51', rounds: 1..15 (default 5), dealer? }
    create: function (o, seed) {
      var n = o.players || 4, partners = !!o.partners, rounds = o.rounds || 5;
      if (!(n >= 2 && n <= 6)) throw new Error('hand: players must be 2..6');
      if (partners && n !== 4) throw new Error('hand: partners need 4 players');
      if (!(rounds >= 1 && rounds <= 15)) throw new Error('hand: rounds 1..15');
      var r = R.make(seed);
      var s = { players: n, partners: partners, firstDown: o.firstDown === '51' ? '51' : 'rising', rounds: rounds,
        round: 0, played: 0, over: false, winner: -1, dealer: o.dealer != null ? o.dealer % n : r.int(n) };
      s.scores = []; for (var i = 0; i < (partners ? 2 : n); i++) s.scores.push(0);
      s.rng = r.s;
      dealRound(s);
      return s;
    },
    current: function (s) { return s.over ? -1 : s.turn; },
    isOver: function (s) { return s.over; },
    isLegal: function (s, seat, m) { return !check(s, seat, m); },
    // A representative list (the full space of meld combinations is checked by isLegal, not listed).
    legalMoves: function (s, seat) {
      if (s.over || seat !== s.turn) return [];
      var hand = s.hands[seat], out = [];
      if (s.phase === 'draw') {
        out.push({ draw: true });
        var top = s.discard[s.discard.length - 1];
        if (top) {
          var p = bestPlan(hand.concat([top]), top), withTop = p.melds.filter(function (x) { return x.indexOf(top) >= 0; });
          [s.down[seat] ? withTop : p.melds].forEach(function (ms) { if (ms.length && !check(s, seat, { take: { melds: ms } })) out.push({ take: { melds: ms } }); });
        }
        return out;
      }
      if (!s.down[seat]) {
        var plan = bestPlan(hand);
        if (plan.melds.length && !check(s, seat, { meld: plan.melds })) out.push({ meld: plan.melds });
      } else {
        findMelds(hand).forEach(function (b) {
          var pool = hand.slice(), ids = b.map(function (x) { var i = pool.findIndex(function (c) { return x === 'J' ? isJ(c) : base(c) === x; }); return pool.splice(i, 1)[0]; });
          if (!check(s, seat, { meld: [ids] })) out.push({ meld: [ids] });
        });
        s.melds.forEach(function (m) {
          hand.forEach(function (c) { if (!check(s, seat, { layoff: { card: c, meld: m.id } })) out.push({ layoff: { card: c, meld: m.id } }); });
          if (m.joker) hand.forEach(function (c) { if (!check(s, seat, { swap: { meld: m.id, cards: [c] } })) out.push({ swap: { meld: m.id, cards: [c] } }); });
        });
      }
      hand.forEach(function (c) { out.push({ discard: c }); });
      return out;
    },
    step: function (s, seat, m) {
      var ev = [], hand = s.hands[seat];
      if (m.draw) {
        if (!s.stock.length && !refill(s, ev)) { // nothing left to draw: the round is void (no score)
          ev.push({ type: 'round-void', round: s.round });
          finish(s, ev); return ev;
        }
        hand.push(s.stock.pop());
        s.phase = 'play';
        ev.push({ type: 'draw', seat: seat, from: 'stock', stock: s.stock.length }); // the card stays hidden
        return ev;
      }
      if (m.take) {
        var top = s.discard.pop();
        hand.push(top);
        s.phase = 'play';
        ev.push({ type: 'draw', seat: seat, from: 'discard', card: top });
        putMelds(s, seat, m.take.melds, ev);
        return ev;
      }
      if (m.meld) { putMelds(s, seat, m.meld, ev); return ev; }
      if (m.layoff) {
        var lm = s.melds.filter(function (x) { return x.id === m.layoff.meld; })[0], nm = layoff(lm, m.layoff.card);
        hand.splice(hand.indexOf(m.layoff.card), 1);
        var at = lm.type === 'set' ? 'set' : nm.lo < lm.lo ? 'low' : 'high';
        nm.id = lm.id; nm.owner = lm.owner; s.melds[s.melds.indexOf(lm)] = nm;
        s.turnInfo.laidOff = true;
        ev.push({ type: 'layoff', seat: seat, card: m.layoff.card, meld: nm.id, at: at, cards: nm.cards.slice() });
        return ev;
      }
      if (m.swap) {
        var sm = s.melds.filter(function (x) { return x.id === m.swap.meld; })[0], ns = swap(sm, m.swap.cards);
        m.swap.cards.forEach(function (c) { hand.splice(hand.indexOf(c), 1); });
        hand.push(sm.joker);
        ns.id = sm.id; ns.owner = sm.owner; s.melds[s.melds.indexOf(sm)] = ns;
        s.turnInfo.laidOff = true; // touched another meld: no «هند» this turn
        ev.push({ type: 'joker-swap', seat: seat, meld: ns.id, cards: m.swap.cards.slice(), joker: sm.joker });
        return ev;
      }
      // discard
      hand.splice(hand.indexOf(m.discard), 1);
      s.discard.push(m.discard);
      ev.push({ type: 'discard', seat: seat, card: m.discard });
      if (!hand.length) {
        var isHand = !s.turnInfo.startDown && !s.turnInfo.laidOff; // all down at once, nothing added to others
        ev.push({ type: 'go-out', seat: seat, hand: isHand });
        endRound(s, seat, isHand, ev);
        return ev;
      }
      s.turns++;
      s.turn = (seat + 1) % s.players; s.phase = 'draw';
      s.turnInfo = { startDown: s.down[s.turn], laidOff: false };
      return ev;
    },
    view: function (s, seat) {
      var cl = DW.engine.clone;
      return { seat: seat, seq: s.seq, players: s.players, partners: s.partners, firstDown: s.firstDown, rounds: s.rounds,
        round: s.round, played: s.played, dealer: s.dealer, turn: s.turn, phase: s.phase, turns: s.turns,
        hand: s.hands[seat].slice(), counts: s.hands.map(function (h) { return h.length; }), stock: s.stock.length,
        discard: s.discard.slice(), melds: cl(s.melds), down: s.down.slice(), need: need(s), lastDown: s.lastDown,
        scores: s.scores.slice(), over: s.over, winner: s.winner, turnInfo: cl(s.turnInfo) };
    }
  };

  DW.hand = { base: base, isJoker: isJ, analyze: analyze, layoff: layoff, swap: swap, findMelds: findMelds, bestPlan: bestPlan,
    cardValue: cardValue, need: need, side: side, dealEvent: dealEvent, deck: deck, check: check };
  DW.engine.games.hand = DW.engine.define(spec);
  if (typeof module !== 'undefined') module.exports = DW.engine.games.hand;
})(typeof window !== 'undefined' ? window : globalThis);
