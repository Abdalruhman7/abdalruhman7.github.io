// دبلجها! screens: home -> lobby -> pick (host chooses a scene) -> studio (record, then watch together) -> pick ...
// The room layer (js/net/room.js) carries the state and the recorded voices; the host's browser runs js/game.js.
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var DB = window.DB, game = DB.game, dub = DB.dub, net = DW.net, LQ = window.LQ;
  var COLORS = ['#ffc83d', '#5ec8ff', '#ff5a5f', '#3ddc97', '#c792ff', '#ff9f43', '#9ee86b', '#f78fb3'];
  var ERR = { 'bad-code': 'الكود غلط', 'no-crypto': 'المتصفح ما يدعم اللعب أونلاين', 'no-broker': 'ما قدرنا نوصل للسيرفر، جرّب بعد شوي',
    'no-room': 'ما في روم بهالكود', 'no-answer': 'المضيف مو موجود الحين', full: 'الروم مليان', refused: 'المضيف ما قبلك بالروم', kicked: 'انطردت من هالروم',
    'no-server': 'السيرفرات مشغولة، جرّب بعد شوي', closed: 'المضيف سكّر الروم', 'host-gone': 'المضيف طلع من الروم',
    'no-mic': 'المتصفح ما يدعم التسجيل', 'mic-denied': 'لازم تسمح للمايك عشان تسجّل', 'no-yt': 'ما قدرنا نشغّل يوتيوب، تأكد من النت',
    'too-big': 'التسجيل كبير، جرّب مرة ثانية', 'error:100': 'هالمقطع انحذف من يوتيوب، اختار مشهد ثاني',
    'error:101': 'يوتيوب مانع هالمقطع عندك (وضع التقييد بالشبكة)، اختار مشهد ثاني',
    'no-save': 'المتصفح ما يدعم حفظ الفيديو، جرّب كروم أو إيدج', 'save-denied': 'لازم تختار «هذا التبويب» عشان ينحفظ الفيديو' };
  ERR['error:150'] = ERR['error:151'] = ERR['error:101'];

  var room = null, lobby = null, st = null, gid = -1;
  var voices = {};   // blob name -> 'mime,base64' (everything heard this session)
  var take = null;   // my recording of this round { data, off, key }
  var pickSeat = -1; // host casting on a phone: the player tapped, waiting for a character
  var ui = 'idle';   // studio: idle | preview | count | rec | review | send | watching
  var arch = null;   // the room's clips: null | 'list' | the clip open in the studio
  var lib = {};      // key -> clip kept on this device
  var media = null, bufs = null, bufKey = '', lastPlay = 0, roundKey = '', watchT = 0;

  function store(k, v) { try { if (v === undefined) return JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify(v)); } catch (e) { return null; } }
  function show(id) { if ($('#' + id).classList.contains('on')) return; document.querySelectorAll('.screen').forEach(function (s) { s.classList.toggle('on', s.id === id); }); scrollTo(0, 0); }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function avatar(name, i) { var a = el('div', 'av', (name || '?').trim()[0] || '?'); a.style.background = COLORS[i % COLORS.length]; return a; }
  function toast(msg, bad) {
    var t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
    clearTimeout(t._h); t._h = setTimeout(function () { t.classList.remove('show'); }, 1600);
  }
  function banner(big, small, ms, cls) {
    var b = $('#banner'), d = b.firstElementChild; d.textContent = big;
    if (small) d.appendChild(el('small', null, small));
    b.classList.toggle('star', cls === 'star'); // the star gets its own plate on a dark backdrop: nothing under it shows through
    b.classList.add('show'); clearTimeout(b._h); b._h = setTimeout(function () { b.classList.remove('show'); }, ms || 1600);
  }
  function confetti() {
    for (var i = 0; i < 46; i++) {
      var c = el('i', 'confetti'); c.style.left = Math.random() * 96 + 'vw'; c.style.background = COLORS[i % COLORS.length];
      c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's'; c.style.animationDelay = Math.random() * .4 + 's';
      $('#banner').appendChild(c); setTimeout(c.remove.bind(c), 4200); // an <i> under the plate (the banner styles its divs as text), gone with the banner
    }
  }
  function busy(btn, on, text) { if (on) { btn._t = btn.textContent; btn.textContent = text; } else if (btn._t) btn.textContent = btn._t; btn.disabled = on; }
  function myName() { return $('#name').value.trim().slice(0, 16); }
  function mySeat() { return room ? room.seat() : -1; }
  function isHost() { return !!(room && room.isHost); }
  function nameOf(seat) { var s = lobby && lobby.seats[seat]; return s && s.name || 'لاعب'; }
  function blobName(seat) { return 'g' + gid + 'r' + st.round + 's' + seat + 't' + (st.takes && st.takes[seat] || 0); }
  function oops(e) { var k = e && (e.message || e.code); if (k !== 'cancelled') toast(ERR[k] || 'صار خطأ، جرّب مرة ثانية', true); }
  function stopMedia() { if (media) { var m = media; media = null; m.stop(true); } dub.stopAll(); }

  // ---------------------------------------------------------------- home
  $('#name').value = store('db.name') || '';
  $('#name').addEventListener('input', function () { store('db.name', myName()); });
  function homeErr(e) { $('.home').classList.remove('bylink'); $('#homeErr').textContent = ERR[e && (e.message || e.code)] || 'صار خطأ، جرّب مرة ثانية'; }
  function needName() { if (myName()) return true; $('#homeErr').textContent = 'اكتب اسمك أول'; $('#name').focus(); return false; }
  $('#create').onclick = function () {
    if (!needName()) return;
    var btn = this; busy(btn, true, 'قاعد يسوي الروم…'); $('#homeErr').textContent = '';
    net.createRoom({ name: myName(), game: 'dablijha', options: { players: 8 } }).then(attach, homeErr).then(function () { busy(btn, false); });
  };
  function join() {
    if (!needName()) return;
    var code = net.normalizeCode($('#code').value);
    if (!code) { $('#homeErr').textContent = 'الكود ٥ حروف، مثل K7QXA'; return; }
    var btn = $('#join'); busy(btn, true, 'يدخل…'); $('#homeErr').textContent = '';
    net.joinRoom(code, { name: myName(), onWait: function () { btn.textContent = 'ننتظر المضيف يقبلك…'; } }).then(attach, homeErr).then(function () { busy(btn, false); });
  }
  $('#join').onclick = join;
  $('#code').addEventListener('keydown', function (e) { if (e.key === 'Enter') join(); });
  if (net.savedRoom()) $('#resume').hidden = false;
  $('#resume').onclick = function () {
    var btn = this; busy(btn, true, 'يرجع…');
    net.resumeRoom().then(function (r) { if (r) attach(r); else { btn.hidden = true; homeErr({ code: 'closed' }); } }, homeErr)
      .then(function () { busy(btn, false); });
  };
  // ?room=CODE (the invite link, the launcher's and site's «ادخل بكود الروم»): straight to joining that room
  var linkCode = net.normalizeCode(new URLSearchParams(location.search).get('room') || '');
  if (linkCode) {
    $('#code').value = linkCode; $('.home').classList.add('bylink');
    if (myName()) join(); else { $('#homeErr').textContent = 'اكتب اسمك وادخل الروم'; $('#name').focus(); }
  }

  // a YouTube ad before the clip: let clicks reach the player so «Skip» works (dub.js calls this)
  dub.onAd = function (on) { $('.shield').hidden = on; $('#adnote').hidden = !on; };
  // the host lets people in: everyone who types the code waits here until the host answers
  var knockT = null;
  function drawKnocks(list) {
    var box = $('#knock'), seen = '';
    list = room && room.isHost ? list : [];
    box.textContent = ''; box.hidden = !list.length;
    list.forEach(function (k) {
      var row = box.appendChild(el('div', 'k'));
      row.appendChild(el('b', null, k.name)); row.appendChild(el('span', null, 'يبي يدخل الروم'));
      var yes = row.appendChild(el('button', 'btn sun', 'اقبل')), no = row.appendChild(el('button', 'btn ghost', 'ارفض'));
      yes.onclick = function () { room.admit(k.dev); row.remove(); };
      no.onclick = function () { room.refuse(k.dev); row.remove(); };
      seen += k.dev;
    });
    if (seen && seen !== drawKnocks.last) LQ.sfx('join');
    drawKnocks.last = seen;
  }
  function attach(r) {
    room = r; lobby = null; st = null; gid = -1; roundKey = ''; arch = null; pending = {}; played = {};
    Object.keys(voices).forEach(function (k) { delete voices[k]; }); // names repeat from room to room
    $('#resume').hidden = true; $('.home').classList.remove('bylink');
    r.on('lobby', onLobby); r.on('snapshot', onSnap); r.on('error', onErr); r.on('blob', onBlob); r.on('chat', onChat);
    if (r.isHost) { r.on('knock', drawKnocks); clearInterval(knockT); knockT = setInterval(function () { if (room === r) drawKnocks(r.knocks()); }, 3000); }
    show('lobby'); LQ.sfx('create');
    if (r.lobby) onLobby(r.lobby);
    Object.keys(r.blobs || {}).forEach(function (k) { onBlob({ name: k, data: r.blobs[k] }); });
    drawClipButtons();
    dub.load().catch(function () { }); // warm the player up while people join
  }
  function leave(msg) {
    stopMedia();
    var r = room; room = null; lobby = null; st = null; arch = null; ui = 'idle'; clearInterval(knockT); drawKnocks([]);
    if (r) r.leave();
    show('home'); $('#homeErr').textContent = msg || '';
    $('#resume').hidden = !net.savedRoom();
    drawClipButtons();
  }
  ['#leaveLobby', '#leavePick', '#leaveStudio'].forEach(function (id) {
    $(id).onclick = function () { if (!isHost() || confirm('إذا طلعت ينسكّر الروم على الكل. متأكد؟')) leave(); };
  });
  function onErr(e) {
    if (e.code === 'closed' || e.code === 'kicked' || e.code === 'host-gone') return leave(ERR[e.code]);
    if (e.code === 'rejected') return;
    $('#lobbyErr').textContent = ERR[e.code] || '';
  }

  // ---------------------------------------------------------------- lobby
  function people(l) {
    var out = [];
    l.seats.forEach(function (s) { if (s.kind === 'human') out.push(s); });
    l.watchers.forEach(function (w) { if (!out.some(function (p) { return p.pid === w.pid; })) out.push(w); });
    return out;
  }
  function onLobby(l) {
    var prev = lobby; lobby = l;
    if (l.phase === 'closed') return leave(ERR.closed);
    $('#roomCode').textContent = $('#roomCode2').textContent = l.code;
    var ps = people(l), host = isHost(), box = $('#seats');
    if (prev && people(prev).length < ps.length) LQ.sfx('join');
    $('#pCount').textContent = 'اللاعبين (' + ps.length + ' من 8)';
    box.textContent = '';
    ps.forEach(function (p, i) {
      var s = el('div', 'seat' + (!prev || !people(prev).some(function (q) { return q.pid === p.pid; }) ? ' new' : ''));
      if (p.pid === l.hostPid) s.appendChild(el('span', 'crown', '👑'));
      s.appendChild(avatar(p.name, i));
      s.appendChild(el('div', 'nm', p.name + (p.pid === room.pid ? ' (أنت)' : '')));
      s.appendChild(el('div', 'st' + (p.online === false ? ' off' : ''), p.pid === l.hostPid ? 'المضيف' : p.online === false ? 'انقطع…' : 'جاهز ✓'));
      if (host && p.pid !== l.hostPid) { var k = el('button', 'kick', 'طرد'); k.onclick = function () { room.kick(p.pid); }; s.appendChild(k); }
      box.appendChild(s);
    });
    for (var i = ps.length; i < 8; i++) box.appendChild(el('div', 'seat empty', 'ينتظر…'));
    $('#start').hidden = !host;
    $('#startHint').textContent = host ? (ps.length < 2 ? 'تقدر تجرّب لحالك، بس الوناسة مع ربعك' : '') : 'ينتظر المضيف يبدأ…';
    var newbies = l.phase === 'playing' ? l.watchers.filter(function (w) { return w.online; }).length : 0;
    $('#reseat').hidden = !host || !newbies;
    $('#reseat').textContent = 'دخّل اللاعبين الجدد (' + newbies + ')';
    if (l.phase !== 'playing' && !$('#home').classList.contains('on') && !arch) { stopMedia(); show('lobby'); }
    if (st) drawStudio();
  }
  $('#start').onclick = function () { getMicEarly(); room.start(); };
  $('#reseat').onclick = function () { room.sendMove({ t: 'end' }); }; // see game.js: ends the session, then start() seats everyone
  $('#copy').onclick = function () {
    var c = $('#roomCode').textContent;
    (navigator.clipboard ? navigator.clipboard.writeText(c) : Promise.reject()).then(function () { toast('انسخ الكود'); }, function () { toast(c); });
  };
  // 1.9: the invite link opens the game with the code filled in (?room=); phones get the share sheet
  $('#invite').onclick = function () {
    var c = $('#roomCode').textContent, url = location.origin + location.pathname + '?room=' + c;
    if (navigator.share && matchMedia('(pointer:coarse)').matches)
      return navigator.share({ title: 'دبلجها!', text: 'تعال دبلج معنا! كود الروم ' + c, url: url }).catch(function () { });
    (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(function () { toast('انسخ الرابط'); }, function () { toast(url); });
  };
  function getMicEarly() { dub.getMic().catch(function () { }); } // ask for the mic on a click, not in the middle of a take

  // ---------------------------------------------------------------- pick a scene
  // 1.9 picker: search + section + player-count filters in one bar that stays on top; scenes played in this room get a ✓
  var played = {}, SHORT = { mv: '🦸 مارفل', ar: '🎨 كرتون مصري', fus: '🧽 بالفصحى', en: '🎬 أجنبي' };
  function markPlayed() { $('#scenes').querySelectorAll('.scene').forEach(function (c) { c.classList.toggle('played', !!played[c.dataset.id]); }); }
  function drawScenes() {
    var root = $('#scenes'); if (root.childElementCount) { fitChip(); return markPlayed(); }
    var f = { n: 0, sec: '', q: '' };
    var bar = root.appendChild(el('div', 'pickbar'));
    var search = bar.appendChild(el('label', 'field search'));
    search.appendChild(el('span', 'ico', '🔍'));
    var q = search.appendChild(el('input')); q.type = 'search'; q.autocomplete = 'off'; q.maxLength = 40;
    q.placeholder = 'دوّر على مشهد أو شخصية'; q.setAttribute('aria-label', 'دوّر على مشهد');
    var found = search.appendChild(el('span', 'found'));
    q.addEventListener('input', function () { f.q = q.value; apply(); });
    function chipRow(cls, items, key) {
      var row = bar.appendChild(el('div', 'chips ' + cls));
      items.forEach(function (it, i) {
        var b = row.appendChild(el('button', i ? null : 'on', it.label)); b.type = 'button'; b.dataset.v = it.v;
        b.onclick = function () { row.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); f[key] = it.v; apply(); };
      });
      return row;
    }
    chipRow('secs', [{ v: '', label: 'كل الأقسام' }].concat(DB.scenes.groups.map(function (g) { return { v: g.sec, label: SHORT[g.sec] || g.name }; })), 'sec');
    chipRow('pcount', [{ v: 0, label: 'أي عدد' }, { v: 2, label: '👥 2' }, { v: 3, label: '👥 3' }, { v: 4, label: '👥 4+' }], 'n');
    DB.scenes.groups.forEach(function (g) {
      var h = root.appendChild(el('h4', 'group', g.name));
      var box = root.appendChild(el('div', 'grid'));
      // 🎲 a random scene of this section, among those the filters show (owner 2026-12-14)
      var dice = h.appendChild(el('button', 'dice', '🎲 عشوائي')); dice.type = 'button';
      dice.onclick = function () {
        var last = st && st.scene ? st.scene.id : '', all = [].slice.call(box.querySelectorAll('.scene:not([hidden])'));
        var pool = all.filter(function (c) { return c.dataset.id !== last && !played[c.dataset.id]; });
        if (!pool.length) pool = all.filter(function (c) { return c.dataset.id !== last; });
        if (!pool.length) pool = all;
        if (pool.length) pool[Math.floor(Math.random() * pool.length)].click();
      };
      DB.scenes.list.filter(function (s) { return (s.sec || s.lang) === g.sec; }).forEach(function (s) {
        var c = el('button', 'scene'); c.dataset.n = s.roles.length; c.dataset.id = s.id;
        c.appendChild(el('span', 'players', '👥 ' + s.roles.length));
        c.appendChild(el('span', 'done', '✓ لعبتوه'));
        var img = el('img'); img.src = 'https://i.ytimg.com/vi/' + s.yt + '/mqdefault.jpg'; img.alt = ''; img.loading = 'lazy';
        c.appendChild(img);
        c.appendChild(el('b', null, s.title));
        c.appendChild(el('span', 'film', s.film + ' (' + s.year + ')'));
        c.appendChild(el('span', 'meta', '🎭 ' + s.roles.join('، ') + ' · ' + Math.round(s.b - s.a) + ' ث'));
        c.onclick = function () { if (st) room.sendMove({ t: 'scene', s: { id: s.id } }); };
        box.appendChild(c);
      });
    });
    var empty = root.appendChild(el('p', 'empty', 'ما لقينا مشهد بهالبحث. جرّب كلمة ثانية أو «كل الأقسام».'));
    function apply() {
      var n = 0;
      root.querySelectorAll('.scene').forEach(function (c) {
        var s = DB.scenes.byId[c.dataset.id], k = s.roles.length;
        var ok = (!f.n || (f.n === 4 ? k >= 4 : k === f.n)) && (!f.sec || (s.sec || s.lang) === f.sec) && DB.scenes.match(s, f.q);
        c.hidden = !ok; if (ok) n++;
      });
      root.querySelectorAll('.grid').forEach(function (g) { var any = !!g.querySelector('.scene:not([hidden])'); g.hidden = !any; g.previousElementSibling.hidden = !any; });
      found.textContent = n + ' مشهد'; empty.hidden = n > 0;
    }
    apply(); fitChip(); markPlayed();
  }
  function fitChip() { // a small «عددكم» on the chip that fits the players in the room
    var n = st ? Math.min(4, st.n) : 0;
    $('#scenes').querySelectorAll('.chips.pcount button').forEach(function (b) { b.classList.toggle('fit', +b.dataset.v === n && n >= 2); });
  }
  function secs(v) {
    v = String(v || '').trim(); if (!v) return NaN;
    var p = v.split(':').map(Number); if (p.some(isNaN)) return NaN;
    return Math.round(p.reduce(function (a, b) { return a * 60 + b; }, 0));
  }
  $('#customForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var m = /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})/.exec($('#cUrl').value) || /^([\w-]{11})$/.exec($('#cUrl').value.trim());
    var s = { yt: m && m[1], a: secs($('#cA').value), b: secs($('#cB').value), title: $('#cTitle').value.trim(),
      roles: $('#cRoles').value.split(/[،,]/).map(function (r) { return r.trim().slice(0, 16); }).filter(Boolean), credit: $('#cCredit').value.trim() };
    var err = !s.yt ? 'الرابط مو رابط يوتيوب' : isNaN(s.a) || isNaN(s.b) ? 'اكتب الوقت مثل 1:05' : s.b - s.a < 5 ? 'المقطع قصير' :
      s.b - s.a > game.MAX_LEN ? 'أطول شي ' + game.MAX_LEN + ' ثانية' : !s.title ? 'اكتب اسم للمشهد' : !s.roles.length ? 'اكتب الشخصيات وبينها فاصلة' :
      s.roles.length > 6 ? 'أكثر شي ٦ شخصيات' : '';
    $('#cErr').textContent = err;
    if (!err && st) room.sendMove({ t: 'scene', s: s });
  });

  // ---------------------------------------------------------------- game state
  function onSnap(sn) {
    var s = sn.publicState, ev = sn.events || [];
    if (sn.gid !== gid) { gid = sn.gid; take = null; }
    st = s;
    if (s.phase === 'over') { stopMedia(); return; } // host is seating newcomers: the lobby shows next
    var key = gid + ':' + s.round;
    if (s.phase !== 'pick') arch = null; // the game goes on: leave the clips list
    if (key !== roundKey) { roundKey = key; newRound(s); }
    if (s.phase === 'watch') shareClip(s);
    drawStars(s);
    if (s.phase === 'pick') { if (!arch) { stopMedia(); ui = 'idle'; } drawScenes(); $('#pickHost').hidden = !isHost(); $('#pickWait').hidden = isHost(); if (!arch) show('pick'); }
    else show('studio');
    ev.forEach(function (e) { react(e, s); });
    if (s.phase === 'watch' && !watchT) { watchT = Date.now(); setTimeout(drawStudio, 15100); }
    if (s.phase === 'watch' && s.plays !== lastPlay) { lastPlay = s.plays; if (s.plays > 0) playAll(); }
    if (s.phase !== 'pick' || arch) drawStudio();
  }
  function newRound(s) {
    stopMedia(); take = null; ui = 'idle'; bufs = null; bufKey = ''; lastPlay = s.plays; watchT = 0;
    $('#bar').style.transform = 'scaleX(0)';
    if (!s.scene) return;
    if (s.scene.id !== 'custom') played[s.scene.id] = true;
    var me = mySeat(), role = me >= 0 ? s.cast[me] : -1;
    $('#rNow').textContent = s.round; titles(s.scene);
    if (s.phase === 'record') { banner(s.scene.title, role >= 0 ? 'دورك: ' + s.scene.roles[role] : 'تتفرج هالمرة'); LQ.sfx('round'); }
  }
  function titles(sc) {
    $('#sTitle').textContent = sc.title;
    var c = sc.film ? '© ' + sc.year + ' ' + sc.credit + ' · ' + sc.film : sc.credit ? '© ' + sc.credit : '';
    $('#credit').textContent = c; $('#credit').hidden = !c;
  }
  function react(e, s) {
    if (e.type === 'cast' && (e.seat === mySeat() || e.from === mySeat())) { // the host changed my part: an old take no longer fits
      stopMedia(); take = null; ui = 'idle'; var r = s.cast[mySeat()];
      banner('المضيف غيّر دورك', r >= 0 ? 'دورك: ' + s.scene.roles[r] : 'تتفرج هالمرة'); LQ.sfx('flip');
    }
    if (e.type === 'done' && e.seat !== mySeat()) { toast(nameOf(e.seat) + ' خلّص ✓'); LQ.sfx('got'); }
    if (e.type === 'ready') { banner('الكل خلّص!', 'يلا نتفرج'); LQ.sfx('reveal'); }
    if (e.type === 'pick' || e.type === 'scene') LQ.sfx('flip');
    if (e.type === 'vote') { if (e.seat !== mySeat()) toast(nameOf(e.seat) + ' صوّت ⭐'); LQ.sfx('got'); }
    if (e.type === 'star' && e.seats.length) {
      banner('⭐ نجم المشهد', e.seats.map(nameOf).join(' و '), 2600, 'star'); LQ.sfx('win'); confetti();
    }
  }
  // the session's stars (votes for the best dub), on the scene list for everyone
  function drawStars(s) {
    var box = $('#stars'), rows = [];
    for (var i = 0; i < s.n; i++) if (s.stars && s.stars[i] > 0) rows.push(i);
    box.hidden = !rows.length; if (!rows.length) return;
    rows.sort(function (a, b) { return s.stars[b] - s.stars[a]; });
    box.textContent = ''; box.appendChild(el('h3', null, '🏆 نجوم الدبلجة'));
    var list = box.appendChild(el('div', 'starlist'));
    rows.forEach(function (i, k) {
      var r = list.appendChild(el('div', 'starrow' + (s.stars[i] === s.stars[rows[0]] ? ' lead' : '')));
      r.appendChild(avatar(nameOf(i), i)); r.appendChild(el('b', null, nameOf(i))); r.appendChild(el('span', null, '⭐ ' + s.stars[i]));
      r.style.animationDelay = k * 60 + 'ms';
    });
  }
  function onBlob(b) {
    if (/^c-/.test(b.name)) { var c = DB.clips.read(b.data); if (c) { c.code = room.code; c.key = room.code + '/' + b.name; pending[c.key] = c; } }
    else voices[b.name] = b.data;
    keepClips();
    if (st && st.phase === 'watch') drawStudio();
  }

  // ---------------------------------------------------------------- the room's clips
  // The host lists every finished scene in the room (a retained blob beside the voices), so whoever is in the room or joins
  // later gets it. Each device then keeps the clip with its voices (js/clips.js): the video can be downloaded again.
  var pending = {}, shared = '';
  function clipKey() { return room.code + '/c-g' + gid + 'r' + st.round; }
  function shareClip(s) {
    if (!isHost() || shared === clipKey()) return;
    var who = castSeats(s).filter(function (i) { return s.done[i]; }).map(function (i) { return { n: nameOf(i), k: s.cast[i], o: s.offs[i] || 0, b: blobName(i) }; });
    if (!who.length) return;
    var key = shared = clipKey(), sc = s.scene;
    var ref = sc.id === 'custom' ? { yt: sc.yt, a: sc.a, b: sc.b, title: sc.title, credit: sc.credit, roles: sc.roles } : { id: sc.id };
    room.sendBlob(key.split('/')[1], JSON.stringify({ s: ref, t: Date.now(), who: who })).catch(function () { if (shared === key) shared = ''; });
  }
  function keepClips() { // a clip is kept once all its voices are here
    Object.keys(pending).forEach(function (key) {
      var c = pending[key], v = {};
      if (!c.who.every(function (w) { return v[w.b] = voices[w.b]; })) return;
      delete pending[key];
      if (lib[key]) return;
      lib[key] = c; drawClipButtons();
      DB.clips.put(c, v).catch(function () { }); // no storage (private window): the list still works while the page is open
    });
  }
  function shown() { // in a room: its clips; on the home screen: everything kept on this device
    return Object.keys(lib).map(function (k) { return lib[k]; }).filter(function (c) { return !room || c.code === room.code; })
      .sort(function (a, b) { return b.ts - a.ts; });
  }
  function drawClipButtons() {
    var n = shown().length;
    document.querySelectorAll('.toclips').forEach(function (b) { b.hidden = !n; b.textContent = (room ? '🎞 مقاطع الروم (' : '🎞 مقاطعي (') + n + ')'; });
    if (arch === 'list') drawClips();
  }
  function drawClips() {
    $('#clipsTitle').textContent = room ? 'مقاطع الروم' : 'مقاطعي';
    var box = $('#clipList'); box.textContent = '';
    shown().forEach(function (c) {
      var b = box.appendChild(el('button', 'scene')), img = b.appendChild(el('img'));
      img.src = 'https://i.ytimg.com/vi/' + c.scene.yt + '/mqdefault.jpg'; img.alt = ''; img.loading = 'lazy';
      b.appendChild(el('b', null, c.scene.title));
      b.appendChild(el('span', 'meta', c.who.map(function (w) { return w.n + ' (' + c.scene.roles[w.k] + ')'; }).join('، ')));
      b.appendChild(el('span', 'meta', new Date(c.ts).toLocaleString('ar-KW', { weekday: 'long', hour: 'numeric', minute: '2-digit' }) + (room ? '' : ' · روم ' + c.code)));
      b.onclick = function () { openClip(c); };
    });
  }
  function openList() { stopMedia(); ui = 'idle'; arch = 'list'; drawClips(); show('clips'); }
  function openClip(c) {
    arch = c;
    $('#rNow').textContent = '🎞'; $('#bar').style.transform = 'scaleX(0)'; titles(c.scene);
    show('studio'); drawStudio();
    DB.clips.file(c.key).then(function (f) { c.file = f || c.file; if (arch === c) drawStudio(); }, function () { });
  }
  function closeClips() {
    stopMedia(); ui = 'idle'; arch = null;
    if (!room) show('home'); else if (st && st.phase === 'pick' && lobby && lobby.phase === 'playing') show('pick'); else show('lobby');
  }
  document.querySelectorAll('.toclips').forEach(function (b) { b.onclick = openList; });
  $('#clipsBack').onclick = closeClips;
  DB.clips.all().then(function (a) { a.forEach(function (c) { if (!lib[c.key]) lib[c.key] = c; }); drawClipButtons(); }, function () { });
  function clipTracks(c) { // -> Promise<[{ data, off }]>
    var here = c.who.every(function (w) { return voices[w.b]; }) && room && c.code === room.code;
    return (here ? Promise.resolve(voices) : DB.clips.voices(c.key)).then(function (v) { return c.who.map(function (w) { return { data: v && v[w.b], off: w.o }; }); });
  }
  function drawClip(c) {
    var list = $('#castList'), acts = $('#acts'); list.textContent = ''; acts.textContent = ''; $('#castTitle').textContent = 'الأدوار'; $('.side').classList.remove('voting');
    c.who.forEach(function (w, i) {
      var row = list.appendChild(el('div', 'castrow')), t = el('div', 'who');
      row.appendChild(avatar(w.n, i)); t.appendChild(el('b', null, c.scene.roles[w.k])); t.appendChild(el('span', null, w.n)); row.appendChild(t);
    });
    $('#you').textContent = ''; $('#you').appendChild(el('div', 'role sm', c.scene.title)); $('#reacts').hidden = true;
    function btn(text, cls, fn) { var b = acts.appendChild(el('button', 'btn ' + cls, text)); b.onclick = fn; }
    if (ui === 'watching') btn('⏹ وقف', 'ghost', function () { stopMedia(); ui = 'idle'; drawStudio(); });
    else if (ui === 'saving') btn('⏹ وقف الحفظ', 'coral', function () { if (media) media.stop(); });
    else {
      if (c.file) btn('⬇ نزّل الفيديو من جديد', 'sun', function () { download(c.file, c.scene); });
      btn('▶ اتفرج', c.file ? 'ghost' : 'sun', function () {
        stopMedia(); ui = 'watching'; drawStudio();
        clipTracks(c).then(function (tr) { return dub.voices(tr.map(function (x) { return x.data; })).then(function (b) {
          if (ui !== 'watching' || arch !== c) return;
          media = dub.watch(c.scene, tr.map(function (x, i) { return { buf: b[i], off: x.off }; }), { onTime: progress, onError: oops,
            onEnd: function () { if (arch === c && ui === 'watching') { ui = 'idle'; drawStudio(); } } });
        }); }).catch(oops);
      });
      if (!c.file) btn('💾 سوّ الفيديو ونزّله', 'ghost', function () { clipTracks(c).then(function (tr) { if (arch === c) saveVideo(c.scene, tr, c.key); }).catch(oops); });
      btn('↩ رجوع', 'ghost', openList);
    }
    drawScript(0);
    $('#studioHint').textContent = ui === 'saving' ? 'يسجّل المشهد بأصواتكم… خلك على هالصفحة' : '';
  }
  function download(f, sc) {
    var a = el('a'); a.href = URL.createObjectURL(f.blob);
    a.download = 'دبلجها - ' + sc.title + '.' + f.ext; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
  }

  // ---------------------------------------------------------------- studio
  function castSeats(s) { var a = []; s.cast.forEach(function (r, i) { if (r >= 0) a.push(i); }); return a; }
  function wanted(s) { return castSeats(s).filter(function (i) { return s.done[i]; }); } // voices we expect to receive
  function have(s) { return wanted(s).filter(function (i) { return voices[blobName(i)] || (i === mySeat() && take); }); }

  function drawStudio() {
    if (arch) { if (arch !== 'list') drawClip(arch); return; }
    var s = st; if (!s || !s.scene || s.phase === 'pick') return;
    var me = mySeat(), role = me >= 0 ? s.cast[me] : -1, host = isHost();
    // who plays whom; while recording the host picks the voices: drag a player onto a character, or tap one then the other
    var list = $('#castList'); list.textContent = '';
    var casting = host && s.phase === 'record';
    var tal = game.tally(s), myVote = me >= 0 && s.votes ? s.votes[me] : -1;
    var canVote = s.phase === 'watch' && s.plays > 0 && me >= 0 && myVote < 0 && game.voters(s).indexOf(me) >= 0;
    var voteDone = s.phase === 'watch' && s.plays > 0 && game.voters(s).every(function (i) { return s.votes && s.votes[i] >= 0; });
    $('#castTitle').textContent = s.phase === 'watch' && s.plays > 0 ? '⭐ مين أحسن دبلجة؟' : 'الأدوار';
    $('.side').classList.toggle('voting', canVote); // the vote card comes first while this player still has a vote
    function cast(k, p) { pickSeat = -1; if (p !== s.cast.indexOf(k) || p < 0) room.sendMove({ t: 'cast', r: s.round, k: k, p: p }); drawStudio(); }
    if (casting) {
      var chips = list.appendChild(el('div', 'castchips'));
      for (var i = 0; i < s.n; i++) (function (i) {
        var c = chips.appendChild(el('button', pickSeat === i ? 'on' : '', nameOf(i)));
        c.draggable = true;
        c.ondragstart = function (e) { e.dataTransfer.setData('text/plain', String(i)); };
        c.onclick = function () { pickSeat = pickSeat === i ? -1 : i; drawStudio(); };
      })(i);
      list.appendChild(el('p', 'hint', pickSeat >= 0 ? 'الحين اضغط الشخصية اللي يمثلها ' + nameOf(pickSeat) : 'اختار مين يمثل: اسحب اسم على الشخصية، أو اضغط الاسم وبعدين الشخصية'));
    }
    s.scene.roles.forEach(function (r, k) {
      var seat = s.cast.indexOf(k), row = el('div', 'castrow' + (seat === me && seat >= 0 ? ' me' : '') + (casting ? ' drop' + (pickSeat >= 0 ? ' ready' : '') : ''));
      if (casting) {
        row.ondragover = function (e) { e.preventDefault(); row.classList.add('over'); };
        row.ondragleave = function () { row.classList.remove('over'); };
        row.ondrop = function (e) { e.preventDefault(); var p = parseInt(e.dataTransfer.getData('text/plain'), 10); if (p >= 0) cast(k, p); };
        row.onclick = function () { if (pickSeat >= 0) cast(k, pickSeat); };
      }
      row.appendChild(seat >= 0 ? avatar(nameOf(seat), seat) : el('div', 'av none', '؟'));
      var t = el('div', 'who'); t.appendChild(el('b', null, r)); t.appendChild(el('span', null, seat >= 0 ? nameOf(seat) : 'بدون صوت'));
      row.appendChild(t);
      if (s.phase === 'watch' && seat >= 0 && s.done[seat]) { // 1.9: vote for the best dub once the scene has played
        if (tal[seat]) row.appendChild(el('span', 'stars-n', '⭐ ' + tal[seat]));
        if (canVote && seat !== me) (function (p) {
          var v = row.appendChild(el('button', 'vote', '⭐ صوّت')); v.type = 'button';
          v.onclick = function () { room.sendMove({ t: 'vote', r: s.round, p: p }); };
        })(seat);
        if (myVote === seat) row.classList.add('voted');
      } else if (seat >= 0) row.appendChild(el('span', 'tick' + (s.done[seat] ? ' on' : ''), s.done[seat] ? '✓' : s.phase === 'record' ? '🎙…' : '—'));
      if (casting && seat >= 0) { var x = row.appendChild(el('button', 'unc', '✕')); x.title = 'بدون صوت'; x.onclick = function (e) { e.stopPropagation(); cast(k, -1); }; }
      list.appendChild(row);
    });
    var watchers = s.cast.map(function (r, i) { return r < 0 ? nameOf(i) : null; }).filter(Boolean);
    if (watchers.length) list.appendChild(el('p', 'hint', 'يتفرجون: ' + watchers.join('، ')));

    var you = $('#you'); you.textContent = '';
    var acts = $('#acts'); acts.textContent = '';
    var hint = '';
    function btn(text, cls, fn, off) { var b = el('button', 'btn ' + cls, text); b.onclick = fn; b.disabled = !!off; acts.appendChild(b); return b; }

    if (s.phase === 'record') {
      $('#reacts').hidden = true;
      if (role >= 0) { you.appendChild(el('small', null, 'دورك')); you.appendChild(el('div', 'role', s.scene.roles[role])); }
      else you.appendChild(el('div', 'role sm', me < 0 ? 'دخلت والمشهد شغال، تتفرج' : 'تتفرج هالمرة'));
      if (ui === 'preview') btn('⏹ وقف', 'ghost', function () { stopMedia(); ui = 'idle'; drawStudio(); });
      else if (ui === 'count' || ui === 'rec') { btn('⏹ وقف التسجيل', 'coral', function () { if (media) media.stop(false); }); hint = 'تكلم بس لما تتكلم شخصيتك'; }
      else if (ui === 'send') btn('يرسل…', 'sun', null, true);
      else if (role >= 0 && s.done[me]) { you.appendChild(el('div', 'sent', '✓ وصل تسجيلك')); hint = 'ننتظر الباقين'; preview(); }
      else if (role >= 0 && take && ui === 'review') {
        btn('✅ أرسل', 'sun', send);
        btn('▶ اسمع تسجيلك', 'ghost', review);
        btn('🔁 عيد', 'ghost', startRec);
      } else if (role >= 0) {
        btn('🎙 سجّل دورك', 'sun', startRec);
        preview();
        hint = 'اسمع المشهد بالصوت أول عشان تعرف متى تتكلم';
      } else preview();
      if (host && ui !== 'rec' && ui !== 'count') {
        var left = castSeats(s).filter(function (i) { return !s.done[i]; }).length;
        if (left && (role < 0 || s.done[me])) btn('⏭ لا تنتظرهم، نتفرج', 'ghost', function () { room.sendMove({ t: 'skip', r: s.round }); });
        btn('↩ غيّر المشهد', 'ghost', function () { room.sendMove({ t: 'pick', r: s.round }); });
      }
    } else { // watch
      $('#reacts').hidden = false;
      var w = wanted(s), h = have(s);
      var best = voteDone ? Math.max.apply(null, tal) : 0;
      if (best) { you.appendChild(el('small', null, '⭐ نجم المشهد')); you.appendChild(el('div', 'role', tal.map(function (c, i) { return c === best ? nameOf(i) : null; }).filter(Boolean).join(' و '))); }
      else if (s.plays > 0 && ui !== 'watching' && myVote >= 0) you.appendChild(el('div', 'role sm', '✓ صوّتت لـ ' + nameOf(myVote)));
      else you.appendChild(el('div', 'role sm', h.length < w.length ? 'يحمّل الأصوات ' + h.length + ' من ' + w.length + '…' : 'الأصوات جاهزة 🎬'));
      if (ui === 'watching') btn('⏹ وقف', 'ghost', function () { stopMedia(); ui = 'idle'; drawStudio(); });
      else if (ui === 'saving') { btn('⏹ وقف الحفظ', 'coral', function () { if (media) media.stop(); }); }
      else if (h.length && h.length === w.length) btn('💾 احفظ الفيديو بأصواتنا', 'ghost', function () { saveVideo(s.scene, h.map(function (i) { return { data: voices[blobName(i)], off: s.offs[i] || 0 }; }), clipKey()); });
      if (host) {
        if (ui !== 'watching') btn(s.plays ? '🔁 عيده للكل' : '▶ شغّل للكل', 'sun', function () { room.sendMove({ t: 'play', r: s.round }); }, h.length < w.length && !s.plays && Date.now() - watchT < 15000);
        btn('🎬 مشهد ثاني', 'ghost', function () { room.sendMove({ t: 'pick', r: s.round }); });
        if (h.length < w.length) hint = 'إذا علّق تحميل صوت، تقدر تشغّل بدونه بعد شوي';
      } else hint = s.plays ? '' : 'المضيف يشغّله للكل';
    }
    drawScript(ui === 'idle' || ui === 'review' ? 0 : scriptT);
    $('#studioHint').textContent = ui === 'saving' ? 'يسجّل المشهد بأصواتكم… خلك على هالصفحة' : hint;

    function preview() {
      if (ui === 'preview') return;
      btn('🔊 اسمع الأصلي', 'ghost', function () {
        stopMedia(); ui = 'preview'; drawStudio();
        media = dub.clip(s.scene, { muted: false, onTime: progress, onError: oops, onEnd: function () { if (ui === 'preview') { ui = 'idle'; drawStudio(); } } });
      });
    }
  }
  function progress(t, len) { $('#bar').style.transform = 'scaleX(' + Math.min(1, t / len).toFixed(4) + ')'; drawScript(t); }
  // the scene's script (js/lines.js) in a box under the video while listening and recording: it scrolls by itself and
  // keeps the line being said now in the middle, lit up
  var scriptT = 0, scriptFor = '', scriptCur = -2;
  function drawScript(t) {
    scriptT = t;
    var box = $('#script'), id = st && st.scene && st.scene.id, L = id && DB.lines && DB.lines[id];
    var moving = ui === 'preview' || ui === 'count' || ui === 'rec';
    var free = !moving && !arch && !!st && st.phase === 'record' && ui === 'idle'; // 1.9: before recording the script sits still, to read ahead
    var on = !!L && L.length > 0 && (moving || free);
    box.hidden = !on; if (!on) return;
    if (scriptFor !== id) {
      scriptFor = id; scriptCur = -2; box.textContent = ''; box.dir = st.scene.lang === 'en' ? 'ltr' : 'rtl';
      var tr = box.appendChild(el('div', 'track'));
      L.forEach(function (l) { tr.appendChild(el('p', null, l[2])); });
    }
    if (box.classList.contains('free') !== free) { box.classList.toggle('free', free); box.scrollTop = 0; }
    if (free) { scriptCur = -2; [].forEach.call(box.firstChild.children, function (p) { p.className = ''; }); return; }
    var cur = -1; for (var k = 0; k < L.length; k++) if (L[k][0] <= t + 0.15) cur = k;
    if (cur === scriptCur) return;
    scriptCur = cur;
    var tr = box.firstChild, ps = tr.children;
    [].forEach.call(ps, function (p, k) { p.className = k === cur ? 'cur' : k < cur ? 'past' : ''; });
    var p = ps[Math.max(0, cur)]; // slide the list so this line sits in the middle of the box
    tr.style.transform = 'translateY(' + Math.round(box.clientHeight / 2 - p.offsetTop - p.offsetHeight / 2) + 'px)';
  }

  function startRec() {
    var s = st, key = roundKey; stopMedia(); take = null; ui = 'count'; drawStudio();
    var n = 3, c = $('#count');
    function tickDown() {
      if (ui !== 'count') { c.hidden = true; return; }
      if (n === 0) { c.hidden = true; return go(); }
      c.hidden = false; c.textContent = n--; LQ.sfx('tick');
      setTimeout(tickDown, 800);
    }
    dub.getMic().then(tickDown, function (e) { ui = 'idle'; drawStudio(); oops(e); });
    function go() {
      var r = dub.record(s.scene, { onTime: progress, onLevel: function (v) { $('#lvl').style.width = v * 100 + '%'; },
        onStart: function () { ui = 'rec'; $('#rec').hidden = false; drawStudio(); } });
      media = { stop: function (cancel) { r.stop(cancel); } };
      r.done.then(function (t) {
        media = null; $('#rec').hidden = true;
        if (roundKey !== key) return; // the round moved on while recording
        take = { data: t.data, off: t.off }; ui = 'review'; drawStudio(); LQ.sfx('hit');
      }, function (e) { media = null; $('#rec').hidden = true; if (ui === 'rec' || ui === 'count') { ui = 'idle'; drawStudio(); } oops(e); });
    }
  }
  function review() {
    stopMedia(); ui = 'preview'; drawStudio();
    dub.voices([take.data]).then(function (b) {
      if (ui !== 'preview') return;
      media = dub.watch(st.scene, [{ buf: b[0], off: take.off }], { onTime: progress, onError: oops,
        onEnd: function () { if (ui === 'preview') { ui = 'review'; drawStudio(); } } });
    });
  }
  function send() {
    var s = st, me = mySeat(), t = take; if (!t) return;
    stopMedia(); ui = 'send'; drawStudio();
    voices[blobName(me)] = t.data;
    room.sendBlob(blobName(me), t.data).then(function () {
      room.sendMove({ t: 'done', r: s.round, o: t.off });
      ui = 'idle'; LQ.sfx('create');
    }, function (e) { ui = 'review'; drawStudio(); oops(e); });
  }
  // Records this tab (cut to the video box) while the scene plays with everyone's voices, then downloads the file.
  // key = its clip in the library, which keeps the file too.
  function saveVideo(scene, tracks, key) {
    stopMedia(); ui = 'saving'; drawStudio();
    toast('اختار «هذا التبويب» وبعدين «مشاركة»');
    dub.voices(tracks.map(function (x) { return x.data; })).then(function (b) {
      if (ui !== 'saving') return;
      var r = dub.save(scene, tracks.map(function (x, k) { return { buf: b[k], off: x.off }; }), $('.screenbox'), { onTime: progress, onError: oops });
      media = { stop: function () { r.stop(); } };
      $('#rec').hidden = false; $('#lvl').style.width = '0';
      r.done.then(function (f) {
        download(f, scene); toast('انحفظ الفيديو ✓'); LQ.sfx('win');
        if (f.cut) return; // stopped half-way: the library keeps whole videos only
        if (lib[key]) lib[key].file = f;
        DB.clips.putFile(key, f).catch(function () { });
      }, oops).then(function () { media = null; $('#rec').hidden = true; if (ui === 'saving') { ui = 'idle'; drawStudio(); } });
    });
  }
  function playAll() {
    var s = st; stopMedia(); ui = 'watching'; $('#bar').style.transform = 'scaleX(0)'; drawStudio(); // no stale progress from the recording
    var seats = have(s), key = roundKey + ':' + seats.join(',');
    var ready = bufKey === key && bufs ? Promise.resolve(bufs) : dub.voices(seats.map(function (i) { return voices[blobName(i)]; }));
    ready.then(function (b) {
      bufs = b; bufKey = key;
      if (ui !== 'watching' || st !== s) return;
      banner('🎬 أكشن!');
      media = dub.watch(s.scene, seats.map(function (i, k) { return { buf: b[k], off: s.offs[i] || 0 }; }),
        { onTime: progress, onError: oops, onEnd: function () { if (ui === 'watching') { ui = 'idle'; drawStudio(); LQ.sfx('win'); } } });
    });
  }

  // reactions float over everyone's screen
  $('#reacts').addEventListener('click', function (e) { var b = e.target.closest('button'); if (b && room) room.chat(b.dataset.e, 'react'); });
  function onChat(m) {
    if (m.kind !== 'react') return;
    var f = el('div', 'floater', m.text.slice(0, 4)); f.style.left = 10 + Math.random() * 80 + '%';
    $('#floaters').appendChild(f); setTimeout(function () { f.remove(); }, 2600);
  }

  document.addEventListener('click', function (e) { if (e.target.closest('button')) LQ.sfx('click'); });
  if (!net.supported()) $('#homeErr').textContent = ERR['no-crypto'];
  if (location.protocol === 'file:') $('#homeErr').textContent = 'افتح اللعبة من رابطها (https)، يوتيوب والمايك ما يشتغلون من ملف';
  window.DBT = { lib: lib, room: function () { return room; }, st: function () { return st; }, voices: voices }; // tests read this
})();
