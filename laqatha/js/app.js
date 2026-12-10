// لقطها! screens: home -> lobby -> game -> results. The room layer (js/net/room.js) carries everything; the host's
// browser runs the rules (js/game.js) and the round timers.
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var B = window.LQ_BANK, LQ = window.LQ, game = LQ.game, net = DW.net;
  var COLORS = ['#ffc83d', '#5ec8ff', '#ff5a5f', '#3ddc97', '#c792ff', '#ff9f43', '#9ee86b', '#f78fb3'];
  var OPTS = { rounds: [3, 5, 7, 10], time: [20, 30, 45, 60], double: [true, false] };
  var REVEAL_MS = 6500, SEEN_MAX = 120;
  var ERR = { 'bad-code': 'الكود غلط', 'no-crypto': 'المتصفح ما يدعم اللعب أونلاين', 'no-broker': 'ما قدرنا نوصل للسيرفر، جرّب بعد شوي',
    'no-room': 'ما في روم بهالكود', 'no-answer': 'المضيف مو موجود الحين', full: 'الروم مليان', kicked: 'انطردت من هالروم',
    'no-server': 'السيرفرات مشغولة، جرّب بعد شوي', closed: 'المضيف سكّر الروم', 'host-gone': 'المضيف طلع من الروم' };

  var room = null, lobby = null, st = null, gid = -1, roundKey = '', opened = [], t0 = 0, tick = null, hostT = null, nextT = null;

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
  function homeErr(e) { $('#homeErr').textContent = ERR[e && (e.message || e.code)] || (e && e.ar) || 'صار خطأ، جرّب مرة ثانية'; }
  function needName() { if (myName()) return true; $('#homeErr').textContent = 'اكتب اسمك أول'; $('#name').focus(); return false; }
  function savedOpts() {
    var o = store('lq.opts') || {};
    return { players: 8, rounds: OPTS.rounds.indexOf(o.rounds) >= 0 ? o.rounds : 5, time: OPTS.time.indexOf(o.time) >= 0 ? o.time : 30,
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

  function attach(r) {
    room = r; lobby = null; st = null; gid = -1; roundKey = '';
    $('#resume').hidden = true;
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
    var ps = players(l), host = isHost(), box = $('#seats');
    if (prev && prev._n != null && ps.length > prev._n) LQ.sfx('join');
    l._n = ps.length;
    $('#pCount').textContent = 'اللاعبين (' + ps.length + ' من 8)';
    box.textContent = '';
    ps.forEach(function (p, i) {
      var s = el('div', 'seat');
      if (p.pid === l.hostPid) s.appendChild(el('span', 'crown', '👑'));
      s.appendChild(avatar(p.name, i));
      s.appendChild(el('div', 'nm', p.name + (p.pid === room.pid ? ' (أنت)' : '')));
      s.appendChild(el('div', 'st' + (p.online === false ? ' off' : ''), p.pid === l.hostPid ? 'المضيف' : p.online === false ? 'انقطع…' : 'جاهز ✓'));
      if (host && p.pid !== l.hostPid) { var k = el('button', 'kick', 'طرد'); k.onclick = function () { room.kick(p.pid); }; s.appendChild(k); }
      box.appendChild(s);
    });
    for (var i = ps.length; i < 8; i++) box.appendChild(el('div', 'seat empty', 'ينتظر…'));
    drawOpts(l.options || {}, host && l.phase !== 'playing');
    $('#start').hidden = !host; $('#startHint').textContent = host ? (ps.length < 2 ? 'تقدر تلعب لحالك للتجربة، أو انتظر ربعك' : '') : 'ينتظر المضيف يبدأ…';
    $('#again').hidden = $('#settings').hidden = !host; $('#waitHost').hidden = host;
    if (l.phase === 'lobby' && !$('#lobby').classList.contains('on') && !$('#home').classList.contains('on')) { stopTimers(); show('lobby'); }
  }
  function drawOpts(o, edit) {
    document.querySelectorAll('[data-one]').forEach(function (box) {
      var k = box.dataset.one; box.textContent = ''; box.classList.toggle('ro', !edit);
      OPTS[k].forEach(function (v) {
        var c = el('span', 'chip' + (o[k] === v ? ' on' : ''), k === 'time' ? v + ' ث' : k === 'double' ? (v ? 'نقاط دبل' : 'عادية') : String(v));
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
    store('lq.opts', { rounds: o.rounds, time: o.time, cats: o.cats, double: o.double });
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
    if (sn.gid !== gid) { gid = sn.gid; roundKey = ''; $('#feed').textContent = ''; }
    st = s;
    var key = gid + ':' + s.round;
    if (key !== roundKey) newRound(s, key);
    if (s.phase === 'over') { stopTimers(); var g = gid; if (!$('#results').classList.contains('on')) setTimeout(function () { if (gid === g && st && st.phase === 'over') results(st); }, 2200); }
    else if (!$('#game').classList.contains('on')) show('game');
    draw(s);
    ev.forEach(function (e) { react(e, s); });
    hostClock(s);
  }
  function newRound(s, key) {
    roundKey = key; opened = []; t0 = Date.now();
    var q = game.question(s), cat = B.cats.filter(function (c) { return c.id === q.cat; })[0];
    $('#qText').textContent = q.q;
    $('#qCat').textContent = (cat ? cat.icon + ' ' + cat.name + ' · ' : '') + 'سألنا 100 شخص';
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
      if ($('#game').classList.contains('on')) setTimeout(function () { $('#guess').focus(); }, 300);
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
      var r2 = s.round;
      nextT = setTimeout(function () { nextT = null; if (st && st.round === r2 && st.phase === 'reveal') room.sendMove({ t: 'next', r: r2 }); }, REVEAL_MS);
    }
  }
  function draw(s) {
    var me = mySeat(), q = game.question(s), done = s.phase !== 'play';
    q.a.forEach(function (a, i) {
      var t = $('#t' + i), by = s.found[i];
      if (by == null && !done) return;
      if (!t.classList.contains('open')) { t.classList.add('open'); if (!opened[i]) { opened[i] = 1; if (by == null) setTimeout(function () { LQ.sfx('flip'); }, i * 90); } }
      t.classList.toggle('mine', by != null && by === me);
      t.classList.toggle('missed', by == null);
      t.querySelector('.by').textContent = by == null ? 'ما أحد لقطها' : 'لقطها ' + nameOf(by);
    });
    // scores, best first
    var box = $('#scores'); box.textContent = '';
    s.scores.map(function (p, i) { return { i: i, p: p }; }).sort(function (a, b) { return b.p - a.p; }).forEach(function (r) {
      var row = el('div', 'score' + (r.i === me ? ' me' : ''));
      row.id = 'sc' + r.i;
      row.appendChild(avatar(nameOf(r.i), r.i));
      row.appendChild(el('span', 'nm', nameOf(r.i) + (s.strikes[r.i] >= game.STRIKES && !done ? ' 🚫' : '')));
      row.appendChild(el('span', 'p', String(r.p)));
      box.appendChild(row);
    });
    var strikes = me >= 0 ? s.strikes[me] : 0;
    document.querySelectorAll('#strikes .x').forEach(function (x, i) { x.classList.toggle('on', i < strikes); });
    var w = $('#wrongs'); w.textContent = '';
    (me >= 0 ? s.wrong[me] : []).forEach(function (t) { w.appendChild(el('span', null, t)); });
    var can = me >= 0 && !done && strikes < game.STRIKES;
    $('#guess').disabled = $('#send').disabled = !can;
    $('#gameHint').textContent = me < 0 ? 'دخلت والجولة شغالة: تتفرج الحين وتلعب باللعبة الجاية'
      : done ? (s.phase === 'over' ? '' : 'الجولة الجاية بعد شوي…')
      : strikes >= game.STRIKES ? 'طلعت من هالجولة، انتظر الجاية' : 'الكلمات القريبة تنحسب · ٣ أغلاط وتطلع من الجولة';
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
    var rank = s.scores.map(function (p, i) { return { i: i, p: p }; }).sort(function (a, b) { return b.p - a.p; });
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
