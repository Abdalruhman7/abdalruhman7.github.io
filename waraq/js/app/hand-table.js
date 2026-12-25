// «الهند» table: engine (js/games/hand.js) + bots -> the designer's Hand table (design/table.js, kind:'hand').
// You are seat 0. Local: the engine runs here and the bots play from here. Online (M.net): the host's room runs both;
// M.G is rebuilt from the room's views (my seat = 0) and my legal moves come with my private view.
// The table keeps showing the state BEFORE a move while that move's cards fly; the new state is drawn once they land
// (a round's last discard also carries the next deal, so the new state only appears with that deal).
(function (root) {
  var DW = root.DW, H = DW.hand, C = DW.cards, game = DW.engine.games.hand, BOT = DW.bot.hand.medium;
  var NAMES = ['أنت', 'سالم', 'بو خالد', 'نوف', 'فهد', 'مشاري'];
  var TURN_S = 45, BOT_TURN_S = 20;
  // Pacing (ms), [normal, reduced motion]. Rummy bots take a little longer on meld turns so people can follow them.
  var T = { shuffle: [650, 300], dealIn: [340, 0], fly: [300, 170], meldGap: [70, 20], afterFly: [90, 40],
    botDraw: [350, 250], botMeld: [700, 350], botDiscard: [450, 250], spread: [300, 100], sheet: [250, 100], toast: [2200, 2200], error: [2600, 2600] };
  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function ms(k) { return T[k][reduced() ? 1 : 0]; }
  function sleep(t) { return new Promise(function (r) { setTimeout(r, t); }); }
  function imgId(id) { if (id === 'XR') return 'JK1'; if (id === 'XB') return 'JK2'; var b = H.base(id); return b.slice(1) + b[0]; } // 'H10:2' -> '10H'
  function name(M, s) { return s === 0 ? 'أنت' : M.names[s]; }
  function stockCount(G) { return typeof G.stock === 'number' ? G.stock : G.stock.length; }
  function myView(M) { return M.net ? M.netView : game.view(M.G, 0); }
  function myLegal(M) { return M.net ? M.netLegal || [] : game.legalMoves(M.G, 0); }

  // ---------- my hand: my own order, selection, staged melds, a card taken from the discard ----------
  function syncOrder(M) {
    var h = M.G.hands[0];
    M.order = M.order.filter(function (k) { return h.indexOf(k) >= 0; }).concat(h.filter(function (k) { return M.order.indexOf(k) < 0; }));
    M.sel = M.sel.filter(function (k) { return h.indexOf(k) >= 0 || k === M.taking; });
    M.staged = M.staged.filter(function (g) { return g.every(function (k) { return h.indexOf(k) >= 0 || k === M.taking; }); });
  }
  function sortKeys(keys, mode) {
    function rk(k) { return H.isJoker(k) ? 99 : C.rankValue(H.base(k)); }
    function su(k) { return H.isJoker(k) ? 9 : 'SHCD'.indexOf(C.suit(H.base(k))); }
    return keys.slice().sort(function (a, b) { return mode === 'sets' ? rk(a) - rk(b) || su(a) - su(b) : su(a) - su(b) || rk(a) - rk(b); });
  }
  function clearPlan(M) { M.sel = []; M.staged = []; M.taking = null; }
  function inStage(M) { var o = {}; M.staged.forEach(function (g) { g.forEach(function (k) { o[k] = 1; }); }); return o; }

  // ---------- the designer's state ----------
  function barOf(M) {
    var G = M.G;
    if (M.U.turn !== 0 || M.busy) return null;
    var staged = M.staged.map(function (ks) { var a = H.analyze(ks); return { keys: ks, cards: (a ? a.cards : ks).map(imgId), total: a ? a.total : 0 }; });
    var have = staged.reduce(function (t, g) { return t + g.total; }, 0), selMeld = M.sel.length >= 3 && !!H.analyze(M.sel);
    return { need: H.need(G), have: have, down: !!G.down[0], staged: staged, canStage: selMeld, canDown: staged.length > 0 || selMeld,
      canDiscard: G.phase === 'play' && M.sel.length === 1 && !M.taking, taking: M.taking ? imgId(M.taking) : null };
  }
  function targetsOf(M) {
    var G = M.G, t = { layoff: [], swap: [] };
    if (M.U.turn !== 0 || G.phase !== 'play' || !G.down[0] || M.taking || M.busy) return t;
    G.melds.forEach(function (m) {
      if (M.sel.length === 1 && H.layoff(m, M.sel[0])) t.layoff.push(m.id);
      if (m.joker && (M.sel.length === 1 || M.sel.length === 2) && H.swap(m, M.sel)) t.swap.push(m.id);
    });
    return t;
  }
  function view(M) {
    var G = M.G, n = G.players, staged = inStage(M), top = G.discard[G.discard.length - 1];
    var keys = M.order.concat(M.taking ? [M.taking] : []).filter(function (k) { return !staged[k]; });
    return {
      kind: 'hand', game: 'الهند', room: M.net ? (M.net.room || 'أونلاين') : G.partners ? 'شراكة' : n + ' لاعبين', n: n, me: 0, partners: G.partners,
      players: M.names.map(function (nm, i) {
        return { name: nm, av: nm.charAt(0), avc: i + 1, team: G.partners ? i % 2 : i === 0 ? 0 : 1, cards: G.hands[i].length,
          bot: M.bots ? !!M.bots[i] : i !== 0, thinking: M.thinking === i, down: !!G.down[i], off: !!(M.offline && M.offline[i]) };
      }),
      round: { no: G.played + 1, of: Math.max(G.rounds, G.played + 1) }, phase: G.phase, turn: M.U.turn,
      turnTime: M.U.turn === 0 ? TURN_S : BOT_TURN_S, turnDeadline: M.deadline,
      stock: stockCount(G), discard: top ? { c: imgId(top), count: G.discard.length } : null,
      melds: G.melds.map(function (m) { return { id: m.id, owner: m.owner, cards: m.cards.map(imgId), total: m.total, joker: !!m.joker }; }),
      hand: keys.map(function (k) { return { k: k, c: imgId(k), sel: M.sel.indexOf(k) >= 0, hint: k === M.taking }; }),
      bar: barOf(M), targets: targetsOf(M), error: M.error, scores: G.scores.slice(), toast: M.toast, muted: DW.sfx.muted,
      chat: M.chat, reactOpen: M.reactOpen, bubble: M.bubble, zoom: null
    };
  }
  function render(M) {
    if (M.dead) return;
    M.st = view(M);
    DW.renderTable(M.st, M.el);
    if (DW.app) DW.app.decorate(M.el);
  }
  function toast(M, text, suit) {
    var t = M.toast = { text: text, suit: suit || null };
    if (!M.busy) render(M);
    setTimeout(function () { if (M.toast === t) { M.toast = null; if (!M.busy) render(M); } }, ms('toast'));
  }
  function error(M, text) {
    var e = M.error = text;
    DW.sfx.play('ui_click');
    render(M);
    setTimeout(function () { if (M.error === e) { M.error = null; if (!M.busy) render(M); } }, ms('error'));
  }
  function log(M, text) { M.chat.msgs.push({ seat: -1, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; }

  // ---------- flights ----------
  function q(M, sel) { return M.el.querySelector(sel); }
  function seatEl(M, s) { return q(M, '.seat[data-seat="' + s + '"] .av') || q(M, '.seat[data-seat="' + s + '"]'); }
  function handCardEl(M, k) { return q(M, '.hand .hc[data-k="' + k + '"] .card') || q(M, '.hand'); }
  function fly(from, to, id, flip) {
    if (!from || !to) return Promise.resolve();
    var a = DW.flyCard(from, to, id, { flip: !!flip, duration: ms('fly') });
    return a && a.finished ? a.finished.catch(function () { }) : sleep(ms('fly'));
  }
  // Deal: my cards come from the stock into the fan, one after another. (The designer's DW.dealIn measures from the
  // Kout trick, which the Hand table does not have.)
  function dealIn(M) {
    var R = reduced(), pile = q(M, '[data-pile="stock"]'), cards = M.el.querySelectorAll('.hand .hc .card');
    if (!pile || !cards.length || R) return;
    var a = pile.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    [].forEach.call(cards, function (c, i) {
      var b = c.getBoundingClientRect(), dx = ax - (b.left + b.width / 2), dy = ay - (b.top + b.height / 2);
      c.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.55) rotate(' + (12 - i * 3) + 'deg)', opacity: 0 }, { opacity: 1, offset: .3 }, { transform: 'none', opacity: 1 }],
        { duration: ms('dealIn'), delay: i * 45, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
  }
  function flyMany(M, from, to, ids) { // a meld: its cards one after another
    var all = ids.map(function (id, i) { return sleep(i * ms('meldGap')).then(function () { return fly(typeof from === 'function' ? from(i) : from, to, id); }); });
    return Promise.all(all);
  }

  // ---------- engine events -> animation steps (the DOM still shows the state before the move) ----------
  function on(M, ev, after) {
    var R = reduced();
    switch (ev.type) {
      case 'draw': {
        var fromPile = q(M, '[data-pile="' + (ev.from === 'stock' ? 'stock' : 'discard') + '"]');
        var mine = ev.seat === 0, card = ev.card || (mine ? after.hands[0].filter(function (k) { return M.G.hands[0].indexOf(k) < 0 && k !== M.taking; })[0] : null);
        DW.sfx.play(mine ? 'card_pick' : 'card_deal');
        if (ev.from === 'discard') log(M, name(M, ev.seat) + ' أخذ من الأرض');
        return fly(fromPile, mine ? q(M, '.hand') : seatEl(M, ev.seat), card ? imgId(card) : 'back', ev.from === 'stock' && mine && !!card)
          .then(function () { return sleep(ms('afterFly')); });
      }
      case 'meld': {
        var m = ev.meld, zone = q(M, '.zone[data-zone="' + m.owner + '"]') || seatEl(M, m.owner);
        DW.sfx.play('card_play');
        var src = ev.seat === 0 ? function (i) { return handCardEl(M, m.cards[i]); } : seatEl(M, ev.seat);
        return flyMany(M, src, zone, m.cards.map(imgId)).then(function () { return sleep(ms('afterFly')); });
      }
      case 'down': {
        var lead = 'نزل بـ ' + ev.total;
        var nextNeed = after.firstDown === '51' ? '' : ' · اللي بعده يحتاج ' + (ev.total + 1);
        toast(M, (ev.seat === 0 ? '**نزلت** بـ ' + ev.total : '**' + name(M, ev.seat) + '** ' + lead) + nextNeed);
        log(M, name(M, ev.seat) + ' ' + lead);
        DW.sfx.play('score');
        return sleep(R ? 100 : 300);
      }
      case 'layoff': {
        var target = q(M, '.mg[data-meld="' + ev.meld + '"]') || q(M, '.zone');
        DW.sfx.play('card_play');
        return fly(ev.seat === 0 ? handCardEl(M, ev.card) : seatEl(M, ev.seat), target, imgId(ev.card)).then(function () { return sleep(ms('afterFly')); });
      }
      case 'joker-swap': {
        var mg = q(M, '.mg[data-meld="' + ev.meld + '"]'), who = ev.seat === 0 ? q(M, '.hand') : seatEl(M, ev.seat);
        DW.sfx.play('card_play');
        toast(M, (ev.seat === 0 ? '**حرّرت** الجوكر' : '**' + name(M, ev.seat) + '** حرّر الجوكر'));
        return Promise.all([flyMany(M, ev.seat === 0 ? function (i) { return handCardEl(M, ev.cards[i]); } : who, mg, ev.cards.map(imgId)),
          sleep(ms('fly') * 0.5).then(function () { return fly(mg, who, imgId(ev.joker)); })]).then(function () { return sleep(ms('afterFly')); });
      }
      case 'discard': {
        DW.sfx.play('card_play', ms('fly') * 0.8);
        return fly(ev.seat === 0 ? handCardEl(M, ev.card) : seatEl(M, ev.seat), q(M, '[data-pile="discard"]'), imgId(ev.card))
          .then(function () { return sleep(ms('afterFly')); });
      }
      case 'reshuffle':
        DW.sfx.play('shuffle');
        toast(M, '**انخلطت الأرض** — كومة جديدة');
        return sleep(R ? 200 : 600);
      case 'go-out':
        M.outHand = ev.hand;
        if (!ev.hand) toast(M, '**' + (ev.seat === 0 ? 'خلصت!' : name(M, ev.seat) + ' خلص!') + '**');
        log(M, name(M, ev.seat) + (ev.hand ? ' سوّى هند!' : ' خلص'));
        return sleep(R ? 200 : 500);
      case 'round-end': return roundSheet(M, ev);
      case 'round-void':
        toast(M, 'الكومة خلصت ثالث مرة — **الجولة انلغت**');
        return sleep(R ? 300 : 1200);
      case 'deal': {
        M.G = after; M.order = sortKeys(after.hands[0], 'runs'); clearPlan(M); M.thinking = -1; M.U.turn = -1;
        render(M);
        DW.sfx.play('shuffle');
        for (var i = 0; i < 6; i++) DW.sfx.play('card_deal', 120 + i * 70);
        dealIn(M);
        return sleep(R ? 150 : ms('shuffle') + 300);
      }
      case 'game-over': return overSheet(M, ev);
    }
    return null;
  }
  function roundSheet(M, ev) {
    var G = M.G, n = G.players, mySide = H.side(G, 0), rows = [];
    if (G.partners) [0, 1].forEach(function (t) {
      var seats = [t, t + 2], out = seats.indexOf(ev.winner) >= 0;
      rows.push({ name: t === 0 ? 'فريقنا' : 'فريقهم', seat: null, status: out ? 'out' : seats.some(function (s) { return G.down[s]; }) ? 'down' : 'up',
        left: out ? [] : [].concat(ev.hands[t], ev.hands[t + 2]).map(imgId), points: ev.points[t], total: ev.scores[t] });
    });
    else for (var s = 0; s < n; s++) rows.push({ name: s === 0 ? 'أنت' : M.names[s], seat: s, status: s === ev.winner ? 'out' : G.down[s] ? 'down' : 'up',
      left: ev.hands[s].map(imgId), points: ev.points[s], total: ev.scores[s] });
    DW.sfx.play(ev.points[mySide] < 0 ? 'win_round' : 'lose_round');
    log(M, 'نهاية الجولة: ' + (ev.winner === 0 ? 'خلصت' : name(M, ev.winner) + ' خلص') + (ev.hand ? ' — هند!' : ''));
    return sleep(ms('sheet')).then(function () {
      return new Promise(function (res) { DW.ui.showHandRound({ round: { no: G.played + 1, of: Math.max(G.rounds, G.played + 1) }, winner: ev.winner, hand: !!ev.hand, partners: G.partners, rows: rows }, res); });
    });
  }
  function overSheet(M, ev) {
    var G = M.G, rows, lo = ev.scores.indexOf(Math.min.apply(null, ev.scores)), sr; // lowest total wins (a tie plays one more round)
    if (G.partners) sr = DW.ui.series('hand2', M.names.map(function (n, s) { return s === 0 ? 'me' : n; }), [{ label: 'فريقنا', seats: [0, 2], mine: true }, { label: 'فريقهم', seats: [1, 3] }], lo);
    else sr = series(M, 'hand', lo);
    if (G.partners) rows = [{ name: 'فريقنا', seat: null, team: 0, total: ev.scores[0] }, { name: 'فريقهم', seat: null, team: 1, total: ev.scores[1] }];
    else rows = ev.scores.map(function (v, s) { return { name: s === 0 ? 'أنت' : M.names[s], seat: s, total: v }; });
    DW.sfx.play(ev.winner === 0 ? 'win_round' : 'lose_round', 200);
    return new Promise(function (res) {
      DW.ui.showHandOver({ rows: rows, partners: G.partners, series: sr }, function () { res(); M.hooks.onAgain(); }, function () { res(); M.hooks.onExit(); });
    });
  }

  function series(M, kind, winner) { // «سلسلة الليلة»: one group per seat (seat 0 = me)
    var names = M.names.map(function (n, s) { return s === 0 ? 'me' : n; });
    return DW.ui.series(kind, names, names.map(function (n, s) { return { label: s === 0 ? 'أنت' : n, seats: [s], mine: s === 0 }; }), winner);
  }

  // ---------- moves ----------
  function run(M, G, events) { // animate a move's events, then show the new state
    M.busy = true; M.thinking = -1; M.U.turn = -1; clearTimeout(M.timer);
    var p = Promise.resolve();
    events.forEach(function (ev) { p = p.then(function () { if (!M.dead) return on(M, ev, G); }); });
    return p.then(function () {
      if (M.dead) return;
      M.G = G; syncOrder(M); M.busy = false;
      if (!game.isOver(G)) next(M);
    }).catch(function (e) { console.error(e); });
  }
  function act(M, seat, mv) {
    if (M.dead) return false;
    if (seat === 0) {
      var err = H.check(M.G, 0, mv); // the engine's own words, said by the designer's DW.handError
      if (err) { error(M, DW.handError(err)); return false; }
    }
    if (M.net) {
      if (seat !== 0 || M.netWait || M.busy) return false;
      M.netWait = true; clearTimeout(M.timer); M.net.send(mv); return true;
    }
    if (M.busy) return false;
    var r = game.apply(M.G, seat, mv);
    if (r.error) { console.warn('hand: move refused', seat, JSON.stringify(mv), r.error); return false; }
    if (seat === 0) { M.toast = null; }
    run(M, r.state, r.events);
    return true;
  }
  function next(M) {
    if (M.dead || game.isOver(M.G)) return;
    var G = M.G, seat = game.current(G);
    M.U.turn = seat;
    M.deadline = Date.now() + (seat === 0 ? TURN_S : BOT_TURN_S) * 1000;
    if (seat !== 0 || M.auto) { // M.auto: browser tests play my seat too
      M.thinking = seat; render(M);
      if (M.net) return;
      var mv = BOT.chooseMove(game.view(G, seat), null, M.botRng);
      var wait = mv.draw || mv.take ? ms('botDraw') : mv.discard ? ms('botDiscard') : ms('botMeld');
      M.timer = setTimeout(function () { if (!M.dead && !M.busy) act(M, seat, mv); }, wait + Math.random() * ms('spread'));
      return;
    }
    M.thinking = -1; render(M);
    if (G.phase === 'draw') DW.sfx.play('your_turn');
    clearTimeout(M.timer);
    M.timer = setTimeout(function () { // out of time: the bot plays this step for you
      if (M.dead || M.busy || M.U.turn !== 0) return;
      clearPlan(M); toast(M, 'خلص وقتك — لعبنا عنك');
      act(M, 0, BOT.chooseMove(myView(M), myLegal(M), M.botRng));
    }, TURN_S * 1000);
  }

  // ---------- input (the designer's DW.handUI reports every touch) ----------
  function bind(M) {
    function mine() { return !M.dead && !M.busy && !M.netWait && M.U.turn === 0; }
    DW.handUI.bind(M.el, {
      select: function (k) {
        if (M.dead) return;
        var i = M.sel.indexOf(k); if (i >= 0) M.sel.splice(i, 1); else M.sel.push(k);
        DW.sfx.play('ui_hover'); render(M);
      },
      reorder: function (keys) { if (M.dead) return; M.order = keys.filter(function (k) { return k !== M.taking && M.G.hands[0].indexOf(k) >= 0; }); syncOrder(M); render(M); },
      sort: function (mode) { if (M.dead) return; M.order = sortKeys(M.order, mode); DW.sfx.play('card_pick'); render(M); },
      draw: function () { if (mine() && M.G.phase === 'draw' && !M.taking) act(M, 0, { draw: true }); },
      takeDiscard: function () {
        var top = M.G.discard[M.G.discard.length - 1];
        if (!mine() || M.G.phase !== 'draw' || !top || M.taking) return;
        M.taking = top; M.sel = [top]; M.staged = []; DW.sfx.play('card_pick'); render(M);
      },
      untake: function () { if (M.dead) return; clearPlan(M); render(M); },
      stage: function () {
        if (!mine()) return;
        if (!H.analyze(M.sel)) return error(M, DW.handError('not a meld'));
        M.staged.push(M.sel.slice()); M.sel = []; DW.sfx.play('card_pick'); render(M);
      },
      unstage: function (i) { if (M.dead) return; M.staged.splice(i, 1); render(M); },
      down: function () {
        if (!mine()) return;
        var melds = M.staged.slice();
        if (M.sel.length >= 3 && H.analyze(M.sel)) melds.push(M.sel.slice());
        if (!melds.length) return error(M, DW.handError('no melds'));
        var mv = M.taking ? { take: { melds: melds } } : { meld: melds };
        if (act(M, 0, mv)) clearPlan(M);
      },
      discard: function (k) {
        if (!mine() || M.G.phase !== 'play' || M.taking) return;
        k = k || M.sel[0]; if (!k) return error(M, 'اختر ورقة ترميها');
        if (act(M, 0, { discard: k })) clearPlan(M);
      },
      layoff: function (id) { if (mine() && M.sel.length === 1 && act(M, 0, { layoff: { card: M.sel[0], meld: id } })) clearPlan(M); },
      swap: function (id) { if (mine() && act(M, 0, { swap: { meld: id, cards: M.sel.slice() } })) clearPlan(M); },
      zoom: function (seat) { if (!M.dead) DW.ui.showZone(seat, M.el); }
    });
    M.el.onclick = function (e) {
      var a = e.target.closest('[data-act]');
      if (a) {
        var k = a.getAttribute('data-act');
        if (k === 'sound' || k === 'gear' || k === 'rules') return;
        if (k === 'leave') { M.hooks.onExit(); return; }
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

  function make(el, hooks, G, names, extra) {
    var M = { el: el, hooks: hooks, G: G, names: names, botRng: DW.rng.make((Date.now() >>> 0) ^ 0x4A11), order: sortKeys(G.hands[0], 'runs'),
      sel: [], staged: [], taking: null, U: { turn: -1 }, toast: null, error: null, bubble: null, reactOpen: false,
      chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: false, dead: false, timer: 0, deadline: 0 };
    for (var k in extra) M[k] = extra[k];
    DW.ui.hide();
    if (DW.preloadCards) DW.preloadCards();
    bind(M);
    return M;
  }
  function firstDeal(M) {
    M.busy = true; render(M);
    DW.sfx.play('shuffle');
    for (var i = 0; i < 6; i++) DW.sfx.play('card_deal', 150 + i * 70);
    dealIn(M);
    return sleep(reduced() ? 150 : ms('shuffle') + 400).then(function () { M.busy = false; if (!M.dead) next(M); });
  }

  var api = DW.handTable = {
    // opts: {players: 2..6, partners: bool, firstDown: 'rising' | '51', rounds}; hooks: {onExit(), onAgain()}
    start: function (el, opts, hooks) {
      var seed = (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
      var G = game.create({ players: opts.players, partners: !!opts.partners, firstDown: opts.firstDown, rounds: opts.rounds }, seed);
      var names = NAMES.slice(0, G.players); if (DW.player) names[0] = DW.player.name();
      if (opts.test && opts.test.last) G.played = G.rounds - 1; // browser tests only: the last round of the match
      var M = make(el, hooks, G, names, { auto: !!(opts.test && opts.test.auto) });
      firstDeal(M);
      return M;
    },
    // Online: net = {send(move), chat(text, kind), names[], bots[], offline[], G, legal, view, fresh, events}; my seat is 0 in G.
    startNet: function (el, net, hooks) {
      var M = make(el, hooks, net.G, net.names, { net: net, bots: net.bots, offline: net.offline, netLegal: net.legal, netView: net.view, netQ: Promise.resolve() });
      M.order = sortKeys(net.G.hands[0], 'runs');
      api.feed(M, net.G, net.events, net.legal, net.view, net.fresh);
      return M;
    },
    feed: function (M, G, events, legal, view, fresh) {
      M.netQ = M.netQ.then(function () {
        if (M.dead) return;
        M.netLegal = legal; M.netView = view; M.netWait = false;
        clearTimeout(M.timer); M.thinking = -1;
        if (events && events[0] && events[0].type === 'start') { M.G = G; M.order = sortKeys(G.hands[0], 'runs'); clearPlan(M); return firstDeal(M); }
        if (fresh || !events || !events.length) { M.G = G; syncOrder(M); render(M); next(M); return; }
        return run(M, G, events);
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
      M.dead = true; clearTimeout(M.timer); DW.ui.hide();
      var l = document.querySelector('.fly-layer'); if (l) l.innerHTML = '';
      M.el.onclick = null;
    }
  };
})(window);
