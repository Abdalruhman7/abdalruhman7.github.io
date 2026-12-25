// «مداقش» table: engine (js/games/madaqish.js) + bots -> the designer's Madaq table (design/table.js, kind:'madaq').
// You are seat 0. The table draws from M.V = the engine's view of seat 0 (local: game.view; online: the room's private
// view, rotated so my seat is 0; moves that name a seat are rotated back by online.js). Locally M.G is the full state.
// A move's events animate one by one; each step patches M.V (money, entries, debts) so the table follows the story,
// and when the move is done M.V = the engine's view after it.
(function (root) {
  var DW = root.DW, game = DW.engine.games.madaqish, MQ = DW.madaqish, BOT = DW.bot.madaqish.medium;
  var NAMES = ['أنت', 'سالم', 'بو خالد', 'نوف', 'فهد', 'مشاري'];
  var TURN_S = 40, BOT_TURN_S = 20;
  // Pacing (ms), [normal, reduced motion]. Chips fly 460 ms (designer's DW.madaq); bots take a breath before money moves.
  var T = { shuffle: [600, 250], dealIn: [340, 0], botEnter: [750, 350], botNeg: [1000, 450], botLoan: [900, 400], spread: [500, 150],
    chips: [520, 80], step: [250, 80], reveal: [1700, 600], result: [2300, 1200], toast: [2600, 2600], error: [2600, 2600] };
  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  var speed = 1; // browser tests only (opts.test.speed)
  function ms(k) { return T[k][reduced() ? 1 : 0] / speed; }
  function sleep(t) { return new Promise(function (r) { setTimeout(r, t); }); }
  function imgId(id) { return id.slice(1) + id[0]; } // 'S10' -> '10S'
  function name(M, s) { return s === 0 ? 'أنت' : M.names[s]; }
  function money(n) { return DW.money(n); }
  function catId(cards) { return cards && cards.length === 4 ? DW.MADAQ_LADDER[MQ.evaluate(cards).cat - 1].id : null; }
  var ERR = { 'no debt': 'ما لك دين عليه', 'nothing to take': 'ما عنده فلوس الحين', 'not your turn': 'مو دورك', 'bad entry': 'الدشّة من 1,000 لين فلوسك',
    'bad offer': 'العرض من 1,000 لين فلوسك', 'cannot offer': 'ما تقدر تعرض عليه', 'answer the counter': 'رد على طلبه أول', 'bad loan': 'القرض من 1,000 لين فلوسك',
    'bad counter': 'طلبك لازم يكون أكثر من العرض وما يزيد على فلوس صاحب الجلسة', 'ask or quit': 'اطلب قرض أو انطر' };

  // ---------- the designer's state ----------
  function mine(M) { return !M.dead && !M.busy && !M.netWait && M.U.turn === 0; }
  function owed(V, q) { var t = 0; for (var l = 0; l < V.players; l++) t += V.debts[l][q] || 0; return t; }
  function view(M) {
    var V = M.V, n = V.players, dealt = V.phase !== 'loan';
    return {
      kind: 'madaq', game: 'مداقش', room: M.net ? (M.net.room || 'أونلاين') : n + ' لاعبين', n: n, me: 0,
      players: M.names.map(function (nm, i) {
        var st = dealt ? V.status[i] : null;
        return { name: nm, av: nm.charAt(0), avc: i + 1, team: i, cards: dealt && V.alive[i] ? V.counts[i] : 0, bot: M.bots ? !!M.bots[i] : i !== 0,
          thinking: M.thinking === i, money: V.balance[i], entry: st == null || st === '' ? null : st === 'skip' ? 0 : V.entries[i],
          boss: V.phase === 'neg' && V.boss === i, deal: M.deals[i] || 0, debt: owed(V, i), waiting: !V.alive[i], off: !!(M.offline && M.offline[i]) };
      }),
      madaq: { pot: V.pot, target: V.target, round: V.round, cat: dealt && V.alive[0] ? catId(V.hand) : null, boss: V.phase === 'neg' ? V.boss : null,
        shown: M.shown, result: M.result },
      hand: dealt && V.alive[0] ? V.hand.map(function (c) { return { c: imgId(c) }; }) : [],
      turn: M.U.turn, turnTime: M.U.turn === 0 ? TURN_S : BOT_TURN_S, turnDeadline: M.deadline,
      toast: M.toast, error: M.error, muted: DW.sfx.muted, chat: M.chat, reactOpen: M.reactOpen, bubble: M.bubble
    };
  }
  function debtRows(V) {
    var rows = [];
    for (var l = 0; l < V.players; l++) for (var d = 0; d < V.players; d++) if (V.debts[l][d] > 0) rows.push({ debtor: d, lender: l, amount: V.debts[l][d] });
    return rows;
  }
  function render(M) {
    if (M.dead) return;
    M.st = view(M);
    DW.renderTable(M.st, M.el);
    // «الديون» next to «ترتيب القوة» whenever someone owes someone (the designer's sheet; the button is ours)
    var acts = M.el.querySelector('.tbl-actions'), has = debtRows(M.V).length > 0, b = acts && acts.querySelector('[data-act="debts"]');
    if (acts && has && !b) { b = document.createElement('button'); b.className = 'btn btn-ghost btn-accuse'; b.setAttribute('data-act', 'debts'); b.textContent = 'الديون'; acts.insertBefore(b, acts.children[1] || null); }
    if (b && !has) b.parentNode.removeChild(b);
    if (DW.app) DW.app.decorate(M.el);
  }
  function toast(M, text) {
    var t = M.toast = { text: text };
    if (!M.busy) render(M);
    setTimeout(function () { if (M.toast === t) { M.toast = null; if (!M.busy) render(M); } }, ms('toast') * speed);
  }
  function error(M, text) {
    var e = M.error = text;
    DW.sfx.play('ui_click'); render(M);
    setTimeout(function () { if (M.error === e) { M.error = null; render(M); } }, ms('error') * speed);
  }
  function log(M, text) { M.chat.msgs.push({ seat: -1, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; }
  function pos(M, s) { return DW.posOf(M.st, s); }
  function seatAv(M, s) { return M.el.querySelector('.seat.p' + pos(M, s) + ' .av'); }
  function chips(M, from, to, count) { return new Promise(function (r) { DW.madaq.chips(M.el, from, to, count, r, ms('chips')); }); }
  function hist(M, seat) { return M.hist[seat] || (M.hist[seat] = []); }

  // ---------- engine events -> animation steps ----------
  function on(M, ev, after) {
    var V = M.V, R = reduced();
    switch (ev.type) {
      case 'deal':
        M.V = after; M.hist = {}; M.deals = {}; M.shown = null; M.result = null; M.thinking = -1; M.U.turn = -1;
        render(M);
        DW.sfx.play('shuffle'); for (var i = 0; i < 4; i++) DW.sfx.play('card_deal', 120 + i * 80);
        DW.dealIn(M.el, ms('dealIn'));
        log(M, 'الجولة ' + ev.round);
        return sleep(R ? 150 : ms('shuffle') + 250);
      case 'enter':
        for (var k = 0; k < 3; k++) DW.sfx.play('count_tick', k * 90);
        log(M, name(M, ev.seat) + (ev.allin ? ' أول إن ' : ' دش ') + money(ev.amount));
        return chips(M, seatAv(M, ev.seat), M.el.querySelector('.mpot'), Math.ceil(ev.amount / 20000) + 1).then(function () {
          V.balance[ev.seat] -= ev.amount; V.entries[ev.seat] = ev.amount; V.status[ev.seat] = 'in'; V.pot += ev.amount;
          if (ev.allin) toast(M, '**' + name(M, ev.seat) + '** أول إن!');
          render(M); return sleep(ms('step'));
        });
      case 'skip':
        V.status[ev.seat] = 'skip'; log(M, name(M, ev.seat) + ' ما دش'); render(M);
        return sleep(ms('step'));
      case 'boss':
        V.boss = ev.seat; V.phase = 'neg';
        DW.sfx.play('score');
        toast(M, ev.seat === 0 ? 'أنت **صاحب الجلسة**' : '**' + name(M, ev.seat) + '** صاحب الجلسة');
        render(M); return sleep(ms('step') * 2);
      case 'offer':
        hist(M, ev.to).push({ who: ev.from, kind: 'offer', amount: ev.amount });
        V.neg = { to: ev.to, offer: ev.amount, counter: 0, haggles: V.neg ? V.neg.haggles : [] };
        DW.sfx.play('card_pick');
        if (ev.to !== 0) toast(M, '**' + name(M, ev.from) + '** عرض على ' + name(M, ev.to) + ' ' + money(ev.amount) + (ev.last ? ' (آخر عرض)' : ''));
        log(M, name(M, ev.from) + ' عرض على ' + name(M, ev.to) + ' ' + money(ev.amount));
        return sleep(ms('step'));
      case 'counter':
        hist(M, ev.seat).push({ who: ev.seat, kind: 'counter', amount: ev.amount });
        DW.sfx.play('card_pick');
        if (ev.to !== 0) toast(M, '**' + name(M, ev.seat) + '** يطلب ' + money(ev.amount));
        log(M, name(M, ev.seat) + ' طلب ' + money(ev.amount));
        return sleep(ms('step'));
      case 'accept':
        hist(M, ev.seat).push({ who: ev.by, kind: 'accept', amount: ev.amount });
        M.deals[ev.seat] = ev.amount;
        DW.sfx.play('score');
        toast(M, '**' + name(M, ev.seat) + '** انسحب بـ ' + money(ev.amount));
        log(M, name(M, ev.seat) + ' انسحب: رجعت دشّته ' + money(ev.refund) + ' + ' + money(ev.amount));
        return Promise.all([chips(M, M.el.querySelector('.mpot'), seatAv(M, ev.seat), 3), chips(M, seatAv(M, V.boss), seatAv(M, ev.seat), 3)]).then(function () {
          V.balance[ev.seat] += ev.amount + ev.refund; V.balance[V.boss] -= ev.amount; V.pot -= ev.refund; V.status[ev.seat] = 'accepted';
          render(M); return sleep(ms('step'));
        });
      case 'refuse':
        hist(M, ev.seat).push({ who: ev.by, kind: 'refuse' });
        V.status[ev.seat] = 'refused';
        DW.sfx.play('ui_click');
        toast(M, ev.by === ev.seat ? '**' + name(M, ev.seat) + '** رفض — يكشف' : '**' + name(M, ev.by) + '** رفض طلب ' + name(M, ev.seat) + ' — يكشفون');
        render(M); return sleep(ms('step'));
      case 'showdown-reveal': {
        DW.ui.hide('haggle'); DW.ui.hide('offer');
        M.shown = {}; M.lastShow = ev; M.won = {}; M.bonus = {};
        ev.hands.forEach(function (h, s) {
          if (!h) return;
          M.shown[s] = { cards: h.map(imgId), cat: DW.MADAQ_LADDER[ev.categories[s] - 1].id, win: ev.winners.indexOf(s) >= 0 };
        });
        Object.keys(M.shown).forEach(function (s, i) { DW.sfx.play('card_flip_reveal', i * 160); });
        log(M, 'كشف: ' + Object.keys(M.shown).map(function (s) { return name(M, +s) + ' ' + DW.madaqCat(M.shown[s].cat); }).join('، '));
        render(M); return sleep(ms('reveal'));
      }
      case 'payout':
        DW.sfx.play(ev.refund ? 'trick_collect' : 'score');
        if (ev.refund) toast(M, (ev.seat === 0 ? 'رجعت دشّتك' : 'رجعت دشّة **' + name(M, ev.seat) + '**') + ' — ما أحد كشف معه');
        if (M.won && !ev.refund) M.won[ev.seat] = ev.amount;
        return chips(M, M.el.querySelector('.mpot'), seatAv(M, ev.seat), 6).then(function () {
          V.balance[ev.seat] += ev.amount; V.pot -= ev.amount; render(M); return sleep(ms('step'));
        });
      case 'bonus':
        if (M.bonus) M.bonus[ev.seat] = ev.amount;
        DW.sfx.play(ev.seat === 0 ? 'win_round' : 'score');
        log(M, 'الديوانية ضاعفت ربح ' + name(M, ev.seat) + ': +' + money(ev.amount));
        return chips(M, M.el.querySelector('.tbl-area') || M.el, seatAv(M, ev.seat), 4).then(function () { V.balance[ev.seat] += ev.amount; render(M); });
      case 'round-end': {
        V.phase = 'end';
        if (!M.lastShow) return sleep(ms('step'));
        var S = M.lastShow, w = S.winners, cat = DW.madaqCat(M.shown[w[0]].cat), text;
        if (w.length === 1) text = (w[0] === 0 ? '**أنت** أخذت الجلسة' : '**' + name(M, w[0]) + '** أخذ الجلسة') + ' بـ ' + cat + ' · +' + money(M.won[w[0]] || 0);
        else text = 'تعادل بين ' + w.map(function (s) { return name(M, s); }).join(' و') + ' · ' + cat + ' · كل واحد ' + money(M.won[w[w.length - 1]] || 0);
        var others = w.filter(function (s) { return s !== 0 && M.bonus[s]; });
        if (others.length && w.indexOf(0) < 0) text += ' · الديوانية زادت ' + money(M.bonus[others[0]]);
        M.result = { text: text, bonus: M.bonus[0] || 0 };
        M.lastShow = null;
        render(M); return sleep(ms('result'));
      }
      case 'loan-request':
        DW.sfx.play('message_pop');
        toast(M, ev.seat === 0 ? 'طلبت قرض' + (ev.amount ? ' ' + money(ev.amount) : '') : '**' + name(M, ev.seat) + '** خلصت فلوسه ويطلب قرض' + (ev.amount ? ' ' + money(ev.amount) : ''));
        V.loan = { seat: ev.seat, asked: true, amount: ev.amount, lenders: V.loan ? V.loan.lenders : [] };
        return sleep(ms('step'));
      case 'loan-pass':
        log(M, name(M, ev.seat) + ' ما أقرض ' + name(M, ev.to));
        return null;
      case 'loan':
        DW.sfx.play('score');
        toast(M, '**' + name(M, ev.from) + '** أقرض ' + name(M, ev.to) + ' ' + money(ev.amount));
        log(M, name(M, ev.from) + ' أقرض ' + name(M, ev.to) + ' ' + money(ev.amount));
        return chips(M, seatAv(M, ev.from), seatAv(M, ev.to), 4).then(function () {
          V.balance[ev.from] -= ev.amount; V.balance[ev.to] += ev.amount; V.debts[ev.from][ev.to] = ev.debt; render(M);
        });
      case 'demand':
        DW.sfx.play('score');
        toast(M, '**' + name(M, ev.by) + '** طالب ' + name(M, ev.from) + ' ورجع له ' + money(ev.amount));
        log(M, name(M, ev.by) + ' طالب ' + name(M, ev.from) + ': ' + money(ev.amount) + (ev.debt ? ' (باقي ' + money(ev.debt) + ')' : ''));
        return chips(M, seatAv(M, ev.from), seatAv(M, ev.by), 3).then(function () {
          V.balance[ev.from] -= ev.amount; V.balance[ev.by] += ev.amount; V.debts[ev.by][ev.from] = ev.debt; render(M);
        });
      case 'forgive':
        V.debts[ev.by][ev.to] = 0;
        toast(M, '**' + name(M, ev.by) + '** سامح ' + name(M, ev.to) + ' بـ ' + money(ev.amount));
        log(M, name(M, ev.by) + ' سامح ' + name(M, ev.to));
        render(M); return sleep(ms('step'));
      case 'eliminated':
        V.alive[ev.seat] = false;
        DW.sfx.play('eliminated');
        toast(M, ev.seat === 0 ? 'خلصت فلوسك — **تتفرج**' : '**' + name(M, ev.seat) + '** خلصت فلوسه وطلع');
        log(M, name(M, ev.seat) + ' طلع من اللعبة');
        render(M); return sleep(ms('step') * 3);
      case 'game-over': return overSheet(M, ev);
    }
    return null;
  }
  function series(M, kind, winner) { // «سلسلة الليلة»: one group per seat (seat 0 = me)
    var names = M.names.map(function (n, s) { return s === 0 ? 'me' : n; });
    return DW.ui.series(kind, names, names.map(function (n, s) { return { label: s === 0 ? 'أنت' : n, seats: [s], mine: s === 0 }; }), winner);
  }
  function overSheet(M, ev) {
    DW.sfx.play(ev.winner === 0 ? 'win_round' : 'lose_round', 200);
    M.V.balance = ev.balances.slice(); render(M);
    var rows = ev.balances.map(function (m, s) { return { seat: s, money: m }; });
    return new Promise(function (res) {
      DW.ui.showMadaqOver({ winner: ev.winner, target: M.V.target, rows: rows, series: series(M, 'madaq', ev.winner) }, function () { res(); M.hooks.onAgain(); }, function () { res(); M.hooks.onExit(); });
    });
  }

  // ---------- moves ----------
  function closePanels(keepHaggle) { ['enter', 'offer', 'broke', 'loan'].forEach(function (k) { DW.ui.hide(k); }); if (!keepHaggle) DW.ui.hide('haggle'); }
  function run(M, after, events, G) {
    M.busy = true; M.thinking = -1; M.U.turn = -1; clearTimers(M);
    var p = Promise.resolve();
    events.forEach(function (ev) { p = p.then(function () { if (!M.dead) return on(M, ev, after); }); });
    return p.then(function () {
      if (M.dead) return;
      M.V = after; if (G) M.G = G;
      M.busy = false;
      if (!M.V.over) next(M);
    }).catch(function (e) { console.error(e); M.busy = false; });
  }
  function act(M, seat, mv) {
    if (M.dead) return false;
    if (seat === 0) {
      var err = MQ.check(M.V, 0, mv);
      if (err) {
        if ((mv.demand != null || mv.forgive != null) && M.V.phase !== 'enter') err = 'المطالبة والمسامحة وقت الدش بس';
        else if (mv.counter != null && M.V.neg && M.V.neg.haggles[0] >= M.V.haggles) err = 'هذا آخر عرض — اقبل أو ارفض';
        else err = ERR[err] || 'الحركة ما تصير';
        error(M, err); return false;
      }
      if (M.busy || M.netWait) { error(M, 'لحظة…'); return false; }
    }
    if (M.net) {
      if (seat !== 0) return false;
      M.netWait = true; clearTimers(M); M.net.send(mv); return true;
    }
    if (M.busy) return false;
    var r = game.apply(M.G, seat, mv);
    if (r.error && seat !== 0) r = game.apply(M.G, seat, game.legalMoves(M.G, seat)[0]); // a confused bot never stalls the table (as in rooms)
    if (r.error) { console.warn('madaqish: move refused', seat, JSON.stringify(mv), r.error); return false; }
    if (seat === 0) M.toast = null;
    run(M, game.view(r.state, 0), r.events, r.state);
    return true;
  }
  function clearTimers(M) { clearTimeout(M.timer); }
  function botWait(V) { return V.phase === 'loan' ? ms('botLoan') : V.phase === 'neg' ? ms('botNeg') : ms('botEnter'); }
  function next(M) {
    if (M.dead || M.V.over) return;
    var V = M.V, seat = V.turn;
    M.U.turn = seat;
    M.deadline = Date.now() + (seat === 0 ? TURN_S : BOT_TURN_S) * 1000;
    if (seat !== 0) {
      closePanels(V.phase === 'neg' && V.boss === 0);
      M.thinking = seat; render(M);
      if (V.phase === 'neg' && V.boss === 0) showHaggle(M);
      if (M.net) return;
      var mv = BOT.chooseMove(game.view(M.G, seat), null, M.botRng);
      clearTimers(M);
      M.timer = setTimeout(function () { if (!M.dead && !M.busy) act(M, seat, mv); }, botWait(V) + Math.random() * ms('spread'));
      return;
    }
    M.thinking = -1; render(M);
    DW.sfx.play('your_turn');
    clearTimers(M);
    if (showMine(M) === true) return; // played at once (nothing to enter with): no turn timer
    M.timer = setTimeout(function () { // out of time: the bot plays this turn for you
      if (!mine(M)) return;
      closePanels(); toast(M, 'خلص وقتك — لعبنا عنك');
      act(M, 0, BOT.chooseMove(M.V, null, M.botRng));
    }, TURN_S * 1000);
  }
  // My turn: the panel for this phase (each fires once and closes itself; the boss's panel stays and is redrawn).
  function showMine(M) {
    var V = M.V, me = V.balance[0];
    if (V.phase === 'loan') {
      if (V.loan.seat === 0 && !V.loan.asked)
        return DW.ui.showBroke({ amount: 50000 }, function (a) { act(M, 0, { ask: true, amount: a }); }, function () { act(M, 0, { quit: true }); }, M.el);
      return DW.ui.showLoanAsk({ from: V.loan.seat, amount: Math.min(me, V.loan.amount || 50000), balance: me },
        function (a) { act(M, 0, { lend: a }); }, function () { act(M, 0, { pass: true }); }, M.el);
    }
    if (V.phase === 'enter') {
      if (!me) { toast(M, 'ما عندك فلوس تدش فيها'); act(M, 0, { skip: true }); return true; }
      var high = null;
      V.status.forEach(function (s, q) { if (s === 'in' && (!high || V.entries[q] > high.amount)) high = { seat: q, amount: V.entries[q] }; });
      return DW.ui.showEnter({ balance: me, min: 1000, high: high, cat: catId(V.hand) },
        function (a) { act(M, 0, { enter: a }); }, function () { act(M, 0, { skip: true }); }, M.el);
    }
    if (V.phase === 'neg' && V.boss === 0) return showHaggle(M);
    if (V.phase === 'neg' && V.neg.to === 0) {
      var h = hist(M, 0).map(function (x) { return { by: x.who === 0 ? 'me' : 'him', kind: x.kind, amount: x.amount }; });
      return DW.ui.showOffer({ from: V.boss, amount: V.neg.offer, entry: V.entries[0], history: h },
        { accept: function () { act(M, 0, { accept: true }); }, refuse: function () { act(M, 0, { refuse: true }); },
          counter: function (a) { if (!act(M, 0, { counter: a })) showMine(M); } }, M.el);
    }
  }
  function showHaggle(M) {
    var V = M.V, rows = [];
    for (var q = 0; q < V.players; q++) {
      var s = V.status[q];
      if (q === 0 || !(s === 'in' || s === 'accepted' || s === 'refused')) continue;
      var open = V.neg && V.neg.to === q, last = hist(M, q).filter(function (x) { return x.kind === 'offer'; }).pop();
      rows.push({ seat: q, entry: V.entries[q], offer: s === 'accepted' ? M.deals[q] : last ? last.amount : 0, counter: open ? V.neg.counter : 0,
        state: s === 'accepted' ? 'accepted' : s === 'refused' ? 'refused' : open && V.neg.counter ? 'countered' : open ? 'sent' : 'open',
        history: hist(M, q).map(function (x) { return { by: x.who === 0 ? 'me' : 'him', kind: x.kind, amount: x.amount }; }) });
    }
    var el = DW.ui.showHaggle({ balance: V.balance[0], rows: rows }, {
      offer: function (seat, amount) { if (!mine(M)) return error(M, 'انتظر رده'); act(M, 0, { offer: { to: seat, amount: amount } }); },
      accept: function () { if (mine(M)) act(M, 0, { accept: true }); },
      reveal: function () { if (!mine(M)) { showHaggle(M); return error(M, 'انتظر رده'); } act(M, 0, { showdown: true }); }
    }, M.el);
    // «رفض» next to «قبول» on a counter (the designer's panel has no such button): my last offer stands, so it goes out again
    rows.forEach(function (r) {
      var acts = r.state === 'countered' && el && el.querySelector('.mrow[data-seat="' + r.seat + '"] .act');
      if (!acts) return;
      var b = document.createElement('button'); b.className = 'btn btn-ghost btn-sm'; b.textContent = 'رفض'; b.title = 'يبقى عرضك ' + money(r.offer);
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        if (!mine(M)) return error(M, 'انتظر رده');
        act(M, 0, { offer: { to: r.seat, amount: Math.min(r.offer, V.balance[0]) } });
      });
      acts.insertBefore(b, acts.children[1] || null);
    });
  }

  // ---------- input ----------
  function bind(M) {
    M.el.onclick = function (e) {
      var a = e.target.closest('[data-act]');
      if (a) {
        var k = a.getAttribute('data-act');
        if (k === 'sound' || k === 'gear' || k === 'rules') return;
        if (k === 'leave') { M.hooks.onExit(); return; }
        if (k === 'ladder') { DW.sfx.play('ui_click'); DW.ui.showLadder(M.st && M.st.madaq.cat, null, M.el); return; }
        if (k === 'debts') {
          DW.sfx.play('ui_click');
          var back = function () { if (mine(M)) showMine(M); };
          closePanels(true);
          DW.ui.showDebts({ rows: debtRows(M.V) }, { demand: function (d) { DW.ui.hide('debts'); if (!act(M, 0, { demand: d })) back(); },
            forgive: function (d) { DW.ui.hide('debts'); if (!act(M, 0, { forgive: d })) back(); }, close: back }, M.el);
          return;
        }
        if (k === 'chat') { M.chat.open = !M.chat.open; M.chat.unread = 0; M.reactOpen = false; }
        if (k === 'react') M.reactOpen = !M.reactOpen;
        DW.sfx.play('ui_click');
        if (!M.busy) render(M);
        return;
      }
      var r = e.target.closest('.react-tray button');
      if (r && M.net) { M.reactOpen = false; M.net.chat(r.textContent, 'react'); if (!M.busy) render(M); return; }
      if (r) { M.reactOpen = false; api.bubble(M, 0, r.textContent); }
    };
  }
  function make(el, hooks, V, names, extra) {
    var M = { el: el, hooks: hooks, V: V, names: names, botRng: DW.rng.make((Date.now() >>> 0) ^ 0x3AD9), U: { turn: -1 }, toast: null, error: null,
      bubble: null, reactOpen: false, chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: false, dead: false, timer: 0, deadline: 0,
      hist: {}, deals: {}, shown: null, result: null, won: {}, bonus: {} };
    for (var k in extra) M[k] = extra[k];
    DW.ui.hide();
    if (DW.preloadCards) DW.preloadCards();
    bind(M);
    return M;
  }
  function firstDeal(M) {
    M.busy = true; M.hist = {}; M.deals = {}; M.shown = null; M.result = null; render(M);
    DW.sfx.play('shuffle'); for (var i = 0; i < 4; i++) DW.sfx.play('card_deal', 150 + i * 80);
    DW.dealIn(M.el, ms('dealIn'));
    toast(M, 'كل لاعب معه **' + money(MQ.START) + '** · الهدف ' + money(M.V.target));
    return sleep(reduced() ? 150 : ms('shuffle') + 400).then(function () { M.busy = false; if (!M.dead) next(M); });
  }

  var api = DW.madaqishTable = {
    // opts: {players: 2..6, target: 1e6..5e6, test?: {target, speed} (browser tests only)}; hooks: {onExit(), onAgain()}
    start: function (el, opts, hooks) {
      var seed = (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
      var G = game.create({ players: opts.players, target: opts.target }, seed);
      speed = opts.test && opts.test.speed || 1;
      if (opts.test && opts.test.target) G.target = opts.test.target;
      if (opts.test && opts.test.balances) G.balance = opts.test.balances.slice(0, G.players); // same total: a broke seat at the next deal
      var names = NAMES.slice(0, G.players); if (DW.player) names[0] = DW.player.name();
      var M = make(el, hooks, game.view(G, 0), names, { G: G });
      firstDeal(M);
      return M;
    },
    startNet: function (el, net, hooks) {
      speed = 1;
      var M = make(el, hooks, net.view, net.names, { net: net, bots: net.bots, offline: net.offline, netQ: Promise.resolve() });
      api.feed(M, net.G, net.events, net.legal, net.view, net.fresh);
      return M;
    },
    feed: function (M, G, events, legal, view, fresh) {
      M.netQ = M.netQ.then(function () {
        if (M.dead) return;
        M.netWait = false; clearTimers(M); M.thinking = -1;
        if (events && events[0] && events[0].type === 'start') { M.V = view; return firstDeal(M); }
        if (fresh || !events || !events.length) { M.V = view; render(M); next(M); return; }
        return run(M, view, events);
      }).catch(function (e) { console.error(e); });
    },
    names: function (M, names, bots, offline) { M.names = names; M.bots = bots; M.offline = offline; if (!M.busy && !M.dead) render(M); },
    refresh: function (M) { if (!M.busy && !M.dead) render(M); },
    log: function (M, seat, text) { M.chat.msgs.push({ seat: seat, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; if (!M.busy) render(M); },
    bubble: function (M, seat, text) {
      var b = M.bubble = { seat: seat, text: text };
      DW.sfx.play('message_pop');
      if (!M.busy) render(M);
      setTimeout(function () { if (M.bubble === b) { M.bubble = null; if (!M.busy && !M.dead) render(M); } }, 2600);
    },
    rejected: function (M, reason) {
      M.netWait = false;
      if (M.dead || M.busy) return;
      error(M, reason === 'stale' ? 'اللعب تغيّر — حاول مرة ثانية' : 'الحركة ما انقبلت');
      next(M);
    },
    stop: function (M) {
      M.dead = true; clearTimers(M); DW.ui.hide();
      var l = document.querySelector('.fly-layer'); if (l) l.innerHTML = '';
      M.el.onclick = null;
    }
  };
})(window);
