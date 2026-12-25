// «الكذّاب» table: engine (js/games/liar.js) + bots -> the designer's Liar table (design/table.js, kind:'liar') and the 3D
// revolver (design/revolver/revolver.js, DW.revolver). You are seat 0. The table draws from M.V = the engine's view of
// seat 0 (local: game.view; online: the room's private view, rotated so my seat is 0). Locally M.G is the full state.
// A move's events are played one after another while M.V still shows the state BEFORE the move; then M.V = after.
(function (root) {
  var DW = root.DW, game = DW.engine.games.liar, BOT = DW.bot.liar.medium;
  var NAMES = ['أنت', 'سالم', 'بو خالد', 'نوف', 'فهد', 'مشاري'];
  var TURN_S = 30, BOT_TURN_S = 20;
  // Pacing (ms), [normal, reduced motion]. Card flights follow the Kout table (my throw 300, bot throw 360); bots think a
  // little longer than in Kout: a bluff needs a beat. The reveal and the trigger moment carry their own timing (DW.revolver.T).
  var T = { shuffle: [600, 250], dealIn: [340, 0], myThrow: [300, 170], botThrow: [360, 200], botThink: [650, 350], botCall: [900, 400],
    spread: [550, 150], afterPlay: [150, 60], afterReveal: [350, 100], afterShot: [500, 150], roundGap: [450, 150], toast: [2400, 2400], error: [2400, 2400] };
  function reduced() { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
  function ms(k) { return T[k][reduced() ? 1 : 0]; }
  function sleep(t) { return new Promise(function (r) { setTimeout(r, t); }); }
  function imgId(id) { if (id === 'XR') return 'JK1'; if (id === 'XB') return 'JK2'; var b = id.split(':')[0]; return b.slice(1) + b[0]; } // 'SK:2' -> 'KS'
  function name(M, s) { return s === 0 ? 'أنت' : M.names[s]; }
  function rankAr(r) { return DW.liarRank(r); }

  // ---------- the designer's state ----------
  function mine(M) { return !M.dead && !M.busy && !M.netWait && M.U.turn === 0; }
  function view(M) {
    var V = M.V, n = V.players, my = mine(M), top = V.pile[V.pile.length - 1], pile = 0;
    V.pile.forEach(function (p) { pile += p.count; });
    return {
      kind: 'liar', game: 'الكذّاب', room: M.net ? (M.net.room || 'أونلاين') : n + ' لاعبين', n: n, me: 0,
      players: M.names.map(function (nm, i) {
        return { name: nm, av: nm.charAt(0), avc: i + 1, team: i, cards: V.counts[i], bot: M.bots ? !!M.bots[i] : i !== 0,
          thinking: M.thinking === i, out: !V.alive[i], gun: { used: V.pulls[i] }, off: !!(M.offline && M.offline[i]) };
      }),
      liar: { table: V.tableRank, pile: pile, last: top ? { seat: top.seat, count: top.count, claim: V.tableRank } : null,
        canPlay: my && V.hand.length > 0, canCall: my && V.pile.length > 0, round: V.round, alive: V.alive.filter(Boolean).length },
      hand: M.hideHand ? [] : V.hand.map(function (c, i) { return { c: imgId(c), sel: M.sel.indexOf(i) >= 0 }; }),
      turn: M.U.turn, turnTime: M.U.turn === 0 ? TURN_S : BOT_TURN_S, turnDeadline: M.deadline,
      toast: M.toast, error: M.error, muted: DW.sfx.muted, chat: M.chat, reactOpen: M.reactOpen, bubble: M.bubble
    };
  }
  function render(M) {
    if (M.dead) return;
    M.st = view(M);
    DW.renderTable(M.st, M.el);
    if (DW.app) DW.app.decorate(M.el);
  }
  function toast(M, text) {
    var t = M.toast = { text: text };
    if (!M.busy) render(M);
    setTimeout(function () { if (M.toast === t) { M.toast = null; if (!M.busy) render(M); } }, ms('toast'));
  }
  function error(M, text) {
    var e = M.error = text;
    DW.sfx.play('ui_click'); render(M);
    setTimeout(function () { if (M.error === e) { M.error = null; if (!M.busy) render(M); } }, ms('error'));
  }
  function log(M, text) { M.chat.msgs.push({ seat: -1, text: text }); if (!M.chat.open) M.chat.unread = (M.chat.unread || 0) + 1; }

  // ---------- sounds of the reveal and the revolver (DW.revolver.SFX names the files; the heartbeat loops) ----------
  function stopBeat(M) { if (M.beat) { M.beat(); M.beat = null; } }
  function sfxOn(M, seat, lie) {
    return function (evt) {
      if (M.dead) return stopBeat(M);
      if (evt === 'tension-start') { stopBeat(M); M.beat = DW.sfx.loop('heartbeat_loop'); return; }
      if (evt === 'tension-end' || evt === 'done') return stopBeat(M);
      if (evt === 'bang') return DW.sfx.play(seat === 0 ? 'gunshot' : 'gunshot_far'); // a shot at another seat sounds further away
      if (evt === 'verdict') return DW.sfx.play(lie ? 'verdict_caught' : 'verdict_wrong');
      var f = DW.revolver.SFX[evt];
      if (f && f !== 'heartbeat_loop') DW.sfx.play(f);
    };
  }

  // ---------- engine events -> animation steps (the DOM still shows the state before the move) ----------
  function on(M, ev, after) {
    var R = reduced();
    switch (ev.type) {
      case 'play': {
        for (var i = 0; i < ev.count; i++) DW.sfx.play('card_play', i * 80);
        if (ev.seat === 0) {
          var cards = M.pending || [];
          M.sel = cards.map(function (c) { return M.V.hand.indexOf(c); }).filter(function (i) { return i >= 0; });
          M.pending = null;
          render(M);
          return new Promise(function (res) { DW.liar.playMine(M.el, res, ms('myThrow')); }).then(function () { return sleep(ms('afterPlay')); });
        }
        log(M, name(M, ev.seat) + ' نزّل ' + ev.count + ' وقال ' + ev.count + ' × ' + rankAr(ev.rank));
        return new Promise(function (res) { DW.liar.playFrom(M.el, DW.posOf(M.st, ev.seat), ev.count, res, ms('botThrow')); })
          .then(function () { return sleep(ms('afterPlay')); });
      }
      case 'call':
        M.call = ev;
        log(M, name(M, ev.by) + ': كذّاب! على ' + name(M, ev.against));
        return null;
      case 'reveal': {
        var by = M.call ? M.call.by : -1, lie = !ev.truthful, loser = lie ? ev.seat : by;
        M.sel = []; render(M);
        return DW.liar.reveal(M.el, { by: by, against: ev.seat, cards: ev.cards.map(imgId), table: ev.rank, lie: lie, loser: loser, on: sfxOn(M, loser, lie) })
          .then(function () { return sleep(ms('afterReveal')); })
          .then(function () { DW.ui.hide('reveal'); });
      }
      case 'trigger':
        return DW.liar.moment(M.el, { seat: ev.seat, used: ev.chamber, bang: ev.bang, on: sfxOn(M, ev.seat) }).then(function () {
          stopBeat(M);
          M.V.pulls[ev.seat] = ev.pulls;
          if (ev.bang) { M.V.alive[ev.seat] = false; M.V.counts[ev.seat] = 0; if (ev.seat === 0) M.V.hand = []; }
          log(M, name(M, ev.seat) + (ev.bang ? ' — طاخ! برّا اللعبة' : ' — طقّ! نجا (الخطر صار 1 من ' + (6 - ev.pulls) + ')'));
          render(M);
          return sleep(ms('afterShot'));
        });
      case 'eliminated':
        M.outList.push({ seat: ev.seat, round: M.V.round });
        return null;
      case 'round-end': return sleep(ms('roundGap'));
      case 'deal':
        M.V = after; M.sel = []; M.thinking = -1; M.U.turn = -1; M.hideHand = false;
        render(M);
        dealSounds();
        DW.dealIn(M.el, ms('dealIn'));
        return sleep(R ? 150 : ms('shuffle') + 250);
      case 'table-card':
        DW.sfx.play('card_flip_reveal');
        toast(M, 'جولة جديدة · ورقة الطاولة **' + rankAr(ev.rank) + '**');
        log(M, 'الجولة ' + ev.round + ' · ورقة الطاولة ' + rankAr(ev.rank));
        return sleep(R ? 100 : 400);
      case 'game-over': return overSheet(M, ev);
    }
    return null;
  }
  function dealSounds() { DW.sfx.play('shuffle'); for (var i = 0; i < 5; i++) DW.sfx.play('card_deal', 120 + i * 70); }
  function overSheet(M, ev) {
    DW.sfx.play(ev.winner === 0 ? 'win_round' : 'lose_round', 200);
    render(M);
    return new Promise(function (res) {
      DW.ui.showLiarOver({ winner: ev.winner, out: M.outList.slice(), series: series(M, 'liar', ev.winner) }, function () { res(); M.hooks.onAgain(); }, function () { res(); M.hooks.onExit(); });
    });
  }

  function series(M, kind, winner) { // «سلسلة الليلة»: one group per seat (seat 0 = me)
    var names = M.names.map(function (n, s) { return s === 0 ? 'me' : n; });
    return DW.ui.series(kind, names, names.map(function (n, s) { return { label: s === 0 ? 'أنت' : n, seats: [s], mine: s === 0 }; }), winner);
  }

  // ---------- moves ----------
  function run(M, after, events, G) { // animate a move's events, then show the new state
    M.busy = true; M.thinking = -1; M.U.turn = -1; clearTimers(M);
    var p = Promise.resolve();
    events.forEach(function (ev) { p = p.then(function () { if (!M.dead) return on(M, ev, after); }); });
    return p.then(function () {
      if (M.dead) return;
      M.V = after; if (G) M.G = G;
      M.sel = M.sel.filter(function (i) { return i < M.V.hand.length; });
      M.busy = false;
      if (!M.V.over) next(M);
    }).catch(function (e) { console.error(e); M.busy = false; });
  }
  function act(M, seat, mv) {
    if (M.dead) return false;
    if (seat === 0) {
      if (mv.play && (mv.play.length < 1 || mv.play.length > 3)) { error(M, 'اختر من 1 إلى 3 أوراق'); return false; }
      if (mv.call && !M.V.pile.length) { error(M, 'ما في شي تكذّبه'); return false; }
      M.pending = mv.play || null;
    }
    if (M.net) {
      if (seat !== 0 || M.netWait || M.busy) return false;
      M.netWait = true; clearTimers(M); render(M); M.net.send(mv); return true;
    }
    if (M.busy) return false;
    var r = game.apply(M.G, seat, mv);
    if (r.error && seat !== 0) r = game.apply(M.G, seat, game.legalMoves(M.G, seat)[0]); // a confused bot never stalls the table (as in rooms)
    if (r.error) { console.warn('liar: move refused', seat, JSON.stringify(mv), r.error); return false; }
    if (seat === 0) M.toast = null;
    run(M, game.view(r.state, 0), r.events, r.state);
    return true;
  }
  function clearTimers(M) { clearTimeout(M.timer); M.ticks.forEach(clearTimeout); M.ticks = []; }
  function next(M) {
    if (M.dead || M.V.over) return;
    var V = M.V, seat = V.turn;
    M.U.turn = seat;
    M.deadline = Date.now() + (seat === 0 ? TURN_S : BOT_TURN_S) * 1000;
    if (seat !== 0) {
      M.thinking = seat; render(M);
      if (M.net) return;
      var mv = BOT.chooseMove(game.view(M.G, seat), null, M.botRng);
      clearTimers(M);
      M.timer = setTimeout(function () { if (!M.dead && !M.busy) act(M, seat, mv); }, (mv.call ? ms('botCall') : ms('botThink')) + Math.random() * ms('spread'));
      return;
    }
    M.thinking = -1;
    if (V.mustCall) M.toast = { text: 'ما عندك ورق — لازم تقول **كذّاب!**' };
    render(M);
    DW.sfx.play('your_turn');
    clearTimers(M);
    for (var s = 5; s >= 1; s--) M.ticks.push(setTimeout(function () { if (mine(M)) DW.sfx.play('count_tick'); }, (TURN_S - s) * 1000));
    M.timer = setTimeout(function () { // out of time: the bot plays this turn for you
      if (!mine(M)) return;
      M.sel = []; toast(M, 'خلص وقتك — لعبنا عنك');
      act(M, 0, BOT.chooseMove(M.V, null, M.botRng));
    }, TURN_S * 1000);
  }

  // ---------- input (the designer's DW.liarUI reports the taps) ----------
  function bind(M) {
    DW.liarUI.bind(M.el, {
      select: function (i) {
        if (!mine(M)) return;
        var k = M.sel.indexOf(i);
        if (k >= 0) M.sel.splice(k, 1);
        else if (M.sel.length >= 3) return error(M, 'أقصى شي 3 أوراق');
        else M.sel.push(i);
        DW.sfx.play('card_pick'); render(M);
      },
      play: function () {
        if (!mine(M)) return;
        var cards = M.sel.map(function (i) { return M.V.hand[i]; });
        act(M, 0, { play: cards });
      },
      call: function () { if (mine(M)) act(M, 0, { call: true }); }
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

  function make(el, hooks, V, names, extra) {
    var M = { el: el, hooks: hooks, V: V, names: names, botRng: DW.rng.make((Date.now() >>> 0) ^ 0x1A12), sel: [], U: { turn: -1 },
      toast: null, error: null, bubble: null, reactOpen: false, chat: { open: false, unread: 0, msgs: [] }, thinking: -1, busy: false,
      dead: false, timer: 0, ticks: [], deadline: 0, outList: [], pending: null, beat: null };
    for (var k in extra) M[k] = extra[k];
    DW.ui.hide();
    if (DW.preloadCards) DW.preloadCards();
    (root.requestIdleCallback || function (f) { setTimeout(f, 200); })(function () { if (!M.dead && DW.revolver.warm) DW.revolver.warm(); });
    bind(M);
    return M;
  }
  // Match start: the load ceremony (one round into the cylinder), then the first deal.
  function firstDeal(M) {
    M.busy = true; M.hideHand = true; M.outList = []; render(M);
    return DW.liar.moment(M.el, { mode: 'load', on: sfxOn(M, -1) }).then(function () {
      if (M.dead) return;
      M.hideHand = false; render(M);
      dealSounds();
      DW.dealIn(M.el, ms('dealIn'));
      DW.sfx.play('card_flip_reveal', 300);
      toast(M, 'ورقة الطاولة **' + rankAr(M.V.tableRank) + '**');
      return sleep(reduced() ? 150 : ms('shuffle') + 350);
    }).then(function () { if (M.dead) return; M.busy = false; next(M); }).catch(function (e) { console.error(e); M.busy = false; });
  }

  var api = DW.liarTable = {
    // opts: {players: 2..6, test?: {bullets:[chamber per seat]} (browser tests only)}; hooks: {onExit(), onAgain()}
    start: function (el, opts, hooks) {
      var seed = (Date.now() ^ Math.floor(Math.random() * 4294967296)) >>> 0;
      var G = game.create({ players: opts.players }, seed);
      if (opts.test && opts.test.bullets) G.bullet = opts.test.bullets.slice(0, G.players);
      var names = NAMES.slice(0, G.players); if (DW.player) names[0] = DW.player.name();
      var M = make(el, hooks, game.view(G, 0), names, { G: G });
      firstDeal(M);
      return M;
    },
    // Online: net = {send(move), chat(text, kind), names[], bots[], offline[], G, legal, view, fresh, events}; my seat is 0.
    startNet: function (el, net, hooks) {
      var M = make(el, hooks, net.view, net.names, { net: net, bots: net.bots, offline: net.offline, netQ: Promise.resolve() });
      api.feed(M, net.G, net.events, net.legal, net.view, net.fresh);
      return M;
    },
    feed: function (M, G, events, legal, view, fresh) {
      M.netQ = M.netQ.then(function () {
        if (M.dead) return;
        M.netWait = false; clearTimers(M); M.thinking = -1;
        if (events && events[0] && events[0].type === 'start') { M.V = view; M.sel = []; return firstDeal(M); }
        if (fresh || !events || !events.length) { M.V = view; M.sel = []; render(M); next(M); return; }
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
      M.netWait = false; M.pending = null;
      if (M.dead || M.busy) return;
      error(M, reason === 'stale' ? 'اللعب تغيّر — حاول مرة ثانية' : 'الحركة ما انقبلت');
      next(M);
    },
    stop: function (M) {
      M.dead = true; clearTimers(M); stopBeat(M); DW.ui.hide();
      var l = document.querySelector('.fly-layer'); if (l) l.innerHTML = '';
      M.el.onclick = null;
      if (DW.revolver.destroy) DW.revolver.destroy();
    }
  };
})(window);
