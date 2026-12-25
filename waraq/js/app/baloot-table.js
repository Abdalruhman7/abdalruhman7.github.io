// Baloot table controller: engine (js/games/baloot.js) + bots -> the designer's table (design/table.js, Baloot API)
// with animations and sounds. You are seat 0 (team 0, partner seat 2), bots sit everywhere else.
// Same build as js/app/kout-table.js: the table shows a UI model `M.U`; each move's engine events step it forward one
// animation at a time, then M.U is rebuilt from the engine (syncU), so the screen never drifts from the rules.
// render() rebuilds the table's DOM, so it is only called between animations.
(function (root) {
  var DW = root.DW, K = DW.baloot, C = DW.cards, game = DW.engine.games.baloot, BOT = DW.bot.baloot.medium;
  var NAMES = ['ماردوك', 'سالم', 'بو خالد', 'نوف'];
  var TURN_S = 30, BOT_TURN_S = 20, ACCUSE_S = 12;
  // Pacing (ms; second column = reduced motion): kout-table.js's T table (owner-approved), copied as is, plus three
  // Baloot-only steps (buyFly, double, shown, declare). Keep the shared keys in step with kout-table.js.
  var PACE = {
    shuffle: [600, 300], dealGap: [28, 14], dealFly: [300, 170], dealSettle: [360, 160], fanIn: [320, 140],
    throwMe: [240, 180], throwBot: [360, 180], afterPlay: [70, 40],
    botPlay: [350, 300], botFirst: [120, 0], botBid: [400, 300],
    bidStep: [260, 150], contract: [480, 300], trump: [520, 300], decided: [180, 100],
    trickRest: [550, 350], sweep: [320, 180], afterSweep: [220, 120], roundSheet: [200, 100], accusing: [1000, 500], toast: [2000, 2000],
    buyFly: [420, 0], double: [1100, 400], shown: [700, 300], declare: [500, 250]
  };
  var DBL = { 2: 'double', 3: 'three', 4: 'four', 5: 'qahwa' }, DBL_AR = { double: 'دبل', three: 'ثري', four: 'فور', qahwa: 'قهوة' }, DBL_UI = { 1: 0, 2: 2, 3: 3, 4: 4, 5: 'qahwa' };
  var PJ_AR = { sira: 'سرا', fifty: 'خمسين', hundred: 'مية', '400': 'أربعمية' };
  var CALL_AR = { sun: 'صن', hokm: 'حكم', ashkal: 'أشكل', pass: 'بس', kawesh: 'كوش' };
  var last = null, NM = null; // NM: online seat names (my seat = 0)

  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function ms(k) { return PACE[k][reduced() ? 1 : 0]; }
  function sleep(t) { return new Promise(function (r) { setTimeout(r, t); }); }
  function imgId(c) { return c.slice(1) + c[0]; } // engine "H10" -> file "10H"
  function box(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }
  function name(s) { return s === 0 ? 'أنت' : (NM || NAMES)[s]; }
  function said(s, text) { return s === 0 ? text : (NM || NAMES)[s] + ': ' + text; }
  // Online (M.net): M.G is rebuilt from the room's views (my seat = 0); my view and legal moves come from the host.
  function myView(M) { return M.net ? M.netView : game.view(M.G, 0); }
  function myLegal(M) { return M.net ? M.netLegal || [] : game.legalMoves(M.G, 0); }
  function teamWord(t) { return t === 0 ? 'لنا' : 'لهم'; }

  function isRed(s) { return s === 'H' || s === 'D'; }
  // Trump suit first, colours alternating, strong to weak inside a suit (by the mode's own order).
  function sortHand(hand, mode, trump) {
    var t = mode === 'hokm' ? trump : null, rest = ['S', 'H', 'C', 'D'].filter(function (s) { return s !== t; }), seq = t ? [t] : [];
    while (rest.length) {
      var lst = seq[seq.length - 1], i = 0;
      for (var j = 0; j < rest.length; j++) if (!lst || isRed(rest[j]) !== isRed(lst)) { i = j; break; }
      seq.push(rest.splice(i, 1)[0]);
    }
    var ctx = { mode: mode, trump: trump };
    function key(c) { return seq.indexOf(C.suit(c)) * 200 - K.power(c, ctx, C.suit(c)); }
    return hand.slice().sort(function (a, b) { return key(a) - key(b); });
  }

  // ---------- UI model <-> engine ----------
  function contractOf(G) { return G.mode ? { mode: G.mode, suit: G.trump, buyer: G.buyer, double: DBL_UI[G.level], locked: G.locked } : null; }
  function syncU(M) {
    var G = M.G, said = {};
    if (G.phase === 'bid') G.bids.forEach(function (b) { if (b.round === G.bidRound) said[b.seat] = b.bid === 'hokm' && b.suit ? 'hokm2' : b.bid; });
    M.U = {
      counts: G.hands.map(function (h) { return h.length; }), hand: sortHand(G.hands[0], G.mode, G.trump),
      trick: G.trick.map(function (t) { return { seat: t.seat, card: t.card }; }),
      tricks: G.tricks.slice(), raw: G.raw.slice(), scores: G.scores.slice(), dealer: G.dealer, turn: game.current(G), best: null,
      buyCard: G.phase === 'bid' ? G.buyCard : null, contract: contractOf(G),
      bidding: G.phase === 'bid' ? { round: G.bidRound, said: said } : null,
      shown: G.shown ? shownOf(G, M) : null
    };
  }
  // G.shown: compared after trick 1 (team, top, beaten); its list grows in trick 2 as each winner shows his own on his turn
  // shown cards stay PJ_SHOW_MS from when that player put them down (M.pjAt), then go (owner 2026-12-06: about 5 s)
  var PJ_SHOW_MS = 5000;
  function shownOf(G, M) {
    var by = {}, top = G.shown.top, lost = G.shown.beaten[0], at = M.pjAt || {};
    G.shown.list.forEach(function (p) {
      if (!at[p.seat] || Date.now() - at[p.seat] > PJ_SHOW_MS) return;
      (by[p.seat] = by[p.seat] || []).push({ name: PJ_AR[p.type], cards: p.cards.map(imgId) });
    });
    var text = 'المشاريع **' + teamWord(G.shown.team) + '**' + (!lost ? '' : lost.type === top ? ' — ' + PJ_AR[top] + ' بـ' + PJ_AR[lost.type] + '، والأعلى ورقة يغلب'
      : ' — ال' + PJ_AR[top] + ' أعلى من ال' + PJ_AR[lost.type]);
    return { shown: by, result: G.plays.length < 8 ? { team: G.shown.team, text: text } : null };
  }
  // the strongest project's own sound: the bigger the project, the bigger the hit
  function projSound(types, delay) {
    var best = ['400', 'hundred', 'fifty', 'sira'].filter(function (t) { return types.indexOf(t) >= 0; })[0];
    DW.sfx.play(best ? 'project_' + best : 'message_pop', delay || 0);
  }
  function myCalls(M) { // the dock's buttons from the engine's moves
    return myLegal(M).map(function (m) { return m.suit ? 'hokm2' : m.bid; });
  }
  function view(M) { // the designer's state shape (design/table.js header)
    var G = M.G, U = M.U;
    var legal = U.turn === 0 && G.phase === 'play' && !M.busy ? K.ruleCards(G, 0, G.hands[0]) : [];
    var st = {
      kind: 'baloot', game: 'البلوت', room: 'بلوت', n: 4, me: 0, target: K.TARGET,
      players: (NM || NAMES).map(function (nm, i) {
        return { name: nm, av: nm.charAt(0), avc: i + 1, team: i % 2, cards: U.counts[i], bot: M.bots ? !!M.bots[i] : i !== 0, off: !!(M.offline && M.offline[i]), thinking: M.thinking === i, caught: !!M.caught[i] };
      }),
      turn: U.turn, turnTime: U.turn === 0 ? TURN_S : BOT_TURN_S, turnDeadline: M.deadline,
      buyCard: U.buyCard ? imgId(U.buyCard) : null, contract: U.contract, scores: U.scores, tricks: U.tricks,
      abnat: U.raw, // Baloot always counts card points (أبناط), also while buying
      hand: U.hand.map(function (c) { return { c: imgId(c), ok: legal.indexOf(c) >= 0 }; }),
      trick: U.trick.map(function (t) { return { seat: t.seat, c: imgId(t.card), r: M.tilt[t.card] || 0 }; }),
      best: U.best != null ? U.best : U.trick.length ? U.trick[K.trickWinner(U.trick, G)].seat : null,
      toast: null, muted: DW.sfx.muted, bubble: M.bubble, chat: M.chat, reactOpen: M.reactOpen
    };
    if (U.bidding) st.bidding = { round: U.bidding.round, said: U.bidding.said, allowed: U.turn === 0 ? myCalls(M) : [] };
    var eka = ekaCards(M);
    st.projects = { canDeclare: canDeclare(M), canBaloot: false, canEka: eka.length > 0, ekaOn: !!M.eka && eka.length > 0, shown: U.shown && U.shown.shown, result: U.shown && U.shown.result };
    st.cheat = { canAccuse: G.phase === 'play' && !G.settled && G.plays.length > 0 };
    return st;
  }
  // «إكّة»: my lead in hokm with a non-ace side card that is the highest left (the engine offers {card, eka:true})
  function ekaCards(M) {
    if (M.U.turn !== 0 || M.G.phase !== 'play' || M.busy) return [];
    return myLegal(M).filter(function (m) { return m.eka; }).map(function (m) { return m.card; });
  }
  function canDeclare(M) { var G = M.G; return G.phase === 'play' && G.plays.length < 4 && !!G.avail && G.avail[0].length > 0 && G.hands[0].length === 8; }
  function render(M) {
    if (M.dead) return;
    M.st = view(M);
    var keep = M.el.querySelector('.toast');
    DW.renderTable(M.st, M.el);
    if (keep && !keep.isConnected && M.toast && !DW.ui.open && !M.reactOpen) M.el.querySelector('.tbl').appendChild(keep);
    if (DW.app) DW.app.decorate(M.el);
  }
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
  function bubble(M, seat, text) {
    var b = M.bubble = { seat: seat, text: text };
    setTimeout(function () { if (M.bubble === b) { M.bubble = null; var e = M.el.querySelector('.seat[data-seat="' + seat + '"] .bubble'); if (e) e.parentNode.removeChild(e); } }, 2200);
  }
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
  // ev = the engine's deal event. Stage 1: shuffle, 5 each, then the buy card. Stage 2: the rest after the buy.
  function dealAnim(M, ev) {
    var G = M.G, U = M.U, R = reduced(), first = ev.stage === 1;
    var full = G.hands.map(function (h) { return h.length; }), hand = sortHand(G.hands[0], G.mode, G.trump);
    var got = full.map(function (n, s) { return first ? 0 : n - ev.order.filter(function (x) { return x === s; }).length; });
    U.counts = got.slice(); U.turn = -1; M.thinking = -1; M.deadline = 0;
    if (first) { U.hand = []; U.buyCard = null; U.bidding = null; U.contract = null; U.raw = [0, 0]; U.tricks = [0, 0]; }
    var shown = got.slice(); // what the counters show while cards fly: never above the engine's count, never from a stopped match
    render(M);
    if (first) log(M, 'جولة جديدة — ' + name(G.dealer) + ' يوزّع');
    var layer = flyLayer(), w = cardWidth(M), from = box(M.el.querySelector('.seat[data-seat="' + G.dealer + '"] .av'));
    var deck = [0, 1, 2].map(function (i) { return backImg(layer, { x: from.x + i * 2, y: from.y - i * 2 }, w); });
    var shuffleMs = first ? (R ? ms('shuffle') : Math.max(ms('shuffle'), Math.min(900, (DW.sfx.duration('shuffle') || 900) * .7))) : 0;
    if (first) {
      deck.forEach(function (c, i) {
        c.animate([{ transform: 'rotate(0)' }, { transform: 'translateX(' + (i - 1) * 10 + 'px) rotate(' + (i - 1) * 9 + 'deg)' }, { transform: 'rotate(0)' }],
          { duration: 300, iterations: Math.max(1, Math.round(shuffleMs / 300)), easing: 'ease-in-out' });
      });
      DW.sfx.play('shuffle');
    }
    return sleep(shuffleMs).then(function () {
      if (M.dead) return;
      var gap = ms('dealGap'), dur = ms('dealFly'), targets = [];
      for (var s = 0; s < 4; s++) targets[s] = box(s === 0 ? M.el.querySelector('.hand') : M.el.querySelector('.seat[data-seat="' + s + '"] .av'));
      targets[0].y -= w * 0.4;
      ev.order.forEach(function (seat, k) {
        setTimeout(function () {
          if (M.dead) return;
          flyBack(layer, from, targets[seat], w, dur, k, seat === 0 ? 1.25 : 0.7).finished.then(function () {
            if (M.dead) return;
            shown[seat] = Math.min(shown[seat] + 1, full[seat]);
            var num = M.el.querySelector('.seat[data-seat="' + seat + '"] .meta .num'); if (num) num.textContent = shown[seat];
          }, function () { });
          if (!R || k % 3 === 0) DW.sfx.play('card_deal');
        }, k * gap);
      });
      return sleep(ev.order.length * gap + dur + 40);
    }).then(function () {
      deck.forEach(function (c) { if (c.parentNode) c.parentNode.removeChild(c); });
      clearTimeout(M.dealPaint); M.dealPaint = 0;
      if (M.dead) return;
      U.counts = full; U.hand = hand;
      render(M); fanIn(M, R);
      return sleep(ms('dealSettle'));
    });
  }

  function throwCard(M, ev, hard) {
    var R = reduced(), pos = DW.posOf(M.st, ev.seat), rot = Math.round(Math.random() * 14 - 7), from, hc;
    M.tilt[ev.card] = rot;
    if (ev.seat === 0) { hc = M.el.querySelector('.hand .hc[data-c="' + imgId(ev.card) + '"]'); from = hc && hc.querySelector('.card'); }
    else from = M.el.querySelector('.seat.p' + pos + ' .av');
    var num = M.el.querySelector('.seat[data-seat="' + ev.seat + '"] .meta .num');
    M.U.counts[ev.seat]--; if (num) num.textContent = M.U.counts[ev.seat];
    var dur = ev.seat === 0 ? ms('throwMe') : ms('throwBot');
    DW.sfx.play(hard ? 'card_play_hard' : 'card_play', dur * 0.86);
    if (!from) return sleep(dur);
    var anim = DW.throwCard(M.el, from, pos, rot, imgId(ev.card), { duration: dur, flip: ev.seat !== 0 });
    if (hc) hc.style.visibility = 'hidden';
    return anim.finished.catch(function () { });
  }

  // ---------- «كشف» (every Baloot call needs a proof: a later card of the same player) ----------
  function trickNo(k) { return Math.floor(k / 4) + 1; }
  function ledOf(M, p, k) { return p.follow || C.suit(M.G.plays[k - k % 4].card); }
  function playIndex(M, seat, t) {
    for (var k = 0; k < M.G.plays.length; k++) if (M.G.plays[k].seat === seat && trickNo(k) === t) return k;
    return -1;
  }
  function openAccuse(M) {
    var G = M.G;
    if (M.dead || M.busy || G.settled || (G.phase !== 'play' && G.phase !== 'review')) return;
    clearTimeout(M.timer); M.thinking = -1;
    var plays = {}, hands = null;
    G.plays.forEach(function (p, k) { (plays[p.seat] = plays[p.seat] || []).push({ t: trickNo(k), led: ledOf(M, p, k), c: imgId(p.card) }); });
    if (G.phase === 'review' && G.revealed.some(function (h) { return h.length; })) { hands = {}; G.revealed.forEach(function (h, s) { hands[s] = h.map(imgId); }); }
    DW.sfx.play('ui_click');
    DW.ui.showAccuse({ plays: plays, hands: hands }, function (sel) {
      var a = { round: M.G.round, play: playIndex(M, sel.against, sel.play.t) };
      if (sel.proof && sel.proof.t) a.proof = playIndex(M, sel.against, sel.proof.t);
      else if (sel.proof) a.proofCard = M.G.revealed[sel.against].filter(function (c) { return imgId(c) === sel.proof.c; })[0];
      DW.sfx.play('accuse_call');
      if (!act(M, 0, { accuse: a })) { toast(M, 'هالكشف **ما ينقبل** — اختر ورقة الغش ودليل نزّله بعدها'); resume(M); }
    }, function () { resume(M); });
  }
  function resume(M) { if (!M.busy && !M.dead && M.G.phase === 'play') next(M); }
  function botCalls(M) {
    var G = M.G;
    if (M.net || M.dead || M.botCall || G.settled || (G.phase !== 'play' && G.phase !== 'review')) return;
    for (var s = 1; s < 4; s++) {
      if (!BOT.accuse(game.view(G, s))) continue;
      var fire = function (seat) {
        return function () {
          if (M.dead) return;
          if (M.busy || DW.ui.open === 'accuse') { M.botCall = setTimeout(fire(seat), 400); return; }
          M.botCall = 0;
          var now = BOT.accuse(game.view(M.G, seat)); // decided when sent: still provable, in this round, not settled?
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
    if (M.net && M.G.turn !== 0) { toast(M, 'بانتظار **' + name(M.G.turn) + '** يوزّع الجولة الجاية'); return; }
    act(M, M.G.turn, { next: true });
  }
  function verdict(M, ev) {
    var R = reduced(), plays = M.G.plays, p = plays[ev.play];
    var data = { by: ev.by, against: ev.against, correct: ev.correct,
      play: { t: trickNo(ev.play), c: imgId(ev.card), led: ledOf(M, p, ev.play) },
      proof: ev.proof != null ? { c: imgId(plays[ev.proof].card), t: trickNo(ev.proof) } : { c: imgId(ev.proofCard), t: null },
      points: { team: ev.points[0] > 0 ? 0 : 1, value: Math.max(ev.points[0], ev.points[1]) } };
    if (ev.correct) M.caught[ev.against] = true;
    M.wantNext = false;
    log(M, name(ev.by) + ' كشف على ' + name(ev.against) + ': ' + (ev.correct ? 'صح' : 'غلط'));
    var wait = ev.by === 0 ? Promise.resolve() : new Promise(function (res) {
      DW.ui.showAccusing(ev.by, ev.against);
      setTimeout(function () { DW.ui.hide('accusing'); res(); }, ms('accusing'));
    });
    return wait.then(function () {
      render(M);
      DW.sfx.play('reveal_card');
      DW.sfx.play(ev.correct ? 'verdict_caught' : 'verdict_wrong', R ? 0 : 1100);
      return new Promise(function (res) { DW.ui.showVerdict(data, res); });
    });
  }
  function doubleData(M, me) {
    var G = M.G, nx = G.phase === 'double' ? DBL_UI[G.level + 1] : null;
    return { mode: G.mode, chain: M.chain.slice(), next: G.mode === 'sun' && G.level > 1 ? null : nx, me: me,
      askLock: G.mode === 'hokm' && (G.level === 1 || G.level === 3) };
  }

  // ---------- engine events -> animation steps ----------
  function on(M, ev, nextEv) {
    var U = M.U, R = reduced();
    switch (ev.type) {
      case 'deal':
        if (ev.stage === 1) { M.caught = {}; M.chain = []; M.declare = null; }
        return dealAnim(M, ev);
      case 'buy-card':
        U.buyCard = ev.card; U.bidding = { round: 1, said: {} }; render(M);
        DW.sfx.play('reveal_card');
        return sleep(ms('bidStep'));
      case 'bid': {
        U.bidding = U.bidding || { round: ev.round, said: {} };
        if (U.bidding.round !== ev.round) U.bidding = { round: ev.round, said: {} };
        U.bidding.said[ev.seat] = ev.suit ? 'hokm2' : ev.bid;
        var txt = ev.suit ? 'حكم ' + DW.suitName(ev.suit) : CALL_AR[ev.bid];
        log(M, said(ev.seat, txt) + (ev.round === 2 ? ' (ثاني)' : ''));
        DW.sfx.play(ev.seat === 0 ? 'ui_click' : 'message_pop');
        render(M);
        return sleep(ms('bidStep'));
      }
      case 'redeal':
        toast(M, ev.reason === 'kawesh' ? '**كوش** — تنعاد التوزيعة' : 'الكل قال بس — **تنعاد التوزيعة**');
        log(M, 'تنعاد التوزيعة');
        return sleep(ms('contract'));
      case 'kawesh':
        log(M, name(ev.seat) + ': كوش');
        return null;
      case 'contract': {
        var buyer = ev.buyer, mode = ev.mode === 'sun' ? 'صن' : 'حكم ' + DW.suitName(ev.trump);
        U.bidding = null;
        render(M);
        return new Promise(function (res) {
          DW.takeBuyCard(M.el, DW.posOf(M.st, buyer), res, R ? 0 : ms('buyFly'));
          setTimeout(res, 1500);
        }).then(function () {
          U.buyCard = null; U.contract = { mode: ev.mode, suit: ev.trump, buyer: buyer, double: 0, locked: false };
          if (buyer === 0) { U.hand = sortHand(U.hand.concat([ev.buyCard]), ev.mode, ev.trump); }
          U.counts[buyer]++;
          render(M);
          toast(M, (ev.ashkal ? said(ev.seat, 'أشكل') + ' — ' : '') + (buyer === 0 ? 'اشتريت' : name(buyer) + ' اشترى') + ' **' + mode + '**', ev.trump || null);
          log(M, 'الشراء: ' + name(buyer) + ' ' + mode);
          DW.sfx.play('card_pick');
          return sleep(ms('contract'));
        });
      }
      case 'double': {
        if (ev.name === 'pass') { log(M, said(ev.seat, 'بدون دبل')); return sleep(ms('decided')); }
        M.chain.push({ level: DBL_UI[ev.level], seat: ev.seat, locked: ev.name === 'double' || ev.name === 'four' ? ev.locked : undefined });
        U.contract.double = DBL_UI[ev.level]; U.contract.locked = ev.locked;
        log(M, said(ev.seat, DBL_AR[ev.name]) + (ev.locked ? ' (مقفول)' : ''));
        DW.sfx.play('accuse_call');
        render(M);
        if (ev.seat === 0) return sleep(ms('bidStep'));
        DW.ui.showDouble(doubleData(M, false), null);
        return sleep(ms('double')).then(function () { DW.ui.hide('double'); });
      }
      case 'play-start':
        U.contract = contractOf(M.G); U.hand = sortHand(U.hand, ev.mode, ev.trump);
        render(M);
        if (ev.level > 1) toast(M, 'الجولة **' + ({ 2: 'مدبّلة', 3: 'ثري', 4: 'فور', 5: 'قهوة' })[ev.level] + '**' + (ev.locked ? ' — مقفول' : ''));
        return sleep(ms('afterPlay'));
      case 'projects':
        bubble(M, ev.seat, ev.types.map(function (t) { return PJ_AR[t]; }).join(' + '));
        log(M, said(ev.seat, 'مشروع ' + ev.types.map(function (t) { return PJ_AR[t]; }).join(' + ')));
        projSound(ev.types);
        render(M);
        return sleep(ms('declare'));
      case 'play': {
        var lead = U.trick.length ? C.suit(U.trick[0].card) : null, trump = M.G.mode === 'hokm' ? M.G.trump : null;
        var ruff = !!lead && lead !== trump && C.suit(ev.card) === trump;
        var hard = ruff || (nextEv && nextEv.type === 'trick-won' && nextEv.seat === ev.seat);
        return throwCard(M, ev, hard).then(function () {
          if (ev.seat === 0) U.hand.splice(U.hand.indexOf(ev.card), 1);
          U.trick.push({ seat: ev.seat, card: ev.card });
          render(M);
          if (ev.eka) { bubble(M, ev.seat, 'إكّة'); log(M, said(ev.seat, 'إكّة')); }
          return sleep(ms('afterPlay'));
        });
      }
      case 'baloot':
        bubble(M, ev.seat, 'بلوت!'); render(M);
        toast(M, '**بلوت!** — ' + (ev.seat === 0 ? 'لك' : name(ev.seat)) + ' +2');
        DW.sfx.play('score');
        return sleep(ms('afterSweep'));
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
          U.best = null; U.trick = []; U.tricks = ev.tricks.slice(); U.raw = ev.raw.slice();
          if (ev.tricks[0] + ev.tricks[1] === 2 && U.shown) U.shown.result = null; // the result line goes after trick 2; cards go on their own timer
          render(M);
          pulse(M.el.querySelector('.score .team.' + (ev.team === 0 ? 'us' : 'them') + ' .tk .num'));
          DW.sfx.play('score', 40);
          toast(M, '**' + (ev.team === 0 ? 'أكلة لنا' : 'أكلة لهم') + '** +' + ev.points + (ev.last ? ' (الأرض)' : ''));
          return sleep(ms('afterSweep'));
        });
      case 'projects-won': // compared after trick 1: who takes the projects (cards come out in trick 2)
        M.pjAt = {}; U.shown = shownOf(M.G, M); render(M);
        log(M, U.shown.result.text.replace(/\*\*/g, ''));
        return sleep(ms('decided'));
      case 'projects-shown': // in trick 2, on this player's turn, before his card: the cards go down with the project's sound
        M.pjAt = M.pjAt || {}; M.pjAt[ev.seat] = Date.now();
        U.shown = shownOf(M.G, M); render(M);
        setTimeout(function () { if (!M.dead && M.U.shown) { delete M.U.shown.shown[ev.seat]; render(M); } }, PJ_SHOW_MS + 30);
        DW.sfx.play('reveal_card');
        projSound(ev.list.map(function (p) { return p.type; }), 120);
        log(M, said(ev.seat, 'عرض المشروع: ' + ev.list.map(function (p) { return PJ_AR[p.type]; }).join(' + ')));
        return sleep(ms('shown'));
      case 'accuse':
        return verdict(M, ev);
      case 'round-end': {
        var dash = ['–', '–'], hands = null, pj = ev.projects.slice(), bl = ev.baloot.slice();
        if (ev.points[0] === 0 || ev.points[1] === 0) { // take-all round: show projects and baloot under the team that scores them
          var w = ev.winner, x2 = ev.level > 1 ? 2 : 1;
          pj = [0, 0]; bl = [0, 0];
          pj[w] = ev.kabout >= 0 ? ev.projOwn[w] * x2 : (ev.projects[0] + ev.projects[1]) * x2;
          bl[w] = ev.kabout >= 0 ? ev.baloot[w] : ev.baloot[0] + ev.baloot[1];
        }
        if (ev.hands.some(function (h) { return h.length; })) { hands = {}; ev.hands.forEach(function (h, s) { hands[s] = h.map(imgId); }); }
        var data = { mode: ev.mode, suit: ev.trump, buyer: ev.buyer, made: ev.winner === ev.team, double: DBL_UI[ev.level], locked: M.G.locked,
          kaboot: ev.kabout >= 0 ? ev.kabout : null,
          rows: { abnat: ev.raw, qayd: ev.conv || dash, projects: pj, baloot: bl, points: ev.points },
          totals: ev.scores, target: K.TARGET, hands: hands, accuseLeft: M.G.settled ? 0 : ACCUSE_S };
        tally(M, ev.team, ev.winner === ev.team, ev.kabout, ev.points);
        U.scores = ev.scores.slice(); U.trick = []; U.best = null; U.shown = null; render(M);
        log(M, 'نهاية الجولة: لنا +' + ev.points[0] + '، لهم +' + ev.points[1]);
        DW.sfx.play(ev.points[0] > 0 ? 'win_round' : 'lose_round');
        DW.ui.hide('round');
        DW.ui.showBalootRound(data, function () { tryNext(M); }, function () { openAccuse(M); }, M.el);
        return sleep(ms('roundSheet'));
      }
      case 'game-over':
        DW.sfx.play(ev.winner === 0 ? 'win_round' : 'lose_round', 200);
        return new Promise(function (res) {
          DW.ui.showMatchOver({ winner: ev.winner, totals: ev.scores, target: K.TARGET, stats: statRows(M), series: series(M, ev.winner) },
            function () { res(); M.hooks.onAgain(); }, function () { res(); M.hooks.onExit(); });
        });
    }
    return null;
  }

  // End-of-match numbers: what this screen saw (online: since it joined). team 0 = mine. kabout = the team that took all 8, or -1.
  function tally(M, team, made, kabout, pts) {
    var t = M.tally = M.tally || { won: [0, 0], made: [0, 0], broke: [0, 0], kaboot: [0, 0] };
    t[made ? 'made' : 'broke'][team]++; if (kabout === 0 || kabout === 1) t.kaboot[kabout]++;
    if (pts[0] !== pts[1]) t.won[pts[0] > pts[1] ? 0 : 1]++;
  }
  function statRows(M) {
    var t = M.tally; if (!t) return null;
    return [['جولات كسبوها', t.won[0], t.won[1]], ['شراء نجح', t.made[0], t.made[1]], ['شراء خسر', t.broke[0], t.broke[1]], ['كبوت', t.kaboot[0], t.kaboot[1]]];
  }
  function series(M, winner) {
    var names = [0, 1, 2, 3].map(function (s) { return s === 0 ? 'me' : name(s); });
    return DW.ui.series('baloot', names, [{ label: 'لنا', seats: [0, 2], mine: true }, { label: 'لهم', seats: [1, 3] }], winner);
  }

  function act(M, seat, mv) { // true when the engine took the move
    if (M.net) { // online: the host's engine decides; its snapshot brings the result
      if (M.dead || seat !== 0 || M.netWait || !mv) return false;
      M.netWait = true; clearTimeout(M.timer); clearToast(M);
      M.net.send(mv);
      return true;
    }
    if (M.dead || M.busy) return false;
    var r = game.apply(M.G, seat, mv);
    if (r.error) { console.warn('baloot: move refused', seat, JSON.stringify(mv), r.error); return false; }
    clearTimeout(M.timer);
    M.busy = true; M.thinking = -1; M.U.turn = -1; M.G = r.state;
    if (seat === 0) clearToast(M);
    var dots = M.el.querySelector('.seat .think'); if (dots) dots.parentNode.removeChild(dots);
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
  function find(legal, f) { return legal.filter(f)[0]; }
  function playMine(M, card) {
    var legal = myLegal(M);
    var mv = (M.declare && find(legal, function (m) { return m.card === card && m.declare; })) || (M.eka && find(legal, function (m) { return m.card === card && m.eka; })) ||
      find(legal, function (m) { return m.card === card && !m.declare && !m.eka; });
    M.eka = false;
    if (mv) act(M, 0, mv);
  }
  function openProjects(M) {
    var list = M.G.avail[0].map(function (p) { return { name: PJ_AR[p.type], value: (M.G.mode === 'sun' ? 'صن ' : 'حكم ') + p.value, cards: p.cards.map(imgId) }; });
    DW.ui.showProjects(list, function (picked) {
      // shortcut: the engine declares the best set as one, so any tick declares them all; per-row choice would need an engine move
      M.declare = picked.length > 0;
      toast(M, M.declare ? 'بتعلن **' + list.map(function (x) { return x.name; }).join(' + ') + '** مع ورقتك' : 'بدون مشاريع');
    });
  }

  function next(M) {
    if (M.dead || game.isOver(M.G)) return;
    var G = M.G, seat = game.current(G);
    if (G.phase === 'review') { M.U.turn = -1; M.thinking = -1; render(M); return; }
    M.U.turn = seat;
    M.deadline = Date.now() + (seat === 0 ? TURN_S : BOT_TURN_S) * 1000;
    if (seat !== 0 || M.auto) { // M.auto: browser tests play my seat too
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
    if (G.phase === 'bid') {
      DW.ui.showBalootBid(M.st, function (v) {
        act(M, 0, v.call === 'hokm2' ? { bid: 'hokm', suit: v.suit } : { bid: v.call });
      });
    } else if (G.phase === 'double') {
      DW.ui.showDouble(doubleData(M, true), function (v) {
        var legal = myLegal(M), name2 = DBL[G.level + 1];
        act(M, 0, v.raise ? find(legal, function (m) { return m.double === name2 && (m.locked === undefined || m.locked === !!v.locked); }) : { double: 'pass' });
      });
    } else {
      if (canDeclare(M) && M.declare == null) openProjects(M);
      var lead = M.U.trick.length ? C.suit(M.U.trick[0].card) : null;
      toast(M, '**دورك**' + (lead ? ' — نزّل من ' + DW.suitName(lead) + ' إذا عندك' : ''), lead || null);
    }
    M.timer = setTimeout(function () { // out of time: the bot plays for you
      if (M.dead || M.busy) return;
      DW.ui.hide('bid'); DW.ui.hide('double'); DW.ui.hide('projects');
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
        if (k === 'projects') { if (canDeclare(M)) openProjects(M); return; }
        if (k === 'eka') {
          var ek = ekaCards(M); if (!ek.length) return;
          M.eka = !M.eka; DW.sfx.play('ui_click');
          toast(M, M.eka ? '**إكّة** — نزّل ' + ek.map(function (c) { return ({ K: 'شايب', Q: 'بنت', J: 'ولد' }[C.rank(c)] || C.rank(c)) + ' ' + DW.suitName(C.suit(c)); }).join(' أو ') + '، وخويك ما يلزمه يقطع' : 'بدون إكّة');
          render(M); return;
        }
        if (k === 'chat') { M.chat.open = !M.chat.open; M.chat.unread = 0; M.reactOpen = false; }
        if (k === 'react') M.reactOpen = !M.reactOpen;
        DW.sfx.play('ui_click');
        if (!M.busy) render(M);
        return;
      }
      var r = e.target.closest('.react-tray button');
      if (r && M.net) { M.reactOpen = false; M.net.chat(r.textContent, 'react'); if (!M.busy) render(M); return; }
      if (r) {
        M.reactOpen = false; bubble(M, 0, r.textContent);
        DW.sfx.play('message_pop');
        if (!M.busy) render(M);
        return;
      }
      var hc = e.target.closest('.hand .hc');
      if (!hc || M.busy || M.U.turn !== 0 || M.G.phase !== 'play' || DW.ui.open === 'projects') return;
      var id = hc.getAttribute('data-c'), card = M.U.hand.filter(function (c) { return imgId(c) === id; })[0];
      if (!card) return;
      var cheat = K.ruleCards(M.G, 0, M.G.hands[0]).indexOf(card) < 0;
      if ((M.pointer === 'touch' || cheat) && !hc.classList.contains('sel')) { // touch, or a card the rules forbid: first tap lifts
        [].forEach.call(M.el.querySelectorAll('.hand .hc.sel'), function (x) { x.classList.remove('sel'); });
        hc.classList.add('sel'); DW.sfx.play('card_pick');
        if (cheat) toast(M, 'هذي الورقة **غش** — إذا نزّلتها ينقدر يكشفونك. دق عليها مرة ثانية لو متأكد');
        return;
      }
      playMine(M, card);
    };
  }

  DW.balootTable = {
    PACE: PACE,
    // opts: {kawesh?: bool, seed?: number}; hooks: {onExit(), onAgain()}
    start: function (el, opts, hooks) {
      opts = opts || {};
      var seed = opts.seed != null ? opts.seed >>> 0 : (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
      var M = { el: el, hooks: hooks, G: game.create({ kawesh: !!opts.kawesh }, seed), seed: seed,
        botRng: DW.rng.make(seed ^ 0x9E3779B9), tilt: {}, toast: null, bubble: null, reactOpen: false,
        chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: true, dead: false, timer: 0, deadline: 0,
        caught: {}, botCall: 0, wantNext: false, chain: [], declare: null };
      last = M; NM = NAMES.slice(); if (DW.player) NM[0] = DW.player.name(); // seat 0 = the player's own name
      if (opts.test) { if (opts.test.scores) M.G.scores = opts.test.scores.slice(); M.auto = !!opts.test.auto; } // browser tests only
      DW.ui.hide();
      if (DW.preloadCards) DW.preloadCards();
      bindInput(M);
      syncU(M);
      var first = { stage: 1, order: [] };
      [3, 2].forEach(function (n) { for (var p = 1; p <= 4; p++) for (var j = 0; j < n; j++) first.order.push((M.G.dealer + p) % 4); });
      dealAnim(M, first).then(function () { return on(M, { type: 'buy-card', card: M.G.buyCard }); })
        .then(function () { if (!M.dead) { M.busy = false; syncU(M); next(M); } });
      return M;
    },
    stop: function (M) {
      M.dead = true; clearTimeout(M.timer); clearTimeout(M.dealPaint); clearTimeout(M.botCall); DW.ui.hide();
      var l = document.querySelector('.fly-layer'); if (l) l.innerHTML = '';
      M.el.onclick = M.el.onmouseover = M.el.onpointerdown = null;
      NM = null;
    },
    current: function () { return last && !last.dead ? last : null; },
    // Online: net = {send(move), chat(text, kind), names[], bots[], G, legal, view, fresh, events}; my seat is 0 in G.
    startNet: function (el, net, hooks) {
      var M = { el: el, hooks: hooks, net: net, G: net.G, botRng: DW.rng.make((Date.now() >>> 0) ^ 0x51ED), tilt: {}, toast: null,
        bubble: null, reactOpen: false, chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: false, dead: false, timer: 0,
        deadline: 0, caught: {}, botCall: 0, wantNext: false, chain: [], declare: null, bots: net.bots, offline: net.offline,
        netLegal: net.legal, netView: net.view, netQ: Promise.resolve() };
      last = M; NM = net.names;
      DW.ui.hide();
      if (DW.preloadCards) DW.preloadCards();
      bindInput(M);
      DW.balootTable.feed(M, net.G, net.events, net.legal, net.view, net.fresh);
      return M;
    },
    // A room snapshot (already rotated so my seat is 0): animate its events, or redraw at once when fresh (a gap or a join).
    feed: function (M, G, events, legal, view, fresh) {
      M.netQ = M.netQ.then(function () {
        if (M.dead) return;
        M.netLegal = legal; M.netView = view; M.netWait = false;
        clearTimeout(M.timer); M.thinking = -1;
        M.G = G;
        if (events && events[0] && events[0].type === 'start') { // the first deal of a game: same show as local
          M.busy = true; M.caught = {}; syncU(M);
          var first = { stage: 1, order: [] };
          [3, 2].forEach(function (n) { for (var p = 1; p <= 4; p++) for (var j = 0; j < n; j++) first.order.push((G.dealer + p) % 4); });
          return dealAnim(M, first).then(function () { return on(M, { type: 'buy-card', card: G.buyCard }); })
            .then(function () { M.busy = false; if (!M.dead) { syncU(M); next(M); } });
        }
        if (fresh || !events || !events.length) { syncU(M); render(M); next(M); return; }
        M.busy = true; M.U.turn = -1;
        var dots = M.el.querySelector('.seat .think'); if (dots) dots.parentNode.removeChild(dots);
        var p = Promise.resolve();
        events.forEach(function (ev, i) { p = p.then(function () { if (!M.dead) return on(M, ev, events[i + 1]); }); });
        return p.then(function () { M.busy = false; if (M.dead || game.isOver(M.G)) return; syncU(M); next(M); });
      }).catch(function (e) { console.error(e); });
    },
    names: function (M, names, bots, offline) { NM = names; M.bots = bots; M.offline = offline; if (!M.busy && !M.dead) render(M); },
    refresh: function (M) { if (!M.busy && !M.dead) render(M); },
    log: function (M, seat, text) { M.chat.msgs.push({ seat: seat, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; if (!M.busy) render(M); },
    bubble: function (M, seat, text) { bubble(M, seat, text); DW.sfx.play('message_pop'); if (!M.busy) render(M); },
    rejected: function (M, reason) {
      M.netWait = false;
      if (M.dead || M.busy) return;
      toast(M, reason === 'stale' ? 'اللعب تغيّر — حاول مرة ثانية' : 'الحركة **ما انقبلت**');
      next(M);
    }
  };
})(window);
