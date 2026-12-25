// Play with friends by room code (Kout, Baloot). The host's browser runs the engine and the bots (js/net/room.js); every
// player's table is the same animation code as the local game (kout-table.js / baloot-table.js) fed by room snapshots.
// The table always has MY seat at 0: public state and events are rotated (seats) and, when my seat is odd, team-swapped,
// so "team 0 = my team" and "team = seat % 2" stay true in table coordinates. Moves carry no seats, so they go out as is.
(function (root) {
  var DW = root.DW, NET = DW.net;
  if (!NET) return;
  var GAMES = { kout: { api: function () { return DW.koutTable; }, title: 'الكوت' }, baloot: { api: function () { return DW.balootTable; }, title: 'البلوت' },
    hand: { api: function () { return DW.handTable; }, title: 'الهند' }, liar: { api: function () { return DW.liarTable; }, title: 'الكذّاب' },
    madaqish: { api: function () { return DW.madaqishTable; }, title: 'مداقش' } };
  // «الكذّاب» / «مداقش» are solo games (no teams): these keys hold seats, these arrays are indexed by seat, debts is seat x seat.
  var SOLO = { solo: true, seatKeys: { loser: 1, winner: 1, from: 1, to: 1, boss: 1, starter: 1 }, seatVals: { winners: 1, lenders: 1 }, matrix: { debts: 1 },
    seatIdx: { alive: 1, pulls: 1, balance: 1, entries: 1, status: 1, haggles: 1, categories: 1, balances: 1 } };

  // ---------- seat rotation ----------
  var SEAT = { seat: 1, by: 1, against: 1, bidder: 1, dealer: 1, turn: 1, buyer: 1, owner: 1, leader: 1, hokmBy: 1, sunBy: 1, doubler: 1 };
  var SEAT_IDX = { hands: 1, counts: 1, revealed: 1, declared: 1 };    // arrays indexed by seat
  var SEAT_VALS = { order: 1, balootBy: 1 };                          // arrays of seats
  var TEAM = { team: 1, loser: 1, winner: 1, kabout: 1, counting: 1, projTeam: 1 };
  var TEAM_IDX = { scores: 1, tricks: 1, points: 1, raw: 1, baloot: 1, proj: 1, projOwn: 1, conv: 1, totals: 1, projects: 1 };
  function rot(x, me, n, opt) {
    opt = opt || {};
    var swap = me % 2 === 1;
    function seat(s) { return typeof s === 'number' && s >= 0 && s < n ? (s - me + n) % n : s; }
    function team(t) { return swap && (t === 0 || t === 1) ? 1 - t : t; }
    function turn(a) { return a.slice(me).concat(a.slice(0, me)); }
    function walk(v, key) {
      if (Array.isArray(v)) {
        if (opt.matrix && opt.matrix[key] && v.length === n) return turn(v).map(function (row) { return turn(row); });
        if ((SEAT_IDX[key] || (opt.seatIdx && opt.seatIdx[key]) || (opt.sideSeat && TEAM_IDX[key])) && v.length === n) return v.slice(me).concat(v.slice(0, me)).map(function (x) { return walk(x, null); });
        if (SEAT_VALS[key] || (opt.seatVals && opt.seatVals[key])) return v.map(seat);
        if (TEAM_IDX[key] && v.length === 2 && swap && !opt.sideSeat && !opt.solo) return [walk(v[1], null), walk(v[0], null)];
        return v.map(function (x) { return walk(x, null); });
      }
      if (v && typeof v === 'object') {
        var o = {};
        for (var k in v) o[k] = SEAT[k] || (opt.seatKeys && opt.seatKeys[k]) || (k === 'winner' && (opt.sideSeat || opt.winnerSeat)) ? seat(v[k]) : TEAM[k] && !opt.solo ? team(v[k]) : walk(v[k], k);
        return o;
      }
      return v;
    }
    return walk(x, null);
  }
  // A table state from the public snapshot + my private view: other hands are face-down placeholders.
  function rotOpt(game, pub) { return game === 'hand' ? { seatIdx: { down: 1 }, sideSeat: !pub.partners } : game === 'liar' || game === 'madaqish' ? SOLO : {}; }
  function build(game, pub, priv, me, n) {
    if (rotOpt(game, pub) === SOLO) return rot(priv.view, me, n, SOLO); // these tables draw from my own (complete) view
    var G = rot(pub, me, n, rotOpt(game, pub)), hand = priv.view.hand.slice();
    G.hands = (G.counts || []).map(function (c, i) { return i === 0 ? hand : new Array(c).fill('back'); });
    if (game === 'baloot') G.avail = [priv.view.projects || [], null, null, null];
    return G;
  }
  // Moves that name a seat (مداقش: offer, demand, forgive) go out in room seats, not table seats.
  function unrot(game, mv, me, n) {
    if (game !== 'madaqish') return mv;
    function abs(s) { return (s + me) % n; }
    var m = JSON.parse(JSON.stringify(mv));
    if (m.offer) m.offer.to = abs(m.offer.to);
    if (typeof m.demand === 'number') m.demand = abs(m.demand);
    if (typeof m.forgive === 'number') m.forgive = abs(m.forgive);
    return m;
  }
  DW.online = { rot: rot, build: build, unrot: unrot };

  // ---------- bots on the host: keep the «كشف» window open after a round; Baloot's public view hides seat 0's projects ----------
  function reviewWait(v) { return v.phase === 'review' ? 12000 : 0; }
  if (DW.bot.kout && DW.bot.kout.medium) DW.bot.kout.medium.delay = reviewWait;
  if (DW.bot.baloot && DW.bot.baloot.medium) DW.bot.baloot.medium.delay = reviewWait;
  if (DW.bot.hand && DW.bot.hand.medium) DW.bot.hand.medium.delay = function (v) { return v.phase === 'play' ? 850 : 0; }; // meld turns: room for eyes
  // A new round of «الكذّاب» comes right after a reveal + trigger moment (~8 s on every screen; the first one after the load
  // ceremony); a new «مداقش» round after the showdown and its result line. Bots wait so the room never runs ahead of the tables.
  if (DW.bot.liar) DW.bot.liar.medium.delay = function (v) { return v.pile.length ? 1100 : v.round === 1 ? 6000 : 9500; };
  if (DW.bot.madaqish) DW.bot.madaqish.medium.delay = function (v) {
    return v.phase === 'enter' && v.status.every(function (x) { return x !== 'in' && x !== 'skip'; }) ? 6500 : v.phase === 'neg' ? 1300 : 900;
  };
  NET.config.publicView = function (game, state) {
    var v = game.view(state, 0);
    delete v.hand; delete v.seat; delete v.projects; // projects = a seat's own possible projects: as secret as its hand
    return v;
  };

  // ---------- small DOM helpers (text only, never innerHTML with user text) ----------
  function $(sel, el) { return (el || document).querySelector(sel); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function say(text) { // a short notice on whatever screen is up
    var n = $('.net-note') || document.body.appendChild(el('div', 'net-note'));
    n.textContent = text; n.classList.add('on');
    clearTimeout(say.t); say.t = setTimeout(function () { n.classList.remove('on'); }, 3800);
  }
  var ERR = { 'bad-code': 'الكود غلط', 'no-crypto': 'المتصفح ما يدعم التشفير', 'no-broker': 'ما قدرنا نتصل — شيك على النت', 'no-room': 'ما في غرفة بهالكود', 'no-server': 'السيرفرات مشغولة، جرّب بعد شوي',
    'no-answer': 'صاحب الغرفة مو موجود الحين', full: 'الغرفة مليانة', kicked: 'صاحب الغرفة طلّعك', 'host-gone': 'صاحب الغرفة طلع — انتهت الغرفة', closed: 'صاحب الغرفة سكّر الغرفة' };

  // ---------- a guest's last room: a dropped or reloaded phone gets back to its seat with one tap ----------
  // (the host knows this browser by its device id for that code, so the seat a bot was holding is given back)
  var GKEY = 'dwnet.guest', GUEST_MS = 3 * 3600e3;
  function guestRoom() { try { var g = JSON.parse(root.localStorage.getItem(GKEY)); return g && g.code && Date.now() - g.ts < GUEST_MS ? g : null; } catch (e) { return null; } }
  function setGuest(code) { try { if (code) root.localStorage.setItem(GKEY, JSON.stringify({ code: code, ts: Date.now() })); else root.localStorage.removeItem(GKEY); } catch (e) { } }

  // ---------- the session ----------
  var S = null; // { room, game, el, M, api, snap, priv, drawn, gid, lobby }
  function end(msg) {
    if (!S) return;
    var s = S; S = null;
    if (!s.room.isHost) setGuest(null); // left on purpose, or the room ended: nothing to come back to
    try { if (s.M && s.api) s.api.stop(s.M); } catch (e) { }
    try { s.room.leave(); } catch (e) { }
    if (s.obs) s.obs.disconnect();
    DW.ui.hide();
    DW.app.home();
    offerResume();
    if (msg) say(msg);
  }
  function seatsInfo() { // table-order (my seat = 0) names, bot flags, offline flags
    var L = S.lobby, n = L.seats.length, me = S.room.seat(), names = [], bots = [], off = [];
    for (var i = 0; i < n; i++) {
      var s = L.seats[(i + me) % n];
      names.push(i === 0 ? 'أنت' : s.kind === 'bot' ? 'بوت ' + ((i + me) % n + 1) : s.name || 'لاعب');
      bots.push(s.kind === 'bot' || !!s.bot); off.push(s.kind === 'human' && s.online === false);
    }
    return { names: names, bots: bots, offline: off };
  }
  function localSeat(pid) {
    var L = S.lobby, me = S.room.seat(), n = L.seats.length;
    for (var i = 0; i < n; i++) if (L.seats[i].pid === pid) return (i - me + n) % n;
    return -1;
  }
  function tryDraw() {
    var s = S && S.snap, p = S && S.priv;
    if (!s || !p || p.gid !== s.gid || p.seq !== s.seq) return; // draw only when my hand and the table agree
    if (!S.lobby) return; // a guest back mid-game: the table can come before the seats list (the lobby handler draws it)
    if (S.drawn && S.drawn[0] === s.gid && S.drawn[1] >= s.seq) return;
    var me = p.seat, n = S.lobby.seats.length, game = S.lobby.game, api = GAMES[game].api();
    var o = rotOpt(game, s.publicState), G = build(game, s.publicState, p, me, n), view = rot(p.view, me, n, o);
    var events = (s.events || []).map(function (ev) { // Hand: a round's winner is a seat even with partners
      return rot(ev, me, n, ev.type === 'round-end' && game === 'hand' ? { seatIdx: o.seatIdx, sideSeat: o.sideSeat, winnerSeat: true } : o);
    });
    var startEv = events[0] && events[0].type === 'start';
    var fresh = !startEv && (!S.drawn || S.drawn[0] !== s.gid || s.seq !== S.drawn[1] + 1);
    S.drawn = [s.gid, s.seq];
    if (!S.M || S.M.dead || S.tableGid !== s.gid || S.api !== api) {
      if (S.M && S.api) S.api.stop(S.M);
      showScreen('table');
      var info = seatsInfo();
      S.api = api; S.tableGid = s.gid;
      S.M = api.startNet(S.el, { send: send, chat: chat, names: info.names, bots: info.bots, offline: info.offline,
        G: G, legal: p.legal || [], view: view, fresh: !startEv, events: events },
        { onExit: exit, onAgain: again });
      watchChat();
      return;
    }
    api.feed(S.M, G, events, p.legal || [], view, fresh);
  }
  function send(mv) { if (S) S.room.sendMove(unrot(S.lobby.game, mv, S.room.seat(), S.lobby.seats.length)); }
  function chat(text, kind) { if (S && text) S.room.chat(String(text).slice(0, 200), kind || 'text'); }
  function exit() { // the table's leave / «رجوع للغرفة»: after a match back to the lobby, during one leave the room
    if (S && S.lobby && S.lobby.phase === 'over') return showLobby();
    if (confirm(S && S.room.isHost ? 'تسكّر الغرفة على الكل؟' : 'تطلع من الغرفة؟')) end();
  }
  function again() { if (!S) return; if (S.room.isHost) S.room.start(); else say('بانتظار صاحب الغرفة يبدأ قيم ثاني'); }

  function attach(room) {
    end();
    S = { room: room, el: document.getElementById('table'), lobby: room.lobby || null };
    room.on('lobby', function (l) {
      if (!S || S.room !== room) return;
      S.lobby = l;
      if (l.phase === 'closed') return end(ERR.closed);
      if (!S.M && S.snap) { tryDraw(); if (S.M) return; } // drawn with these seats; the table renders only after its first feed
      if (S.M && !S.M.dead && S.api) { var i = seatsInfo(); S.api.names(S.M, i.names, i.bots, i.offline); }
      if (l.phase === 'lobby' || (l.phase !== 'playing' && (!S.M || S.M.dead)) || $('#lobby.on')) showLobby();
      if (room.seat() < 0 && l.phase === 'playing') showLobby('تتفرج — اللعب شغّال');
    });
    room.on('snapshot', function (s) { if (S && S.room === room) { S.snap = s; tryDraw(); } });
    room.on('private', function (p) { if (S && S.room === room) { S.priv = p; tryDraw(); } });
    room.on('chat', function (m) {
      if (!S || S.room !== room) return;
      var seat = S.lobby ? localSeat(m.pid) : -1;
      pushLobbyChat(m);
      if (!S.M || S.M.dead) return;
      if (m.kind === 'react' && seat >= 0) S.api.bubble(S.M, seat, m.text);
      else S.api.log(S.M, seat, seat >= 0 ? m.text : (m.name || '') + ': ' + m.text);
    });
    room.on('presence', function (p) {
      if (!S || S.room !== room || p.host === undefined) return;
      if (p.host === false) { if (DW.ui.root) DW.ui.showWaiting('بانتظار صاحب الغرفة', function () { end(); }); } // in the lobby there is no table to cover (threw before 1.4.1)
      else DW.ui.hide('wait');
    });
    room.on('error', function (e) {
      if (!S || S.room !== room) return;
      if (e.code === 'rejected') { if (S.M && S.api) S.api.rejected(S.M, e.reason); return; }
      if (ERR[e.code] && (e.code === 'kicked' || e.code === 'closed' || e.code === 'host-gone')) end(ERR[e.code]);
    });
    if (room.lobby) { S.lobby = room.lobby; showLobby(); }
    return room;
  }

  // ---------- chat box: the designer's chat drawer gets a real text field ----------
  function watchChat() {
    if (S.obs) return;
    function fit() {
      var f = S && S.el.querySelector('.chat-input .field');
      if (f && f.tagName !== 'INPUT') {
        var i = el('input', 'field'); i.maxLength = 200; i.placeholder = 'اكتب رسالة…'; i.setAttribute('aria-label', 'رسالة');
        i.addEventListener('keydown', function (e) { if (e.key === 'Enter' && i.value.trim()) { chat(i.value.trim()); i.value = ''; } });
        f.parentNode.replaceChild(i, f);
      }
    }
    S.obs = new MutationObserver(fit); S.obs.observe(S.el, { childList: true, subtree: true }); fit();
    S.el.addEventListener('click', function (e) {
      if (!S || !S.M || !S.M.net) return;
      var q = e.target.closest('.chat .quick button'); if (q) { chat(q.textContent); return; }
      var b = e.target.closest('.chat-input .btn-icon'), i = S.el.querySelector('.chat-input input');
      if (b && i && i.value.trim()) { chat(i.value.trim()); i.value = ''; }
    }, true);
  }

  // ---------- screens: mode pick, create / join, lobby ----------
  function showScreen(id) { [].forEach.call(document.querySelectorAll('.screen'), function (s) { s.classList.toggle('on', s.id === id); }); DW.app.decorate(document); }
  function myName() { return DW.player.name(); }
  function pick(game) { // «العب مع البوتات» or «العب مع ربعك»
    var ov = $('#modepick'); ov.dataset.game = game; $('.mp-title', ov).textContent = GAMES[game].title; ov.classList.add('on');
  }
  function openRoom(game) {
    $('#modepick').classList.remove('on');
    var r = $('#room'); r.dataset.game = game; r.classList.remove('bylink');
    $('#room .r-game').textContent = GAMES[game].title;
    $('#r-name').value = myName();
    $('#r-kout').hidden = game !== 'kout'; $('#r-hand').hidden = game !== 'hand'; $('#r-liar').hidden = game !== 'liar'; $('#r-madaq').hidden = game !== 'madaqish';
    syncRoomSegs();
    showScreen('room');
  }
  // Hand options: segs carry strings; partners means 4 players
  var roomOpts = { players: 4, partners: false, firstDown: 'rising', rounds: 5 };
  function optVal(k, v) { return k === 'partners' ? v === 'true' : k === 'firstDown' ? (v === '51' ? '51' : 'rising') : +v; }
  function handOptions(o) { var r = { players: o.partners ? 4 : o.players, partners: !!o.partners, firstDown: o.firstDown, rounds: o.rounds }; return r; }
  function syncRoomSegs() {
    [].forEach.call(document.querySelectorAll('#r-hand .seg[data-ropt] button'), function (b) {
      b.classList.toggle('on', String(handOptions(roomOpts)[b.parentNode.dataset.ropt]) === b.dataset.v);
    });
  }
  function segVal(sel, def) { var b = $(sel + ' .on'); return b ? +b.getAttribute('data-v') : def; }
  function busy(on) { [].forEach.call(document.querySelectorAll('#room .btn'), function (b) { b.disabled = on; }); }
  function create() {
    var name = DW.player.set($('#r-name').value), game = $('#room').dataset.game;
    if (!name) return say('الاسم من حرف إلى 16');
    var options = game === 'kout' ? { players: segVal('#r-players', 4), target: segVal('#r-target', 101) } : game === 'hand' ? handOptions(roomOpts) :
      game === 'liar' ? { players: segVal('#r-lplayers', 4) } : game === 'madaqish' ? { players: segVal('#r-mplayers', 4), target: segVal('#r-mtarget', 1000000) } : { players: 4 };
    busy(true);
    NET.createRoom({ name: name, game: game, options: options }).then(function (room) { busy(false); attach(room); showLobby(); },
      function (e) { busy(false); say(ERR[e && e.message] || ERR[e] || 'ما قدرنا نفتح الغرفة'); });
  }
  function join() {
    var name = DW.player.set($('#r-name').value), code = NET.normalizeCode($('#r-code').value);
    if (!name) return say('الاسم من حرف إلى 16');
    if (!code) return say(ERR['bad-code']);
    busy(true);
    (function attempt(left) {
      NET.joinRoom(code, { name: name }).then(function (room) { busy(false); setGuest(code); attach(room); }, function (e) {
        var why = e && e.message || e;
        // a room made a second ago may not be on the public broker yet: one quiet retry
        if (why === 'no-room' && left) return setTimeout(function () { attempt(left - 1); }, 1500);
        busy(false); say(ERR[why] || 'ما قدرنا ندخل');
      });
    })(1);
  }
  function seatLabel(s) { return s.kind === 'empty' ? 'مقعد فاضي' : s.kind === 'bot' ? 'بوت' : s.name || 'لاعب'; }
  function showLobby(note) {
    if (!S || !S.lobby) return;
    var L = S.lobby, room = S.room, host = room.isHost, n = L.seats.length, box = $('#lobby');
    showScreen('lobby');
    $('.lb-title', box).textContent = GAMES[L.game] ? GAMES[L.game].title : L.game;
    $('.lb-code', box).textContent = L.code || room.code;
    var hostSeat = L.seats.filter(function (s) { return s.pid === L.hostPid; })[0];
    $('.lb-room', box).textContent = 'غرفة ' + (hostSeat && hostSeat.name || '');
    $('.lb-note', box).textContent = note || (L.phase === 'playing' ? 'اللعب شغّال' : host ? 'رتّب المقاعد وابدأ — الفاضي ياخذه بوت' : 'بانتظار صاحب الغرفة يبدأ');
    var tbl = $('.lobby-table', box); tbl.dataset.n = n;
    [].forEach.call(tbl.querySelectorAll('.lseat'), function (x) { x.parentNode.removeChild(x); });
    L.seats.forEach(function (s, i) {
      var d = el('div', 'lseat l' + i + (i % 2 === room.seat() % 2 || room.seat() < 0 && i % 2 === 0 ? ' us' : '') + (s.kind === 'empty' ? ' empty' : ''));
      d.dataset.seat = i;
      var av = el('div', 'av ' + (s.kind === 'bot' ? 'av-bot' : s.kind === 'empty' ? 'av-empty' : 'av-' + (i + 1)), s.kind === 'human' ? (s.name || '؟').charAt(0) : '');
      if (s.kind !== 'human') av.innerHTML = '<svg class="ic"><use href="#' + (s.kind === 'bot' ? 'i-bot' : 'i-user') + '"/></svg>';
      d.appendChild(av);
      d.appendChild(el('div', 'nm', seatLabel(s) + (s.pid && s.pid === room.pid ? ' (أنت)' : '')));
      var tags = el('div', 'tags');
      if (s.kind === 'bot' || s.bot) tags.appendChild(el('span', 'tag tag-bot', 'بوت'));
      if (s.pid && s.pid === L.hostPid) tags.appendChild(el('span', 'tag tag-host', 'صاحب الغرفة'));
      if (s.kind === 'human' && s.online === false) tags.appendChild(el('span', 'tag', 'غايب'));
      if (host && L.phase !== 'playing') {
        if (s.kind === 'empty') tags.appendChild(btn('حط بوت', function () { room.setSeat(i, 'bot'); }));
        if (s.kind === 'bot') tags.appendChild(btn('شيل', function () { room.setSeat(i, 'empty'); }));
        if (s.kind === 'human' && s.pid !== room.pid) tags.appendChild(btn('اطرد', function () { if (confirm('تطرد ' + (s.name || 'اللاعب') + '؟')) room.kick(s.pid); }));
        if (S.moving && S.moving !== s.pid) tags.appendChild(btn('هنا', function () { room.setSeat(i, S.moving); S.moving = null; }));
        if (s.kind === 'human' && !S.moving) tags.appendChild(btn('انقل', function () { S.moving = s.pid; showLobby(); }));
      }
      d.appendChild(tags);
      tbl.appendChild(d);
    });
    var watch = $('.lb-watch', box); watch.textContent = (L.watchers || []).length ? 'يتفرجون: ' + L.watchers.map(function (w) { return w.name; }).join('، ') : '';
    function shown(sel, on) { $(sel, box).style.display = on ? '' : 'none'; } // [hidden] loses to .btn-block's display
    shown('.lb-host', host && L.phase !== 'playing' && L.game === 'kout');
    shown('.lb-hhost', host && L.phase !== 'playing' && L.game === 'hand');
    shown('.lb-lhost', host && L.phase !== 'playing' && L.game === 'liar');
    shown('.lb-mhost', host && L.phase !== 'playing' && L.game === 'madaqish');
    [].forEach.call(box.querySelectorAll('.lb-host .seg button, .lb-hhost .seg button, .lb-lhost .seg button, .lb-mhost .seg button'), function (b) {
      var k = b.parentNode.dataset.lopt; b.classList.toggle('on', String(optVal(k, b.dataset.v)) === String((L.options || {})[k]));
    });
    shown('.lb-start', host && L.phase !== 'playing');
    shown('.lb-me', L.phase !== 'playing' && room.seat() >= 0);
    var ln = $('#lb-name', box); if (document.activeElement !== ln) ln.value = myName();
    shown('.lb-back', !!(S.M && !S.M.dead));
  }
  function btn(text, fn) { var b = el('button', 'btn btn-ghost btn-sm', text); b.addEventListener('click', function (e) { e.stopPropagation(); DW.sfx.play('ui_click'); fn(); }); return b; }
  function pushLobbyChat(m) {
    var list = $('#lobby .lb-chat-list'); if (!list) return;
    var row = el('div', 'lb-msg'); row.appendChild(el('b', null, (m.name || '') + ': ')); row.appendChild(document.createTextNode(m.text));
    list.appendChild(row); while (list.children.length > 30) list.removeChild(list.firstChild);
    list.scrollTop = list.scrollHeight;
  }
  function copyCode() {
    var code = S && (S.lobby && S.lobby.code || S.room.code); if (!code) return;
    var text = 'تعال العب معي في ديوانية الورق — كود الغرفة: ' + code;
    if (navigator.share) { navigator.share({ text: text }).catch(function () { }); return; }
    try { navigator.clipboard.writeText(code).then(function () { say('انسخ الكود: ' + code); }, function () { say('الكود: ' + code); }); } catch (e) { say('الكود: ' + code); }
  }

  // ---------- wiring ----------
  document.addEventListener('click', function (e) {
    var t = e.target;
    var tile = t.closest('[data-pick]'); if (tile) { DW.sfx.play('ui_click'); pick(tile.getAttribute('data-pick')); return; }
    if (t.closest('#modepick [data-mp="bots"]')) { var g = $('#modepick').dataset.game; $('#modepick').classList.remove('on'); DW.sfx.play('ui_click'); DW.app.local(g); return; }
    if (t.closest('#modepick [data-mp="friends"]')) { DW.sfx.play('ui_click'); openRoom($('#modepick').dataset.game); return; }
    if (t.closest('#modepick [data-mp="close"]') || t.id === 'modepick') { $('#modepick').classList.remove('on'); return; }
    if (t.closest('[data-net="create"]')) { DW.sfx.play('ui_click'); create(); return; }
    if (t.closest('[data-net="join"]')) { DW.sfx.play('ui_click'); join(); return; }
    if (t.closest('[data-net="copy"]')) { DW.sfx.play('ui_click'); copyCode(); return; }
    if (t.closest('[data-net="start"]') && S) { DW.sfx.play('ui_click'); S.room.start(); return; }
    if (t.closest('[data-net="leave"]')) { DW.sfx.play('ui_click'); end(); return; }
    if (t.closest('[data-net="back"]') && S && S.M && !S.M.dead) { showScreen('table'); return; }
    if (t.closest('[data-net="resume"]')) { DW.sfx.play('ui_click'); resume(); return; }
    if (t.closest('[data-net="rename"]')) { DW.sfx.play('ui_click'); rename(); return; }
    var rseg = t.closest('#r-hand .seg[data-ropt] button');
    if (rseg) { var rk = rseg.parentNode.dataset.ropt; roomOpts[rk] = optVal(rk, rseg.dataset.v); if (rk === 'players' && roomOpts.players !== 4) roomOpts.partners = false; syncRoomSegs(); DW.sfx.play('ui_click'); return; }
    var seg = t.closest('#room .seg button');
    if (seg) { [].forEach.call(seg.parentNode.children, function (b) { b.classList.toggle('on', b === seg); }); DW.sfx.play('ui_click'); return; }
    var ls = t.closest('#lobby .lb-host .seg button, #lobby .lb-hhost .seg button, #lobby .lb-lhost .seg button, #lobby .lb-mhost .seg button');
    if (ls && S && S.room.isHost) {
      var o = JSON.parse(JSON.stringify(S.lobby.options || {})), lk = ls.parentNode.dataset.lopt; o[lk] = optVal(lk, ls.dataset.v);
      if (S.lobby.game === 'hand') { if (lk === 'players' && o.players !== 4) o.partners = false; o = handOptions(o); }
      S.room.setGame(S.lobby.game, o); DW.sfx.play('ui_click');
    }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.id === 'r-code') join();
    if (e.key === 'Enter' && e.target.id === 'lb-name') rename();
    if (e.key === 'Enter' && e.target.id === 'lb-chat' && S && e.target.value.trim()) { chat(e.target.value.trim()); e.target.value = ''; }
  });
  function rename() { // in the lobby: everyone sees it once the host has checked it
    var n = DW.player.set($('#lb-name').value);
    if (!n) return say('الاسم من حرف إلى 16');
    if (S) S.room.rename(n);
    say('اسمك صار: ' + n);
  }
  function resume() {
    if (!(NET.savedRoom && NET.savedRoom()) && guestRoom()) return rejoin(guestRoom().code);
    NET.resumeRoom().then(function (room) { if (room) attach(room); else { say('الغرفة انتهت'); offerResume(); } }, function () { say('ما قدرنا نرجع للغرفة'); });
  }
  function rejoin(code) { // a guest back after a drop: same name, same device id, so the host hands the seat back
    var b = $('#net-resume [data-net="resume"]'); if (b) b.disabled = true;
    NET.joinRoom(code, { name: myName() }).then(function (room) { if (b) b.disabled = false; setGuest(code); attach(room); },
      function (e) {
        if (b) b.disabled = false;
        var why = e && e.message || e;
        if (why === 'no-room' || why === 'kicked' || why === 'bad-code') setGuest(null);
        say(why === 'no-room' ? 'الغرفة انتهت' : ERR[why] || 'ما قدرنا نرجع للغرفة'); offerResume();
      });
  }
  function offerResume() {
    var b = $('#net-resume'); if (!b) return;
    var saved = NET.savedRoom && NET.savedRoom() || guestRoom();
    b.hidden = !saved;
    if (saved) $('.code', b).textContent = saved.code;
  }
  offerResume();
  // ?room=CODE (the launcher's and site's «ادخل بكود الروم», shared links): straight to the join step of that room;
  // a name the player picked joins at once, the automatic «لاعب 123» asks for a name first
  var linkCode = NET.normalizeCode(new URLSearchParams(location.search).get('room') || '');
  if (/[?&]resume=1/.test(location.search) && NET.savedRoom && NET.savedRoom()) resume();
  else if (linkCode) {
    var picked = myName(); if (/^لاعب \d{3}$/.test(picked)) picked = '';
    $('#room').classList.add('bylink'); $('#room .r-game').textContent = 'ادخل بالكود';
    $('#r-name').value = picked; $('#r-code').value = linkCode;
    showScreen('room');
    if (picked) join(); else { $('#r-name').focus(); say('اكتب اسمك وادخل الغرفة'); }
  }
  DW.online.session = function () { return S; };
  DW.online.pick = pick; // the «الكذّاب» tile picks a mode first (app.js), then asks bots / friends here
  DW.online.end = end;
})(window);
