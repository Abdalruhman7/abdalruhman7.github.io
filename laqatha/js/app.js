// لقطها! screens: home -> lobby -> game -> results. The room layer (js/net/room.js) carries everything; the host's
// browser runs the rules (js/game.js) and the round timers.
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var B = window.LQ_BANK, LQ = window.LQ, game = LQ.game, net = DW.net;
  var COLORS = ['#ffc83d', '#5ec8ff', '#ff5a5f', '#3ddc97', '#c792ff', '#ff9f43', '#9ee86b', '#f78fb3'];
  var OPTS = { rounds: [3, 5, 7, 10], time: [20, 30, 45, 60], double: [true, false], screen: [false, true] };
  var LABEL = { double: ['نقاط دبل', 'عادية'], screen: ['المضيف يلعب', '📺 شاشة عرض'] }; // [true, false] / [false, true] order as in OPTS
  var REVEAL_MS = 5200, FLIP_MS = 420, SEEN_MAX = 120;
  var AW = { // end-of-game awards (game.awards): icon, title, line under the name
    fast: ['⚡', 'أسرع يد', function (v) { return 'أول من لقط في ' + count(v, 'جولة وحدة', 'جولتين', 'جولات', 'جولة'); }],
    top: ['🥇', 'صياد الأول', function (v) { return 'لقط الجواب الأول ' + count(v, 'مرة', 'مرتين', 'مرات', 'مرة'); }],
    big: ['💰', 'أكبر لقطة', function (v) { return '+' + v + ' نقطة بلقطة وحدة'; }],
    miss: ['🙈', 'ملك الغلط', function (v) { return count(v, 'جواب غلط واحد', 'جوابين غلط', 'أجوبة غلط', 'جواب غلط'); }]
  };
  function count(v, one, two, few, many) { return v === 1 ? one : v === 2 ? two : v + ' ' + (v <= 10 ? few : many); }
  var ERR = { 'bad-code': 'الكود غلط', 'no-crypto': 'المتصفح ما يدعم اللعب أونلاين', 'no-broker': 'ما قدرنا نوصل للسيرفر، جرّب بعد شوي',
    'no-room': 'ما في روم بهالكود', 'no-answer': 'المضيف مو موجود الحين', full: 'الروم مليان', kicked: 'انطردت من هالروم',
    'no-server': 'السيرفرات مشغولة، جرّب بعد شوي', closed: 'المضيف سكّر الروم', 'host-gone': 'المضيف طلع من الروم' };

  var room = null, lobby = null, st = null, gid = -1, roundKey = '', opened = [], missN = 0, shown = {}, t0 = 0, tick = null, hostT = null, nextT = null;

  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function show(id) { document.querySelectorAll('.screen').forEach(function (s) { s.classList.toggle('on', s.id === id); }); scrollTo(0, 0); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function avatar(name, i) { var a = el('div', 'av', (name || '?').trim()[0] || '?'); a.style.background = COLORS[i % COLORS.length]; return a; }
  function toast(msg, bad) {
    var t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 1200);
  }
  function banner(big, small) {
    var b = $('#banner'), d = b.firstElementChild; d.textContent = big;
    if (small) d.appendChild(el('small', null, small));
    b.classList.add('show'); clearTimeout(b._h); b._h = setTimeout(function () { b.classList.remove('show'); }, 1500);
  }
  function busy(btn, on, text) { if (on) { btn._t = btn.textContent; btn.textContent = text; } else if (btn._t) btn.textContent = btn._t; btn.disabled = on; }
  function myName() { return $('#name').value.trim().slice(0, 16); }
  function mySeat() { return room ? room.seat() : -1; }
  function isHost() { return !!(room && room.isHost); }
  function nameOf(seat) { var s = lobby && lobby.seats[seat]; return s && s.name || 'لاعب'; }

  // ---------------------------------------------------------------- home
  $('#name').value = store('lq.name') || '';
  $('#name').addEventListener('input', function () { store('lq.name', myName()); });
  function homeErr(e) { $('.home').classList.remove('bylink'); $('#homeErr').textContent = ERR[e && (e.message || e.code)] || (e && e.ar) || 'صار خطأ، جرّب مرة ثانية'; }
  function needName() { if (myName()) return true; $('#homeErr').textContent = 'اكتب اسمك أول'; $('#name').focus(); return false; }
  function savedOpts() {
    var o = store('lq.opts') || {};
    var screen = o.screen === true;
    return { players: screen ? 9 : 8, screen: screen, rounds: OPTS.rounds.indexOf(o.rounds) >= 0 ? o.rounds : 5, time: OPTS.time.indexOf(o.time) >= 0 ? o.time : 30,
      cats: Array.isArray(o.cats) && o.cats.length ? o.cats : B.cats.map(function (c) { return c.id; }), double: o.double !== false,
      avoid: (store('lq.seen') || []).slice(-SEEN_MAX) };
  }
  $('#create').onclick = function () {
    if (!needName()) return;
    var btn = this; busy(btn, true, 'قاعد يسوي الروم…'); $('#homeErr').textContent = '';
    net.createRoom({ name: myName(), game: 'laqatha', options: savedOpts() })
      .then(attach, homeErr).then(function () { busy(btn, false); });
  };
  function join() {
    if (!needName()) return;
    var code = net.normalizeCode($('#code').value);
    if (!code) { $('#homeErr').textContent = 'الكود ٥ حروف، مثل K7QXA'; return; }
    var btn = $('#join'); busy(btn, true, 'يدخل…'); $('#homeErr').textContent = '';
    net.joinRoom(code, { name: myName() }).then(attach, homeErr).then(function () { busy(btn, false); });
  }
  $('#join').onclick = join;
  $('#code').addEventListener('keydown', function (e) { if (e.key === 'Enter') join(); });
  if (net.savedRoom()) $('#resume').hidden = false;
  $('#resume').onclick = function () {
    var btn = this; busy(btn, true, 'يرجع…');
    net.resumeRoom().then(function (r) { if (r) attach(r); else { btn.hidden = true; homeErr({ code: 'closed' }); } }, homeErr)
      .then(function () { busy(btn, false); });
  };
  // ?room=CODE (the launcher's and site's «ادخل بكود الروم», shared links): straight to joining that room
  var linkCode = net.normalizeCode(new URLSearchParams(location.search).get('room') || '');
  if (linkCode) {
    $('#code').value = linkCode; $('.home').classList.add('bylink');
    if (myName()) join(); else { $('#homeErr').textContent = 'اكتب اسمك وادخل الروم'; $('#name').focus(); }
  }

  function attach(r) {
    room = r; lobby = null; st = null; gid = -1; roundKey = '';
    $('#resume').hidden = true; $('.home').classList.remove('bylink');
    r.on('lobby', onLobby); r.on('snapshot', onSnap); r.on('error', onErr);
    show('lobby'); LQ.sfx('create');
    if (r.lobby) onLobby(r.lobby);
  }
  function leave(msg) {
    stopTimers();
    var r = room; room = null; lobby = null;
    if (r) r.leave();
    show('home'); $('#homeErr').textContent = msg || '';
    $('#resume').hidden = !net.savedRoom();
  }
  ['#leaveLobby', '#leaveGame', '#leaveEnd'].forEach(function (id) {
    $(id).onclick = function () { if (!isHost() || confirm('إذا طلعت ينسكّر الروم على الكل. متأكد؟')) leave(); };
  });
  function onErr(e) {
    if (e.code === 'closed' || e.code === 'kicked' || e.code === 'host-gone') return leave(ERR[e.code]);
    if (e.code === 'rejected') return; // a late guess or a timer that lost the race: nothing to show
    $('#lobbyErr').textContent = ERR[e.code] || '';
  }

  // ---------------------------------------------------------------- lobby
  function tvMode(s) { return !!(isHost() && s && s.screen); } // this device is the TV: shows the board, never answers
  function inGame(s) { return s.scores.map(function (p, i) { return { i: i, p: p }; }).filter(function (r) { return !(s.screen && r.i === 0); }); }
  function players(l) {
    var out = [];
    l.seats.forEach(function (s) { if (s.kind === 'human') out.push(s); });
    l.watchers.forEach(function (w) { if (!out.some(function (p) { return p.pid === w.pid; })) out.push(w); });
    return out;
  }
  function onLobby(l) {
    var prev = lobby; lobby = l;
    if (l.phase === 'closed') return leave(ERR.closed);
    $('#roomCode').textContent = l.code;
    var ps = players(l), host = isHost(), box = $('#seats'), screen = !!(l.options && l.options.screen);
    if (prev && prev._n != null && ps.length > prev._n) LQ.sfx('join');
    l._n = ps.length;
    if (screen) ps = ps.filter(function (p) { return p.pid !== l.hostPid; }); // the TV is not a player
    $('#pCount').textContent = 'اللاعبين (' + ps.length + ' من 8)';
    $('#tvNote').hidden = !screen;
    if (l.phase !== 'playing') document.body.classList.remove('tv'); // the TV look is for the game screens only
    box.textContent = '';
    ps.forEach(function (p, i) {
      var s = el('div', 'seat');
      if (p.pid === l.hostPid) s.appendChild(el('span', 'crown', '👑'));
      s.appendChild(avatar(p.name, i + (screen ? 1 : 0))); // same colour as in the game: the TV holds seat 0
      s.appendChild(el('div', 'nm', p.name + (p.pid === room.pid ? ' (أنت)' : '')));
      s.appendChild(el('div', 'st' + (p.online === false ? ' off' : ''), p.pid === l.hostPid ? 'المضيف' : p.online === false ? 'انقطع…' : 'جاهز ✓'));
      if (host && p.pid !== l.hostPid) { var k = el('button', 'kick', 'طرد'); k.onclick = function () { room.kick(p.pid); }; s.appendChild(k); }
      box.appendChild(s);
    });
    for (var i = ps.length; i < 8; i++) box.appendChild(el('div', 'seat empty', 'ينتظر…'));
    drawOpts(l.options || {}, host && l.phase !== 'playing');
    $('#start').hidden = !host;
    $('#startHint').textContent = !host ? 'ينتظر المضيف يبدأ…' : screen ? (ps.length < 1 ? 'وضع الشاشة يبي لاعب واحد على الأقل يدخل من جواله' : '')
      : ps.length < 2 ? 'تقدر تلعب لحالك للتجربة، أو انتظر ربعك' : '';
    $('#again').hidden = $('#settings').hidden = !host; $('#waitHost').hidden = host;
    if (l.phase === 'lobby' && !$('#lobby').classList.contains('on') && !$('#home').classList.contains('on')) { stopTimers(); show('lobby'); }
  }
  function drawOpts(o, edit) {
    document.querySelectorAll('[data-one]').forEach(function (box) {
      var k = box.dataset.one; box.textContent = ''; box.classList.toggle('ro', !edit);
      OPTS[k].forEach(function (v) {
        var cur = k === 'screen' ? o[k] === true : o[k]; // rooms made before 1.1.0 have no screen option
        var c = el('span', 'chip' + (cur === v ? ' on' : ''),
          k === 'time' ? v + ' ث' : LABEL[k] ? LABEL[k][OPTS[k].indexOf(v)] : String(v));
        if (edit) c.onclick = function () { var n = copy(o); n[k] = v; setOpts(n); };
        box.appendChild(c);
      });
    });
    var cats = $('#cats'); cats.textContent = ''; cats.classList.toggle('ro', !edit);
    var on = o.cats || [];
    B.cats.forEach(function (c) {
      var chip = el('span', 'chip' + (on.indexOf(c.id) >= 0 ? ' on' : ''), c.icon + ' ' + c.name);
      if (edit) chip.onclick = function () {
        var n = copy(o), i = n.cats.indexOf(c.id);
        if (i >= 0) { if (n.cats.length === 1) return toast('لازم قسم واحد على الأقل', true); n.cats.splice(i, 1); } else n.cats.push(c.id);
        setOpts(n);
      };
      cats.appendChild(chip);
    });
  }
  function copy(o) { var n = JSON.parse(JSON.stringify(o)); n.cats = n.cats || []; return n; }
  function setOpts(o) {
    o.avoid = (store('lq.seen') || []).slice(-SEEN_MAX);
    o.screen = o.screen === true; o.players = o.screen ? 9 : 8; // 8 players + the TV seat
    store('lq.opts', { rounds: o.rounds, time: o.time, cats: o.cats, double: o.double, screen: o.screen });
    room.setGame('laqatha', o);
  }
  $('#start').onclick = function () { room.start(); };
  $('#again').onclick = function () { setOpts(copy(lobby.options)); setTimeout(function () { room.start(); }, 50); };
  $('#settings').onclick = function () { setOpts(copy(lobby.options)); };
  $('#copy').onclick = function () {
    var c = $('#roomCode').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(function () { toast('انسخ الكود'); }, function () { toast(c); });
  };

  // ---------------------------------------------------------------- game
  function stopTimers() { clearInterval(tick); clearTimeout(hostT); clearTimeout(nextT); tick = hostT = nextT = null; }
  function onSnap(sn) {
    var s = sn.publicState, ev = sn.events || [];
    if (sn.gid !== gid) { gid = sn.gid; roundKey = ''; shown = {}; $('#feed').textContent = ''; }
    st = s;
    document.body.classList.toggle('tv', tvMode(s));
    var key = gid + ':' + s.round;
    if (key !== roundKey) newRound(s, key);
    if (s.phase === 'over') { stopTimers(); var g = gid; if (!$('#results').classList.contains('on')) setTimeout(function () { if (gid === g && st && st.phase === 'over' && !(lobby && lobby.phase === 'lobby')) results(st); }, 2200); } // not after the host went back to the lobby
    else if (!$('#game').classList.contains('on')) show('game');
    draw(s);
    ev.forEach(function (e) { react(e, s); });
    hostClock(s);
  }
  function newRound(s, key) {
    roundKey = key; opened = []; missN = 0; t0 = Date.now();
    var q = game.question(s), cat = B.cats.filter(function (c) { return c.id === q.cat; })[0];
    $('#qText').textContent = q.q;
    $('#qCat').textContent = (cat ? cat.icon + ' ' + cat.name + ' · ' : '') + 'شنو بيقولون الناس؟';
    $('#tvCode').textContent = room ? room.code : '';
    $('#rNow').textContent = s.round + 1; $('#rAll').textContent = s.rounds;
    var last = game.mult(s) > 1; $('#dbl').hidden = !last;
    var board = $('#board'); board.textContent = '';
    q.a.forEach(function (a, i) {
      var t = el('div', 'tile'); t.id = 't' + i;
      var inn = el('div', 'in'), f = el('div', 'face front'), b = el('div', 'face back'), ans = el('div', 'ans', a.t);
      f.appendChild(el('span', 'n', String(i + 1)));
      ans.appendChild(el('span', 'by')); b.appendChild(ans); b.appendChild(el('div', 'pts', String(a.p * game.mult(s))));
      inn.appendChild(f); inn.appendChild(b); t.appendChild(inn); board.appendChild(t);
    });
    $('#guess').value = '';
    if (s.phase === 'play') {
      banner(s.round + 1 === s.rounds ? 'الجولة الأخيرة' : 'الجولة ' + (s.round + 1), last ? 'النقاط دبل!' : q.q);
      if (last) { LQ.sfx('double'); } else LQ.sfx('round');
      clearInterval(tick); tick = setInterval(clock, 250); clock();
      if ($('#game').classList.contains('on') && !tvMode(s)) setTimeout(function () { $('#guess').focus(); }, 300);
    }
  }
  function clock() {
    if (!st) return;
    var left = st.phase === 'play' ? Math.max(0, Math.ceil(st.time - (Date.now() - t0) / 1000)) : 0;
    var sec = $('#sec'); if (sec.textContent !== String(left) && left <= 5 && left > 0) LQ.sfx('tick');
    sec.textContent = left;
    $('#ring').style.strokeDashoffset = 176 * (1 - left / st.time);
    $('#timer').classList.toggle('low', left <= 5);
    if (st.phase !== 'play') { clearInterval(tick); tick = null; }
  }
  function hostClock(s) { // only the host's browser ends rounds and moves on
    if (!isHost()) return;
    if (s.phase === 'play' && !hostT) {
      var r = s.round, wait = Math.max(0, s.time * 1000 - (Date.now() - t0));
      hostT = setTimeout(function () { hostT = null; if (st && st.round === r && st.phase === 'play') room.sendMove({ t: 'time', r: r }); }, wait + 300);
    }
    if (s.phase === 'reveal' && !nextT) {
      clearTimeout(hostT); hostT = null;
      var r2 = s.round, missed = s.found.filter(function (f) { return f == null; }).length; // time to watch every hidden tile turn
      nextT = setTimeout(function () { nextT = null; if (st && st.round === r2 && st.phase === 'reveal') room.sendMove({ t: 'next', r: r2 }); }, REVEAL_MS + missed * FLIP_MS);
    }
  }
  function draw(s) {
    var me = mySeat(), q = game.question(s), done = s.phase !== 'play', tv = tvMode(s);
    q.a.forEach(function (a, i) {
      var t = $('#t' + i), by = s.found[i];
      if (opened[i] || (by == null && !done)) return;
      opened[i] = 1;
      t.style.setProperty('--c', by == null ? '' : COLORS[by % COLORS.length]);
      t.classList.toggle('mine', by != null && by === me);
      t.classList.toggle('missed', by == null);
      t.querySelector('.by').textContent = by == null ? 'ما أحد لقطها' : 'لقطها ' + nameOf(by);
      if (by != null) { t.classList.add('open', 'got'); return; }
      var rk = roundKey, k = missN++; // hidden answers turn one by one, top answer first, so everyone reads them
      setTimeout(function () { if (roundKey !== rk) return; t.classList.add('open'); LQ.sfx('flip'); }, 450 + k * FLIP_MS);
    });
    // scores, best first; rows glide to their new place and the numbers count up
    var box = $('#scores'), old = {};
    box.querySelectorAll('.score').forEach(function (r) { var b = r.getBoundingClientRect(); old[r.id] = [b.left, b.top]; });
    box.textContent = '';
    inGame(s).sort(function (a, b) { return b.p - a.p; }).forEach(function (r) {
      var row = el('div', 'score' + (r.i === me ? ' me' : ''));
      row.id = 'sc' + r.i;
      row.appendChild(avatar(nameOf(r.i), r.i));
      row.appendChild(el('span', 'nm', nameOf(r.i) + (s.strikes[r.i] >= game.STRIKES && !done ? ' 🚫' : '')));
      var p = el('span', 'p'); row.appendChild(p);
      box.appendChild(row); countTo(p, r.i, r.p); // after appendChild: countTo stops on a node that is not on the page
    });
    box.querySelectorAll('.score').forEach(function (r) {
      var o = old[r.id]; if (!o) return;
      var b = r.getBoundingClientRect(), dx = o[0] - b.left, dy = o[1] - b.top;
      if (!dx && !dy) return;
      r.style.transition = 'none'; r.style.transform = 'translate(' + dx + 'px,' + dy + 'px)';
      requestAnimationFrame(function () { requestAnimationFrame(function () { r.style.transition = ''; r.style.transform = ''; }); });
    });
    var strikes = me >= 0 ? s.strikes[me] : 0;
    document.querySelectorAll('#strikes .x').forEach(function (x, i) { x.classList.toggle('on', i < strikes); });
    var w = $('#wrongs'); w.textContent = ''; w.classList.toggle('all', done);
    if (done) { // the round is over: everybody's wrong guesses, the laugh of the round
      var all = [];
      s.wrong.forEach(function (list, seat) { list.forEach(function (t) { all.push([seat, t]); }); });
      if (all.length) w.appendChild(el('b', null, 'أجوبة ما طلعت باللوحة:'));
      all.slice(0, 16).forEach(function (x) {
        var sp = el('span', null, x[1]); sp.style.setProperty('--c', COLORS[x[0] % COLORS.length]);
        sp.insertBefore(el('i', null, nameOf(x[0])), sp.firstChild); w.appendChild(sp);
      });
    } else (me >= 0 ? s.wrong[me] : []).forEach(function (t) { w.appendChild(el('span', null, t)); });
    var can = me >= 0 && !done && strikes < game.STRIKES;
    $('#guess').disabled = $('#send').disabled = !can;
    $('#gameHint').textContent = tv ? (done ? '' : 'جاوبوا من جوالاتكم، اللوحة هني') : me < 0 ? 'دخلت والجولة شغالة: تتفرج الحين وتلعب باللعبة الجاية'
      : done ? (s.phase === 'over' ? '' : 'الجولة الجاية بعد شوي…')
      : strikes >= game.STRIKES ? 'طلعت من هالجولة، انتظر الجاية' : 'الكلمات القريبة تنحسب · ٣ أغلاط وتطلع من الجولة';
  }
  function countTo(node, i, to) {
    var from = shown[i] == null ? to : shown[i], t1 = performance.now();
    if (from === to || matchMedia('(prefers-reduced-motion: reduce)').matches) { shown[i] = to; node.textContent = to; return; }
    (function f(now) {
      if (!node.isConnected) return; // redrawn: the new row goes on from shown[i]
      var k = Math.min(1, (now - t1) / 700), v = Math.round(from + (to - from) * (1 - Math.pow(1 - k, 3)));
      shown[i] = v; node.textContent = v;
      if (k < 1) requestAnimationFrame(f);
    })(t1);
  }
  function feed(html) {
    var f = $('#feed'), d = el('div');
    html.forEach(function (p) { d.appendChild(typeof p === 'string' ? document.createTextNode(p) : p); });
    f.insertBefore(d, f.firstChild); while (f.children.length > 8) f.removeChild(f.lastChild);
  }
  function react(e, s) {
    var me = mySeat(), q = game.question(s);
    if (e.type === 'hit') {
      feed([el('b', null, nameOf(e.seat)), ' لقط «' + q.a[e.i].t + '» +' + e.pts]);
      var row = $('#sc' + e.seat); if (row) row.classList.add('flash');
      var tile = $('#t' + e.i); if (tile) { var pop = el('div', 'pop', '+' + e.pts); pop.style.color = COLORS[e.seat % COLORS.length]; tile.appendChild(pop); setTimeout(function () { pop.remove(); }, 1300); }
      if (e.seat === me) { toast('لقطتها! +' + e.pts); LQ.sfx('hit'); } else LQ.sfx('got');
    } else if (e.seat === me && e.type === 'miss') { toast(e.strikes >= game.STRIKES ? 'طلعت من الجولة' : 'غلط!', true); LQ.sfx('miss'); }
    else if (e.seat === me && e.type === 'taken') { toast('لقطها ' + nameOf(e.by) + ' قبلك', true); LQ.sfx('taken'); }
    else if (e.seat === me && e.type === 'again') toast('قلتها قبل', true);
    else if (e.type === 'reveal') {
      toast(e.why === 'full' ? 'انلقطت كلها!' : e.why === 'out' ? 'الكل طلع!' : 'خلص الوقت!');
      if (e.why === 'time') { LQ.sfx('timeup'); } else LQ.sfx('reveal');
    }
  }

  // ---------------------------------------------------------------- results
  function results(s) {
    if ($('#results').classList.contains('on')) return;
    show('results'); LQ.sfx('win');
    var rank = inGame(s).sort(function (a, b) { return b.p - a.p; });
    var pod = $('#podium'); pod.textContent = '';
    [1, 0, 2].forEach(function (place) {
      var r = rank[place]; if (!r) return;
      var d = el('div', 'pod p' + (place + 1));
      if (place === 0) d.appendChild(el('div', null, '👑')).style.fontSize = '40px';
      d.appendChild(avatar(nameOf(r.i), r.i)); d.appendChild(el('div', 'nm', nameOf(r.i)));
      d.appendChild(el('div', 'p', String(r.p))); d.appendChild(el('div', 'blk', String(place + 1)));
      pod.appendChild(d);
    });
    var rest = $('#rest'); rest.textContent = '';
    rank.slice(3).forEach(function (r, k) {
      var row = el('div', 'score'); row.appendChild(el('span', 'p', String(k + 4)));
      row.appendChild(avatar(nameOf(r.i), r.i)); row.appendChild(el('span', 'nm', nameOf(r.i))); row.appendChild(el('span', 'p', String(r.p)));
      rest.appendChild(row);
    });
    var aw = $('#awards'); aw.textContent = '';
    game.awards(s).forEach(function (a, k) {
      var d = el('div', 'award'), info = AW[a.id]; d.style.animationDelay = 0.6 + k * 0.25 + 's';
      d.appendChild(el('div', 'ic', info[0])); d.appendChild(el('div', 'tt', info[1]));
      d.appendChild(el('div', 'who', a.seats.map(nameOf).join(' و '))); d.appendChild(el('div', 'v', info[2](a.v)));
      aw.appendChild(d);
    });
    if (isHost()) store('lq.seen', (store('lq.seen') || []).concat(s.qids).slice(-SEEN_MAX));
    confetti();
  }
  function confetti() {
    for (var i = 0; i < 70; i++) {
      var d = el('div', 'confetti'); d.style.left = Math.random() * 100 + 'vw'; d.style.background = COLORS[i % 5];
      d.style.animationDuration = 2 + Math.random() * 2.5 + 's'; d.style.animationDelay = Math.random() * 0.8 + 's';
      document.body.appendChild(d); setTimeout(function (x) { x.remove(); }, 5500, d);
    }
  }

  document.addEventListener('click', function (e) { if (e.target.closest('button, .chip:not(.ro .chip)')) LQ.sfx('click'); });
  $('#answer').addEventListener('submit', function (e) {
    e.preventDefault();
    var g = $('#guess'), w = g.value.trim(); g.value = ''; g.focus();
    if (!w || !room || !st || st.phase !== 'play') return;
    room.sendMove({ t: 'g', w: w.slice(0, 40), k: Math.random().toString(36).slice(2, 10) });
  });
  if (!net.supported()) $('#homeErr').textContent = ERR['no-crypto'];
  window.LQT = { room: function () { return room; }, st: function () { return st; }, lobby: function () { return lobby; } }; // tests/e2e.mjs reads this
})();
