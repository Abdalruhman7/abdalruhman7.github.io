// Saudi Baloot on the engine interface. Rules: RULES-BALOOT.md (owner-approved 2026-11-30).
// Seats 0..3 in play order (counter-clockwise); team = seat % 2, partner sits opposite. "Dealer's right" = dealer + 1.
// Moves: {bid:'pass'|'hokm'|'sun'|'ashkal'|'kawesh'} (round 2 hokm: {bid:'hokm', suit}) | {double:'pass'|'double'|'three'|
//   'four'|'qahwa'[, locked]} | {card[, declare:true | eka:true]} | {accuse:{play, proof|proofCard}} | {next:true}.
// Cheating as in Kout (RULES-KOUT.md «القيد / الكشف»): in play any card of your hand goes; a rule break is recorded only in the
// hidden s.cheats, and only an opponent's call can punish it. Bidding, doubles and projects stay strict. After a round: phase
// 'review' (hands public, calls still open) until {next:true}.
// Events never carry a card still hidden in a hand, except the public reveals (projects-shown, round-end, accuse, kawesh).
(function (root) {
  var DW = root.DW || (root.DW = {});
  var C = DW.cards, R = DW.rng;

  var DECK = C.buildDeck({ minRank: 7 }); // 32 cards, 7..A; shared array: never mutate (shuffle copies)
  var SUN_ORDER = ['7', '8', '9', 'J', 'Q', 'K', '10', 'A'];   // low -> high, sun and non-trump suits
  var TRUMP_ORDER = ['7', '8', 'Q', 'K', '10', 'A', '9', 'J']; // low -> high, the trump suit
  var SEQ = ['7', '8', '9', '10', 'J', 'Q', 'K', 'A'];         // sequences for projects
  var SUN_PTS = { A: 11, '10': 10, K: 4, Q: 3, J: 2 }, TRUMP_PTS = { J: 20, '9': 14, A: 11, '10': 10, K: 4, Q: 3 };
  var BASE = { hokm: 16, sun: 26 }, KABOUT = { hokm: 25, sun: 44 }, TARGET = 152;
  var PVAL = { sira: { hokm: 2, sun: 4 }, fifty: { hokm: 5, sun: 10 }, hundred: { hokm: 10, sun: 20 }, '400': { hokm: 0, sun: 40 } };
  var PRANK = { sira: 1, fifty: 2, hundred: 3, '400': 4 };
  var DOUBLES = { 2: 'double', 3: 'three', 4: 'four', 5: 'qahwa' };

  function team(seat) { return seat % 2; }
  function pos(s, seat) { return (seat - s.dealer + 3) % 4; } // 0 = dealer's right (speaks and leads first) .. 3 = dealer
  function speakers(s) { return [1, 2, 3, 4].map(function (p) { return (s.dealer + p) % 4; }); }
  // s = state or view (mode, trump).
  function isTrump(c, s) { return s.mode === 'hokm' && C.suit(c) === s.trump; }
  function power(c, s, lead) {
    if (isTrump(c, s)) return 100 + TRUMP_ORDER.indexOf(C.rank(c));
    return C.suit(c) === lead ? 10 + SUN_ORDER.indexOf(C.rank(c)) : 0;
  }
  function points(c, s) { return (isTrump(c, s) ? TRUMP_PTS : SUN_PTS)[C.rank(c)] || 0; }
  function trickWinner(trick, s) { // index into trick
    var lead = C.suit(trick[0].card), w = 0;
    for (var i = 1; i < trick.length; i++) if (power(trick[i].card, s, lead) > power(trick[w].card, s, lead)) w = i;
    return w;
  }
  // «إكه»: plays[start] leads the highest card still out of a non-trump suit. Whether it was SAID is plays[start].eka.
  function isEka(s, plays, start) {
    var c = plays[start].card, su = C.suit(c), gone = {};
    if (isTrump(c, s)) return false;
    for (var i = 0; i < start; i++) gone[plays[i].card] = 1;
    return SUN_ORDER.slice(SUN_ORDER.indexOf(C.rank(c)) + 1).every(function (r) { return gone[su + r]; });
  }
  // The «إكّة» call (owner 2026-12-05; pagat, elblot): optional, hokm only, by the leader on a non-trump card that is the
  // highest left in its suit, not the ace (an ace frees the partner anyway). Only a true one is offered (no false calls).
  function ekaOk(s, card) {
    var n = s.plays.length;
    return s.mode === 'hokm' && n % 4 === 0 && C.rank(card) !== 'A' && isEka(s, s.plays.concat([{ card: card }]), n);
  }
  // The cards the rules allow for the play after the first n plays (default: all), cheating aside. Works on state and view.
  // Rule sets are "first non-empty filter of the hand", so card c is illegal whenever ruleCards(.., [c, p], n) drops c:
  // that is how a call with proof card p is judged, from public information only.
  function ruleCards(s, seat, hand, n) {
    var plays = s.plays; if (n == null) n = plays.length;
    var start = n - n % 4, trick = plays.slice(start, n), T = s.mode === 'hokm' ? s.trump : null;
    var trumps = hand.filter(function (c) { return isTrump(c, s); });
    if (!trick.length) {
      if (T && s.locked) { var nt = hand.filter(function (c) { return !isTrump(c, s); }); return nt.length ? nt : hand.slice(); } // مقفول
      return hand.slice();
    }
    var lead = C.suit(trick[0].card), fol = hand.filter(function (c) { return C.suit(c) === lead; });
    var w = trickWinner(trick, s), best = trick[w].card, mate = team(trick[w].seat) === team(seat);
    var higher = function (arr) { return arr.filter(function (c) { return power(c, s, lead) > power(best, s, lead); }); };
    if (lead === T) { // trump led: follow, and beat an opponent's trump if you can
      if (!fol.length) return hand.slice();
      var hi = mate ? [] : higher(fol);
      return hi.length ? hi : fol;
    }
    if (fol.length) return fol;
    if (!T || !trumps.length) return hand.slice();
    // void in a side suit: must ruff, except when the partner holds the trick with the ace / his SAID «إكّة», or you are 4th behind him
    if (mate && ((C.rank(best) === 'A' && !isTrump(best, s)) || (w === 0 && trick[0].eka) || trick.length === 3)) return hand.slice();
    // an opponent already ruffed: over-ruff if you can, else any card - under-ruffing is never forced (pagat, jawaker; owner 2026-12-05)
    if (!mate && isTrump(best, s)) { var hi2 = higher(trumps); return hi2.length ? hi2 : hand.slice(); }
    return trumps;
  }

  // ---- projects (مشاريع) ----
  function makeProj(type, cards, sub, top, mode) {
    return { type: type, cards: cards, value: PVAL[type][mode], key: PRANK[type] * 100 + sub * 10 + top };
  }
  // Best set of non-overlapping projects in an 8-card hand (baloot is separate). key orders projects for the comparison:
  // type, then (for a hundred) five in sequence over four of a kind (owner), then the top card.
  function findProjects(hand, mode) {
    var atoms = [], has = function (c) { return hand.indexOf(c) >= 0; };
    ['10', 'J', 'Q', 'K', 'A'].forEach(function (r) {
      var four = C.SUITS.map(function (x) { return x + r; });
      if (!four.every(has)) return;
      atoms.push(r === 'A' && mode === 'sun' ? makeProj('400', four, 0, 7, mode) : makeProj('hundred', four, 0, SEQ.indexOf(r), mode));
    });
    C.SUITS.forEach(function (x) {
      var run = [];
      for (var i = 0; i <= SEQ.length; i++) {
        if (i < SEQ.length && has(x + SEQ[i])) { run.push(x + SEQ[i]); continue; }
        for (var a = 0; a < run.length; a++) for (var L = 3; L <= 5 && a + L <= run.length; L++) {
          var cs = run.slice(a, a + L), top = SEQ.indexOf(C.rank(cs[L - 1]));
          atoms.push(makeProj(L === 3 ? 'sira' : L === 4 ? 'fifty' : 'hundred', cs, L === 5 ? 1 : 0, top, mode));
        }
        run = [];
      }
    });
    var best = { v: -1, set: [] }, used = {};
    (function dfs(k, set, v) {
      if (k === atoms.length) { if (v > best.v) best = { v: v, set: set.slice() }; return; }
      dfs(k + 1, set, v);
      var a = atoms[k];
      if (a.value && a.cards.every(function (c) { return !used[c]; })) {
        a.cards.forEach(function (c) { used[c] = 1; }); set.push(a);
        dfs(k + 1, set, v + a.value);
        set.pop(); a.cards.forEach(function (c) { delete used[c]; });
      }
    })(0, [], 0);
    return best.set;
  }
  // Only the team with the best single project scores its projects; equal best -> nearer the dealer's right.
  // decl[seat] = declared list or null. -> { team: -1|0|1, val: [counted per team], own: [declared per team] }
  function compareProjects(decl, dealer) {
    var best = null, own = [0, 0];
    decl.forEach(function (list, seat) {
      (list || []).forEach(function (p) {
        own[team(seat)] += p.value;
        var ps = (seat - dealer + 3) % 4;
        if (!best || p.key > best.key || (p.key === best.key && ps < best.pos)) best = { key: p.key, pos: ps, team: team(seat) };
      });
    });
    var val = [0, 0];
    if (best) val[best.team] = own[best.team];
    return { team: best ? best.team : -1, val: val, own: own };
  }

  // ---- scoring (القيد) ----
  // Card points to score: hokm rounds to the nearest ten with 5 down, /10; sun rounds with 5 kept, x2 /10.
  function convert(mode, raw) {
    var u = raw % 10, t = raw - u;
    if (mode === 'hokm') return (u > 5 ? t + 10 : t) / 10;
    return (u > 5 ? t + 10 : u === 5 ? raw : t) * 2 / 10;
  }
  // r = { mode, bt: buyer team, level 1..5, raw[2], tricks[2], proj[2] (counted after the comparison), own[2] (declared),
  //       baloot[2], loser?: team that lost by a call } -> { points[2], winner, kabout, counting, conv, totals, tie }
  function roundPoints(r) {
    var bt = r.bt, dt = 1 - bt, mult = Math.min(r.level, 4), pm = r.level > 1 ? 2 : 1, base = BASE[r.mode];
    var out = { points: [0, 0], winner: -1, kabout: -1, counting: -1, conv: null, totals: null, tie: false };
    var all = (r.proj[0] + r.proj[1]) * pm + r.baloot[0] + r.baloot[1]; // the whole round, for a team that takes it all
    if (r.loser != null) { out.winner = 1 - r.loser; out.points[out.winner] = base * mult + all; return out; }
    var k = r.tricks[0] === 8 ? 0 : r.tricks[1] === 8 ? 1 : -1;
    if (k >= 0) { // كبوت: the team without a trick scores nothing, not even projects
      out.winner = out.kabout = k; out.points[k] = KABOUT[r.mode] * mult + r.own[k] * pm + r.baloot[k]; return out;
    }
    var ct = r.level === 2 || r.level === 4 ? bt : dt, conv = [0, 0]; // counting team: buyer at double / four
    conv[ct] = convert(r.mode, r.raw[ct]); conv[1 - ct] = base - conv[ct];
    var tot = [0, 1].map(function (t) { return conv[t] + r.proj[t] + r.baloot[t]; });
    out.counting = ct; out.conv = conv; out.totals = tot;
    if (tot[bt] !== tot[dt]) out.winner = tot[bt] > tot[dt] ? bt : dt;
    else { // tie: doubled -> against the doubler; else the units digit of the counting team's card points
      out.tie = true;
      var u = r.raw[ct] % 10, countWins = r.mode === 'hokm' ? u >= 2 && u <= 5 : u >= 1 && u <= 4;
      out.winner = r.level > 1 ? bt : countWins ? ct : 1 - ct;
    }
    if (r.level === 1 && out.winner === bt) out.points = tot; // made, not doubled: each team its own
    else out.points[out.winner] = base * mult + all;           // failed or doubled: the winner takes it all
    return out;
  }

  // ---- round flow ----
  function dealRound(s) {
    var r = R.make(s.rng), deck = C.shuffle(DECK, r), order = [], k = 0;
    s.rng = r.s;
    s.hands = [[], [], [], []];
    [3, 2].forEach(function (n) {
      speakers(s).forEach(function (seat) { for (var j = 0; j < n; j++) { s.hands[seat].push(deck[k++]); order.push(seat); } });
    });
    s.buyCard = deck[k++]; s.stock = deck.slice(k); // stock: HIDDEN
    s.phase = 'bid'; s.bidRound = 1; s.stage = 'open'; s.queue = speakers(s); s.turn = s.queue[0];
    s.bids = []; s.hokmBy = -1; s.sunBy = -1; s.ashkal = false; s.hokm2 = null;
    s.mode = null; s.trump = null; s.buyer = -1; s.level = 1; s.locked = false; s.doubler = -1;
    s.plays = []; s.trick = []; s.lead = null; s.tricks = [0, 0]; s.raw = [0, 0];
    s.start = null; s.avail = null; s.decl = [null, null, null, null]; s.shown = null; // start, avail: HIDDEN
    s.baloot = [0, 0]; s.balootBy = [];
    s.cheats = {}; // HIDDEN: play index -> 1. Never in a view or an event.
    s.settled = false; s.revealed = null; s.result = null;
    return [{ type: 'deal', round: s.round, dealer: s.dealer, stage: 1, order: order }, { type: 'buy-card', card: s.buyCard }];
  }
  function redeal(s, ev, reason) {
    if (reason === 'all-pass') s.dealer = (s.dealer + 1) % 4; // a كوش deal is dealt again by the same dealer
    ev.push({ type: 'redeal', reason: reason, dealer: s.dealer });
    Array.prototype.push.apply(ev, dealRound(s));
  }
  function bidMoves(s, seat) {
    var m = [{ bid: 'pass' }];
    if (s.bidRound === 2) {
      if (!s.hokm2) C.SUITS.forEach(function (x) { if (x !== C.suit(s.buyCard)) m.push({ bid: 'hokm', suit: x }); });
      m.push({ bid: 'sun' });
      if (pos(s, seat) >= 2 && C.rank(s.buyCard) !== 'A') m.push({ bid: 'ashkal' }); // owner 2026-12-05 (federation, elblot)
      return m;
    }
    if (s.stage === 'confirm') return [{ bid: 'hokm' }, { bid: 'sun' }];
    if (s.stage !== 'open') return m.concat([{ bid: 'sun' }]); // 'sun' (higher priority may take a sun) / 'late' (passers before a hokm)
    if (s.hokmBy < 0) m.push({ bid: 'hokm' });
    m.push({ bid: 'sun' });
    if (pos(s, seat) >= 2 && C.rank(s.buyCard) !== 'A') m.push({ bid: 'ashkal' });
    if (s.opts.kawesh && s.hands[seat].every(function (c) { return ['7', '8', '9'].indexOf(C.rank(c)) >= 0; })) m.push({ bid: 'kawesh' });
    return m;
  }
  function nextSpeaker(s) { s.turn = s.queue[0]; }
  function stepBid(s, seat, m, ev) {
    var b = m.bid;
    ev.push({ type: 'bid', seat: seat, bid: b, suit: m.suit || null, round: s.bidRound, stage: s.stage });
    s.bids.push({ seat: seat, bid: b, suit: m.suit || null, round: s.bidRound });
    if (b === 'kawesh') { ev.push({ type: 'kawesh', seat: seat, hand: s.hands[seat].slice() }); return redeal(s, ev, 'kawesh'); }
    s.queue.shift();
    if (s.bidRound === 2) {
      if (b === 'sun' || b === 'ashkal') return contract(s, seat, 'sun', null, b === 'ashkal', ev);
      if (b === 'hokm') s.hokm2 = { seat: seat, suit: m.suit };
      if (s.queue.length) return nextSpeaker(s);
      if (s.hokm2) return contract(s, s.hokm2.seat, 'hokm', s.hokm2.suit, false, ev);
      return redeal(s, ev, 'all-pass');
    }
    if (s.stage === 'confirm') return contract(s, seat, b, b === 'hokm' ? C.suit(s.buyCard) : null, false, ev);
    if (b === 'sun' || b === 'ashkal') {
      if (s.stage !== 'open') return contract(s, seat, 'sun', null, false, ev); // asked in priority order: the first taker wins
      s.sunBy = seat; s.ashkal = b === 'ashkal'; s.stage = 'sun';
      s.queue = speakers(s).filter(function (x) { return pos(s, x) < pos(s, seat); });
    } else if (b === 'hokm') s.hokmBy = seat;
    if (s.queue.length) return nextSpeaker(s);
    if (s.stage === 'sun') return contract(s, s.sunBy, 'sun', null, s.ashkal, ev);
    if (s.hokmBy >= 0 && s.stage === 'open') { // those who passed before the hokm may still say sun
      s.stage = 'late'; s.queue = speakers(s).filter(function (x) { return pos(s, x) < pos(s, s.hokmBy); });
      if (s.queue.length) return nextSpeaker(s);
    }
    if (s.hokmBy >= 0) { s.stage = 'confirm'; s.queue = [s.hokmBy]; return nextSpeaker(s); }
    s.bidRound = 2; s.stage = 'open'; s.queue = speakers(s); nextSpeaker(s);
  }
  // The doubles are said right after the buy, on the first 5 cards (the buyer also holds the buy card); the rest is dealt
  // after them (owner 2026-12-05: «قبل لا تستلم أوراقك الثلاث يطلع الدبل»).
  function contract(s, seat, mode, trump, ashkal, ev) {
    var buyer = ashkal ? (seat + 2) % 4 : seat;
    s.mode = mode; s.trump = trump; s.buyer = buyer; s.ashkal = ashkal; s.queue = [];
    s.hands[buyer].push(s.buyCard);
    ev.push({ type: 'contract', seat: seat, buyer: buyer, team: team(buyer), mode: mode, trump: trump, ashkal: ashkal, round: s.bidRound, buyCard: s.buyCard });
    s.phase = 'double';
    var bt = team(buyer), sunOk = s.scores[bt] > 100 && s.scores[1 - bt] <= 100; // sun: one double, only for the team at 100 or under (federation 7-2)
    s.queue = mode === 'hokm' || sunOk ? speakers(s).filter(function (x) { return team(x) !== bt; }) : [];
    if (!s.queue.length) return startPlay(s, ev);
    nextSpeaker(s);
  }
  function doubleMoves(s) {
    var m = [{ double: 'pass' }];
    if (s.level === 1 && s.mode === 'sun') return m.concat([{ double: 'double' }]);
    if (s.level === 1 || s.level === 3) { var d = DOUBLES[s.level + 1]; return m.concat([{ double: d, locked: false }, { double: d, locked: true }]); }
    return m.concat([{ double: DOUBLES[s.level + 1] }]);
  }
  function stepDouble(s, seat, m, ev) {
    if (m.double === 'pass') {
      ev.push({ type: 'double', seat: seat, name: 'pass', level: s.level, locked: s.locked });
      s.queue.shift();
      if (s.level === 1 && s.queue.length) return nextSpeaker(s);
      return startPlay(s, ev);
    }
    s.level++; s.locked = !!m.locked; // three and qahwa open a lock
    if (s.level === 2) s.doubler = seat;
    ev.push({ type: 'double', seat: seat, name: m.double, level: s.level, locked: s.locked });
    if (s.mode === 'sun' || s.level === 5) return startPlay(s, ev);
    s.queue = [s.level % 2 === 0 ? s.buyer : s.doubler]; nextSpeaker(s);
  }
  function dealRest(s, ev) {
    var order = [];
    speakers(s).forEach(function (x) { for (var j = x === s.buyer ? 2 : 3; j > 0; j--) { s.hands[x].push(s.stock.shift()); order.push(x); } });
    ev.push({ type: 'deal', round: s.round, dealer: s.dealer, stage: 2, order: order });
    s.start = s.hands.map(function (h) { return h.slice(); });
    s.avail = s.hands.map(function (h) { return findProjects(h, s.mode); });
  }
  function startPlay(s, ev) {
    dealRest(s, ev);
    s.phase = 'play'; s.queue = []; s.turn = (s.dealer + 1) % 4; // first trick: dealer's right, always
    ev.push({ type: 'play-start', mode: s.mode, trump: s.trump, buyer: s.buyer, level: s.level, locked: s.locked, leader: s.turn });
  }
  // After trick 1 the declarations are compared (no cards yet): 'projects-won'. In trick 2 each player of that team shows his
  // own projects on his turn, before his card: 'projects-shown' (pagat; elblot: «الكشف» at his turn before he plays).
  function compareDeclared(s, ev) {
    var P = compareProjects(s.decl, s.dealer), top = null;
    if (P.team < 0) return;
    s.shown = { team: P.team, list: [], beaten: [], top: null };
    s.decl.forEach(function (list, seat) {
      (list || []).forEach(function (p) {
        if (team(seat) !== P.team) s.shown.beaten.push({ seat: seat, type: p.type });
        else if (!top || p.key > top.key) top = p;
      });
    });
    s.shown.top = top.type;
    ev.push({ type: 'projects-won', team: P.team, top: top.type, beaten: DW.engine.clone(s.shown.beaten) });
  }
  function showOwn(s, seat, ev) {
    if (!s.shown || team(seat) !== s.shown.team || !s.decl[seat] || !s.decl[seat].length) return;
    var mine = s.decl[seat].map(function (p) { return { seat: seat, type: p.type, cards: p.cards.slice(), value: p.value }; });
    Array.prototype.push.apply(s.shown.list, mine);
    ev.push({ type: 'projects-shown', seat: seat, team: s.shown.team, list: DW.engine.clone(mine) });
  }
  function settle(s, loser) {
    var P = compareProjects(s.decl, s.dealer);
    var r = roundPoints({ mode: s.mode, bt: team(s.buyer), level: s.level, raw: s.raw, tricks: s.tricks, proj: P.val, own: P.own,
      baloot: s.baloot, loser: loser });
    r.proj = P.val; r.projOwn = P.own; r.projTeam = P.team; r.by = loser != null ? 'accuse' : 'tricks';
    return r;
  }
  function endRound(s, loser, ev) {
    s.result = settle(s, loser);
    s.scores[0] += s.result.points[0]; s.scores[1] += s.result.points[1];
    s.revealed = s.hands.map(function (h) { return h.slice(); });
    s.phase = 'review'; s.turn = s.dealer; s.trick = []; s.lead = null;
    ev.push(roundEndEvent(s));
  }
  function roundEndEvent(s) {
    var r = s.result, cl = DW.engine.clone;
    return { type: 'round-end', round: s.round, buyer: s.buyer, team: team(s.buyer), mode: s.mode, trump: s.trump, level: s.level,
      by: r.by, raw: s.raw.slice(), tricks: s.tricks.slice(), projects: r.proj.slice(), projOwn: r.projOwn.slice(), projTeam: r.projTeam, baloot: s.baloot.slice(),
      counting: r.counting, conv: cl(r.conv), totals: cl(r.totals), tie: r.tie, kabout: r.kabout, winner: r.winner,
      points: r.points.slice(), scores: s.scores.slice(), hands: cl(s.revealed) };
  }
  function nextRound(s, ev) {
    var win = -1, reason = '';
    if (s.level === 5) { win = s.result.winner; reason = 'qahwa'; }
    else if (Math.max(s.scores[0], s.scores[1]) >= TARGET && s.scores[0] !== s.scores[1]) { win = s.scores[0] > s.scores[1] ? 0 : 1; reason = 'target'; }
    if (win >= 0) {
      s.over = true; s.winner = win; s.phase = 'over'; s.turn = -1;
      ev.push({ type: 'game-over', winner: win, reason: reason, scores: s.scores.slice() });
      return;
    }
    s.round++; s.dealer = (s.dealer + 1) % 4; // a tie at or over 152 plays on
    Array.prototype.push.apply(ev, dealRound(s));
  }
  function accuseOk(s, seat, a) {
    if ((s.phase !== 'play' && s.phase !== 'review') || s.settled || !a || typeof a.play !== 'number') return false;
    if (a.round != null && a.round !== s.round) return false; // a call made for another round: its indexes mean other plays here
    var p = s.plays[a.play];
    if (!p || team(p.seat) === team(seat)) return false;
    if (a.proof != null) { var q = s.plays[a.proof]; return typeof a.proof === 'number' && a.proof > a.play && !!q && q.seat === p.seat; }
    if (a.proofCard != null) return s.phase === 'review' && s.revealed[p.seat].indexOf(a.proofCard) >= 0;
    return false; // every Baloot call needs a proof
  }
  // Judged from public information: holding the proof card, was the play against the rules?
  function callCorrect(s, i, proofCard) {
    var p = s.plays[i];
    return ruleCards(s, p.seat, [p.card, proofCard], i).indexOf(p.card) < 0;
  }
  function accuse(s, seat, a, ev) {
    var p = s.plays[a.play], proof = a.proof != null ? s.plays[a.proof].card : a.proofCard;
    var correct = callCorrect(s, a.play, proof), loser = correct ? team(p.seat) : team(seat), r = settle(s, loser);
    s.settled = true;
    ev.push({ type: 'accuse', by: seat, against: p.seat, play: a.play, card: p.card, follow: p.follow,
      proof: a.proof != null ? a.proof : null, proofCard: proof, correct: correct, loser: loser, points: r.points.slice() });
    if (s.phase === 'play') return endRound(s, loser, ev);
    s.scores[0] += r.points[0] - s.result.points[0]; s.scores[1] += r.points[1] - s.result.points[1]; // review: replaces the result
    s.result = r;
    ev.push(roundEndEvent(s));
  }
  function stepPlay(s, seat, m, ev) {
    var hand = s.hands[seat], i = s.plays.length, leading = !s.trick.length;
    if (ruleCards(s, seat, hand).indexOf(m.card) < 0) s.cheats[i] = 1;
    if (i >= 4 && i < 8) showOwn(s, seat, ev);
    if (m.declare) { s.decl[seat] = s.avail[seat]; ev.push({ type: 'projects', seat: seat, types: s.decl[seat].map(function (p) { return p.type; }) }); }
    hand.splice(hand.indexOf(m.card), 1);
    s.plays.push(m.eka ? { seat: seat, card: m.card, follow: null, eka: true } : { seat: seat, card: m.card, follow: leading ? null : s.lead });
    s.trick.push({ seat: seat, card: m.card });
    if (leading) s.lead = C.suit(m.card);
    ev.push({ type: 'play', seat: seat, card: m.card, lead: s.lead, eka: !!m.eka });
    if (s.mode === 'hokm' && C.suit(m.card) === s.trump && (C.rank(m.card) === 'K' || C.rank(m.card) === 'Q')) {
      var other = s.trump + (C.rank(m.card) === 'K' ? 'Q' : 'K'); // بلوت: said when the second of K+Q of trump goes down
      if (s.start[seat].indexOf(other) >= 0 && hand.indexOf(other) < 0) { s.baloot[team(seat)] += 2; s.balootBy.push(seat); ev.push({ type: 'baloot', seat: seat }); }
    }
    if (s.trick.length < 4) { s.turn = (seat + 1) % 4; return; }
    var w = s.trick[trickWinner(s.trick, s)].seat, last = s.plays.length === 32, pts = last ? 10 : 0;
    s.trick.forEach(function (t) { pts += points(t.card, s); });
    s.raw[team(w)] += pts; s.tricks[team(w)]++;
    ev.push({ type: 'trick-won', seat: w, team: team(w), cards: DW.engine.clone(s.trick), points: pts, last: last, tricks: s.tricks.slice(), raw: s.raw.slice() });
    s.trick = []; s.lead = null; s.turn = w;
    if (s.plays.length === 4) compareDeclared(s, ev);
    if (last) endRound(s, null, ev);
  }

  var spec = {
    id: 'baloot',
    // options: { dealer?: seat, kawesh?: bool (host option «كوش», off by default) }
    create: function (o, seed) {
      var r = R.make(seed);
      var s = { opts: { kawesh: !!o.kawesh }, round: 0, scores: [0, 0], over: false, winner: -1,
        dealer: o.dealer != null ? o.dealer % 4 : r.int(4) };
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
      if (s.phase === 'bid') return bidMoves(s, seat);
      if (s.phase === 'double') return doubleMoves(s);
      if (s.phase === 'review') return [{ next: true }];
      var dec = s.plays.length < 4 && s.avail[seat].length > 0, m = [];
      s.hands[seat].forEach(function (c) { m.push({ card: c }); if (dec) m.push({ card: c, declare: true }); if (ekaOk(s, c)) m.push({ card: c, eka: true }); });
      return m; // any card: cheating is allowed, calls punish it
    },
    step: function (s, seat, m) {
      var ev = [];
      if (m.accuse) accuse(s, seat, m.accuse, ev);
      else if (m.next) nextRound(s, ev);
      else if (s.phase === 'bid') stepBid(s, seat, m, ev);
      else if (s.phase === 'double') stepDouble(s, seat, m, ev);
      else stepPlay(s, seat, m, ev);
      return ev;
    },
    view: function (s, seat) {
      var cl = DW.engine.clone;
      return { seat: seat, seq: s.seq, round: s.round, dealer: s.dealer, phase: s.phase, turn: s.turn, kawesh: s.opts.kawesh,
        buyCard: s.buyCard, bidRound: s.bidRound, stage: s.stage, bids: cl(s.bids), hokmBy: s.hokmBy, sunBy: s.sunBy,
        ashkal: s.ashkal, hokm2: cl(s.hokm2), mode: s.mode, trump: s.trump, buyer: s.buyer, level: s.level, locked: s.locked,
        doubler: s.doubler, plays: cl(s.plays), trick: cl(s.trick), lead: s.lead, tricks: s.tricks.slice(), raw: s.raw.slice(),
        declared: s.decl.map(function (l) { return l ? l.map(function (p) { return p.type; }) : null; }), shown: cl(s.shown),
        projects: s.avail ? cl(s.avail[seat]) : null, baloot: s.baloot.slice(), balootBy: s.balootBy.slice(),
        scores: s.scores.slice(), over: s.over, winner: s.winner, settled: s.settled, result: cl(s.result),
        revealed: s.phase === 'review' ? cl(s.revealed) : null, // never s.cheats, s.start, s.stock
        hand: s.hands[seat].slice(), counts: s.hands.map(function (h) { return h.length; }) };
    }
  };

  DW.baloot = { DECK: DECK, TARGET: TARGET, SUN_ORDER: SUN_ORDER, TRUMP_ORDER: TRUMP_ORDER, team: team, pos: pos, isTrump: isTrump,
    power: power, points: points, trickWinner: trickWinner, isEka: isEka, ekaOk: ekaOk, ruleCards: ruleCards, findProjects: findProjects,
    compareProjects: compareProjects, convert: convert, roundPoints: roundPoints };
  DW.engine.games.baloot = DW.engine.define(spec);
  if (typeof module !== 'undefined') module.exports = DW.engine.games.baloot;
})(typeof window !== 'undefined' ? window : globalThis);
