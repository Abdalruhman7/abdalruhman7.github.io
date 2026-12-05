// «مداقش» on the engine interface. Rules: RULES-LIAR.md, section «مداقش» (owner's rules 2026-12-05). No revolver.
// Chips: everyone starts with 100,000; amounts move in steps of 1,000. Deck: 4 suits of the top ranks, one rank per
// living player (2-4: A K Q J, 5: +10, 6: +9); 4 hidden cards each. Hand ladder: CATS (1 = strongest).
// Phases of a round:
//   'loan'  a broke living seat (balance 0) {ask:true, amount?} | {quit:true} (amount: what he hopes for, shown to lenders); then each other seat with money in turn
//           {lend:amount} | {pass:true}. Nobody lends -> that seat is out.
//   'enter' from the dealer's right, each living seat {enter:amount} (1,000..balance) | {skip:true}.
//           Any lender, in or out of turn: {demand:seat} (takes min(debt, balance)) | {forgive:seat}.
//   'neg'   the boss (highest entry, tie -> earlier) {offer:{to, amount}} | {showdown:true}; the seat offered
//           {accept:true} | {refuse:true} | {counter:amount}; the boss answers a counter {accept} | {refuse} |
//           {offer:{to: same seat, amount}} | {showdown}. At most 3 offers per seat; after the 3rd: accept or refuse.
// Then the showdown (boss + refusers): best hand takes the pot, exact ties split (remainder to the earlier seat).
// «الديوانية تضاعف الربح»: a showdown winner also gets a house bonus equal to his net win (share - own entry, if
// positive); s.house sums them, so sum(balance) + pot = start total + s.house. Debts are records only. A seat that
// is out loses its debts both ways. The match target counts the balance only (debts ignored).
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, R = DW.rng;
  var START = 100000, STEP = 1000, HAND = 4, HAGGLES = 3, TARGETS = [1000000, 2000000, 3000000, 4000000, 5000000];
  var CATS = [null, 'أربع إكك', 'أربع متشابهة', 'سلسلة من نفس الشكل', 'أربع من نفس الشكل', 'ثلاث متشابهة', 'زوجين',
    'سلسلة', 'زوج', 'أعلى ورقة']; // owner's order 2026-12-05 (flush above trips); flush and high card cannot occur at 2-4 players

  function ranksFor(n) { return ['A', 'K', 'Q', 'J', '10', '9'].slice(0, Math.max(4, n)); }
  function deckFor(n) { var d = []; C.SUITS.forEach(function (s) { ranksFor(n).forEach(function (r) { d.push(s + r); }); }); return d; }

  // ---------- hand evaluator: {cat: 1..9 (1 strongest), key: rank values high to low, groups first} ----------
  function evaluate(cards) {
    var vals = cards.map(C.rankValue), cnt = {}, suits = new Set(cards.map(C.suit));
    vals.forEach(function (v) { cnt[v] = (cnt[v] || 0) + 1; });
    var groups = Object.keys(cnt).map(Number).sort(function (a, b) { return cnt[b] - cnt[a] || b - a; });
    var key = []; groups.forEach(function (v) { for (var i = 0; i < cnt[v]; i++) key.push(v); });
    var shape = groups.map(function (v) { return cnt[v]; }).join('');
    var flush = suits.size === 1, straight = shape === '1111' && groups[0] - groups[3] === 3; // A high only, no wrap
    var cat = shape === '4' ? (groups[0] === 14 ? 1 : 2) : flush && straight ? 3 : flush ? 4 : shape === '31' ? 5 :
      shape === '22' ? 6 : straight ? 7 : shape === '211' ? 8 : 9;
    return { cat: cat, key: key };
  }
  // > 0: a is stronger; 0: exact tie (suits never break it).
  function compare(a, b) {
    if (a.cat !== b.cat) return b.cat - a.cat;
    for (var i = 0; i < a.key.length; i++) if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
    return 0;
  }

  // ---------- helpers ----------
  function order(s, from) { // living seats starting at `from`
    var out = [];
    for (var k = 0; k < s.players; k++) { var q = (from + k) % s.players; if (s.alive[q]) out.push(q); }
    return out;
  }
  function nextAlive(s, from) { return order(s, from + 1).filter(function (q) { return q !== from; })[0]; }
  function living(s) { return s.alive.filter(Boolean).length; }
  function amountOk(a, max) { return typeof a === 'number' && a % STEP === 0 && a >= STEP && a <= max; }
  function eliminate(s, seat, ev) {
    s.alive[seat] = false;
    for (var q = 0; q < s.players; q++) { s.debts[seat][q] = 0; s.debts[q][seat] = 0; }
    ev.push({ type: 'eliminated', seat: seat });
  }
  function gameOver(s, winner, ev) {
    s.over = true; s.winner = winner; s.phase = 'over'; s.turn = -1;
    ev.push({ type: 'game-over', winner: winner, balances: s.balance.slice() });
  }

  // ---------- round flow ----------
  function startRound(s, ev) {
    s.round++;
    s.broke = order(s, s.dealer + 1).filter(function (q) { return s.balance[q] === 0; });
    nextLoan(s, ev);
  }
  function nextLoan(s, ev) {
    while (s.broke.length) {
      var b = s.broke[0], lenders = order(s, b + 1).filter(function (q) { return q !== b && s.balance[q] > 0; });
      if (lenders.length) { s.phase = 'loan'; s.loan = { seat: b, asked: false, lenders: lenders }; s.turn = b; return; }
      s.broke.shift(); eliminate(s, b, ev);
    }
    s.loan = null;
    if (living(s) <= 1) { gameOver(s, s.alive.indexOf(true), ev); return; }
    deal(s, ev);
  }
  function deal(s, ev) {
    var r = R.make(s.rng), d = C.shuffle(deckFor(living(s)), r), seats = order(s, s.dealer + 1), e = dealEvent(s);
    s.rng = r.s;
    s.ranks = e.ranks;
    s.hands = s.alive.map(function () { return []; });
    e.order.forEach(function (q) { s.hands[q].push(d.pop()); });
    s.entries = s.alive.map(function () { return 0; });
    s.status = s.alive.map(function (a) { return a ? '' : null; }); // '' to act, skip, in, accepted, refused
    s.pot = 0; s.boss = -1; s.neg = null; s.phase = 'enter'; s.turn = seats[0];
    ev.push(e);
  }
  // The deal event, rebuilt from the state (tables use it for the first deal after create).
  function dealEvent(s) {
    var seats = order(s, s.dealer + 1), o = [];
    for (var k = 0; k < HAND; k++) o.push.apply(o, seats);
    return { type: 'deal', round: s.round, dealer: s.dealer, order: o, ranks: ranksFor(seats.length) };
  }
  function afterEntry(s, seat, ev) {
    var next = order(s, seat + 1).filter(function (q) { return s.status[q] === ''; })[0];
    if (next != null) { s.turn = next; return; }
    var ins = order(s, s.dealer + 1).filter(function (q) { return s.status[q] === 'in'; });
    if (ins.length === 0) { finishRound(s, ev); return; }
    if (ins.length === 1) { pay(s, ins[0], s.pot, ev, true); finishRound(s, ev); return; }
    var boss = ins[0];
    ins.forEach(function (q) { if (s.entries[q] > s.entries[boss]) boss = q; });
    s.boss = boss; s.phase = 'neg'; s.turn = boss;
    s.neg = { to: -1, offer: 0, counter: 0, haggles: s.alive.map(function () { return 0; }) };
    ev.push({ type: 'boss', seat: boss, amount: s.entries[boss] });
  }
  function pay(s, seat, amount, ev, refund) {
    s.balance[seat] += amount; s.pot -= amount;
    ev.push({ type: 'payout', seat: seat, amount: amount, refund: !!refund });
  }
  function open(s) { return order(s, s.boss + 1).filter(function (q) { return q !== s.boss && s.status[q] === 'in'; }); }
  function afterResolve(s, ev) {
    s.neg.to = -1; s.neg.offer = 0; s.neg.counter = 0;
    if (open(s).length) s.turn = s.boss; else showdown(s, ev);
  }
  function showdown(s, ev) {
    var who = [s.boss].concat(order(s, s.boss + 1).filter(function (q) { return s.status[q] === 'refused' || s.status[q] === 'in'; }));
    who.forEach(function (q) { if (s.status[q] === 'in' && q !== s.boss) s.status[q] = 'refused'; });
    if (who.length === 1) { pay(s, s.boss, s.pot, ev, true); finishRound(s, ev); return; }
    var hands = s.alive.map(function () { return null; }), cats = hands.slice(), ev2 = {}, best = null, winners = [];
    who.forEach(function (q) {
      var e = evaluate(s.hands[q]); hands[q] = s.hands[q].slice(); cats[q] = e.cat; ev2[q] = e;
      var c = best ? compare(e, best) : 1;
      if (c > 0) { best = e; winners = [q]; } else if (c === 0) winners.push(q);
    });
    winners = order(s, s.dealer + 1).filter(function (q) { return winners.indexOf(q) >= 0; }); // earlier seat first
    ev.push({ type: 'showdown-reveal', hands: hands, categories: cats, winners: winners.slice(), pot: s.pot });
    var share = Math.floor(s.pot / STEP / winners.length) * STEP, rest = s.pot - share * winners.length;
    winners.forEach(function (q, i) {
      var got = share + (i === 0 ? rest : 0), net = got - s.entries[q];
      pay(s, q, got, ev);
      if (net > 0) { s.balance[q] += net; s.house += net; ev.push({ type: 'bonus', seat: q, amount: net }); }
    });
    finishRound(s, ev);
  }
  function finishRound(s, ev) {
    s.phase = 'end';
    ev.push({ type: 'round-end', round: s.round, balances: s.balance.slice() });
    var top = -1;
    order(s, s.dealer + 1).forEach(function (q) { if (s.balance[q] >= s.target && (top < 0 || s.balance[q] > s.balance[top])) top = q; });
    if (top >= 0) { gameOver(s, top, ev); return; }
    s.dealer = nextAlive(s, s.dealer);
    startRound(s, ev);
  }

  // ---------- legality ----------
  function debtMove(s, seat, m) { // demand / forgive: any living lender during 'enter', in or out of turn
    var b = m.demand != null ? m.demand : m.forgive;
    if (s.over || s.phase !== 'enter' || !s.alive[seat] || typeof b !== 'number' || !(s.debts[seat] && s.debts[seat][b] > 0)) return 'no debt';
    return m.demand != null && !(s.balance[b] > 0) ? 'nothing to take' : null;
  }
  function check(s, seat, m) {
    if (!m || typeof m !== 'object') return 'bad move';
    if (m.demand != null || m.forgive != null) return debtMove(s, seat, m);
    if (s.over || seat !== s.turn) return 'not your turn';
    var n = s.neg;
    switch (s.phase) {
      case 'loan':
        if (seat === s.loan.seat && !s.loan.asked) return m.quit === true || (m.ask === true && (m.amount == null || amountOk(m.amount, 1e9))) ? null : 'ask or quit';
        if (m.pass === true) return null;
        return amountOk(m.lend, s.balance[seat]) ? null : 'bad loan';
      case 'enter':
        if (m.skip === true) return null;
        return amountOk(m.enter, s.balance[seat]) ? null : 'bad entry';
      case 'neg':
        var bossMax = s.balance[s.boss];
        if (seat === s.boss) {
          if (m.showdown === true) return null;
          if (m.offer) {
            var to = m.offer.to;
            if (n.counter && to !== n.to) return 'answer the counter';
            if (to === s.boss || s.status[to] !== 'in' || n.haggles[to] >= HAGGLES) return 'cannot offer';
            return amountOk(m.offer.amount, bossMax) ? null : 'bad offer';
          }
          return n.counter && (m.accept === true || m.refuse === true) ? null : 'bad move';
        }
        if (seat !== n.to || n.counter) return 'not your turn';
        if (m.accept === true || m.refuse === true) return null;
        if (m.counter != null) return n.haggles[seat] < HAGGLES && amountOk(m.counter, bossMax) && m.counter > n.offer ? null : 'bad counter';
        return 'bad move';
    }
    return 'bad move';
  }
  function amounts(min, max) { // a representative ladder for legalMoves (any step of 1,000 in range is legal)
    var out = [];
    [min, max * 0.05, max * 0.1, max * 0.25, max * 0.5, max].forEach(function (a) {
      a = Math.max(min, Math.floor(a / STEP) * STEP);
      if (a <= max && out.indexOf(a) < 0) out.push(a);
    });
    return out;
  }

  var spec = {
    id: 'madaqish',
    // options: { players: 2..6, target: 1e6..5e6 (default 1,000,000), dealer? }
    create: function (o, seed) {
      var n = o.players || 4, target = o.target || TARGETS[0];
      if (!(n >= 2 && n <= 6)) throw new Error('madaqish: players must be 2..6');
      if (TARGETS.indexOf(target) < 0) throw new Error('madaqish: target must be 1..5 million');
      var r = R.make(seed), s = { players: n, target: target, round: 0, over: false, winner: -1, house: 0 };
      s.balance = []; s.alive = []; s.debts = [];
      for (var i = 0; i < n; i++) { s.balance.push(START); s.alive.push(true); s.debts.push(new Array(n).fill(0)); }
      s.dealer = o.dealer != null ? o.dealer % n : r.int(n);
      s.rng = r.s;
      startRound(s, []);
      return s;
    },
    current: function (s) { return s.over ? -1 : s.turn; },
    isOver: function (s) { return s.over; },
    isLegal: function (s, seat, m) { return !check(s, seat, m); },
    legalMoves: function (s, seat) {
      if (s.over || seat !== s.turn) return [];
      var out = [], n = s.neg, bal = s.balance[seat];
      function add(m) { if (!check(s, seat, m)) out.push(m); }
      if (s.phase === 'loan') {
        if (seat === s.loan.seat && !s.loan.asked) return [{ ask: true }, { quit: true }];
        add({ pass: true }); amounts(STEP, bal).forEach(function (a) { add({ lend: a }); });
      } else if (s.phase === 'enter') {
        add({ skip: true }); amounts(STEP, bal).forEach(function (a) { add({ enter: a }); });
        for (var q = 0; q < s.players; q++) { add({ demand: q }); add({ forgive: q }); }
      } else if (seat === s.boss) {
        add({ showdown: true });
        if (n.counter) { add({ accept: true }); add({ refuse: true }); }
        (n.counter ? [n.to] : open(s)).forEach(function (q) { amounts(STEP, bal).forEach(function (a) { add({ offer: { to: q, amount: a } }); }); });
      } else {
        add({ accept: true }); add({ refuse: true });
        amounts(n.offer + STEP, s.balance[s.boss]).forEach(function (a) { add({ counter: a }); });
      }
      return out;
    },
    step: function (s, seat, m) {
      var ev = [], n = s.neg;
      if (m.demand != null) {
        var take = Math.min(s.debts[seat][m.demand], s.balance[m.demand]);
        s.balance[m.demand] -= take; s.balance[seat] += take; s.debts[seat][m.demand] -= take;
        ev.push({ type: 'demand', by: seat, from: m.demand, amount: take, debt: s.debts[seat][m.demand] });
        return ev;
      }
      if (m.forgive != null) {
        ev.push({ type: 'forgive', by: seat, to: m.forgive, amount: s.debts[seat][m.forgive] });
        s.debts[seat][m.forgive] = 0;
        return ev;
      }
      if (s.phase === 'loan') {
        var L = s.loan;
        if (m.ask) { L.asked = true; L.amount = m.amount || 0; s.turn = L.lenders[0]; ev.push({ type: 'loan-request', seat: L.seat, amount: L.amount }); return ev; }
        if (m.quit) { s.broke.shift(); eliminate(s, L.seat, ev); nextLoan(s, ev); return ev; }
        if (m.lend) {
          s.balance[seat] -= m.lend; s.balance[L.seat] += m.lend; s.debts[seat][L.seat] += m.lend;
          ev.push({ type: 'loan', from: seat, to: L.seat, amount: m.lend, debt: s.debts[seat][L.seat] });
          s.broke.shift(); nextLoan(s, ev); return ev;
        }
        ev.push({ type: 'loan-pass', seat: seat, to: L.seat });
        L.lenders.shift();
        if (L.lenders.length) s.turn = L.lenders[0];
        else { s.broke.shift(); eliminate(s, L.seat, ev); nextLoan(s, ev); }
        return ev;
      }
      if (s.phase === 'enter') {
        if (m.skip) { s.status[seat] = 'skip'; ev.push({ type: 'skip', seat: seat }); }
        else {
          s.balance[seat] -= m.enter; s.entries[seat] = m.enter; s.pot += m.enter; s.status[seat] = 'in';
          ev.push({ type: 'enter', seat: seat, amount: m.enter, allin: s.balance[seat] === 0 });
        }
        afterEntry(s, seat, ev);
        return ev;
      }
      // negotiation
      if (m.showdown) { showdown(s, ev); return ev; }
      if (m.offer) {
        var to = m.offer.to;
        n.haggles[to]++; n.to = to; n.offer = m.offer.amount; n.counter = 0; s.turn = to;
        ev.push({ type: 'offer', from: s.boss, to: to, amount: m.offer.amount, haggle: n.haggles[to], last: n.haggles[to] >= HAGGLES });
        return ev;
      }
      if (m.counter != null) {
        n.counter = m.counter; s.turn = s.boss;
        ev.push({ type: 'counter', seat: seat, to: s.boss, amount: m.counter });
        return ev;
      }
      var who = n.to;
      if (m.accept) {
        var price = seat === s.boss ? n.counter : n.offer, back = s.entries[who];
        s.balance[s.boss] -= price; s.balance[who] += price + back; s.pot -= back; s.status[who] = 'accepted';
        ev.push({ type: 'accept', seat: who, by: seat, amount: price, refund: back });
      } else {
        s.status[who] = 'refused';
        ev.push({ type: 'refuse', seat: who, by: seat });
      }
      afterResolve(s, ev);
      return ev;
    },
    view: function (s, seat) {
      var cl = DW.engine.clone;
      return { seat: seat, seq: s.seq, players: s.players, target: s.target, round: s.round, dealer: s.dealer, phase: s.phase,
        turn: s.over ? -1 : s.turn, balance: s.balance.slice(), house: s.house, alive: s.alive.slice(), debts: cl(s.debts),
        ranks: (s.ranks || []).slice(), hand: s.hands && s.hands[seat] ? s.hands[seat].slice() : [],
        counts: s.hands ? s.hands.map(function (h) { return h.length; }) : [],
        entries: (s.entries || []).slice(), status: (s.status || []).slice(), pot: s.pot || 0, boss: s.boss != null ? s.boss : -1,
        neg: s.neg ? cl(s.neg) : null, loan: s.loan ? cl(s.loan) : null, haggles: HAGGLES,
        over: s.over, winner: s.winner };
    }
  };

  DW.madaqish = { CATS: CATS, START: START, STEP: STEP, TARGETS: TARGETS, HAGGLES: HAGGLES, ranksFor: ranksFor, deckFor: deckFor,
    evaluate: evaluate, compare: compare, check: check, dealEvent: dealEvent };
  DW.engine.games.madaqish = DW.engine.define(spec);
  if (typeof module !== 'undefined') module.exports = DW.engine.games.madaqish;
})(typeof window !== 'undefined' ? window : globalThis);
