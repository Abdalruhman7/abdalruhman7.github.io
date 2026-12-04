/* «ديوانية الورق» — table renderer. Classic script, no fetch, works from file://.
   DW.renderTable(state, root)  -> builds the whole table into root (idempotent; call on every state change)
   DW.layoutHand(root)          -> re-fans the hand (called by renderTable and on resize)
   DW.throwCard(root, fromEl, pos, rotDeg, cardId, opts) -> card flies from fromEl (my hand <img>, or a seat's .av) into seat pos's trick slot.
                                   opts = {duration:ms, flip:true}. flip = starts face-down and turns face-up mid-flight (bots/others). Returns the Animation.
   DW.sweepTrick(root, winnerPos, done, duration)  -> trick cards fly to the winner's seat and fade
   DW.dealIn(root, duration)    -> deal animation for the cards now in the hand
   All motion is transform/opacity only (Web Animations API). Leave duration out: it is 0 when the user prefers reduced motion.

   state = {
     game:'الكوت', room:'K7Q2M', n:4|6, me:0,                 // me = my seat index (seats are 0..n-1 in play order)
     players:[{name, av:'initial', avc:1..6, team:0|1, cards:6, bot:true?, off:true?}],
     turn: seatIndex, turnTime: 20, turnDeadline: Date.now()+ms,   // ring counts down to the deadline (or turnLeft: 0..1)
     bid:{seat, value, forced?}, trump:'S'|'H'|'D'|'C'|null, target:101,   // value 5..9 (5 = باب, 9 = بوان); forced 5 shows «ملزوم»
     bidding:{ high:{seat,value}|null, said:{seat:5..9|'pass'}, dealer:seat, forced:bool },  // only while bidding; chips on avatars
                                                             // forced = everyone passed, the dealer is «ملزوم» (must bid, طاف disabled)
     players[i].thinking: true   -> bot dots over that seat;  players[i].caught: true -> «مكشوف» for this round
     cheat:{ canAccuse:true }    -> «كشف» button in the action row (data-act="accuse")
   Baloot (kind:'baloot'): buyCard:'JH' (المشترى face-up in the centre while buying),
     bidding:{round:1|2, said:{seat:'sun'|'hokm'|'ashkal'|'pass'|'hokm2'}, allowed:[...]},
     contract:{mode:'sun'|'hokm', suit, buyer:seat, double:0|2|3|4|'qahwa', locked:bool},  abnat:[us,them] (this round),
     projects:{canDeclare, canBaloot, shown:{seat:[{name,cards}]}, result:{team, text}}
   Hand (kind:'hand'): see the «الهند» block near the end (DW.handUI) for the state and the callbacks.
     scores:[us, them], tricks:[us, them],                   // team 0 = my team
     hand:[{c:'KH', ok:true}],                               // ok=false greys a card that cannot be played now
     trick:[{seat, c:'9H', r:-5}], best: seatIndex,          // r = random tilt in degrees (-8..8), set once by the engine
     bubble:{seat, text}, chat:{open, msgs:[{seat|-1, text}]}, reactOpen:false, muted:bool (sound button shows i-mute)
     toast:{text, suit?}   -> plain text, escaped; **word** turns gold/bold. DW.toastInner(toast) gives the same inner HTML for a node you build yourself.
   }
   Card ids: A K Q J 10 9 8 7 6 5 4 3 2 + S H D C, JK1, JK2, back.  */
