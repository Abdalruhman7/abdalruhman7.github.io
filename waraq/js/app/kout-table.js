// Kout table controller: engine (js/games/kout.js) + bots -> the designer's table (design/table.js) with
// animations and sounds. You are seat 0, bots sit everywhere else.
// The table shows a UI model `M.U`. Each move's engine events step it forward one animation at a time
// (the engine state already holds the result of the whole move, e.g. the next deal), and after the events
// M.U is rebuilt from the engine (syncU), so the screen can never drift from the rules.
// Rendering rebuilds the table's DOM, so render() is only called between animations, never during one.
(function (root) {
  var DW = root.DW, K = DW.kout, C = DW.cards, game = DW.engine.games.kout, BOT = DW.bot.kout.medium;
  var NAMES = { 4: ['ماردوك', 'سالم', 'بو خالد', 'نوف'], 6: ['ماردوك', 'فهد', 'بو خالد', 'سارة', 'مشاري', 'نوف'] };
  var TURN_S = 30, BOT_TURN_S = 20;
  // Pacing (ms). Brisk but readable: soft starts, gentle settles. Reduced motion uses the short column.
  var T = {
    shuffle: [600, 300], dealGap: [28, 14], dealFly: [300, 170], dealSettle: [360, 160], fanIn: [320, 140],
    throwMe: [240, 180], throwBot: [360, 180], afterPlay: [70, 40],
    botPlay: [350, 300], botFirst: [120, 0], botBid: [400, 300],   // base + random spread; first card of a trick waits a bit longer
    bidStep: [260, 150], contract: [480, 300], trump: [520, 300], decided: [180, 100],
    trickRest: [550, 350], sweep: [320, 180], afterSweep: [220, 120], roundSheet: [200, 100], accusing: [1000, 500], toast: [2000, 2000]
  };
  function ms(k) { return T[k][reduced() ? 1 : 0]; }

  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function imgId(c) { return c === 'XR' ? 'JK1' : c === 'XB' ? 'JK2' : c.slice(1) + c[0]; } // engine "H10" -> file "10H"
  function box(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }
  function name(M, s) { return s === 0 ? 'أنت' : (M.names || NAMES[M.G.players])[s]; }
  // Online (M.net): M.G is rebuilt from the room's views (my seat = 0); my view and legal moves come from the host.
  function myView(M) { return M.net ? M.netView : game.view(M.G, 0); }
  function myLegal(M) { return M.net ? M.netLegal || [] : game.legalMoves(M.G, 0); }

  function isRed(s) { return s === 'H' || s === 'D'; }
  // Jokers first, trump suit next, colours alternating, high to low inside a suit.
  function sortHand(hand, trump) {
    var rest = ['S', 'H', 'C', 'D'].filter(function (s) { return s !== trump; }), seq = trump ? [trump] : [];
    while (rest.length) {
      var last = seq[seq.length - 1], i = 0;
      for (var j = 0; j < rest.length; j++) if (!last || isRed(rest[j]) !== isRed(last)) { i = j; break; }
      seq.push(rest.splice(i, 1)[0]);
    }
    function key(c) { return C.isJoker(c) ? (c === 'XR' ? -2 : -1) : seq.indexOf(C.suit(c)) * 20 + 14 - C.rankValue(c); }
    return hand.slice().sort(function (a, b) { return key(a) - key(b); });
  }
  function leadOf(trick, trump) { // same rule as the engine: first card that counts sets the suit
    for (var i = 0; i < trick.length; i++) if (!trick[i].void) return C.isJoker(trick[i].card) ? trump : C.suit(trick[i].card);
    return null;
  }
  function bestSeat(trick, trump) {
    var lead = leadOf(trick, trump), best = null, bp = -1;
    trick.forEach(function (t) { if (t.void) return; var p = K.power(t.card, trump, lead); if (p > bp) { bp = p; best = t.seat; } });
    return best;
  }

  // ---------- UI model <-> engine ----------
  function syncU(M) {
    var G = M.G, said = {};
    (G.bids || []).forEach(function (b) { said[b.seat] = b.bid || 'pass'; });
    M.U = {
      counts: G.hands.map(function (h) { return h.length; }), hand: sortHand(G.hands[0], G.trump),
      trick: G.trick.map(function (t) { return { seat: t.seat, card: t.card, void: !!t.void }; }),
      tricks: G.tricks.slice(), scores: G.scores.slice(), trump: G.trump, dealer: G.dealer,
      turn: game.current(G), best: null,
      bid: G.phase === 'play' || G.phase === 'trump' || G.phase === 'review' ? { seat: G.bidder, value: G.bid, forced: G.malzoom } : null,
      bidding: G.phase === 'bid' ? { said: said, high: G.high ? { seat: G.bidder, value: G.high } : null } : null
    };
  }
  function view(M) { // the designer's state shape (design/table.js header)
    var G = M.G, U = M.U, n = G.players;
    // lit = what the rules allow; the others stay playable (cheating is allowed) after a second click
    var legal = U.turn === 0 && G.phase === 'play' && !M.busy ? K.ruleCards(G, 0, G.hands[0]) : [];
    var st = {
      game: 'الكوت', room: n === 6 ? 'بو ستة' : 'بو أربعة', n: n, me: 0, target: G.target,
      players: (M.names || NAMES[n]).map(function (nm, i) {
        return { name: nm, av: nm.charAt(0), avc: i + 1, team: i % 2, cards: U.counts[i], bot: M.bots ? !!M.bots[i] : i !== 0, off: !!(M.offline && M.offline[i]), thinking: M.thinking === i, caught: !!M.caught[i] };
      }),
      turn: G.phase === 'trump' && U.turn === 0 ? -1 : U.turn, // picking trump: keep the hand bright
      turnTime: U.turn === 0 ? TURN_S : BOT_TURN_S, turnDeadline: M.deadline,
      bid: U.bid, trump: U.trump, scores: U.scores, tricks: U.tricks,
      hand: U.hand.map(function (c) { return { c: imgId(c), ok: legal.indexOf(c) >= 0 }; }),
      trick: U.trick.map(function (t) { return { seat: t.seat, c: imgId(t.card), r: M.tilt[t.card] || 0 }; }),
      best: U.best != null ? U.best : bestSeat(U.trick, U.trump),
      toast: null, muted: DW.sfx.muted, bubble: M.bubble, chat: M.chat, reactOpen: M.reactOpen // the toast node is kept across renders (render())
    };
    st.cheat = { canAccuse: G.phase === 'play' && !G.settled && G.plays.length > 0 };
    if (U.bidding) st.bidding = { high: U.bidding.high, said: U.bidding.said, dealer: U.dealer, forced: !U.bidding.high && U.turn === U.dealer };
    return st;
  }
  function render(M) {
    if (M.dead) return;
    M.st = view(M);
    var keep = M.el.querySelector('.toast'); // re-attach the same node so its entry animation does not replay
    DW.renderTable(M.st, M.el);
    if (keep && !keep.isConnected && M.toast && !DW.ui.open && !M.reactOpen) M.el.querySelector('.tbl').appendChild(keep);
    M.U.trick.forEach(function (t) { // a joker that counts for nothing looks burnt
      if (!t.void) return;
      var e = M.el.querySelector('.trick .tc[data-seat="' + t.seat + '"] .card');
      if (e) e.style.filter = 'grayscale(.9) brightness(.62)';
    });
    if (DW.app) DW.app.decorate(M.el);
  }
  // text is plain (escaped by the designer's DW.toastInner); **word** = bold gold
  function toast(M, text, suit) {
    var t = M.toast = { text: text, suit: suit }, tbl = M.el.querySelector('.tbl');
    if (tbl) {
      var old = tbl.querySelector('.toast'); if (old) old.parentNode.removeChild(old);
      if (!DW.ui.open) { var d = document.createElement('div'); d.className = 'toast'; d.innerHTML = DW.toastInner(t); tbl.appendChild(d); }
    }
    setTimeout(function () {
      if (M.toast !== t) return;
      M.toast = null;
      var e = M.el.querySelector('.toast'); if (e) e.parentNode.removeChild(e);
    }, ms('toast'));
  }
  function clearToast(M) { M.toast = null; var e = M.el.querySelector('.toast'); if (e) e.parentNode.removeChild(e); }
  function log(M, text) { M.chat.msgs.push({ seat: -1, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; }
  function pulse(el) { if (el) el.animate([{ transform: 'scale(1.7)' }, { transform: 'none' }], { duration: 380, easing: 'cubic-bezier(.3,1.5,.5,1)' }); }

  // ---------- animations ----------
  function flyLayer() {
    var l = document.querySelector('.fly-layer');
    if (!l) { l = document.createElement('div'); l.className = 'fly-layer'; document.body.appendChild(l); }
    return l;
  }
  function cardWidth(M) {
    var p = document.createElement('div'); p.style.cssText = 'position:absolute;visibility:hidden;width:var(--cw)';
    M.el.querySelector('.tbl').appendChild(p); var w = p.offsetWidth; p.parentNode.removeChild(p); return w || 80;
  }
  function backImg(layer, at, w) {
    var c = document.createElement('img');
    c.className = 'card'; c.alt = ''; c.draggable = false; c.src = DW.CARDS + 'back.svg';
    c.style.width = w + 'px'; c.style.left = (at.x - w / 2) + 'px'; c.style.top = (at.y - w * 0.7) + 'px';
    layer.appendChild(c); return c;
  }
  // One card from the deck to a seat, on a slight arc, turning as it flies.
  function flyBack(layer, a, b, w, dur, k, endScale) {
    var c = backImg(layer, a, w), dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1, side = k % 2 ? 1 : -1;
    var mx = dx * 0.5 - dy / len * 26 * side, my = dy * 0.5 + dx / len * 26 * side - 14;
    var r0 = (k * 37) % 30 - 15, r1 = (k * 53) % 24 - 12 + (k % 2 ? 180 : 0);
    var anim = c.animate([
      { transform: 'translate(0,0) rotate(' + r0 + 'deg) scale(.9)', opacity: 1 },
      { transform: 'translate(' + mx + 'px,' + my + 'px) rotate(' + (r0 + r1) / 2 + 'deg) scale(1)', opacity: 1, offset: 0.5 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + r1 + 'deg) scale(' + endScale + ')', opacity: 1, offset: 0.86 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) rotate(' + r1 + 'deg) scale(' + endScale + ')', opacity: 0 }
    ], { duration: dur, easing: 'cubic-bezier(.25,.7,.3,1)', fill: 'forwards' });
    anim.onfinish = function () { if (c.parentNode) c.parentNode.removeChild(c); };
    return anim;
  }
  function fanIn(M, R) {
    var cards = M.el.querySelectorAll('.hand .hc .card');
    if (!cards.length) return;
    var mid = box(cards[cards.length >> 1]);
    [].forEach.call(cards, function (c, i) {
      var p = box(c);
      c.animate([{ transform: 'translate(' + (mid.x - p.x) + 'px,' + (mid.y - p.y + 24) + 'px)', opacity: 0 }, { opacity: 1, offset: 0.25 }, { transform: 'none', opacity: 1 }],
        { duration: ms('fanIn'), delay: R ? 0 : i * 22, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
    DW.sfx.play('card_pick', R ? 0 : 140);
  }

  function dealAnim(M) {
    syncU(M);
    var G = M.G, U = M.U, R = reduced(), full = U.counts.slice(), hand = U.hand;
    U.counts = full.map(function () { return 0; }); U.hand = []; U.turn = -1;
    M.thinking = -1; M.deadline = 0;
    render(M);
    log(M, 'جولة جديدة — ' + name(M, G.dealer) + ' يوزّع');
    var layer = flyLayer(), w = cardWidth(M), from = box(M.el.querySelector('.seat[data-seat="' + G.dealer + '"] .av'));
    var deck = [0, 1, 2].map(function (i) { var c = backImg(layer, { x: from.x + i * 2, y: from.y - i * 2 }, w); return c; });
    var shuffleMs = R ? ms('shuffle') : Math.max(ms('shuffle'), Math.min(900, (DW.sfx.duration('shuffle') || 900) * .7));
    deck.forEach(function (c, i) {
      c.animate([{ transform: 'rotate(0)' }, { transform: 'translateX(' + (i - 1) * 10 + 'px) rotate(' + (i - 1) * 9 + 'deg)' }, { transform: 'rotate(0)' }],
        { duration: 300, iterations: Math.max(1, Math.round(shuffleMs / 300)), easing: 'ease-in-out' });
    });
    DW.sfx.play('shuffle');
    return sleep(shuffleMs).then(function () {
      if (M.dead) return;
      var order = K.dealEvent(G).order, gap = ms('dealGap'), dur = ms('dealFly'), targets = [];
      for (var s = 0; s < G.players; s++) {
        targets[s] = box(s === 0 ? M.el.querySelector('.hand') : M.el.querySelector('.seat[data-seat="' + s + '"] .av'));
      }
      targets[0].y -= w * 0.4;
      var got = targets.map(function () { return 0; });
      order.forEach(function (seat, k) {
        setTimeout(function () {
          if (M.dead) return;
          flyBack(layer, from, targets[seat], w, dur, k, seat === 0 ? 1.25 : 0.7).finished.then(function () {
            got[seat]++; U.counts[seat] = got[seat];
            var num = M.el.querySelector('.seat[data-seat="' + seat + '"] .meta .num'); if (num) num.textContent = got[seat];
          }, function () { });
          if (!R || k % 3 === 0) DW.sfx.play('card_deal');
        }, k * gap);
      });
      return sleep(order.length * gap + dur + 40);
    }).then(function () {
      deck.forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
      clearTimeout(M.dealPaint); M.dealPaint = 0;
      if (M.dead) return;
      U.counts = full; U.hand = hand;
      render(M); fanIn(M, R);
      return sleep(ms('dealSettle'));
    });
  }

  // A card thrown into its trick slot; the slap is timed to the landing.
  function throwCard(M, ev, hard) {
    var R = reduced(), st = M.st, pos = DW.posOf(st, ev.seat), rot = Math.round(Math.random() * 14 - 7), from, hc;
    M.tilt[ev.card] = rot;
    if (ev.seat === 0) { hc = M.el.querySelector('.hand .hc[data-c="' + imgId(ev.card) + '"]'); from = hc && hc.querySelector('.card'); }
    else from = M.el.querySelector('.seat.p' + pos + ' .av'); // bots: from the avatar, face-down, turning over in flight
    var num = M.el.querySelector('.seat[data-seat="' + ev.seat + '"] .meta .num');
    M.U.counts[ev.seat]--; if (num) num.textContent = M.U.counts[ev.seat];
    var dur = ev.seat === 0 ? ms('throwMe') : ms('throwBot');
    DW.sfx.play(hard ? 'card_play_hard' : 'card_play', dur * 0.86);
    if (!from) return sleep(dur);
    var anim = DW.throwCard(M.el, from, pos, rot, imgId(ev.card), { duration: dur, flip: ev.seat !== 0 });
    if (hc) hc.style.visibility = 'hidden';
    return anim.finished.catch(function () { });
  }

  // ---------- «كشف» ----------
  function trickNo(M, k) { return Math.floor(k / M.G.players) + 1; }
  function ledOf(M, p) { return p.follow || (C.isJoker(p.card) ? M.G.trump : C.suit(p.card)); }
  function playIndex(M, seat, t) {
    for (var k = 0; k < M.G.plays.length; k++) if (M.G.plays[k].seat === seat && trickNo(M, k) === t) return k;
    return -1;
  }
  function openAccuse(M) {
    var G = M.G;
    if (M.dead || M.busy || G.settled || (G.phase !== 'play' && G.phase !== 'review')) return;
    clearTimeout(M.timer); M.thinking = -1; // the table waits while you point
    var plays = {}, hands = null;
    G.plays.forEach(function (p, k) {
      var x = { t: trickNo(M, k), led: ledOf(M, p), c: imgId(p.card) };
      if (p.follow === null && C.isJoker(p.card)) { x.noProof = true; x.reason = 'فتح بالجوكر وهو ممنوع'; } // a joker lead needs no proof
      (plays[p.seat] = plays[p.seat] || []).push(x);
    });
    if (G.phase === 'review') { hands = {}; G.revealed.forEach(function (h, s) { hands[s] = h.map(imgId); }); }
    DW.sfx.play('ui_click');
    DW.ui.showAccuse({ plays: plays, hands: hands }, function (sel) {
      var i = playIndex(M, sel.against, sel.play.t), p = M.G.plays[i], a = { play: i, round: M.G.round };
      if (!(p.follow === null && C.isJoker(p.card))) { // a joker lead needs no proof
        if (sel.proof.t) a.proof = playIndex(M, sel.against, sel.proof.t);
        else a.proofCard = M.G.revealed[sel.against].filter(function (c) { return imgId(c) === sel.proof.c; })[0];
      }
      DW.sfx.play('accuse_call');
      if (!act(M, 0, { accuse: a })) { toast(M, 'هالكشف **ما ينقبل** — اختر ورقة الغش ودليل بعدها'); resume(M); }
    }, function () { resume(M); });
  }
  function resume(M) { if (!M.busy && !M.dead && M.G.phase === 'play') next(M); }
  // Bots call what they can prove, after a human pause. One pending call at a time. The call is worked out again
  // when the pause ends: by then another call may have settled the round, or a new round may have been dealt.
  function botCalls(M) {
    var G = M.G;
    if (M.net || M.dead || M.botCall || G.settled || (G.phase !== 'play' && G.phase !== 'review')) return;
    for (var s = 1; s < G.players; s++) {
      if (!BOT.accuse(game.view(G, s))) continue;
      var fire = function (seat) {
        return function () {
          if (M.dead) return;
          if (M.busy || DW.ui.open === 'accuse') { M.botCall = setTimeout(fire(seat), 400); return; }
          M.botCall = 0;
          var now = BOT.accuse(game.view(M.G, seat)); // still provable, in this round, not settled?
          if (now && act(M, seat, now)) DW.sfx.play('accuse_call');
          else botCalls(M);
        };
      };
      M.botCall = setTimeout(fire(s), 1000 + Math.random() * 2000);
      return;
    }
  }
  function tryNext(M) {
    M.wantNext = true;
    if (M.dead || M.G.phase !== 'review') return;
    if (M.busy || M.botCall || DW.ui.open === 'accuse' || DW.ui.open === 'verdict') { setTimeout(function () { if (M.wantNext) tryNext(M); }, 300); return; }
    M.wantNext = false;
    if (M.net && M.G.turn !== 0) { toast(M, 'بانتظار **' + name(M, M.G.turn) + '** يوزّع الجولة الجاية'); return; }
    act(M, M.G.turn, { next: true });
  }
  function verdict(M, ev) {
    var R = reduced(), G = M.G, plays = G.plays, t = trickNo(M, ev.play);
    var p = plays[ev.play], data = {
      by: ev.by, against: ev.against, correct: ev.correct,
      play: { t: t, c: imgId(ev.card), led: ledOf(M, p) },
      proof: ev.proof != null ? { c: imgId(plays[ev.proof].card), t: trickNo(M, ev.proof) }
        : ev.proofCard ? { c: imgId(ev.proofCard), t: null } : null, // joker lead: no proof card, the reason shows instead
      reason: ev.proof == null && !ev.proofCard ? 'فتح بالجوكر وهو ممنوع' : '',
      points: { team: ev.points[0] > 0 ? 0 : 1, value: Math.max(ev.points[0], ev.points[1]) }
    };
    if (ev.correct) M.caught[ev.against] = true;
    M.wantNext = false;
    log(M, name(M, ev.by) + ' كشف على ' + name(M, ev.against) + ': ' + (ev.correct ? 'صح' : 'غلط'));
    var wait = ev.by === 0 ? Promise.resolve() : new Promise(function (res) { // others: the call opens, then the cards turn
      DW.ui.showAccusing(ev.by, ev.against);
      setTimeout(function () { DW.ui.hide('accusing'); res(); }, ms('accusing'));
    });
    return wait.then(function () {
      render(M);
      DW.sfx.play('reveal_card');
      DW.sfx.play(ev.correct ? 'verdict_caught' : 'verdict_wrong', R ? 0 : 1100); // with the stamp
      return new Promise(function (res) { DW.ui.showVerdict(data, res); });
    });
  }

  // ---------- engine events -> animation steps ----------
  function on(M, ev, nextEv) {
    var U = M.U, R = reduced();
    switch (ev.type) {
      case 'bid':
        U.bidding.said[ev.seat] = ev.pass ? 'pass' : ev.bid;
        if (!ev.pass) U.bidding.high = { seat: ev.seat, value: ev.bid };
        log(M, name(M, ev.seat) + (ev.pass ? ': طاف' : ': ' + DW.bidLabel(ev.bid, ev.malzoom && ev.bid === 5)));
        DW.sfx.play(ev.seat === 0 ? 'ui_click' : 'message_pop');
        render(M);
        return sleep(ms('bidStep'));
      case 'contract':
        U.bid = { seat: ev.seat, value: ev.bid, forced: ev.malzoom }; U.bidding = null;
        render(M);
        toast(M, ev.malzoom ? name(M, ev.seat) + ' **ملزوم** بخمسة' :
          (ev.seat === 0 ? 'طلبت' : name(M, ev.seat) + ' طلب') + ' **' + DW.bidLabel(ev.bid) + '**');
        log(M, 'الطلب: ' + name(M, ev.seat) + ' ' + (ev.malzoom ? 'ملزوم' : DW.bidLabel(ev.bid)));
        return sleep(ms('contract'));
      case 'trump':
        U.trump = ev.suit; U.hand = sortHand(U.hand, ev.suit);
        render(M);
        toast(M, 'الحكم **' + DW.suitName(ev.suit) + '**', ev.suit);
        log(M, 'الحكم ' + DW.suitName(ev.suit));
        DW.sfx.play('card_pick');
        return sleep(ms('trump'));
      case 'play': {
        var lead = leadOf(U.trick, U.trump);
        var ruff = !!lead && lead !== U.trump && C.suit(ev.card) === U.trump;
        var hard = C.isJoker(ev.card) || ruff || (nextEv && nextEv.type === 'trick-won' && nextEv.seat === ev.seat);
        return throwCard(M, ev, hard).then(function () {
          if (ev.seat === 0) U.hand.splice(U.hand.indexOf(ev.card), 1);
          U.trick.push({ seat: ev.seat, card: ev.card, void: ev.void });
          render(M);
          if (ev.void) toast(M, 'الجوكر **انحرق** — ما له قيمة بهاللمّة');
          return sleep(ms('afterPlay'));
        });
      }
      case 'trick-won':
        U.best = ev.seat; render(M);
        return sleep(ms('trickRest')).then(function () {
          return new Promise(function (res) {
            if (M.dead) return res();
            DW.sfx.play('trick_collect');
            DW.sweepTrick(M.el, DW.posOf(M.st, ev.seat), res, ms('sweep'));
            setTimeout(res, 2000);
          });
        }).then(function () {
          U.best = null; U.trick = []; U.tricks = ev.tricks.slice();
          render(M);
          pulse(M.el.querySelector('.score .team.' + (ev.team === 0 ? 'us' : 'them') + ' .tk .num'));
          DW.sfx.play('score', 40);
          toast(M, '**' + (ev.team === 0 ? 'أكلة لنا' : 'أكلة لهم') + '** — ' + (ev.seat === 0 ? 'أنت أخذتها' : name(M, ev.seat) + ' أخذها'));
          log(M, (ev.team === 0 ? 'أكلة لنا' : 'أكلة لهم') + ' (' + ev.tricks[0] + '–' + ev.tricks[1] + ')');
          return sleep(ms('afterSweep'));
        });
      case 'bid-decided':
        M.decided = ev;
        return sleep(ms('decided'));
      case 'kout':
        M.kout = true;
        return null;
      case 'accuse':
        return verdict(M, ev);
      case 'round-end': { // the sheet stays up through the review window; «الجولة الجاية» sends {next}
        var data = { bidder: ev.bidder, bid: ev.bid, forced: ev.malzoom, made: ev.made, kout: !!M.kout,
          tricks: ev.tricks, points: ev.points, totals: ev.scores, target: M.G.target, accuseLeft: M.G.settled ? 0 : 12 };
        tally(M, ev.bidder % 2, ev.made, !!M.kout, ev.points);
        M.kout = false;
        U.scores = ev.scores.slice(); U.trick = []; U.best = null; render(M);
        log(M, 'نهاية الجولة: لنا +' + ev.points[0] + '، لهم +' + ev.points[1]);
        DW.sfx.play(ev.points[0] > 0 ? 'win_round' : 'lose_round');
        DW.ui.showRoundEnd(data, function () { tryNext(M); }, M.el, function () { openAccuse(M); });
        return sleep(ms('roundSheet'));
      }
      case 'deal':
        M.caught = {};
        return dealAnim(M);
      case 'game-over':
        DW.sfx.play(ev.winner === 0 ? 'win_round' : 'lose_round', 200);
        return new Promise(function (res) {
          DW.ui.showMatchOver({ winner: ev.winner, totals: ev.scores, target: M.G.target, stats: statRows(M, 'كوّت'), series: series(M, ev.winner) },
            function () { res(); M.hooks.onAgain(); }, function () { res(); M.hooks.onExit(); });
        });
    }
    return null;
  }

  // End-of-match numbers: what this screen saw (online: since it joined). team 0 = mine, team = seat % 2.
  function tally(M, team, made, kout, pts) {
    var t = M.tally = M.tally || { won: [0, 0], made: [0, 0], broke: [0, 0], kout: [0, 0] };
    t[made ? 'made' : 'broke'][team]++; if (kout) t.kout[team]++;
    if (pts[0] !== pts[1]) t.won[pts[0] > pts[1] ? 0 : 1]++;
  }
  function statRows(M, koutWord) {
    var t = M.tally; if (!t) return null;
    return [['جولات كسبوها', t.won[0], t.won[1]], ['طلبات جابوها', t.made[0], t.made[1]], ['طلبات انكسرت', t.broke[0], t.broke[1]], [koutWord, t.kout[0], t.kout[1]]];
  }
  function series(M, winner) {
    var n = M.G.players, names = [], g = [{ label: 'لنا', seats: [], mine: true }, { label: 'لهم', seats: [] }];
    for (var s = 0; s < n; s++) { names.push(s === 0 ? 'me' : (M.names || NAMES[n])[s]); g[s % 2].seats.push(s); }
    return DW.ui.series('kout', names, g, winner);
  }

  function act(M, seat, mv) { // true when the engine took the move
    if (M.net) { // online: the host's engine decides; its snapshot brings the result
      if (M.dead || seat !== 0 || M.netWait) return false;
      M.netWait = true; clearTimeout(M.timer); clearToast(M);
      M.net.send(mv);
      return true;
    }
    if (M.dead || M.busy) return false;
    var r = game.apply(M.G, seat, mv);
    if (r.error) { console.warn('kout: move refused', seat, JSON.stringify(mv), r.error); return false; }
    clearTimeout(M.timer);
    M.busy = true; M.thinking = -1; M.U.turn = -1; M.G = r.state;
    if (seat === 0) clearToast(M); // «دورك» is over
    var dots = M.el.querySelector('.seat .think'); if (dots) dots.parentNode.removeChild(dots); // the bot has decided
    var p = Promise.resolve();
    r.events.forEach(function (ev, i) { p = p.then(function () { if (!M.dead) return on(M, ev, r.events[i + 1]); }); });
    p.then(function () {
      if (M.dead) return;
      M.busy = false;
      if (game.isOver(M.G)) return;
      syncU(M); next(M); botCalls(M);
    }).catch(function (e) { console.error(e); });
    return true;
  }

  function next(M) {
    if (M.dead || game.isOver(M.G)) return;
    var G = M.G, seat = game.current(G);
    if (G.phase === 'review') { M.U.turn = -1; M.thinking = -1; render(M); return; } // waiting on the round sheet
    M.U.turn = seat;
    M.deadline = Date.now() + (seat === 0 ? TURN_S : BOT_TURN_S) * 1000;
    if (seat !== 0 || M.auto) { // a bot: thinking dots, then a human-like pause (M.auto: browser tests play my seat too)
      M.thinking = seat; render(M);
      if (M.net) return;
      var wait = G.phase === 'play' ? ms('botPlay') + Math.random() * 300 + (M.U.trick.length ? 0 : ms('botFirst'))
                                     : ms('botBid') + Math.random() * 300;
      M.timer = setTimeout(function () {
        if (!M.dead) act(M, seat, BOT.chooseMove(game.view(G, seat), game.legalMoves(G, seat), M.botRng));
      }, wait);
      return;
    }
    M.thinking = -1; render(M);
    DW.sfx.play('your_turn');
    if (G.phase === 'bid') DW.ui.showBid(M.st, function (v) { act(M, 0, v === 'pass' ? { pass: true } : { bid: v }); });
    else if (G.phase === 'trump') {
      var cnt = {};
      G.hands[0].forEach(function (c) { if (!C.isJoker(c)) cnt[C.suit(c)] = (cnt[C.suit(c)] || 0) + 1; });
      DW.ui.showTrump(function (s) { act(M, 0, { trump: s }); }, cnt);
    } else {
      var lead = leadOf(M.U.trick, M.U.trump);
      toast(M, '**دورك**' + (lead ? ' — نزّل من ' + DW.suitName(lead) + ' إذا عندك' : ''), lead || null);
    }
    M.timer = setTimeout(function () { // out of time: the bot plays for you, as it will online
      if (M.dead || M.busy) return;
      DW.ui.hide('bid'); DW.ui.hide('trump');
      toast(M, 'خلص وقتك — لعبنا عنك');
      act(M, 0, BOT.chooseMove(myView(M), myLegal(M), M.botRng));
    }, TURN_S * 1000);
  }

  function bindInput(M) {
    M.el.onpointerdown = function (e) { M.pointer = e.pointerType; };
    M.el.onmouseover = function (e) {
      var hc = e.target.closest && e.target.closest('.hand .hc.ok');
      if (hc && hc !== M.hover) DW.sfx.play('ui_hover');
      M.hover = hc;
    };
    M.el.onclick = function (e) {
      var a = e.target.closest('[data-act]');
      if (a) {
        var k = a.getAttribute('data-act');
        if (k === 'sound' || k === 'gear' || k === 'rules') return; // app.js handles these
        if (k === 'leave') { M.hooks.onExit(); return; }
        if (k === 'accuse') { openAccuse(M); return; }
        if (k === 'chat') { M.chat.open = !M.chat.open; M.chat.unread = 0; M.reactOpen = false; }
        if (k === 'react') M.reactOpen = !M.reactOpen;
        DW.sfx.play('ui_click');
        if (!M.busy) render(M);
        return;
      }
      var r = e.target.closest('.react-tray button');
      if (r && M.net) { M.reactOpen = false; M.net.chat(r.textContent, 'react'); if (!M.busy) render(M); return; }
      if (r) {
        var b = M.bubble = { seat: 0, text: r.textContent }; M.reactOpen = false;
        DW.sfx.play('message_pop');
        if (!M.busy) render(M);
        setTimeout(function () { if (M.bubble === b) { M.bubble = null; var e2 = M.el.querySelector('.seat.p0 .bubble'); if (e2) e2.parentNode.removeChild(e2); } }, 2600);
        return;
      }
      var hc = e.target.closest('.hand .hc');
      if (!hc || M.busy || M.U.turn !== 0 || M.G.phase !== 'play') return;
      var id = hc.getAttribute('data-c'), card = M.U.hand.filter(function (c) { return imgId(c) === id; })[0];
      if (!card) return;
      var cheat = K.ruleCards(M.G, 0, M.G.hands[0]).indexOf(card) < 0;
      if ((M.pointer === 'touch' || cheat) && !hc.classList.contains('sel')) { // touch, or a card the rules forbid: first tap lifts
        [].forEach.call(M.el.querySelectorAll('.hand .hc.sel'), function (x) { x.classList.remove('sel'); });
        hc.classList.add('sel'); DW.sfx.play('card_pick');
        if (cheat) toast(M, 'هذي الورقة **غش** — إذا نزّلتها ينقدر يكشفونك. دق عليها مرة ثانية لو متأكد');
        return;
      }
      act(M, 0, { card: card });
    };
  }

  DW.koutTable = {
    // opts: {players: 4|6, target: 51|71|101, test?: {scores:[us, them], auto} (browser tests only)}; hooks: {onExit(), onAgain()}
    start: function (el, opts, hooks) {
      var seed = (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
      var M = { el: el, hooks: hooks, G: game.create({ players: opts.players, target: opts.target }, seed), seed: seed,
        botRng: DW.rng.make(seed ^ 0x9E3779B9), tilt: {}, toast: null, bubble: null, reactOpen: false,
        chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: true, dead: false, timer: 0, deadline: 0,
        caught: {}, botCall: 0, wantNext: false };
      M.names = NAMES[opts.players].slice(); if (DW.player) M.names[0] = DW.player.name(); // seat 0 = the player's own name
      if (opts.test) { if (opts.test.scores) M.G.scores = opts.test.scores.slice(); M.auto = !!opts.test.auto; } // browser tests only
      DW.ui.hide();
      if (DW.preloadCards) DW.preloadCards();
      bindInput(M);
      syncU(M);
      dealAnim(M).then(function () { if (!M.dead) { M.busy = false; syncU(M); next(M); } });
      return M;
    },
    // Online: net = {send(move), chat(text, kind), names[], bots[], G, legal, view, fresh, events}; my seat is 0 in G.
    startNet: function (el, net, hooks) {
      var M = { el: el, hooks: hooks, net: net, G: net.G, botRng: DW.rng.make((Date.now() >>> 0) ^ 0x51ED), tilt: {}, toast: null,
        bubble: null, reactOpen: false, chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: false, dead: false, timer: 0,
        deadline: 0, caught: {}, botCall: 0, wantNext: false, names: net.names, bots: net.bots, offline: net.offline,
        netLegal: net.legal, netView: net.view, netQ: Promise.resolve() };
      DW.ui.hide();
      if (DW.preloadCards) DW.preloadCards();
      bindInput(M);
      DW.koutTable.feed(M, net.G, net.events, net.legal, net.view, net.fresh);
      return M;
    },
    // A room snapshot (already rotated so my seat is 0): animate its events, or redraw at once when fresh (a gap or a join).
    feed: function (M, G, events, legal, view, fresh) {
      M.netQ = M.netQ.then(function () {
        if (M.dead) return;
        M.netLegal = legal; M.netView = view; M.netWait = false;
        var start = events && events[0] && events[0].type === 'start';
        clearTimeout(M.timer); M.thinking = -1;
        M.G = G;
        if (start) { M.busy = true; M.caught = {}; return dealAnim(M).then(function () { M.busy = false; if (!M.dead) { syncU(M); next(M); } }); }
        if (fresh || !events || !events.length) { syncU(M); render(M); next(M); return; }
        M.busy = true; M.U.turn = -1;
        var dots = M.el.querySelector('.seat .think'); if (dots) dots.parentNode.removeChild(dots);
        var p = Promise.resolve();
        events.forEach(function (ev, i) { p = p.then(function () { if (!M.dead) return on(M, ev, events[i + 1]); }); });
        return p.then(function () { M.busy = false; if (M.dead || game.isOver(M.G)) return; syncU(M); next(M); });
      }).catch(function (e) { console.error(e); });
    },
    refresh: function (M) { if (!M.busy && !M.dead) render(M); },
    names: function (M, names, bots, offline) { M.names = names; M.bots = bots; M.offline = offline; if (!M.busy && !M.dead) render(M); },
    rejected: function (M, reason) { // the host refused my move: say so and give the turn back
      M.netWait = false;
      if (M.dead || M.busy) return;
      toast(M, reason === 'stale' ? 'اللعب تغيّر — حاول مرة ثانية' : 'الحركة **ما انقبلت**');
      next(M);
    },
    log: function (M, seat, text) { M.chat.msgs.push({ seat: seat, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; if (!M.busy) render(M); },
    bubble: function (M, seat, text) {
      var b = M.bubble = { seat: seat, text: text };
      DW.sfx.play('message_pop');
      if (!M.busy) render(M);
      setTimeout(function () { if (M.bubble === b) { M.bubble = null; if (!M.busy && !M.dead) render(M); } }, 2600);
    },
    stop: function (M) {
      M.dead = true; clearTimeout(M.timer); clearTimeout(M.dealPaint); clearTimeout(M.botCall); DW.ui.hide();
      var l = document.querySelector('.fly-layer'); if (l) l.innerHTML = '';
      M.el.onclick = M.el.onmouseover = M.el.onpointerdown = null;
    }
  };
})(window);