(function () {
  var DW = window.DW = window.DW || {};
  DW.CARDS = DW.CARDS || '../assets/cards/';            // in the game: 'assets/cards/'
  DW.UI = DW.UI || '../assets/ui/';                     // in the game: 'assets/ui/'
  var RED = { H: 1, D: 1 };

  function esc(s) { return String(s).replace(/[&<>"]/g, function (m) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[m]; }); }
  function ic(id, cls) { return '<svg class="ic ' + (cls || '') + '"><use href="#' + id + '"/></svg>'; }
  function img(c, cls) { return '<img class="card ' + (cls || '') + '" src="' + DW.CARDS + c + '.svg" alt="" draggable="false">'; }
  function coin(s) { return '<span class="coin' + (RED[s] ? ' red' : '') + '">' + ic('s-' + s) + '</span>'; }
  function posOf(st, seat) { return (seat - st.me + st.n) % st.n; }
  DW.posOf = posOf; DW.coin = coin; DW.ic = ic;

  var BAL_AR = { sun: 'صن', hokm: 'حكم', ashkal: 'أشكل', pass: 'بس', hokm2: 'حكم ثاني' };
  var BID_AR = { pass: 'طاف', 5: 'باب', 9: 'بوان', forced: 'ملزوم' };
  DW.BIDS = [5, 6, 7, 8, 9];                                // باب 6 7 8 بوان; a new bid must be higher than bidding.high; 'pass' = طاف
  function bidLabel(v, forced) { return forced && v === 5 ? 'ملزوم' : BID_AR[v] || String(v); }
  DW.bidLabel = bidLabel;

  function avatar(p, extra) {
    var inner = p.bot ? ic('i-bot') : esc(p.av || p.name.charAt(0));
    return '<div class="av ' + (p.bot ? 'av-bot' : 'av-' + (p.avc || 1)) + '">' + inner + '<i class="ring"></i>' + (extra || '') + '</div>';
  }
  function turnFrac(st) {                                    // 0..1 of the turn left
    if (st.turnDeadline) return Math.max(0, Math.min(1, (st.turnDeadline - Date.now()) / 1000 / (st.turnTime || 20)));
    return st.turnLeft == null ? 1 : st.turnLeft;
  }

  function seatHTML(st, seat) {
    var p = st.players[seat], pos = posOf(st, seat), us = p.team === st.players[st.me].team;
    var tf = turnFrac(st);
    var cls = 'seat p' + pos + (us ? ' us' : '') + (st.turn === seat ? ' turn' + (tf < .3 ? ' late' : '') : '') + (p.off ? ' off' : '');
    var backs = '';
    if (pos !== 0) {
      var k = Math.min(p.cards, 5);
      for (var i = 0; i < k; i++) backs += '<img src="' + DW.CARDS + 'back.svg" alt="" style="transform:rotate(' + ((i - (k - 1) / 2) * 9) + 'deg)">';
    }
    var badge = p.caught ? '<span class="badge"><span class="tag tag-caught">مكشوف</span></span>' : st.bid && st.bid.seat === seat ? '<span class="badge"><span class="tag tag-host">' + (st.bid.forced ? 'ملزوم' : 'طالب ' + bidLabel(st.bid.value)) + '</span></span>'
              : p.bot ? '<span class="badge"><span class="tag tag-bot">بوت</span></span>' : '';
    var style = st.turn === seat ? ' style="--turn-time:' + ((st.turnTime || 20) * tf).toFixed(2) + 's;--t0:' + tf.toFixed(3) + '"' : '';
    var said = st.bidding && st.bidding.said && st.bidding.said[seat], chip = '';
    if (st.kind === 'hand') badge = p.down ? '<span class="badge"><span class="tag tag-ready">نازل</span></span>' : p.bot ? badge : '';
    if (st.kind === 'baloot') { badge = p.caught ? badge : st.contract && st.contract.buyer === seat ? '<span class="badge"><span class="tag tag-host">المشتري</span></span>' : p.bot ? badge : ''; }
    var forcedMe = st.bidding && st.bidding.forced && st.bidding.dealer === seat;
    if (said != null || forcedMe) chip = '<span class="bidchip' + (forcedMe ? ' forced' : said === 'pass' ? ' pass' : st.bidding.high && st.bidding.high.seat === seat ? ' high' : '') + '">' +
      (forcedMe ? 'ملزوم' : st.kind === 'baloot' ? BAL_AR[said] || said : bidLabel(said)) + '</span>';
    if (st.kind === 'baloot' && said != null) chip = chip.replace('bidchip', 'bidchip b-' + said);
    var pj = st.projects && st.projects.shown && st.projects.shown[seat], proj = '';
    if (pj && pj.length) {
      proj = '<div class="proj">';
      pj.forEach(function (x) { proj += '<div class="pj"><span class="pjn">' + esc(x.name) + '</span><span class="pjf">' + x.cards.map(function (c) { return img(c); }).join('') + '</span></div>'; });
      proj += '</div>'; cls += ' has-proj';
    }
    var think = p.thinking ? '<div class="think"><i></i><i></i><i></i></div>' : '';
    var bubble = st.bubble && st.bubble.seat === seat ? '<div class="bubble">' + esc(st.bubble.text) + '</div>' : '';
    return '<div class="' + cls + '" data-seat="' + seat + '"' + style + '>' +
      '<div class="backs">' + backs + '</div>' + avatar(p, chip) +
      '<div class="plate"><div class="name">' + esc(pos === 0 ? 'أنت' : p.name) + '</div>' +
      '<div class="meta">' + ic('i-cards') + '<span class="num">' + p.cards + '</span>' + (st.turn === seat ? '<span class="turnlbl">· دوره</span>' : '') + '</div>' +
      '<div class="teambar"></div></div>' + badge + (think || bubble) + proj + '</div>';
  }

  function scoreHTML(st) {
    var t = st.target || 101, a = st.scores[0], b = st.scores[1];
    function sub(i) { return st.abnat ? 'أبناط <span class="num">' + st.abnat[i] + '</span>' : 'أكلات <span class="num">' + st.tricks[i] + '</span>'; }
    return '<div class="score"><h4><span>النتيجة</span><span>الهدف <b class="num">' + t + '</b></span></h4>' +
      '<div class="team us"><i></i><span class="tn">لنا</span><span class="tk">' + sub(0) + '</span><span class="pts num">' + a + '</span></div>' +
      '<div class="team them"><i></i><span class="tn">لهم</span><span class="tk">' + sub(1) + '</span><span class="pts num">' + b + '</span></div>' +
      '<div class="bar"><b style="width:' + (a / t * 50) + '%;background:var(--us)"></b><b style="flex:1"></b><b style="width:' + (b / t * 50) + '%;background:var(--them)"></b></div></div>';
  }

  var DBL_AR = { 2: 'دبل ×2', 3: 'ثري ×3', 4: 'فور ×4', qahwa: 'قهوة' };
  function contractHTML(st) {
    if (st.kind === 'baloot') {
      var k = st.contract;
      if (!k) return st.buyCard ? '<div class="contract bal"><div class="blk"><span class="k">الشراء</span><span class="v mode">' + (st.bidding && st.bidding.round === 2 ? 'ثاني' : 'أول') + '</span></div>' +
        '<span class="sep"></span><div class="blk"><span class="k">المشترى</span>' + coin(st.buyCard.slice(-1)) + '</div></div>' : '';
      return '<div class="contract bal"><div class="blk"><span class="k">اللعب</span><span class="v mode">' + (k.mode === 'sun' ? 'صن' : 'حكم') + '</span>' +
        '<span class="by">' + esc(posOf(st, k.buyer) === 0 ? 'أنت' : st.players[k.buyer].name) + '</span></div>' +
        (k.mode === 'hokm' ? '<span class="sep"></span><div class="blk"><span class="k">الحكم</span>' + coin(k.suit) + '</div>' : '') +
        (k.double ? '<span class="sep"></span><div class="blk"><span class="k">' + (k.locked ? 'مقفول' : 'مفتوح') + '</span><span class="dbl">' + DBL_AR[k.double] + '</span></div>' : '') + '</div>';
    }
    var b = st.bid || (st.bidding && st.bidding.high);
    var v = b ? bidLabel(b.value) : '—', by = b ? (posOf(st, b.seat) === 0 ? 'أنت' : st.players[b.seat].name) : 'ما أحد طلب';
    if (!b && !st.bidding) return '';
    return '<div class="contract"><div class="blk"><span class="k">' + (st.bid ? 'الطلب' : 'أعلى طلب') + '</span><span class="v num">' + v + '</span><span class="by">' + esc(by) + '</span></div>' +
      '<span class="sep"></span><div class="blk"><span class="k">الحكم</span>' + (st.trump ? coin(st.trump) : '<span class="coin q">؟</span>') + '</div></div>';
  }

  function chatHTML(st) {
    var h = '<aside class="chat"><div class="chat-head">' + ic('i-chat') + '<h3>السوالف</h3><button class="btn-icon" data-act="chat">' + ic('i-close') + '</button></div><div class="chat-list">';
    if (!(st.chat.msgs || []).length) h += '<div class="chat-empty">' + ic('i-chat') + 'ما فيه سوالف للحين<br>ابدأ بكلمة حلوة لربعك</div>';
    (st.chat.msgs || []).forEach(function (m) {
      if (m.seat < 0) { h += '<div class="msg sys">' + esc(m.text) + '</div>'; return; }
      var p = st.players[m.seat], me = m.seat === st.me, us = p.team === st.players[st.me].team;
      h += '<div class="msg' + (me ? ' me' : '') + '" style="--team:var(' + (us ? '--us' : '--them') + ')">' + avatar(p) +
        '<div><div class="who">' + esc(me ? 'أنت' : p.name) + '</div><div class="txt">' + esc(m.text) + '</div></div></div>';
    });
    h += '</div><div class="quick"><button>كفو</button><button>يا حظك</button><button>ركّز معي</button><button>عطني حكم</button><button>هههه</button></div>' +
      '<div class="chat-input"><div class="field">اكتب رسالة…</div><button class="btn-icon">' + ic('i-send') + '</button></div></aside>';
    return h;
  }

  /* The table is cut into parts (bar, each seat, trick, hand, score, contract, actions, extras). A render rebuilds the HTML
     strings but only swaps the parts whose string changed, so the felt, the rail and untouched seats are never rebuilt
     (no re-decode of card images, no repaint of the big felt). A full rebuild only happens when the seat count changes. */
  function tagR(key, html) { return html.replace(/^<(\w+)/, '<$1 data-r="' + key + '"'); }
  DW.renderTable = function (st, root) {
    var parts = [];
    parts.push(['bar', '<div class="tbl-bar"><button class="btn-icon" data-act="leave" title="رجوع">' + ic('i-back') + '</button>' +
      '<span class="title">' + esc(st.game) + '</span><span class="chip">غرفة <b class="ltr">' + esc(st.room) + '</b></span><span class="grow"></span>' +
      '<button class="btn-icon" data-act="sound" title="الصوت">' + ic(st.muted ? 'i-mute' : 'i-sound') + '</button>' +
      '<button class="btn-icon" data-act="chat">' + ic('i-chat') + (st.chat && !st.chat.open && st.chat.unread ? '<i class="dot"></i>' : '') + '</button>' +
      '<button class="btn-icon" data-act="gear" title="الإعدادات">' + ic('i-gear') + '</button></div>']);
    for (var s = 0; s < st.n; s++) parts.push(['seat' + s, seatHTML(st, s)]);
    var t = '<div class="trick">' + (st.buyCard ? '<div class="buy">' + img(st.buyCard) + '<span class="tag tag-host">المشترى</span></div>' : '');
    (st.trick || []).forEach(function (x) {
      t += '<div class="tc f' + posOf(st, x.seat) + (st.best === x.seat ? ' win' : '') + '" style="--r:' + (x.r || 0) + 'deg" data-seat="' + x.seat + '">' + img(x.c) + '</div>';
    });
    if (st.kind === 'hand') { handParts(st, parts); t = ''; }
    else parts.push(['trick', t + '</div>']);
    var hd = '<div class="hand' + (st.turn === st.me ? '' : ' wait') + (st.kind === 'hand' ? ' rummy' : '') + '">';
    if (st.kind === 'hand') (st.hand || []).forEach(function (c, i) {
      hd += '<div class="hc' + (c.sel ? ' sel' : '') + (c.hint ? ' hint' : '') + '" data-i="' + i + '" data-k="' + c.k + '" data-c="' + c.c + '">' + img(c.c) + '</div>';
    });
    else (st.hand || []).forEach(function (c, i) {
      hd += '<div class="hc ' + (st.turn === st.me && !st.bidding ? (c.ok ? 'ok' : 'no') : '') + '" data-i="' + i + '" data-c="' + c.c + '">' + img(c.c) + '</div>';
    });
    parts.push(['hand', hd + '</div>']);
    parts.push(['score', st.kind === 'hand' ? handScoreHTML(st) : scoreHTML(st)]);
    if (st.kind === 'hand') parts.push(['hbar', handBarHTML(st)]);
    parts.push(['contract', contractHTML(st) || '<div hidden></div>']);
    parts.push(['actions', '<div class="tbl-actions">' + (st.projects && st.projects.canBaloot ? '<button class="btn btn-gold btn-accuse" data-act="baloot">' + ic('i-star') + 'بلوت</button>' : '') +
      (st.projects && st.projects.canDeclare ? '<button class="btn btn-felt btn-accuse" data-act="projects">' + ic('i-cards') + 'مشاريع</button>' : '') +
      (st.kind === 'hand' ? '<button class="btn btn-ghost btn-accuse sortb" data-h="sort-runs" title="رتّب يدك سلاسل">رتّب سلاسل</button>' +
        '<button class="btn btn-ghost btn-accuse sortb" data-h="sort-sets" title="رتّب يدك أنواع">رتّب أنواع</button>' : '') +
      (st.cheat && st.cheat.canAccuse ? '<button class="btn btn-red btn-accuse" data-act="accuse">' + ic('i-search') + 'كشف</button>' : '') +
      '<button class="btn-icon" data-act="react">' + ic('i-react') + '</button><button class="btn-icon" data-act="chat">' + ic('i-chat') + '</button></div>']);
    var x = '';
    if (st.reactOpen) x += '<div class="react-tray"><button>كفو!</button><button>يا سلام</button><button>ركّز</button><button>حظ</button><button>يلا بسرعة</button></div>';
    if (st.projects && st.projects.result) x += '<div class="pj-result" style="--team:var(' + (st.projects.result.team === 0 ? '--us' : '--them') + ')"><i class="dot"></i><span>' +
      esc(st.projects.result.text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') + '</span></div>';
    if (st.toast && !st.reactOpen && !DW.ui.open) x += '<div class="toast">' + DW.toastInner(st.toast) + '</div>';
    if (st.error) x += '<div class="toast err">' + ic('i-close') + '<span>' + esc(st.error) + '</span></div>';
    if (st.chat && st.chat.open) x += chatHTML(st);
    parts.push(['extra', '<div style="display:contents">' + x + '</div>']);

    var cls = 'tbl' + (st.chat && st.chat.open ? ' chat-open' : '') + (st.buyCard ? ' buying' : '') + (st.kind === 'hand' ? ' hand-mode' + (st.phase === 'draw' && st.turn === st.me ? ' drawing' : '') : '');
    var tbl = root.firstElementChild, prev = root.__dwParts, handChanged = true;
    // rebuild on a new seat count OR a new game kind: Baloot 4 -> Hand 4 must not keep Baloot's parts
    var kind = String(st.kind || '');
    if (!tbl || !prev || !tbl.classList.contains('tbl') || tbl.getAttribute('data-n') !== String(st.n) || tbl.getAttribute('data-kind') !== kind) {
      var h = '<div class="' + cls + '" data-n="' + st.n + '" data-kind="' + kind + '">' + tagR('bar', parts[0][1]) +
        '<div class="tbl-area"><div class="rail"><div class="felt felt-surface"><div class="felt-print"><img src="' + DW.UI + 'emblem.svg" alt=""><span>ديوانية الورق</span></div></div></div>';
      prev = {};
      parts.forEach(function (q, i) {
        if (i === 0) { prev.bar = q[1]; return; }
        h += tagR(q[0], q[1]); prev[q[0]] = q[1];
        if (q[0] === 'hand') h += '</div>';                    // seats, trick and hand live in .tbl-area
      });
      root.innerHTML = h + '</div>';
      root.__dwParts = prev;
    } else {
      if (tbl.className !== cls) tbl.className = cls;
      handChanged = false;
      parts.forEach(function (q) {
        if (prev[q[0]] === q[1]) return;
        var old = tbl.querySelector('[data-r="' + q[0] + '"]'), tp = document.createElement('template');
        tp.innerHTML = tagR(q[0], q[1]);
        if (old) old.replaceWith(tp.content.firstChild);
        prev[q[0]] = q[1];
        if (q[0] === 'hand') handChanged = true;
      });
    }
    DW.ui.root = root; DW.ui.state = st;
    if (handChanged) DW.layoutHand(root);
    DW.ui._reattach(root);                                   // open panels survive a re-render
  };

  /* decode every card face once, so the first time a card shows it does not stall a frame */
  DW.preloadCards = function () {
    if (DW._pre) return DW._pre;
    var ids = ['back', 'JK1', 'JK2'], R = ['A', 'K', 'Q', 'J', '10', '9', '8', '7', '6', '5', '4', '3', '2'];
    'SHDC'.split('').forEach(function (s) { R.forEach(function (r) { ids.push(r + s); }); });
    DW._pre = ids.map(function (id) { var im = new Image(); im.src = DW.CARDS + id + '.svg'; return im.decode ? im.decode().catch(function () { }) : null; });
    return DW._pre;
  };

  /* fan: overlap so every top-left index stays visible, gentle arc, centred under the felt */
  DW.layoutHand = function (root) {
    var hand = root.querySelector('.hand'); if (!hand) return;
    var cards = hand.querySelectorAll('.hc'), n = cards.length; if (!n) return;
    var W = hand.clientWidth, hw = cards[0].offsetWidth, ch = hw * 1.4;
    var portrait = innerWidth < innerHeight && innerWidth <= 640, low = innerHeight <= 500;
    if (hand.classList.contains('rummy')) return layoutRummy(hand, cards, W, hw, ch, portrait, low);
    var mid = (n - 1) / 2, spread = Math.min(4.2, 26 / n), drop = low ? ch * .28 : portrait ? ch * .1 : ch * .14;
    var tilt = ch * Math.sin(mid * spread * Math.PI / 180);          // outer cards lean out by this much at the top
    var span = Math.min(W - 16 - 2 * tilt, portrait ? W : Math.max(W * .46, hw * 4));
    var step = n > 1 ? Math.min(hw * .64, (span - hw) / (n - 1)) : 0;
    var total = hw + step * (n - 1), x0 = (W - total) / 2;
    for (var i = 0; i < n; i++) {
      var d = i - mid, a = d * spread, y = drop + d * d * hw * .012;
      cards[i].style.transform = 'translate(' + (x0 + i * step).toFixed(1) + 'px,' + y.toFixed(1) + 'px) rotate(' + a.toFixed(2) + 'deg)';
      cards[i].style.zIndex = i;
    }
  };

  DW.toastInner = function (t) { return (t.suit ? coin(t.suit) : '') + '<span>' + esc(t.text || '').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') + '</span>'; };
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  function dur(ms, def) { return ms != null ? ms : RM && RM.matches ? 0 : def; }

  function center(el) { var r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }

  DW.throwCard = function (root, fromEl, pos, rot, cardId, opts) {
    opts = opts || {};
    var a = center(fromEl), trick = root.querySelector('.trick'), ms = dur(opts.duration, opts.flip ? 360 : 240);
    var tc = document.createElement('div');
    tc.className = 'tc f' + pos; tc.style.setProperty('--r', rot + 'deg');
    tc.innerHTML = img(cardId); trick.appendChild(tc);
    var b = center(tc), c = tc.firstChild, dx = a.x - b.x, dy = a.y - b.y, s0 = Math.min(1, a.w / b.w);
    // fast start, gentle settle, a tiny squash on landing (scale .97 then 1)
    if (!opts.flip || !ms) return c.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + (a.w / b.w) + ') rotate(' + (-rot) + 'deg)' },
      { transform: 'translate(' + dx * .3 + 'px,' + (dy * .3 - 22) + 'px) scale(1.08) rotate(' + (rot * .4) + 'deg)', offset: .55 },
      { transform: 'scale(.97)', offset: .86 },
      { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)' });
    // face-down from the seat, edge-on at the middle (swap to the face there), face-up on landing
    c.src = DW.CARDS + 'back.svg';
    setTimeout(function () { c.src = DW.CARDS + cardId + '.svg'; }, ms * .5);
    return c.animate([
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + s0 + ') rotate(' + (-rot) + 'deg) rotateY(0deg)' },
      { transform: 'translate(' + dx * .5 + 'px,' + (dy * .5 - 24) + 'px) scale(1.08) rotate(' + (-rot * .5) + 'deg) rotateY(90deg)', offset: .5 },
      { transform: 'translate(' + dx * .5 + 'px,' + (dy * .5 - 24) + 'px) scale(1.08) rotate(' + (-rot * .5) + 'deg) rotateY(-90deg)', offset: .5 },
      { transform: 'scale(.97)', offset: .88 },
      { transform: 'none' }], { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)' });
  };

  DW.sweepTrick = function (root, winnerPos, done, duration) {
    var ms = dur(duration, 320);
    var seat = root.querySelector('.seat.p' + winnerPos + ' .av'), s = center(seat), list = root.querySelectorAll('.trick .tc'), left = list.length;
    list.forEach(function (tc, i) {
      var c = center(tc);
      tc.firstChild.animate([{ transform: 'none', opacity: 1 },
        { transform: 'translate(' + (s.x - c.x) + 'px,' + (s.y - c.y) + 'px) scale(.35) rotate(' + (i * 14 - 20) + 'deg)', opacity: 0 }],
        { duration: ms, delay: ms ? i * 22 : 0, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' }).onfinish = function () { if (!--left && done) done(); };
    });
    if (!left && done) done();
  };

  DW.dealIn = function (root, duration) {
    var ms = dur(duration, 340); if (!ms) return;
    var from = root.querySelector('.trick') || root.querySelector('.piles .stock') || root.querySelector('.tbl-area'); // Hand has piles, no trick
    if (!from) return;
    var t = center(from), cards = root.querySelectorAll('.hand .hc .card');
    cards.forEach(function (c, i) {
      var p = center(c);
      c.animate([{ transform: 'translate(' + (t.x - p.x) + 'px,' + (t.y - p.y) + 'px) scale(.55) rotate(' + (180 - i * 20) + 'deg)', opacity: 0 },
        { opacity: 1, offset: .25 }, { transform: 'none', opacity: 1 }],
        { duration: ms, delay: i * ms * .09, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
    });
  };


  /* ================= DW.ui — panels driven by data + callbacks (no game rules in here) =================
     Each show* puts one layer into the table (root defaults to the last rendered table) and returns it.
     Callbacks fire once; the layer closes itself unless noted. DW.ui.hide(kind) / DW.ui.hide() closes. */
  var layers = {};
  DW.ui = {
    root: null, open: null,
    _reattach: function (root) { var t = root.querySelector('.tbl'); for (var k in layers) if (t && layers[k] && layers[k].parentNode !== t) t.appendChild(layers[k]); },
    hide: function (kind) {
      for (var k in layers) if (!kind || k === kind) { if (layers[k] && layers[k].parentNode) layers[k].parentNode.removeChild(layers[k]); delete layers[k]; }
      DW.ui.open = Object.keys(layers)[0] || null;
    }
  };
  function mount(kind, html, root) {
    DW.ui.hide(kind);
    var t = (root || DW.ui.root).querySelector('.tbl'), d = document.createElement('div');
    d.innerHTML = html; d = d.firstChild; t.appendChild(d); layers[kind] = d; DW.ui.open = kind;
    var toast = t.querySelector('.toast'); if (toast) toast.parentNode.removeChild(toast);
    return d;
  }
  function once(fn) { var done = false; return function (v) { if (!done && fn) { done = true; fn(v); } }; }

  /* Kout bidding dock: باب(5) · 6 · 7 · 8 · بوان(9) · طاف.  state.bidding = {high, said, dealer, forced}.
     onBid(value) gets 5 | 6 | 7 | 8 | 9 | 'pass' (طاف). Bids at or below the high bid are disabled; «ملزوم» (forced dealer) disables طاف
     and labels the 5 «ملزوم». A thin bar drains to state.turnDeadline. */
  DW.ui.showBid = function (st, onBid, root) {
    var b = st.bidding || {}, hi = b.high ? DW.BIDS.indexOf(b.high.value) : -1, cb = once(function (v) { DW.ui.hide('bid'); onBid && onBid(v); });
    var tf = turnFrac(st), left = ((st.turnTime || 20) * tf).toFixed(2);
    var h = '<div class="dock bid-dock">' + (st.turnDeadline || st.turnLeft != null ? '<div class="dock-timer"><b style="--f0:' + tf.toFixed(3) + ';animation-duration:' + left + 's"></b></div>' : '') +
      '<div class="dock-head"><h3>' + (b.forced ? 'لازم تطلب' : 'دورك تطلب') + '</h3>' +
      (b.forced ? '<span class="tag tag-forced">ملزوم</span>' : '') + '<span class="grow"></span><span class="sub">' +
      (b.high ? 'أعلى طلب <b>' + bidLabel(b.high.value) + '</b> · ' + esc(posOf(st, b.high.seat) === 0 ? 'أنت' : st.players[b.high.seat].name) : 'ما أحد طلب للحين') + '</span></div><div class="bids">' +
      '';
    DW.BIDS.forEach(function (v, i) {
      var word = v === 5 || v === 9;
      h += '<button class="bid' + (word ? ' word' : '') + (v === 9 ? ' top' : '') + '" data-v="' + v + '"' + (i <= hi ? ' disabled' : '') + '>' + bidLabel(v, b.forced) +
        '<small>' + (v === 9 ? 'كل اللمّات' : (word ? '5 ' : '') + 'لمّات') + '</small></button>';
    });
    h += '<button class="bid pass" data-v="pass"' + (b.forced ? ' disabled' : '') + '>طاف</button>';
    var el = mount('bid', h + '</div></div>', root);
    el.addEventListener('click', function (e) { var x = e.target.closest('.bid'); if (x && !x.disabled) { var v = x.getAttribute('data-v'); cb(isNaN(v) ? v : +v); } });
    return el;
  };

  /* Trump picker: onPick('S'|'H'|'D'|'C'). counts (optional) = {S:3,...} shows how many of each suit I hold. */
  var SUIT_AR = { S: 'سبيت', H: 'هاص', D: 'ديمن', C: 'شريه' };
  DW.suitName = function (s) { return SUIT_AR[s]; };
  DW.ui.showTrump = function (onPick, counts, root) {
    var cb = once(function (v) { DW.ui.hide('trump'); onPick && onPick(v); });
    var h = '<div class="dock trump-dock"><div class="dock-head"><h3>اختر الحكم</h3><span class="grow"></span><span class="sub">الطلب لك — الحكم بيدك</span></div><div class="trumps">';
    ['S', 'H', 'D', 'C'].forEach(function (s) {
      h += '<button data-s="' + s + '">' + coin(s) + '<span>' + SUIT_AR[s] + '</span>' + (counts ? '<span class="cnt">عندك ' + (counts[s] || 0) + '</span>' : '') + '</button>';
    });
    var el = mount('trump', h + '</div></div>', root);
    el.addEventListener('click', function (e) { var x = e.target.closest('[data-s]'); if (x) cb(x.getAttribute('data-s')); });
    return el;
  };

  function tally(d) {
    return '<div class="tally"><span></span><span class="h us">لنا</span><span class="h them">لهم</span>' +
      '<span class="k">الأكلات</span><span class="v num">' + d.tricks[0] + '</span><span class="v num">' + d.tricks[1] + '</span>' +
      '<span class="k">نقاط الجولة</span><span class="v num' + (d.points[0] ? ' plus' : '') + '">+' + d.points[0] + '</span><span class="v num' + (d.points[1] ? ' plus' : '') + '">+' + d.points[1] + '</span>' +
      '<span class="k">المجموع</span><span class="v big num us">' + d.totals[0] + '</span><span class="v big num them">' + d.totals[1] + '</span></div>' +
      '<div class="race"><div class="ln us"><span>لنا</span><span class="tr"><b style="width:' + Math.min(100, d.totals[0] / d.target * 100) + '%"></b></span><span class="num">' + d.target + '</span></div>' +
      '<div class="ln them"><span>لهم</span><span class="tr"><b style="width:' + Math.min(100, d.totals[1] / d.target * 100) + '%"></b></span><span class="num">' + d.target + '</span></div></div>';
  }
  function confetti() {
    var h = '<div class="confetti">', S = ['S', 'H', 'D', 'C'];
    for (var i = 0; i < 26; i++) h += '<i style="left:' + (i % 2 ? 92 + i * 3 % 8 : i * 3 % 8) + '%;animation-duration:' + (2.6 + (i * 7 % 10) / 5) + 's;animation-delay:-' + (i * 0.37 % 3).toFixed(2) + 's">' + ic('s-' + S[i % 4]) + '</i>';
    return h + '</div>';
  }

  /* Round end. data = {bidder:seat, bid:value, made:bool, kout:bool, tricks:[us,them], points:[us,them], totals:[us,them], target, autoNext:secs}
     onNext() when the player taps «الجولة الجاية». kout:true shows the «كوّت!» celebration. */
  DW.ui.showRoundEnd = function (data, onNext, root, onAccuse) {
    var st = DW.ui.state, cb = once(function () { DW.ui.hide('round'); onNext && onNext(); }), p = st.players[data.bidder];
    var who = posOf(st, data.bidder) === 0 ? 'أنت' : p.name;
    var lead = '<div class="lead">' + avatar(p) + '<span>' + esc(who) + (data.forced ? ' <b>ملزوم</b>' : ' طلب <b class="num">' + bidLabel(data.bid) + '</b>') + '</span>' +
      (data.made ? '<span class="res ok">' + ic('i-check') + 'جابها</span>' : '<span class="res bad">' + ic('i-close') + 'انكسر — الضعف للخصم</span>') + '</div>';
    var h = '<div class="ov round-ov"><div class="sheet' + (data.kout ? ' kout' : '') + '">' +
      (data.kout ? '<div class="burst"></div>' + confetti() + '<div class="kout-word">كوّت!</div><div class="lead" style="margin-top:0">' + esc(who) + ' أخذ كل الأكلات</div>'
                 : '<h2>نهاية الجولة</h2>' + lead) +
      tally(data) + '<div class="acts"><button class="btn btn-gold" data-a="next">' + ic('i-cards') + 'الجولة الجاية</button>' +
      (data.accuseLeft ? '<button class="btn btn-red" data-a="accuse">' + ic('i-search') + 'كشف <span class="cd num" style="--turn-time:' + data.accuseLeft + 's">' + data.accuseLeft + '</span></button>' : '') + '</div>' +
      (data.autoNext ? '<div class="auto">تبدأ تلقائياً بعد <span class="num">' + data.autoNext + '</span> ثواني</div>' : '') + '</div></div>';
    var el = mount('round', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="next"]')) cb(); if (e.target.closest('[data-a="accuse"]') && onAccuse) onAccuse(); });
    var cd = el.querySelector('.cd');
    if (cd) { var n = data.accuseLeft, t = setInterval(function () { n--; if (!cd.isConnected || n < 0) { clearInterval(t); var b = cd.closest('button'); if (b && n < 0) b.disabled = true; return; } cd.textContent = n; }, 1000); }
    return el;
  };

  /* Match over. data = {winner:0|1 (0 = my team), totals:[us,them], target}. onAgain(), onLobby(). */
  DW.ui.showMatchOver = function (data, onAgain, onLobby, root) {
    var st = DW.ui.state, a = once(function () { DW.ui.hide('over'); onAgain && onAgain(); }), l = once(function () { DW.ui.hide('over'); onLobby && onLobby(); });
    var myTeam = st.players[st.me].team, ws = '';
    st.players.forEach(function (p, i) {
      if ((p.team === myTeam) === (data.winner === 0)) ws += '<div class="w">' + avatar(p) + '<span>' + esc(i === st.me ? 'أنت' : p.name) + '</span></div>';
    });
    var h = '<div class="ov over-ov"><div class="sheet over' + (data.winner === 0 ? ' kout' : '') + '">' + (data.winner === 0 ? '<div class="burst"></div>' + confetti() : '') +
      '<div style="position:relative"><img class="trophy" src="' + DW.UI + 'emblem.svg" alt=""><h2>' + (data.winner === 0 ? 'فزنا بالقيم!' : 'فازوا علينا هالمرة') + '</h2>' +
      '<div class="winners">' + ws + '</div></div>' +
      '<div class="final" style="position:relative"><div><span class="s us num">' + data.totals[0] + '</span><span class="t">لنا</span></div><span class="dash"></span>' +
      '<div><span class="s them num">' + data.totals[1] + '</span><span class="t">لهم</span></div></div>' +
      '<div class="acts" style="position:relative"><button class="btn btn-gold" data-a="again">' + ic('i-cards') + 'قيم ثاني</button>' +
      '<button class="btn btn-ghost" data-a="lobby">' + ic('i-door') + 'رجوع للغرفة</button></div></div></div>';
    var el = mount('over', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="again"]')) a(); if (e.target.closest('[data-a="lobby"]')) l(); });
    return el;
  };

  /* Waiting overlay (host has not started / reconnecting). onLeave() for the leave button. Stays until DW.ui.hide('wait'). */
  DW.ui.showWaiting = function (text, onLeave, root) {
    var el = mount('wait', '<div class="ov wait-ov"><div class="waitcard"><img src="' + DW.UI + 'emblem.svg" alt=""><h3>' + esc(text || 'بانتظار صاحب الغرفة') + '</h3>' +
      '<p class="wait-line">الجولة تبدأ أول ما يضغط «ابدأ» <span class="dots"><i></i><i></i><i></i></span></p>' +
      '<button class="btn btn-ghost btn-sm" data-a="leave">' + ic('i-door') + 'اطلع من الغرفة</button></div></div>', root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="leave"]') && onLeave) onLeave(); });
    return el;
  };


  /* ================= cheat calls («كشف») ================= */
  var RANK_AR = { A: 'آص', K: 'شايب', Q: 'بنت', J: 'ولد' };
  function cardName(c) {
    if (c.indexOf('JK') === 0) return 'جوكر';
    var r = c.slice(0, -1), bal = DW.ui.state && DW.ui.state.kind === 'baloot';
    return (bal && r === 'A' ? 'إكه' : RANK_AR[r] || r) + ' ' + SUIT_AR[c.slice(-1)];
  }
  DW.cardName = cardName;
  function seatName(st, seat) { return posOf(st, seat) === 0 ? 'أنت' : st.players[seat].name; }

  /* Accuse flow. data = { plays:{seat:[{t, led, c}]}  (that player's cards this round, trick t, led suit),
                           hands:{seat:['10H',..]}|null (revealed hands at round end), against?, play?, proof? (preselect) }
     Step 1 pick an opponent, step 2 tap the cheat card, step 3 tap the proof (a later play or a card in his revealed hand).
     onSubmit({against, play:{t,c,led}, proof:{c, t|null}}), onCancel(). The UI checks nothing about the rules. */
  DW.ui.showAccuse = function (data, onSubmit, onCancel, root) {
    var st = DW.ui.state, myTeam = st.players[st.me].team;
    var sel = { against: data.against == null ? null : data.against, play: data.play || null, proof: data.proof || null };
    var el = mount('accuse', '<div class="ov acc-ov"><div class="sheet acc"></div></div>', root), box = el.firstChild;
    function tile(x, cls, mark, lbl) {
      return '<div class="tt ' + cls + '" data-t="' + (x.t || '') + '" data-c="' + x.c + '">' + (mark ? '<span class="mark">' + mark + '</span>' : '') +
        '<span class="lbl">' + lbl + '</span>' + img(x.c) + '</div>';
    }
    function say() {
      if (!sel.play) return '<em>اختر الورقة اللي غشّ فيها ' + esc(st.players[sel.against].name) + '…</em>';
      if (sel.play.noProof) return '<b class="c">' + esc(sel.play.reason || 'غشّ') + '</b> في اللمّة <b class="c num">' + sel.play.t + '</b> (نزّل ' + cardName(sel.play.c) + ') — ما يحتاج دليل';
      var s = 'قطع <b class="c">ال' + SUIT_AR[sel.play.led] + '</b> في اللمّة <b class="c num">' + sel.play.t + '</b> (نزّل ' + cardName(sel.play.c) + ')';
      if (!sel.proof) return s + ' <em>… وعنده؟ اختر الدليل</em>';
      return s + ' … وعنده <b class="p">' + cardName(sel.proof.c) + '</b> (' + (sel.proof.t ? 'نزّلها باللمّة ' + sel.proof.t : 'باقية في يده') + ')';
    }
    function draw() {
      var step = sel.against == null ? 1 : !sel.play ? 2 : 3, h = '', np = sel.play && sel.play.noProof;
      var stp = function (n, t) { return '<span class="' + (step === n ? 'on' : step > n ? 'done' : '') + '"><i>' + n + '</i>' + t + '</span>'; };
      h += '<div class="acc-head"><h2>' + ic('i-search') + 'كشف غشّ</h2><span class="grow"></span><div class="steps">' + stp(1, 'اللاعب') + stp(2, 'ورقة الغش') + (np ? '' : stp(3, 'الدليل')) + '</div>' +
        '<button class="btn-icon" data-a="cancel">' + ic('i-close') + '</button></div>';
      if (step === 1) {
        h += '<div class="acc-sec">على مين تكشف؟</div><div class="acc-who">';
        st.players.forEach(function (p, i) {
          if (i === st.me) return;
          var opp = p.team !== myTeam;
          h += '<button data-who="' + i + '"' + (opp ? '' : ' disabled') + '>' + avatar(p) + '<b>' + esc(p.name) + '</b><small>' + (opp ? 'خصم' : 'خويك') + '</small></button>';
        });
        h += '</div>';
      } else {
        var p = st.players[sel.against], plays = (data.plays && data.plays[sel.against]) || [], hand = data.hands && data.hands[sel.against];
        h += '<div class="acc-target">' + avatar(p) + '<span>لعب <b>' + esc(p.name) + '</b> في هالجولة</span><button data-a="who">غيّر</button></div>';
        h += '<div class="acc-sec">' + (step === 2 ? 'دق على الورقة اللي غشّ فيها' : np ? 'هالغش واضح من الورقة نفسها' : 'دق على الدليل: ورقة نزّلها بعدين' + (hand ? ' أو باقية في يده' : '')) + '</div><div class="tl">';
        plays.forEach(function (x) {
          var isC = sel.play && sel.play.t === x.t, isP = sel.proof && sel.proof.t === x.t;
          var cls = isC ? 'cheat' : isP ? 'proof' : step === 3 && (np || x.t <= sel.play.t) ? 'off' : '';
          h += tile(x, cls, isC ? 'الغش' : isP ? 'الدليل' : '', 'لمّة ' + x.t + ' ' + (x.led ? coin(x.led) : '<span class="tag tag-host">فتح</span>'));
        });
        h += '</div>';
        if (hand && step === 3 && !np) {
          h += '<div class="acc-sec">يده المكشوفة</div><div class="tl">';
          hand.forEach(function (c) { var isP = sel.proof && !sel.proof.t && sel.proof.c === c; h += tile({ c: c }, 'hand-card' + (isP ? ' proof' : ''), isP ? 'الدليل' : '', 'في يده'); });
          h += '</div>';
        }
        h += '<div class="acc-say">' + ic('i-chat') + '<span>' + say() + '</span></div>';
      }
      var ready = sel.against != null && sel.play && (sel.proof || sel.play.noProof);
      h += '<div class="acc-foot">' + (step > 1 ? '<button class="btn btn-ghost btn-sm" data-a="back">' + ic('i-back') + 'رجوع</button>' : '') +
        '<span class="grow note">' + (step === 1 ? 'كشف صح: فريقه يخسر الجولة · كشف غلط: فريقك يخسرها' : 'الكشف الغلط يخسّر فريقك الجولة') + '</span>' +
        '<button class="btn btn-red" data-a="ok"' + (ready ? '' : ' disabled') + '>' + ic('i-search') + 'اكشف</button></div>';
      box.innerHTML = h;
    }
    box.addEventListener('click', function (e) {
      var w = e.target.closest('[data-who]'), tk = e.target.closest('.tt'), a = e.target.closest('[data-a]');
      if (w) { sel.against = +w.getAttribute('data-who'); sel.play = sel.proof = null; }
      else if (tk) {
        var t = +tk.getAttribute('data-t') || null, c = tk.getAttribute('data-c');
        var x = t && ((data.plays[sel.against] || []).filter(function (q) { return q.t === t; })[0]);
        if (!sel.play) sel.play = x;
        else if (t === sel.play.t) { sel.play = null; sel.proof = null; }
        else sel.proof = { c: c, t: t };
      } else if (a) {
        var k = a.getAttribute('data-a');
        if (k === 'cancel') { DW.ui.hide('accuse'); onCancel && onCancel(); return; }
        if (k === 'who') { sel.against = null; sel.play = sel.proof = null; }
        if (k === 'back') { if (sel.proof) sel.proof = null; else if (sel.play) sel.play = null; else sel.against = null; }
        if (k === 'ok' && sel.against != null && sel.play && (sel.proof || sel.play.noProof)) { DW.ui.hide('accuse'); onSubmit && onSubmit({ against: sel.against, play: sel.play, proof: sel.play.noProof ? null : sel.proof }); return; }
      } else return;
      draw();
    });
    draw();
    return el;
  };

  /* What everyone else sees while a call is open (game paused). Close with DW.ui.hide('accusing'). */
  DW.ui.showAccusing = function (by, against, root) {
    var st = DW.ui.state;
    return mount('accusing', '<div class="ov accusing"><div class="waitcard"><div class="duo">' + avatar(st.players[by]) + '<span class="mid">' + ic('i-search') + '</span>' + avatar(st.players[against]) + '</div>' +
      '<h3>' + esc(seatName(st, by)) + ' يكشف على ' + esc(seatName(st, against)) + '…</h3><p class="wait-line">اللعب واقف لين يطلع الحكم <span class="dots"><i></i><i></i><i></i></span></p></div></div>', root);
  };

  /* Verdict. data = {by, against, correct, play:{t,c,led}, proof:{c,t|null}, points:{team:0|1 (0 = my team gets them), value}}
     Cards slide in, then the stamp «غشّاش!» (correct) or «كشف غلط!» (wrong) and a short shake. onDone() on «كمّل». */
  DW.ui.showVerdict = function (data, onDone, root) {
    var st = DW.ui.state, cb = once(function () { DW.ui.hide('verdict'); onDone && onDone(); });
    var myTeam = st.players[st.me].team, loser = data.correct ? st.players[data.against].team : st.players[data.by].team;
    var gain = data.points.team === 0 ? '<b class="us num">+' + data.points.value + '</b> لنا' : '<b class="them num">+' + data.points.value + '</b> لهم';
    var h = '<div class="ov verdict-ov"><div class="sheet verdict shake"><h2>' + (data.correct ? 'الكشف صح' : 'الكشف طلع غلط') + '</h2>' +
      '<div class="lead">' + esc(seatName(st, data.by)) + (posOf(st, data.by) === 0 ? ' كشفت على ' : ' كشف على ') + esc(seatName(st, data.against)) + '</div>' +
      '<div class="vcards' + (data.proof ? '' : ' solo') + '"><div class="vc a"><span class="tag tag-caught">الغش</span>' + img(data.play.c) +
      '<span class="cap">لمّة ' + data.play.t + (data.play.led ? ' · المطلوب ' + coin(data.play.led) : '') + '</span>' +
      (data.proof ? '' : '<span class="why">' + esc(data.reason || data.play.reason || '') + '</span>') + '</div>' +
      (data.proof ? '<div class="vlink">' + ic('i-arrow') + '<span>وعنده</span></div>' +
      '<div class="vc b"><span class="tag tag-host">الدليل</span>' + img(data.proof.c) + '<span class="cap">' + (data.proof.t ? 'نزّلها باللمّة ' + data.proof.t : 'باقية في يده') + '</span></div>' : '') +
      '<div class="stamp ' + (data.correct ? 'bad' : 'miss') + '">' + (data.correct ? 'غشّاش!' : 'كشف غلط!') + '</div></div>' +
      '<div class="vline">' + (loser === myTeam ? 'فريقنا' : 'فريقهم') + ' خسر الجولة · ' + gain + '</div>' +
      '<div class="acts"><button class="btn btn-gold" data-a="done">' + ic('i-check') + 'كمّل</button></div></div></div>';
    var el = mount('verdict', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="done"]')) cb(); });
    return el;
  };


  /* ================= البلوت ================= */
  DW.balootLabel = function (v) { return BAL_AR[v] || v; };

  /* Buying dock. state.bidding = {round:1|2, said, allowed:['sun','hokm','ashkal','pass'] (round 1) or ['sun','hokm2','pass'] (round 2)}.
     Round 2 «حكم ثاني» opens three suit coins (never the buy-card suit). onBid({call, suit?}). Calls not in `allowed` are disabled. */
  DW.ui.showBalootBid = function (st, onBid, root) {
    var b = st.bidding || {}, r2 = b.round === 2, allowed = b.allowed || (r2 ? ['sun', 'hokm2', 'pass'] : ['sun', 'hokm', 'ashkal', 'pass']);
    var cb = once(function (v) { DW.ui.hide('bid'); onBid && onBid(v); }), buySuit = st.buyCard && st.buyCard.slice(-1);
    var calls = r2 ? ['sun', 'hokm2', 'pass'] : ['sun', 'hokm', 'ashkal', 'pass'];
    var tf = turnFrac(st), left = ((st.turnTime || 20) * tf).toFixed(2);
    var sub = { sun: 'بدون حكم', hokm: 'الحكم ' + (buySuit ? SUIT_AR[buySuit] : ''), ashkal: 'خويك ياخذه', pass: 'أطوف', hokm2: 'اختر النوع' };
    var h = '<div class="dock bid-dock bal-dock">' + (st.turnDeadline ? '<div class="dock-timer"><b style="--f0:' + tf.toFixed(3) + ';animation-duration:' + left + 's"></b></div>' : '') +
      '<div class="dock-head"><h3>' + (r2 ? 'الشراء ثاني' : 'تشتري؟') + '</h3><span class="tag tag-host">' + (r2 ? 'ثاني' : 'أول') + '</span><span class="grow"></span>' +
      '<span class="sub">المشترى ' + (st.buyCard ? cardName(st.buyCard) : '') + '</span></div><div class="bids bal' + (r2 ? ' r2' : '') + '">';
    calls.forEach(function (c) {
      h += '<button class="bid word' + (c === 'pass' ? ' pass' : c === 'sun' ? ' top' : '') + '" data-v="' + c + '"' + (allowed.indexOf(c) < 0 ? ' disabled' : '') + '>' + BAL_AR[c] + '<small>' + sub[c] + '</small></button>';
    });
    h += '</div><div class="suits2" hidden>';
    ['S', 'H', 'D', 'C'].forEach(function (s) { if (s !== buySuit) h += '<button data-s="' + s + '">' + coin(s) + '<span>' + SUIT_AR[s] + '</span></button>'; });
    var el = mount('bid', h + '</div></div>', root);
    el.addEventListener('click', function (e) {
      var x = e.target.closest('.bid'), s = e.target.closest('[data-s]');
      if (s) return cb({ call: 'hokm2', suit: s.getAttribute('data-s') });
      if (!x || x.disabled) return;
      var v = x.getAttribute('data-v');
      if (v === 'hokm2') { el.querySelector('.suits2').hidden = false; el.querySelectorAll('.bid').forEach(function (q) { q.classList.toggle('chosen', q === x); }); return; }
      cb({ call: v });
    });
    if (b.pickSuit) el.querySelector('[data-v="hokm2"]').click();
    return el;
  };

  /* Buyer takes المشترى: the centre card flies to the buyer's seat (or into my hand). */
  DW.takeBuyCard = function (root, buyerPos, done, duration) {
    var c = root.querySelector('.trick .buy'), ms = dur(duration, 560);
    if (!c) { if (done) done(); return; }
    var to = buyerPos === 0 ? root.querySelector('.hand') : root.querySelector('.seat.p' + buyerPos + ' .av');
    var a = center(c), b = center(to);
    c.animate([{ transform: 'none', opacity: 1 }, { transform: 'translate(' + (b.x - a.x) + 'px,' + (b.y - a.y) + 'px) scale(.45)', opacity: 0 }],
      { duration: ms, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' }).onfinish = function () { if (done) done(); };
  };

  /* Double chain. data = {mode:'hokm'|'sun', chain:[{level:2|3|4|'qahwa', seat, locked?}], next:2|3|4|'qahwa'|null, askLock:bool, me:bool}
     Hokm: دبل ×2 (opponent) → ثري ×3 (buyer) → فور ×4 (doubler) → قهوة (buyer). Sun: دبل only.
     onPick({raise:true, locked?}) or onPick({raise:false}). The doubler picks مقفول/مفتوح at دبل and فور (askLock). */
  var LV = [2, 3, 4, 'qahwa'], LV_AR = { 2: 'دبل', 3: 'ثري', 4: 'فور', qahwa: 'قهوة' }, LV_X = { 2: '×2', 3: '×3', 4: '×4', qahwa: 'الصكّة' };
  DW.ui.showDouble = function (data, onPick, root) {
    var st = DW.ui.state, cb = once(function (v) { DW.ui.hide('double'); onPick && onPick(v); }), lock = true;
    var steps = data.mode === 'sun' ? [2] : LV, done = {};
    (data.chain || []).forEach(function (c) { done[c.level] = c; });
    var h = '<div class="dock dbl-dock"><div class="dock-head"><h3>' + (data.next ? LV_AR[data.next] + '؟' : 'الدبل') + '</h3><span class="grow"></span><span class="sub">' +
      (data.mode === 'sun' ? 'الصن: دبل وحدة بس، للفريق اللي تحت 100' : 'كل خطوة تضاعف الجولة') + '</span></div><div class="chain">';
    steps.forEach(function (lv, i) {
      var c = done[lv], cur = data.next === lv;
      h += (i ? '<span class="chev">' + ic('i-arrow') + '</span>' : '') + '<div class="lv' + (c ? ' done' : cur ? ' cur' : '') + '"><b>' + LV_AR[lv] + '</b><small>' + LV_X[lv] + '</small>' +
        (c ? '<span class="who">' + avatar(st.players[c.seat]) + esc(seatName(st, c.seat)) + (c.locked != null ? ' · ' + (c.locked ? 'مقفول' : 'مفتوح') : '') + '</span>' : cur ? '<span class="who now">' + (data.me ? 'دورك' : '…') + '</span>' : '<span class="who"></span>') + '</div>';
    });
    h += '</div>';
    if (data.next && data.me) {
      h += '<div class="dbl-acts">' + (data.askLock ? '<div class="seg lockseg"><button class="on" data-l="1">مقفول</button><button data-l="0">مفتوح</button></div>' : '<span class="grow"></span>') +
        '<button class="btn btn-ghost btn-sm" data-a="no">لا، كمّل</button><button class="btn btn-red" data-a="yes">' + LV_AR[data.next] + ' ' + LV_X[data.next] + '</button></div>' +
        (data.next === 'qahwa' ? '<div class="sub q">قهوة: اللي يفوز بهالجولة يفوز بالصكّة كلها</div>' : data.askLock ? '<div class="sub q">مقفول: ما أحد يفتح بالحكم إلا إذا ما عنده غيره</div>' : '');
    }
    var el = mount('double', h + '</div>', root);
    el.addEventListener('click', function (e) {
      var l = e.target.closest('[data-l]'), a = e.target.closest('[data-a]');
      if (l) { lock = l.getAttribute('data-l') === '1'; el.querySelectorAll('[data-l]').forEach(function (q) { q.classList.toggle('on', q === l); }); }
      if (a) cb(a.getAttribute('data-a') === 'yes' ? (data.askLock ? { raise: true, locked: lock } : { raise: true }) : { raise: false });
    });
    return el;
  };

  /* Projects in trick 1. list = [{name:'سرا'|'خمسين'|'مية'|'أربعمية', value, cards:[...]}]. onDeclare([indexes]) ([] = none). */
  DW.ui.showProjects = function (list, onDeclare, root) {
    var pick = list.map(function () { return true; }), cb = once(function (v) { DW.ui.hide('projects'); onDeclare && onDeclare(v); });
    var h = '<div class="dock pj-dock"><div class="dock-head"><h3>مشاريعك</h3><span class="grow"></span><span class="sub">تنعلن الحين وتنكشف في اللمّة الثانية</span></div><div class="pjlist">';
    list.forEach(function (x, i) {
      h += '<button class="pjrow on" data-i="' + i + '"><span class="chk">' + ic('i-check') + '</span><b>' + esc(x.name) + '</b><span class="val num">' + x.value + '</span>' +
        '<span class="pjf">' + x.cards.map(function (c) { return img(c); }).join('') + '</span></button>';
    });
    h += '</div><div class="dbl-acts"><span class="grow"></span><button class="btn btn-ghost btn-sm" data-a="none">بدون</button><button class="btn btn-gold" data-a="ok">' + ic('i-check') + 'أعلن</button></div></div>';
    var el = mount('projects', h, root);
    el.addEventListener('click', function (e) {
      var r = e.target.closest('.pjrow'), a = e.target.closest('[data-a]');
      if (r) { var i = +r.getAttribute('data-i'); pick[i] = !pick[i]; r.classList.toggle('on', pick[i]); }
      if (a) cb(a.getAttribute('data-a') === 'ok' ? pick.map(function (v, i) { return v ? i : -1; }).filter(function (i) { return i >= 0; }) : []);
    });
    return el;
  };

  /* Baloot round end. data = {mode, suit, buyer, made, double, locked, kaboot:team|null,
       rows:{abnat:[u,t], qayd:[u,t], projects:[u,t], baloot:[u,t], points:[u,t]}, totals:[u,t], target:152,
       hands:{seat:[cards]} (revealed for the «كشف» window), accuseLeft?}. onNext(), onAccuse(). */
  DW.ui.showBalootRound = function (data, onNext, onAccuse, root) {
    var st = DW.ui.state, cb = once(function () { DW.ui.hide('round'); onNext && onNext(); }), r = data.rows;
    var who = seatName(st, data.buyer), mode = data.mode === 'sun' ? 'صن' : 'حكم ' + SUIT_AR[data.suit];
    var row = function (k, v, cls) { return '<span class="k">' + k + '</span><span class="v num ' + (cls || '') + '">' + v[0] + '</span><span class="v num ' + (cls || '') + '">' + v[1] + '</span>'; };
    var hands = '';
    if (data.hands) {
      hands = '<div class="hands"><div class="acc-sec">الأوراق المكشوفة</div><div class="hgrid">';
      for (var sIdx in data.hands) hands += '<div class="hrow"><span>' + esc(seatName(st, +sIdx)) + '</span><span class="pjf">' + data.hands[sIdx].map(function (c) { return img(c); }).join('') + '</span></div>';
      hands += '</div></div>';
    }
    var h = '<div class="ov round-ov bal-round"><div class="sheet' + (data.kaboot != null ? ' kout' : '') + '">' + (data.kaboot != null ? '<div class="burst"></div>' + confetti() : '') + '<div class="colA">' +
      (data.kaboot != null ? '<div class="kout-word">كبوت!</div><div class="lead" style="margin-top:0">' + (data.kaboot === 0 ? 'أكلنا الثمان لمّات' : 'أكلوا الثمان لمّات') + '</div>'
                           : '<h2>نهاية الجولة</h2>') +
      '<div class="lead">' + avatar(st.players[data.buyer]) + '<span>' + esc(who) + ' اشترى <b>' + mode + '</b>' + (data.double ? ' · <b class="dblc">' + DBL_AR[data.double] + (data.locked ? ' مقفول' : '') + '</b>' : '') + '</span>' +
      (data.made ? '<span class="res ok">' + ic('i-check') + 'جابها</span>' : '<span class="res bad">' + ic('i-close') + 'خسر</span>') + '</div>' + hands + '</div><div class="colB">' +
      '<div class="tally"><span></span><span class="h us">لنا</span><span class="h them">لهم</span>' +
      row('الأبناط', r.abnat) + row('القيد', r.qayd) + row('المشاريع', r.projects) + row('بلوت', r.baloot) +
      (data.double ? '<span class="k">الدبل</span><span class="v mult">' + DBL_AR[data.double] + '</span><span class="v mult">' + (data.made ? 'للمشتري' : 'للخصم') + '</span>' : '') +
      row('نقاط الجولة', ['+' + r.points[0], '+' + r.points[1]], 'plus') +
      '<span class="k">المجموع</span><span class="v big num us">' + data.totals[0] + '</span><span class="v big num them">' + data.totals[1] + '</span></div>' +
      '<div class="race"><div class="ln us"><span>لنا</span><span class="tr"><b style="width:' + Math.min(100, data.totals[0] / data.target * 100) + '%"></b></span><span class="num">' + data.target + '</span></div>' +
      '<div class="ln them"><span>لهم</span><span class="tr"><b style="width:' + Math.min(100, data.totals[1] / data.target * 100) + '%"></b></span><span class="num">' + data.target + '</span></div></div>' +
      '<div class="acts"><button class="btn btn-gold" data-a="next">' + ic('i-cards') + 'الجولة الجاية</button>' +
      (data.accuseLeft ? '<button class="btn btn-red" data-a="accuse">' + ic('i-search') + 'كشف <span class="cd num" style="--turn-time:' + data.accuseLeft + 's">' + data.accuseLeft + '</span></button>' : '') + '</div></div></div></div>';
    var el = mount('round', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="next"]')) cb(); if (e.target.closest('[data-a="accuse"]') && onAccuse) onAccuse(); });
    return el;
  };


  /* ================= الهند (Hand, Gulf rummy) =================
     State (kind:'hand'): n 2..6, partners:bool, players[i].down, round:{no, of}, phase:'draw'|'play', turn, turnDeadline,
       stock:count, discard:{c:'7H', count} | null, melds:[{id, owner, cards:['5H','6H','7H'], total, joker:bool}],
       hand:[{k:'H5:1', c:'5H', sel, hint}] (order = the player's arrangement),
       bar:{need:52, have:47, down:false, staged:[{keys, cards, total}], canStage, canDown, canDiscard, taking:'7H'|null, label?},
       targets:{layoff:[meldIds], swap:[meldIds]}, error:'text', scores:[...] (per seat, or per team with partners), zoom:seat|null.
     Every touch is reported to DW.handUI callbacks; the UI never decides a rule (use DW.hand.check + DW.handError for words). */
  var HERR = {
    'not your turn': 'مو دورك', 'draw first': 'اسحب ورقة أول', 'no discard': 'الأرض فاضية', 'no melds': 'اختر أوراق المجموعة',
    'cards not in hand': 'هالأوراق مو في يدك', 'not a meld': 'هذي مو مجموعة: سلسلة من نفس النوع أو ثلاثية بأنواع مختلفة',
    'keep a card to discard': 'لازم تبقي ورقة ترميها', 'the taken card must go into a new meld': 'ورقة الأرض لازم تدخل في مجموعة جديدة',
    'go down first': 'انزل أول قبل لا تضيف', 'no such card or meld': 'اختر ورقة ومجموعة', 'does not fit': 'ما تركب على هالمجموعة',
    'does not free the joker': 'هالورقة ما تحرر الجوكر', 'unknown move': 'حركة مو معروفة', 'not in hand': 'هالورقة مو في يدك'
  };
  DW.handError = function (e) {
    if (!e) return '';
    var m = /^first down needs (\d+)/.exec(e);
    return m ? 'النزول الأول لازم ' + m[1] + ' أو أكثر' : HERR[e] || e;
  };

  function zoneHTML(st, seat) {
    var mine = (st.melds || []).filter(function (m) { return m.owner === seat; }), T = st.targets || {};
    var h = '<div class="zone z' + posOf(st, seat) + (mine.length ? '' : ' empty') + '" data-zone="' + seat + '">';
    mine.forEach(function (m) {
      var t = (T.layoff || []).indexOf(m.id) >= 0 ? ' target' : (T.swap || []).indexOf(m.id) >= 0 ? ' swap' : '';
      h += '<div class="mg' + t + '" data-meld="' + m.id + '">' + m.cards.map(function (c) { return img(c); }).join('') + '<span class="mt num">' + m.total + '</span></div>';
    });
    return h + '</div>';
  }
  function handParts(st, parts) {
    var d = st.discard, drawMe = st.phase === 'draw' && st.turn === st.me;
    var pile = '<div class="piles"><div class="pile stock' + (drawMe ? ' live' : '') + '" data-pile="stock"><img class="card" src="' + DW.CARDS + 'back.svg" alt="">' +
      '<img class="card" src="' + DW.CARDS + 'back.svg" alt=""><img class="card" src="' + DW.CARDS + 'back.svg" alt=""><span class="pc num">' + (st.stock || 0) + '</span><span class="pl">الكومة</span></div>' +
      '<div class="pile disc' + (drawMe && d ? ' live' : '') + (st.bar && st.bar.taking ? ' taking' : '') + '" data-pile="discard">' + (d ? img(d.c) + '<span class="pc num">' + d.count + '</span>' : '<span class="slot"></span>') +
      '<span class="pl">الأرض</span></div></div>';
    parts.push(['piles', pile]);
    for (var s = 0; s < st.n; s++) parts.push(['zone' + s, zoneHTML(st, s)]);
  }
  function handScoreHTML(st) {
    var r = st.round || { no: 1, of: 5 }, rows = '', sc = st.scores || [];
    var names = st.partners ? ['فريقنا', 'فريقهم'] : st.players.map(function (p, i) { return i === st.me ? 'أنت' : p.name; });
    var lo = Math.min.apply(null, sc.length ? sc : [0]);
    names.forEach(function (nm, i) {
      rows += '<div class="hrw' + (sc[i] === lo ? ' lead' : '') + (i === (st.partners ? 0 : st.me) ? ' me' : '') + '"><span>' + esc(nm) + '</span><b class="num">' + (sc[i] || 0) + '</b></div>';
    });
    return '<div class="score hs' + (st.partners ? ' pt' : '') + '"><h4><span>الجولة <b class="num">' + r.no + '</b> من <b class="num">' + r.of + '</b></span><span>الأقل يفوز</span></h4>' + rows + '</div>';
  }
  function handBarHTML(st) {
    var b = st.bar; if (!b || st.turn !== st.me) return '<div hidden></div>';
    if (st.phase === 'draw' && !b.taking) return '<div class="hbar draw"><span class="hint">' + ic('i-cards') + 'اسحب من <b>الكومة</b> أو خذ ورقة <b>الأرض</b></span></div>';
    var tray = '';
    (b.staged || []).forEach(function (g, i) {
      tray += '<div class="mg staged">' + g.cards.map(function (c) { return img(c); }).join('') + '<span class="mt num">' + g.total + '</span>' +
        '<button class="x" data-h="unstage" data-n="' + i + '">' + ic('i-close') + '</button></div>';
    });
    var ok = b.down || b.have >= b.need;
    var need = b.down ? '<span class="need ok">نازل · نزّل أو أضف بحرّية</span>'
      : '<span class="need' + (ok ? ' ok' : '') + '">لازم <b class="num">' + b.need + '</b> — معك <b class="num">' + (b.have || 0) + '</b></span>';
    return '<div class="hbar">' + (b.taking ? '<div class="take">' + img(b.taking) + '<span>خذت من الأرض: ابنِ مجموعة فيها من يدك</span></div>' : '') +
      (tray ? '<div class="tray">' + tray + '</div>' : '') + '<div class="hrow2">' + need +
      '<button class="btn btn-ghost btn-sm" data-h="stage"' + (b.canStage ? '' : ' disabled') + '>' + ic('i-cards') + 'مجموعة</button>' +
      '<button class="btn btn-gold btn-sm" data-h="down"' + (b.canDown ? '' : ' disabled') + '>' + ic('i-check') + (b.taking ? 'نزّل مع ورقة الأرض' : 'نزّل') + '</button>' +
      (b.taking ? '<button class="btn btn-ghost btn-sm" data-h="untake">إلغاء</button>'
                : '<button class="btn btn-red btn-sm" data-h="discard"' + (b.canDiscard ? '' : ' disabled') + '>ارمِ</button>') +
      '</div></div>';
  }

  /* 14-15 cards: a wide fan on desktop / landscape, two overlapping rows on a portrait phone (top row first). */
  function layoutRummy(hand, cards, W, hw, ch, portrait, low) {
    var n = cards.length, rows = portrait && n > 9 ? 2 : 1, per = Math.ceil(n / rows);
    for (var r = 0; r < rows; r++) {
      var from = r * per, cnt = Math.min(per, n - from), mid = (cnt - 1) / 2, spread = rows > 1 ? 0 : Math.min(2.4, 20 / cnt);
      var span = rows > 1 ? W - 10 : Math.min(W - 30, Math.max(W * .62, hw * 6));
      var step = cnt > 1 ? Math.min(hw * .62, (span - hw) / (cnt - 1)) : 0, x0 = (W - hw - step * (cnt - 1)) / 2;
      var y0 = rows > 1 ? (r === 0 ? -ch * .52 : ch * .02) : low ? ch * .3 : portrait ? ch * .08 : ch * .12;
      for (var i = 0; i < cnt; i++) {
        var d = i - mid, el = cards[from + i];
        el.style.transform = 'translate(' + (x0 + i * step).toFixed(1) + 'px,' + (y0 + d * d * hw * (rows > 1 ? 0 : .006)).toFixed(1) + 'px) rotate(' + (d * spread).toFixed(2) + 'deg)';
        el.style.zIndex = from + i;
        el.dataset.base = el.style.transform;
      }
    }
  }

  /* One card flying between any two elements (draw from a pile, discard to the pile, a card to a meld zone). */
  DW.flyCard = function (fromEl, toEl, cardId, opts) {
    opts = opts || {};
    var L = document.querySelector('.fly-layer');
    if (!L) { L = document.createElement('div'); L.className = 'fly-layer'; document.body.appendChild(L); }
    var a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect(), w = opts.width || a.width;
    var c = document.createElement('img'); c.className = 'card'; c.alt = '';
    c.src = DW.CARDS + (opts.flip ? 'back' : cardId) + '.svg';
    c.style.cssText = 'position:fixed;margin:0;left:' + (a.left + a.width / 2 - w / 2) + 'px;top:' + (a.top + a.height / 2 - w * .7) + 'px;width:' + w + 'px';
    L.appendChild(c);
    var ms = dur(opts.duration, 300), dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
    var s1 = (opts.toWidth || b.width) / w;
    if (opts.flip && ms) setTimeout(function () { c.src = DW.CARDS + cardId + '.svg'; }, ms * .5);
    var an = c.animate([{ transform: 'none' },
      { transform: 'translate(' + dx * .5 + 'px,' + (dy * .5 - 26) + 'px) scale(' + ((1 + s1) / 2 * 1.06) + ')' + (opts.flip ? ' rotateY(90deg)' : ''), offset: .5 },
      { transform: 'translate(' + dx * .5 + 'px,' + (dy * .5 - 26) + 'px) scale(' + ((1 + s1) / 2 * 1.06) + ')' + (opts.flip ? ' rotateY(-90deg)' : ''), offset: .5 },
      { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(' + s1 + ')' }], { duration: ms, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
    an.onfinish = function () { if (c.parentNode) c.parentNode.removeChild(c); };
    return an;
  };

  /* Input for the Hand table. cb = {select(k), reorder(keys), draw(), takeDiscard(), discard(k), stage(), unstage(i), down(),
     untake(), layoff(meldId), swap(meldId), sort('runs'|'sets'), zoom(seat)}. Tap = select, drag a card = reorder,
     drag onto the discard pile = discard. Bind once per table root. */
  DW.handUI = {
    bind: function (root, cb) {
      if (root.__handUI) { root.__handUI.cb = cb; return; }
      var H = root.__handUI = { cb: cb }, drag = null;
      function call(n, v) { if (H.cb[n]) H.cb[n](v); }
      root.addEventListener('click', function (e) {
        if (H.skip) return;                                          // the click that ends a drag
        var x = e.target.closest('[data-h]'), m = e.target.closest('.mg[data-meld]'), pl = e.target.closest('[data-pile]'), z = e.target.closest('.zone[data-zone]');
        if (x && !x.disabled) {
          var k = x.getAttribute('data-h');
          if (k === 'unstage') return call('unstage', +x.getAttribute('data-n'));
          if (k === 'sort-runs') return call('sort', 'runs'); if (k === 'sort-sets') return call('sort', 'sets');
          if (k === 'discard') { var sel = root.querySelector('.hand .hc.sel'); return call('discard', sel && sel.getAttribute('data-k')); }
          return call(k);
        }
        if (m && (m.classList.contains('target') || m.classList.contains('swap'))) return call(m.classList.contains('target') ? 'layoff' : 'swap', +m.getAttribute('data-meld'));
        if (pl) return call(pl.getAttribute('data-pile') === 'stock' ? 'draw' : 'takeDiscard');
        if (z && innerWidth <= 640) return call('zoom', +z.getAttribute('data-zone'));
      });
      root.addEventListener('pointerdown', function (e) {
        var hc = e.target.closest('.hand.rummy .hc'); if (!hc || e.button > 0) return;
        drag = { el: hc, x: e.clientX, y: e.clientY, on: false, id: e.pointerId };
      });
      root.addEventListener('pointermove', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.on && Math.hypot(dx, dy) < 8) return;
        if (!drag.on) { drag.on = true; drag.el.classList.add('dragging'); try { drag.el.setPointerCapture(drag.id); } catch (err) { } }
        drag.el.style.transform = (drag.el.dataset.base || '') + ' translate(' + dx + 'px,' + dy + 'px)';
        var pile = root.querySelector('[data-pile="discard"]');
        if (pile) { var r = pile.getBoundingClientRect(); pile.classList.toggle('drop', e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom); }
      });
      root.addEventListener('pointerup', function (e) {
        if (!drag || e.pointerId !== drag.id) return;
        var d = drag; drag = null;
        if (!d.on) return;                                            // a tap: the click handler selects
        H.skip = true; setTimeout(function () { H.skip = false; }, 50);
        d.el.classList.remove('dragging');
        var pile = root.querySelector('[data-pile="discard"]');
        if (pile && pile.classList.contains('drop')) { pile.classList.remove('drop'); d.el.style.transform = d.el.dataset.base || ''; return call('discard', d.el.getAttribute('data-k')); }
        var others = [].filter.call(root.querySelectorAll('.hand .hc'), function (c) { return c !== d.el; }), best = null, bd = 1e9, after = false;
        others.forEach(function (c) { var r = c.getBoundingClientRect(), cx = r.left + r.width * .3, cy = r.top + r.height / 2, dd = Math.hypot(e.clientX - cx, (e.clientY - cy) * 1.6); if (dd < bd) { bd = dd; best = c; after = e.clientX > cx; } });
        var keys = others.map(function (c) { return c.getAttribute('data-k'); });
        if (best) keys.splice(keys.indexOf(best.getAttribute('data-k')) + (after ? 1 : 0), 0, d.el.getAttribute('data-k')); else keys.push(d.el.getAttribute('data-k'));
        d.el.style.transform = d.el.dataset.base || '';
        call('reorder', keys);
      });
      root.addEventListener('click', function (e) {
        var hc = e.target.closest('.hand.rummy .hc'); if (hc && !H.skip) call('select', hc.getAttribute('data-k'));
      });
    }
  };

  /* Phone: one player's melds big, layoff/swap targets still tappable (they carry the same data-meld). */
  DW.ui.showZone = function (seat, root) {
    var st = DW.ui.state, el = mount('zone', '<div class="ov zone-ov"><div class="sheet zsheet"><div class="acc-head"><h2>مجموعات ' + esc(seatName(st, seat)) + '</h2><span class="grow"></span>' +
      '<button class="btn-icon" data-a="close">' + ic('i-close') + '</button></div>' + zoneHTML(st, seat).replace('class="zone ', 'class="zone big ') + '</div></div>', root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="close"]') || e.target === el.firstChild) DW.ui.hide('zone'); });
    return el;
  };

  /* Round end. data = {round:{no,of}, winner, hand:bool, partners, rows:[{name, seat|null, status:'out'|'down'|'up', left:[cards], points, total}]} */
  DW.ui.showHandRound = function (data, onNext, root) {
    var st = DW.ui.state, cb = once(function () { DW.ui.hide('round'); onNext && onNext(); });
    var ST = { out: 'خلص', down: 'نازل', up: 'ما نزل' }, rows = '';
    data.rows.forEach(function (r) {
      rows += '<div class="hr-row ' + r.status + '"><span class="nm">' + (r.seat != null ? avatar(st.players[r.seat]) : '') + esc(r.name) + '</span><span class="stt">' + ST[r.status] + '</span>' +
        '<span class="lf">' + (r.left && r.left.length ? '<span class="pjf">' + r.left.map(function (c) { return img(c); }).join('') + '</span>' : '') + '</span>' +
        '<b class="pt num' + (r.points < 0 ? ' neg' : '') + '">' + (r.points > 0 ? '+' : '') + r.points + '</b><b class="tt num">' + r.total + '</b></div>';
    });
    var w = st.players[data.winner], who = seatName(st, data.winner);
    var h = '<div class="ov round-ov hand-round"><div class="sheet' + (data.hand ? ' kout' : '') + '">' + (data.hand ? '<div class="burst"></div>' + confetti() : '') +
      (data.hand ? '<div class="kout-word">هند!</div>' : '<h2>نهاية الجولة</h2>') +
      '<div class="lead">' + avatar(w) + '<span>' + esc(who) + (data.hand ? ' نزّل يده كلها مرة وحدة · الحساب ×2' : ' خلص') + '</span><span class="tag tag-host">الجولة ' + data.round.no + ' من ' + data.round.of + '</span></div>' +
      '<div class="hr-table"><div class="hr-row head"><span class="nm">اللاعب</span><span class="stt">الحالة</span><span class="lf">باقي في يده</span><b class="pt">الجولة</b><b class="tt">المجموع</b></div>' + rows + '</div>' +
      '<div class="acts"><button class="btn btn-gold" data-a="next">' + ic('i-cards') + (data.round.no >= data.round.of ? 'النتيجة النهائية' : 'الجولة الجاية') + '</button></div></div></div>';
    var el = mount('round', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="next"]')) cb(); });
    return el;
  };

  /* Match over: lowest total wins. data = {rows:[{name, seat|null, total}] (any order)}. */
  DW.ui.showHandOver = function (data, onAgain, onLobby, root) {
    var st = DW.ui.state, a = once(function () { DW.ui.hide('over'); onAgain && onAgain(); }), l = once(function () { DW.ui.hide('over'); onLobby && onLobby(); });
    var rows = data.rows.slice().sort(function (x, y) { return x.total - y.total; }), win = rows[0], mine = win.seat === st.me || (data.partners && win.team === 0);
    var list = '';
    rows.forEach(function (r, i) {
      list += '<div class="pod p' + i + '"><span class="rk num">' + (i + 1) + '</span>' + (r.seat != null ? avatar(st.players[r.seat]) : '') + '<span class="nm">' + esc(r.name) + '</span><b class="num">' + r.total + '</b></div>';
    });
    var h = '<div class="ov over-ov"><div class="sheet over hand-over' + (mine ? ' kout' : '') + '">' + (mine ? '<div class="burst"></div>' + confetti() : '') +
      '<div style="position:relative"><img class="trophy" src="' + DW.UI + 'emblem.svg" alt=""><h2>' + (mine ? 'فزت بالقيم!' : 'فاز ' + esc(win.name)) + '</h2><div class="lead">الأقل نقاط يفوز</div></div>' +
      '<div class="podium" style="position:relative">' + list + '</div>' +
      '<div class="acts" style="position:relative"><button class="btn btn-gold" data-a="again">' + ic('i-cards') + 'قيم ثاني</button>' +
      '<button class="btn btn-ghost" data-a="lobby">' + ic('i-door') + 'رجوع للغرفة</button></div></div></div>';
    var el = mount('over', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="again"]')) a(); if (e.target.closest('[data-a="lobby"]')) l(); });
    return el;
  };

  var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { document.querySelectorAll('[data-table]').forEach(DW.layoutHand); }, 60); });
})();
