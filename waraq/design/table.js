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
     projects:{canDeclare, canBaloot, canEka, ekaOn, shown:{seat:[{name,cards}]}, result:{team, text}}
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
    if (st.kind === 'liar') { badge = p.out ? '<span class="badge"><span class="tag tag-out">طلع</span></span>' : p.bot ? badge : ''; if (p.out) cls += ' out'; }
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
    var meta = '<div class="meta">' + ic('i-cards') + '<span class="num">' + p.cards + '</span>' + (st.turn === seat ? '<span class="turnlbl">· دوره</span>' : '') + '</div>', low = st.kind === 'liar' ? liarGun(p) : '<div class="teambar"></div>';
    if (st.kind === 'madaq') { var mx = madaqSeat(st, seat, p); cls += mx.cls; badge = mx.badge; chip = mx.chip; meta = mx.meta; low = mx.low; proj = mx.shown; if (mx.shown) cls += ' has-proj'; }
    return '<div class="' + cls + '" data-seat="' + seat + '"' + style + '>' +
      '<div class="backs">' + backs + '</div>' + avatar(p, chip) +
      '<div class="plate"><div class="name">' + esc(pos === 0 ? 'أنت' : p.name) + '</div>' +
      meta + low + '</div>' + badge + (think || bubble) + proj + '</div>';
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
    if (st.kind === 'liar') return liarContractHTML(st);
    if (st.kind === 'madaq') return madaqContractHTML(st);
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
      '<button class="btn-icon" data-act="rules" title="كيف تلعب؟">' + ic('i-help') + '</button>' +
      '<button class="btn-icon" data-act="sound" title="الصوت">' + ic(st.muted ? 'i-mute' : 'i-sound') + '</button>' +
      '<button class="btn-icon" data-act="chat">' + ic('i-chat') + (st.chat && !st.chat.open && st.chat.unread ? '<i class="dot"></i>' : '') + '</button>' +
      '<button class="btn-icon" data-act="gear" title="الإعدادات">' + ic('i-gear') + '</button></div>']);
    for (var s = 0; s < st.n; s++) parts.push(['seat' + s, seatHTML(st, s)]);
    var t = '<div class="trick">' + (st.buyCard ? '<div class="buy">' + img(st.buyCard) + '<span class="tag tag-host">المشترى</span></div>' : '');
    (st.trick || []).forEach(function (x) {
      t += '<div class="tc f' + posOf(st, x.seat) + (st.best === x.seat ? ' win' : '') + '" style="--r:' + (x.r || 0) + 'deg" data-seat="' + x.seat + '">' + img(x.c) + '</div>';
    });
    if (st.kind === 'hand') { handParts(st, parts); t = ''; }
    else if (st.kind === 'liar') parts.push(['trick', liarCentre(st)]);
    else if (st.kind === 'madaq') parts.push(['trick', madaqCentre(st)]);
    else parts.push(['trick', t + '</div>']);
    var hd = '<div class="hand' + (st.turn === st.me ? '' : ' wait') + (st.kind === 'hand' ? ' rummy' : '') + '">';
    if (st.kind === 'hand') (st.hand || []).forEach(function (c, i) {
      hd += '<div class="hc' + (c.sel ? ' sel' : '') + (c.hint ? ' hint' : '') + '" data-i="' + i + '" data-k="' + c.k + '" data-c="' + c.c + '">' + img(c.c) + '</div>';
    });
    else if (st.kind === 'madaq') (st.hand || []).forEach(function (c, i) { hd += '<div class="hc" data-i="' + i + '" data-c="' + c.c + '">' + img(c.c) + '</div>'; });
    else if (st.kind === 'liar') (st.hand || []).forEach(function (c, i) {
      hd += '<div class="hc' + (c.sel ? ' sel' : '') + (st.liar && st.liar.canPlay ? ' ok' : '') + '" data-i="' + i + '" data-c="' + c.c + '">' + img(c.c) + '</div>';
    });
    else (st.hand || []).forEach(function (c, i) {
      hd += '<div class="hc ' + (st.turn === st.me && !st.bidding ? (c.ok ? 'ok' : 'no') : '') + '" data-i="' + i + '" data-c="' + c.c + '">' + img(c.c) + '</div>';
    });
    parts.push(['hand', hd + '</div>']);
    parts.push(['score', st.kind === 'hand' ? handScoreHTML(st) : st.kind === 'liar' ? liarInfoHTML(st) : st.kind === 'madaq' ? madaqInfoHTML(st) : scoreHTML(st)]);
    if (st.kind === 'hand') parts.push(['hbar', handBarHTML(st)]);
    if (st.kind === 'liar') parts.push(['lbar', liarBarHTML(st)]);
    if (st.kind === 'madaq') parts.push(['mres', madaqResultHTML(st)]);
    parts.push(['contract', contractHTML(st) || '<div hidden></div>']);
    parts.push(['actions', '<div class="tbl-actions">' + (st.kind === 'madaq' ? '<button class="btn btn-ghost btn-accuse mladb" data-act="ladder">' + ic('i-star') + 'ترتيب القوة</button>' : '') + (st.projects && st.projects.canBaloot ? '<button class="btn btn-gold btn-accuse" data-act="baloot">' + ic('i-star') + 'بلوت</button>' : '') +
      (st.projects && st.projects.canEka ? '<button class="btn ' + (st.projects.ekaOn ? 'btn-gold' : 'btn-felt') + ' btn-accuse" data-act="eka" aria-pressed="' + !!st.projects.ekaOn + '">' + ic('i-star') + 'إكّة</button>' : '') +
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

    var cls = 'tbl' + (st.chat && st.chat.open ? ' chat-open' : '') + (st.buyCard ? ' buying' : '') + (st.kind === 'hand' ? ' hand-mode' + (st.phase === 'draw' && st.turn === st.me ? ' drawing' : '') : '') + (st.kind === 'liar' ? ' liar-mode' : '') + (st.kind === 'madaq' ? ' madaq-mode' : '');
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

  /* Match over. data = {winner:0|1 (0 = my team), totals:[us,them], target, stats?:[[label, us, them]...], series?:DW.ui.series(...)}.
     onAgain(), onLobby(). Hand / الكذّاب / مداقش over sheets take data.series too. */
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
      statsHTML(data.stats) + seriesHTML(data.series) +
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
    var b = st.bidding || {}, r2 = b.round === 2, allowed = b.allowed || (r2 ? ['sun', 'hokm2', 'ashkal', 'pass'] : ['sun', 'hokm', 'ashkal', 'pass']);
    var cb = once(function (v) { DW.ui.hide('bid'); onBid && onBid(v); }), buySuit = st.buyCard && st.buyCard.slice(-1);
    var calls = r2 ? ['sun', 'hokm2', 'ashkal', 'pass'] : ['sun', 'hokm', 'ashkal', 'pass'];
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
    var st = DW.ui.state, cb = once(function (v) { DW.ui.hide('double'); onPick && onPick(v); }), lock = false; // open unless the doubler asks to lock (federation 7-5)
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
      h += '<div class="dbl-acts">' + (data.askLock ? '<div class="seg lockseg"><button data-l="1">مقفول</button><button class="on" data-l="0">مفتوح</button></div>' : '<span class="grow"></span>') +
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
      '<div class="podium" style="position:relative">' + list + '</div>' + seriesHTML(data.series) +
      '<div class="acts" style="position:relative"><button class="btn btn-gold" data-a="again">' + ic('i-cards') + 'قيم ثاني</button>' +
      '<button class="btn btn-ghost" data-a="lobby">' + ic('i-door') + 'رجوع للغرفة</button></div></div></div>';
    var el = mount('over', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="again"]')) a(); if (e.target.closest('[data-a="lobby"]')) l(); });
    return el;
  };


  /* ======================================================================================================
     ================= «الكذّاب» (Liar's table + revolver) — data + callbacks only, the engine decides =================
     State (kind:'liar'): players[i] = {name, av, avc, team:i, cards, bot?, thinking?, out?, gun:{used:0..5}}
       liar = { table:'A'|'K'|'Q'|'J',              // ورقة الطاولة for this round
                pile: 9,                            // face-down cards in the centre (the last play included)
                last: {seat, count, claim} | null,  // the last play: «2 × شايب»
                canPlay, canCall,                   // my turn: «نزّل» needs canPlay and 1..3 selected cards (the engine checks), «كذّاب!» needs canCall
                round: 3, alive: 4 }
       hand = [{c:'KH', sel:true}]                  // tap toggles sel through DW.liarUI.bind(root, {select(i), play(), call()})
     Panels: DW.liar.reveal(root, data) -> Promise, DW.liar.moment(root, data) -> Promise (= DW.revolver.moment), DW.ui.showLiarOver(data, again, lobby),
             DW.ui.showModes(host, onPick, onClose, onLadder)  (home tile «الكذّاب» -> two modes)
     ====================================================================================================== */
  var LRANK = { A: 'آص', K: 'شايب', Q: 'بنت', J: 'ولد' };
  DW.liarRank = function (r) { return LRANK[r] || r; };
  function odds(used) { return '<b class="num">1</b> من <b class="num">' + (6 - (used || 0)) + '</b>'; }   // «1 من 4»: digits isolated, the sentence stays RTL
  function riskCls(used) { var left = 6 - (used || 0); return left <= 2 ? ' hot' : left <= 3 ? ' warm' : ''; }
  function liarGun(p) {
    var u = p.gun ? p.gun.used : 0;
    if (p.out) return '<div class="lgun out">' + DW.revolver.mini(5) + '<span>طلع</span></div>';
    return '<div class="lgun' + riskCls(u) + '" title="الخطر: 1 من ' + (6 - u) + '">' + DW.revolver.mini(u) + '<span>' + odds(u) + '</span></div>';
  }
  function backsPile(n, seed) {                                      // a loose heap: same look on every client (seeded by count)
    var h = '';
    for (var i = 0; i < n; i++) { var r = ((i * 47 + seed * 13) % 31) - 15, x = ((i * 29 + seed * 7) % 17) - 8, y = ((i * 19 + seed) % 11) - 5;
      h += '<img class="card" src="' + DW.CARDS + 'back.svg" alt="" style="transform:translate(' + x + 'px,' + y + 'px) rotate(' + r + 'deg)">'; }
    return h;
  }
  function liarCentre(st) {
    var L = st.liar || {}, last = L.last, nl = last ? last.count : 0, rest = Math.max(0, Math.min(8, (L.pile || 0) - nl));
    var h = '<div class="trick liar-c"><div class="lt-card"><img class="card" src="' + DW.CARDS + (L.table || 'K') + 'S.svg" alt=""><span class="lt-k">ورقة الطاولة</span><b class="lt-name">' + DW.liarRank(L.table || 'K') + '</b></div>' +
      '<div class="lpile' + (L.pile ? '' : ' empty') + '">' + (L.pile ? '' : '<i class="slot"></i>') + backsPile(rest, L.pile || 0);
    if (last) {
      h += '<div class="last f' + posOf(st, last.seat) + '">';
      for (var i = 0; i < nl; i++) h += '<img class="card" src="' + DW.CARDS + 'back.svg" alt="" style="--i:' + (i - (nl - 1) / 2) + '">';
      h += '</div>';
    }
    h += (L.pile ? '<span class="pc num">' + L.pile + '</span>' : '') + '</div>';
    if (last) h += '<div class="lclaim">' + avatar(st.players[last.seat]) + '<span class="cl"><span class="who">' + esc(seatName(st, last.seat)) + '</span><b><span class="num">' + last.count + '</span> × ' + DW.liarRank(last.claim || L.table) + '</b></span></div>';
    return h + '</div>';
  }
  function liarContractHTML(st) {
    var L = st.liar || {};
    return '<div class="contract liar"><div class="blk"><span class="k">ورقة الطاولة</span><span class="v lt-v">' + DW.liarRank(L.table || 'K') + '</span></div>' +
      '<span class="sep"></span><div class="blk"><span class="k">على الطاولة</span><span class="v num">' + (L.pile || 0) + '</span></div></div>';
  }
  function liarInfoHTML(st) {
    var L = st.liar || {}, alive = st.players.filter(function (p) { return !p.out; }).length, me = st.players[st.me], u = me.gun ? me.gun.used : 0;
    return '<div class="score liar-info"><h4><span>الجولة <b class="num">' + (L.round || 1) + '</b></span><span>باقين <b class="num">' + alive + '</b> من <b class="num">' + st.n + '</b></span></h4>' +
      '<div class="mygun' + riskCls(u) + '">' + DW.revolver.mini(u) + '<div><span class="k">مسدسك</span><span class="o">' + (me.out ? 'طلعت' : odds(u)) + '</span></div></div></div>';
  }
  function liarBarHTML(st) {
    var L = st.liar || {}, sel = (st.hand || []).filter(function (c) { return c.sel; }).length;
    if (!L.canPlay && !L.canCall) return '<div hidden></div>';
    var last = L.last, who = last ? esc(seatName(st, last.seat)) : '';
    return '<div class="lbar"><div class="lbar-msg">' + (L.canPlay ? (sel ? 'بتنزّل <b class="num">' + sel + '</b> وتقول «' + sel + ' × ' + DW.liarRank(L.table) + '»' : 'اختر من 1 إلى 3 أوراق') : 'صدّقته؟') + '</div>' +
      '<div class="lbar-btns">' + (L.canCall ? '<button class="btn btn-red lcall" data-l="call">' + ic('i-search') + 'كذّاب!' + (who ? '<small>على ' + who + '</small>' : '') + '</button>' : '') +
      (L.canPlay ? '<button class="btn btn-gold" data-l="play"' + (sel ? '' : ' disabled') + '>' + ic('i-cards') + 'نزّل' + (sel ? ' <span class="num">' + sel + '</span>' : '') + '</button>' : '') + '</div></div>';
  }
  function seatName(st, seat) { return posOf(st, seat) === 0 ? 'أنت' : st.players[seat].name; }

  /* clicks: select a hand card, «نزّل», «كذّاب!». Bind once per table root. */
  DW.liarUI = {
    bind: function (root, cb) {
      if (root.__liar) { root.__liar.cb = cb; return; }
      var H = root.__liar = { cb: cb };
      root.addEventListener('click', function (e) {
        var b = e.target.closest('[data-l]');
        if (b && !b.disabled) { var a = b.getAttribute('data-l'); if (H.cb[a]) H.cb[a](); return; }
        var hc = e.target.closest('.liar-mode .hand .hc.ok'); if (hc && H.cb.select) H.cb.select(+hc.getAttribute('data-i'));
      });
    }
  };
  // my play: the selected hand cards fly face-down onto the pile (then render with the new liar.last)
  DW.liar = {
    playMine: function (root, done, duration) {
      var ms = dur(duration, 300), pile = root.querySelector('.lpile'), cards = root.querySelectorAll('.hand .hc.sel .card'), left = cards.length;
      if (!left || !pile) { if (done) done(); return; }
      cards.forEach(function (c) { var a = DW.flyCard(c, pile, 'back', { duration: ms, toWidth: pile.offsetWidth }); c.style.visibility = 'hidden'; a.addEventListener('finish', function () { if (!--left && done) done(); }); });
    },
    // someone else's play: N backs from his seat onto the pile
    playFrom: function (root, pos, count, done, duration) {
      var ms = dur(duration, 360), pile = root.querySelector('.lpile'), from = root.querySelector('.seat.p' + pos + ' .av'), left = count;
      if (!pile || !from || !count) { if (done) done(); return; }
      for (var i = 0; i < count; i++) (function (i) { setTimeout(function () { DW.flyCard(from, pile, 'back', { duration: ms, toWidth: pile.offsetWidth }).addEventListener('finish', function () { if (!--left && done) done(); }); }, ms ? i * 70 : 0); })(i);
    }
  };

  /* The call. data = {by, against, cards:['KH','QS'], table:'K', lie:bool, loser, on(evt, i)}
     «كذّاب!» stamp flies from the caller to the pile, the called cards lift off the pile and turn one by one (matching = gold ✓,
     table rank or joker; the rest = red ✗), then the verdict line. Resolves when it is done; the layer stays until DW.ui.hide('reveal').
     Events: stamp, flip (i), verdict. */
  DW.liar.reveal = function (root, data) {
    var st = DW.ui.state, tbl = (root || DW.ui.root).querySelector('.tbl'), pile = tbl.querySelector('.lpile'), rm = dur(null, 1) === 0;
    var h = '<div class="lrev"><div class="lstamp">كذّاب!</div><div class="lrev-row">';
    data.cards.forEach(function (c, i) {
      var ok = c.indexOf('JK') === 0 || c.charAt(0) === data.table || (c.length === 3 && c.slice(0, 2) === data.table);
      h += '<div class="lrc' + (ok ? ' good' : ' bad') + '" style="--d:' + i + '"><img class="card" src="' + DW.CARDS + 'back.svg" alt="" data-c="' + c + '"><i class="mark">' + (ok ? ic('i-check') : ic('i-close')) + '</i></div>';
    });
    var liar = seatName(st, data.against), caller = seatName(st, data.by), loser = seatName(st, data.loser);
    h += '</div><div class="lrev-v' + (data.lie ? ' lie' : ' true') + '"><b>' + (data.lie ? 'كذب! ' + (liar === 'أنت' ? 'ادّعاؤك' : 'ادّعاء ' + esc(liar)) + ' مو صحيح' : 'صدق! ' + (liar === 'أنت' ? 'ادّعاؤك' : 'ادّعاء ' + esc(liar)) + ' صحيح') + '</b>' +
      '<span>' + (loser === 'أنت' ? 'الزناد عليك' : 'الزناد على ' + esc(loser)) + '</span></div></div>';
    var el = mount('reveal', h, root), p = pile.getBoundingClientRect(), t = tbl.getBoundingClientRect(), c = tbl.querySelector('.liar-c').getBoundingClientRect();
    el.style.setProperty('--px', (c.left + c.width / 2 - t.left) + 'px'); el.style.setProperty('--py', (c.top + c.height / 2 - t.top) + 'px');   // over the whole centre, which dims
    var stamp = el.querySelector('.lstamp'), from = tbl.querySelector('.seat.p' + posOf(st, data.by) + ' .av');
    if (from && !rm) { var f = from.getBoundingClientRect(); stamp.style.setProperty('--sx', (f.left + f.width / 2 - p.left - p.width / 2) + 'px'); stamp.style.setProperty('--sy', (f.top + f.height / 2 - p.top - p.height / 2) + 'px'); }
    var on = function (e, i) { try { if (data.on) data.on(e, i); } catch (x) { setTimeout(function () { throw x; }); } };
    var cards = el.querySelectorAll('.lrc'), T0 = rm ? 0 : 620, GAP = rm ? 0 : 460;
    on('stamp');
    return new Promise(function (res) {
      cards.forEach(function (rc, i) {
        setTimeout(function () {
          var im = rc.querySelector('img'); on('flip', i);
          if (!rm) im.animate([{ transform: 'rotateY(0)' }, { transform: 'rotateY(90deg)', offset: .5 }, { transform: 'rotateY(-90deg)', offset: .5 }, { transform: 'none' }], { duration: 320, easing: 'ease-in-out' });
          setTimeout(function () { im.src = DW.CARDS + im.getAttribute('data-c') + '.svg'; rc.classList.add('on'); }, rm ? 0 : 160);
        }, T0 + 380 + i * GAP);
      });
      setTimeout(function () { el.classList.add('done'); on('verdict'); setTimeout(res, rm ? 0 : 1100); }, T0 + 380 + cards.length * GAP + (rm ? 0 : 260));
    });
  };

  /* The trigger moment over the table. data = {seat, used (chambers fired before this pull), bang, on(evt), keep?}
     The table zooms to the seat and dims, the gun rises, the hammer cocks (the cylinder turns), a tense pause with a heartbeat,
     then «طقّ» (empty) or «طاخ» (flash, recoil, smoke). Resolves at the end; the layer fades out unless keep:true (DW.ui.hide('moment')).
     data.mode = 'load' is the match-start ceremony (cylinder out, one round in, spin, shut). No WebGL: a clean 2D cylinder does the same beats.
     Events: raise, cock, tick, tension-start, heartbeat, tension-end, click | bang, out, spin, open, load, close, done. */
  DW.liar.moment = function (root, data) {
    var st = DW.ui.state, R = DW.revolver, T = R.T, tbl = (root || DW.ui.root).querySelector('.tbl'), p = data.seat != null ? st.players[data.seat] : null;
    var rm = dur(null, 1) === 0, used = data.used || 0, load = data.mode === 'load', who = p ? seatName(st, data.seat) : '', mine = who === 'أنت';
    var on = function (e, i) { try { if (data.on) data.on(e, i); } catch (x) { setTimeout(function () { throw x; }); } };
    var head = load ? '<div class="rvm-head load"><div><b>كل لاعب عنده مسدس</b><span>طلقة وحدة في ست خانات… واللي ينكشف يسحب الزناد</span></div></div>'
      : '<div class="rvm-head">' + avatar(p) + '<div><b>' + esc(who) + '</b><span>' + (mine ? 'الزناد عليك' : 'على الزناد') + '</span></div><div class="rvm-odds' + riskCls(used) + '">' + R.mini(used) + '<span class="o">' + odds(used) + '</span></div></div>';
    var el = mount('moment', '<div class="ov rvm' + (load ? ' is-load' : '') + '"><div class="rvm-stage"></div>' + head + '<div class="rvm-word"></div><div class="rvm-sub"></div><i class="rvm-flash"></i></div>', root);
    var stage = el.querySelector('.rvm-stage'), word = el.querySelector('.rvm-word'), sub = el.querySelector('.rvm-sub');
    // camera: zoom the table towards the seat and dim it
    if (p) { var sv = tbl.querySelector('.seat.p' + posOf(st, data.seat)), a = tbl.querySelector('.tbl-area').getBoundingClientRect(), s = sv.getBoundingClientRect();
      tbl.style.setProperty('--fx', ((s.left + s.width / 2 - a.left) / a.width * 100).toFixed(1) + '%'); tbl.style.setProperty('--fy', ((s.top + s.height / 2 - a.top) / a.height * 100).toFixed(1) + '%');
      sv.classList.add('rv-on'); }
    tbl.classList.add('rv-focus');
    function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
    function finish(res) {
      on('done');
      if (data.keep) return res;
      el.classList.add('bye'); tbl.classList.remove('rv-focus');
      return wait(rm ? 0 : 420).then(function () { if (ctl) ctl.dispose(); DW.ui.hide('moment'); return res; });
    }
    var ctl = null, beat;
    function tension(ms) {
      on('tension-start'); el.classList.add('tense');
      var n = 0; on('heartbeat', n); beat = setInterval(function () { on('heartbeat', ++n); }, T.beat);
      if (ctl) ctl.sway(true, 1);
      return wait(ms).then(function () { clearInterval(beat); on('tension-end'); el.classList.remove('tense'); });
    }
    function result(bang) {
      el.classList.add(bang ? 'is-bang' : 'is-click');
      word.textContent = bang ? 'طاخ!' : 'طقّ!';
      sub.innerHTML = bang ? '<b>' + esc(who) + '</b> — ' + (mine ? 'برّا اللعبة' : 'برّا اللعبة') : 'الخانة فاضية — الخطر صار ' + odds(used + 1);
      if (bang) { on('out'); if (!rm) tbl.animate([{ transform: 'translate(0,0)' }, { transform: 'translate(-9px,6px)' }, { transform: 'translate(7px,-5px)' }, { transform: 'translate(-4px,3px)' }, { transform: 'none' }], { duration: 380 }); }
    }
    var small = innerWidth < innerHeight;
    return R.mount(stage, { pose: load ? 'open' : 'hero', used: used, on: on, fit: small ? 1.3 : 1.35, lookY: small ? .04 : .1 }).then(function (c) {
      ctl = c;
      if (!c) return fallback();
      if (load) return c.load().then(function () { return wait(rm ? 300 : 700); }).then(function () { return finish(); });
      return c.raise().then(function () { c.sway(true, 0); return wait(rm ? 0 : 260); })
        .then(function () { return c.cock(); })
        .then(function () { return tension(rm ? R.T.short.tension : T.tension); })
        .then(function () { var pr = c.pull(!!data.bang); setTimeout(function () { result(!!data.bang); }, T.trigger + T.fall); return pr; })
        .then(function () { c.sway(false); return finish(!!data.bang); });
    });
    // no WebGL: the big cylinder face does the same beats (turn on cock, tremble, flash)
    function fallback() {
      stage.innerHTML = '<div class="rv2d"><div class="cyl" style="transform:rotate(-60deg);transition:none">' + R.mini(used) + '</div></div>';   // one notch early; cocking turns it to the top
      var cyl = stage.querySelector('.cyl');
      if (load) { on('spin'); cyl.classList.add('spin'); return wait(rm ? 300 : 1600).then(function () { on('tick'); return finish(); }); }
      on('raise');
      return wait(rm ? 0 : 400).then(function () { on('cock'); cyl.style.transition = ''; cyl.style.transform = 'none'; return wait(T.cockLock); })
        .then(function () { on('tick'); return tension(rm ? R.T.short.tension : T.tension); })
        .then(function () { on(data.bang ? 'bang' : 'click'); result(!!data.bang); return wait(rm ? 600 : data.bang ? T.holdBang : T.holdClick); })
        .then(function () { return finish(!!data.bang); });
    }
  };
  (DW.revolver = DW.revolver || {}).moment = DW.liar.moment;
  // the sound designer's files for each event (assets/sfx): DW.revolver.SFX[evt] -> name for DW.sfx.play. heartbeat_loop starts on tension-start and stops on tension-end.
  DW.revolver.SFX = { spin: 'cylinder_spin', tick: 'cylinder_click', cock: 'hammer_cock', click: 'dry_fire', bang: 'gunshot', load: 'bullet_load',
    'tension-start': 'heartbeat_loop', out: 'eliminated', stamp: 'liar_call', flip: 'card_flip_reveal' };

  /* Match over. data = {winner:seat, out:[{seat, round}] (in the order they went out)}. onAgain(), onLobby(). */
  DW.ui.showLiarOver = function (data, onAgain, onLobby, root) {
    var st = DW.ui.state, a = once(function () { DW.ui.hide('over'); onAgain && onAgain(); }), l = once(function () { DW.ui.hide('over'); onLobby && onLobby(); });
    var w = st.players[data.winner], mine = data.winner === st.me, rows = '';
    (data.out || []).slice().reverse().forEach(function (o, i) {
      rows += '<div class="lo-row">' + '<span class="rk num">' + (i + 2) + '</span>' + avatar(st.players[o.seat]) + '<span class="nm">' + esc(seatName(st, o.seat)) + '</span><span class="rd">طلع بالجولة <b class="num">' + o.round + '</b></span></div>';
    });
    var h = '<div class="ov over-ov"><div class="sheet over liar-over' + (mine ? ' kout' : '') + '">' + (mine ? '<div class="burst"></div>' + confetti() : '') +
      '<div style="position:relative"><div class="lo-win">' + avatar(w) + '<span class="crown">' + ic('i-crown') + '</span></div>' +
      '<h2>' + (mine ? 'آخر واحد صامد… أنت!' : esc(w.name) + ' آخر واحد صامد') + '</h2><p class="lo-sub">' + (mine ? 'نجوت من كل الطلقات' : 'هالمرة الحظ ما كان معك') + '</p></div>' +
      '<div class="lo-list" style="position:relative">' + rows + '</div>' + seriesHTML(data.series) +
      '<div class="acts" style="position:relative"><button class="btn btn-gold" data-a="again">' + ic('i-cards') + 'قيم ثاني</button>' +
      '<button class="btn btn-ghost" data-a="lobby">' + ic('i-door') + 'رجوع للغرفة</button></div></div></div>';
    var el = mount('over', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="again"]')) a(); if (e.target.closest('[data-a="lobby"]')) l(); });
    return el;
  };

  /* Mode picker for the home tile «الكذّاب»: onPick('liar' | 'madaq'), onClose(), onLadder() opens «ترتيب القوة».
     host = the home screen element (not a table). ready = {liar:true, madaq:true} greys a mode that is not wired yet («قريباً»). */
  DW.ui.showModes = function (host, onPick, onClose, onLadder, ready) {
    ready = ready || { liar: true, madaq: true };
    var old = host.querySelector('.modes-ov'); if (old) old.parentNode.removeChild(old);
    var chips = '<div class="mchips">' + [0, 1, 2, 3, 4].map(function (i) { return '<i style="--i:' + i + '"></i>'; }).join('') + '</div>';
    function card(m, art, title, line, info) {
      var on = ready[m];
      return '<button class="lmode m-' + m + (on ? '' : ' soon') + '" data-m="' + m + '"' + (on ? '' : ' disabled') + '>' + (on ? '' : '<span class="ribbon">قريباً</span>') +
        '<div class="mart felt-surface">' + art + '</div><h3>' + title + '</h3><p>' + line + '</p><div class="minfo">' + info + '</div></button>';
    }
    var h = '<div class="ov modes-ov"><div class="sheet modes"><button class="btn-icon mclose" data-a="close">' + ic('i-close') + '</button><h2>الكذّاب</h2><p class="msub">اختر الطور</p><div class="modes-row">' +
      card('liar', '<img class="mgun" src="' + DW.revolver.BASE + 'revolver.png" alt=""><img class="card c1" src="' + DW.CARDS + 'back.svg" alt=""><img class="card c2" src="' + DW.CARDS + 'KS.svg" alt="">',
        'الكذّاب', 'نزّل ورقك مقلوب وقل وش هو… واللي ينكشف يسحب الزناد', '<span>2 إلى 6 لاعبين</span><span>مسدس لكل لاعب</span>') +
      card('madaq', chips + '<img class="card c3" src="' + DW.CARDS + 'AS.svg" alt=""><img class="card c4" src="' + DW.CARDS + 'AH.svg" alt=""><img class="card c5" src="' + DW.CARDS + 'AD.svg" alt=""><img class="card c6" src="' + DW.CARDS + 'AC.svg" alt="">',
        'مداقش', 'ادخل بفلوسك على أقوى يد، فاوض صاحب الجلسة واجمع الملايين', '<span>2 إلى 6 لاعبين</span><span><b class="num">100,000</b> لكل لاعب</span>') +
      '</div><button class="btn btn-ghost btn-sm mladder" data-a="ladder">' + ic('i-star') + 'ترتيب القوة في مداقش</button>' +
      (DW.revolver.CREDIT ? '<p class="mcredit">نموذج المسدس: <bdi dir="ltr">' + esc(DW.revolver.CREDIT.en) + '</bdi></p>' : '') + '</div></div>';   // CC BY needs the credit where the gun is shown
    host.insertAdjacentHTML('beforeend', h);
    var el = host.lastElementChild, close = function () { if (el.parentNode) el.parentNode.removeChild(el); };
    el.addEventListener('click', function (e) {
      var m = e.target.closest('[data-m]');
      if (m && !m.disabled) { close(); if (onPick) onPick(m.getAttribute('data-m')); return; }
      if (e.target.closest('[data-a="ladder"]')) { if (onLadder) onLadder(); return; }
      if (e.target.closest('[data-a="close"]') || e.target === el) { close(); if (onClose) onClose(); }
    });
    return el;
  };


  /* ======================================================================================================
     ================= «مداقش» (chips + hand strength) — data + callbacks only, the engine decides =================
     State (kind:'madaq'): players[i] = {name, av, avc, team:i, cards:4, bot?, thinking?, money, entry: amount | 0 («ما دش») | null (not yet),
                                         boss?: true (صاحب الجلسة = highest entry), deal?: amount (took the boss's offer and left),
                                         debt?: amount he owes in total, waiting?: true (broke, no loan: «ينطر»)}
       madaq = { pot, target: 1000000..5000000, round, cat: my hand category id (DW.MADAQ_LADDER), boss: seat,
                 shown: {seat: {cards, cat, win}} (showdown), result: {text, bonus} (showdown line), debts: true (shows «الديون») }
       hand = [{c:'QS'}, ...]  (4 cards)
     Money is shown with DW.money(): 100,000 · 1.2M. Short chips use DW.moneyShort(): 25K.
     ====================================================================================================== */
  DW.money = function (n) {
    n = Math.round(n || 0); var a = Math.abs(n), sg = n < 0 ? '-' : '';
    if (a >= 1e6) return sg + String(+(a / 1e6).toFixed(a >= 1e7 ? 1 : 2)) + 'M';
    return sg + String(a).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  };
  DW.moneyShort = function (n) { var a = Math.abs(n || 0); return a >= 1e6 ? DW.money(n) : a >= 1000 ? String(+(n / 1000).toFixed(a % 1000 ? 1 : 0)) + 'K' : String(n); };
  // strongest first (owner's order, 2026-12-05)
  DW.MADAQ_LADDER = [
    { id: 'aces4', name: 'أربع إكك', ex: ['AS', 'AH', 'AD', 'AC'] },
    { id: 'quads', name: 'أربع متشابهة', ex: ['KS', 'KH', 'KD', 'KC'] },
    { id: 'sflush', name: 'سلسلة من نفس الشكل', ex: ['10H', 'JH', 'QH', 'KH'] },
    { id: 'flush', name: 'أربع من نفس الشكل', ex: ['AS', 'JS', '10S', '9S'] },
    { id: 'trips', name: 'ثلاث متشابهة', ex: ['QS', 'QH', 'QD', '9C'] },
    { id: 'twopair', name: 'زوجين', ex: ['JS', 'JD', '10H', '10C'] },
    { id: 'straight', name: 'سلسلة', ex: ['9D', '10S', 'JH', 'QC'] },
    { id: 'pair', name: 'زوج', ex: ['KD', 'KC', 'JS', '9H'] },
    { id: 'high', name: 'أعلى ورقة', ex: ['AH', 'QS', '10D', '9C'] }
  ];
  DW.madaqCat = function (id) { for (var i = 0; i < DW.MADAQ_LADDER.length; i++) if (DW.MADAQ_LADDER[i].id === id) return DW.MADAQ_LADDER[i].name; return ''; };
  function chipIc() { return '<i class="mcoin"></i>'; }
  function madaqSeat(st, seat, p) {
    var M = st.madaq || {}, r = { cls: '', badge: '', chip: '', low: '<div class="teambar"></div>', shown: '' };
    if (p.waiting) { r.cls = ' out mwait'; r.badge = '<span class="badge"><span class="tag tag-out">ينطر</span></span>'; }
    else if (p.boss) r.badge = '<span class="badge"><span class="tag tag-boss">' + ic('i-crown') + 'صاحب الجلسة</span></span>';
    else if (p.bot) r.badge = '<span class="badge"><span class="tag tag-bot">بوت</span></span>';
    if (p.deal) r.chip = '<span class="bidchip mdeal">انسحب <b class="num">+' + DW.moneyShort(p.deal) + '</b></span>';
    else if (p.entry > 0) r.chip = '<span class="bidchip ment' + (p.boss ? ' high' : '') + '">' + chipIc() + '<b class="num">' + DW.moneyShort(p.entry) + '</b></span>';
    else if (p.entry === 0) r.chip = '<span class="bidchip pass">ما دش</span>';
    if (p.deal || p.entry === 0) r.cls += ' mfold';
    r.meta = '<div class="meta mmoney">' + chipIc() + '<span class="num">' + DW.money(p.money) + '</span>' + (st.turn === seat ? '<span class="turnlbl">· دوره</span>' : '') + '</div>';
    if (p.debt) r.low = '<div class="mdebt">دين <b class="num">' + DW.money(p.debt) + '</b></div>';
    var sh = M.shown && M.shown[seat];
    if (sh) r.shown = '<div class="proj mshown' + (sh.win ? ' win' : '') + '"><div class="pj"><span class="pjf">' + sh.cards.map(function (c) { return img(c); }).join('') + '</span><span class="pjn">' + DW.madaqCat(sh.cat) + '</span></div></div>';
    return r;
  }
  function madaqCentre(st) {
    var M = st.madaq || {}, n = Math.max(0, Math.min(9, Math.ceil((M.pot || 0) / 40000))), h = '';
    for (var i = 0; i < n; i++) h += '<i style="--i:' + i + ';--x:' + (((i * 37) % 9) - 4) + 'px"></i>';
    return '<div class="trick madaq-c"><div class="mpot' + (M.pot ? '' : ' empty') + '"><div class="mstack">' + h + '</div><span class="k">الجلسة</span><b class="num">' + DW.money(M.pot || 0) + '</b></div></div>';
  }
  function madaqContractHTML(st) {
    var M = st.madaq || {};
    return '<div class="contract madaq"><div class="blk"><span class="k">الجولة</span><span class="v num">' + (M.round || 1) + '</span></div><span class="sep"></span>' +
      '<div class="blk"><span class="k">صاحب الجلسة</span><span class="v mboss">' + (M.boss != null ? ic('i-crown') + esc(seatName(st, M.boss)) : '—') + '</span></div></div>';
  }
  function madaqInfoHTML(st) {
    var M = st.madaq || {}, me = st.players[st.me], t = M.target || 1e6;
    return '<div class="score madaq-info"><h4><span>فلوسك</span><span>الهدف <b class="num">' + DW.money(t) + '</b></span></h4>' +
      '<div class="mbal">' + chipIc() + '<b class="num">' + DW.money(me.money) + '</b></div>' +
      '<div class="bar"><b style="width:' + Math.min(100, me.money / t * 100).toFixed(1) + '%;background:var(--gold)"></b></div>' +
      (M.cat ? '<div class="mcat">يدك: <b>' + DW.madaqCat(M.cat) + '</b></div>' : '') + '</div>';
  }
  function madaqResultHTML(st) {
    var R0 = st.madaq && st.madaq.result;
    if (!R0) return '<div hidden></div>';
    return '<div class="mres"><span>' + esc(R0.text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') + '</span>' +
      (R0.bonus ? '<span class="mbonus">' + ic('i-star') + 'الديوانية ضاعفت ربحك <b class="num">+' + DW.money(R0.bonus) + '</b></span>' : '') + '</div>';
  }
  // a layer on a table (mount) or, given a host that is not a table (home / how-to), straight into that host
  function layer(kind, html, host) {
    if (host && !host.querySelector('.tbl') && !host.classList.contains('tbl')) {
      var old = host.querySelector('[data-layer="' + kind + '"]'); if (old) old.parentNode.removeChild(old);
      host.insertAdjacentHTML('beforeend', html); var el = host.lastElementChild; el.setAttribute('data-layer', kind); return el;
    }
    return mount(kind, html, host);
  }
  function closeLayer(el, kind) { if (el.getAttribute('data-layer')) { if (el.parentNode) el.parentNode.removeChild(el); } else DW.ui.hide(kind); }
  // amount field: digits only, shown with commas; − / + step; clamped
  function amtHTML(v, cls) { return '<span class="mstep ' + (cls || '') + '"><button data-s="-">−</button><input class="num" inputmode="numeric" value="' + DW.money(v) + '"><button data-s="+">+</button></span>'; }
  function amtVal(box) { return +(box.querySelector('input').value.replace(/[^\d]/g, '')) || 0; }
  function amtBind(box, min, max, step) {
    var inp = box.querySelector('input');
    function set(v) { v = Math.max(min, Math.min(max, Math.round(v / 1000) * 1000)); inp.value = DW.money(v); }
    box.addEventListener('click', function (e) { var b = e.target.closest('[data-s]'); if (b) set(amtVal(box) + (b.getAttribute('data-s') === '+' ? step : -step)); });
    inp.addEventListener('change', function () { set(amtVal(box)); });
    return set;
  }

  /* «ترتيب القوة»: the hand ladder with real cards, strongest first; myCat lights my row («يدك»). host = a table root (default) or any element. */
  DW.ui.showLadder = function (myCat, onClose, host) {
    var h = '<div class="ov ladder-ov"><div class="sheet mladder-sheet"><button class="btn-icon mclose" data-a="close">' + ic('i-close') + '</button><h2>ترتيب القوة</h2><p class="msub">من الأقوى للأضعف · كل يد 4 أوراق</p><ol class="mlad">';
    DW.MADAQ_LADDER.forEach(function (r, i) {
      h += '<li class="' + (r.id === myCat ? 'mine' : '') + '"><span class="rk num">' + (i + 1) + '</span><span class="nm">' + r.name + (r.id === myCat ? '<em>يدك</em>' : '') + '</span><span class="pjf">' + r.ex.map(function (c) { return img(c); }).join('') + '</span></li>';
    });
    var el = layer('ladder', h + '</ol></div></div>', host);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="close"]') || e.target === el) { closeLayer(el, 'ladder'); if (onClose) onClose(); } });
    var mine = el.querySelector('li.mine'), ol = el.querySelector('.mlad');   // scroll only the list (scrollIntoView also shifts the screen)
    if (mine) ol.scrollTop = Math.max(0, mine.offsetTop - ol.offsetTop - ol.clientHeight / 2 + mine.offsetHeight / 2);
    return el;
  };

  /* «كيف تلعب؟»: each game's rules in short (from RULES-*.md, the owner's own choices). kind = kout|baloot|hand|liar|madaq.
     host = a table root or any screen element (home / mode picker). «مداقش» gets a button to «ترتيب القوة». */
  var RULES = {
    kout: ['الكوت', [
      ['الهدف', 'فريقين، والخوي مقابلك (بو أربعة) أو بين خصمين (بو ستة). أول فريق يوصل **101** يفوز، أو **51** والخصم على صفر.'],
      ['الطلب', 'كل واحد يتكلم مرة وحدة: **باب (5)**، 6، 7، 8، **بوان (9 = كل اللمّات)**، أو **طاف**. إذا الكل طاف، الموزّع **ملزوم** يطلب.'],
      ['الحكم', 'صاحب أعلى طلب يختار الحكم ويفتح. الأقوى: **الجوكر الأحمر**، آص الحكم، **الجوكر الأسود**، وبعدها باقي الحكم.'],
      ['اللعب', 'نزّل من الشكل المطلوب إذا عندك. ما عندك؟ اقطع بحكم أو ارمِ أي ورقة. الجوكر ينرمى أي وقت، بس **الفتح فيه** بس إذا طلبتوا 8 (الأحمر) أو بوان، أو طاحت آص وشايب وبنت وولد الحكم.'],
      ['الحساب', 'جبت طلبك؟ تاخذه (البوان **36**). انكسر؟ الخصم ياخذ **الضعف**. الملزوم 5 بالحالتين. البوان كامل = **كوّت!**'],
      ['الغش والكشف', 'تقدر تنزّل أي ورقة… بس إذا الخصم **كشفك** بدليل، فريقك يخسر الجولة. والكشف الغلط يخسّر فريق اللي كشف.']]],
    baloot: ['البلوت', [
      ['الهدف', 'فريقين، والخوي مقابلك. 32 ورقة (من 7 للإكه). أول فريق يوصل **152** وهو الأعلى يفوز.'],
      ['الشراء', 'تنكشف ورقة **المشترى**. بالدور: **حكم** (الحكم نوعها)، **صن** (بلا حكم، ويغلب الحكم)، **أشكل** (صن وخويك ياخذ الورقة)، أو **بس**. إذا الكل قال بس فيه دور **ثاني**.'],
      ['الدبل', 'بعد الشراء على أول 5 ورقات: **دبل** ×2، ثري ×3، فور ×4، و**قهوة** = اللي يفوز بالجولة يفوز بالصكّة. الصن دبل وحدة بس.'],
      ['اللعب', 'اتبع النوع. بالحكم إذا ما عندك النوع لازم تقطع وتعلّي على الخصم إذا تقدر، إلا إذا خويك ماسك اللمّة بإكه أو قال **«إكّة»**.'],
      ['المشاريع', '**سرا** (3 متتالية)، **خمسين** (4)، **مية** (5 متتالية أو 4 متشابهة)، **أربعمية** (4 إكك بالصن)، و**بلوت** (شايب وبنت الحكم). تنعلن بأول لمّة في دورك.'],
      ['الحساب', 'الأبناط تصير نقاط من **16** بالحكم و**26** بالصن. المشتري إذا خسر ياخذ صفر والخصم ياخذ الكل. ثمان لمّات لفريق = **كبوت**.'],
      ['الغش والكشف', 'مثل الكوت: تقدر تغش باللعب، والخصم يكشفك بدليل فتخسرون الجولة. والكشف الغلط يخسّر اللي كشف.']]],
    hand: ['الهند', [
      ['الهدف', 'من 2 إلى 6 لاعبين أو شراكة 2 ضد 2، بكوتشينتين وجوكرين. بعد آخر جولة **الأقل نقاط يفوز**.'],
      ['دورك', '**اسحب** من الكومة أو خذ ورقة الأرض (بس إذا نزّلتها بنفس الدور في مجموعة جديدة)، **نزّل** لو تبي، وبعدين **ارمِ** ورقة.'],
      ['المجموعات', '**سلسلة** 3 أوراق أو أكثر متتالية من نفس النوع، أو **ثلاثية / رباعية** نفس الرقم من أنواع مختلفة. جوكر واحد بس في المجموعة.'],
      ['النزول الأول', 'يحتاج **51** أو أكثر، واللي بعده لازم ينزل أكثر من آخر نزول أول (أو «51 للكل»). بعدها تنزّل وتضيف على أي مجموعة.'],
      ['الخلاص', 'تخلص = **−30**. و**«هند»** (تنزّل يدك كلها مرة وحدة بدون ما نزلت قبل) = **−60** والحساب كله يتضاعف.'],
      ['الحساب', 'اللي نازل يتحسب عليه ورقه (الإكه 11، الجوكر 15)، واللي ما نزل **+100**. ما في غش بالهند.']]],
    liar: ['الكذّاب', [
      ['الهدف', 'من 2 إلى 6 لاعبين، وكل واحد عنده **مسدسه**: 6 خانات وطلقة وحدة. **آخر واحد صامد يفوز**.'],
      ['الجولة', 'كل لاعب ياخذ 5 أوراق من (آص، شايب، بنت، ولد + جوكرين)، وتنقلب **ورقة الطاولة**. الجوكر دايماً ينحسب ورقة الطاولة.'],
      ['دورك', 'نزّل من **1 إلى 3 أوراق مقلوبة** وقل إنها ورقة الطاولة — صدق أو كذب.'],
      ['«كذّاب!»', 'اللي بعدك يا يكمّل يا يصيح **«كذّاب!»** على آخر لعبة. فيها ورقة غلط؟ صاحبها يسحب الزناد. كلها صادقة؟ اللي صاح يسحب.'],
      ['المسدس', 'كل سحبة تقدّم خانة، والمسدس **ما يندار أبد**، يعني الخطر يكبر كل مرة. **طقّ** = تكمّل، والطلقة = تطلع.']]],
    madaq: ['مداقش', [
      ['الهدف', 'كل واحد يبدأ بـ **100,000**. أول واحد يوصل الهدف (من 1 إلى 5 مليون) يفوز.'],
      ['الجولة', '4 أوراق مقلوبة لكل لاعب. بالدور كل واحد **يدش** بمبلغ (أو أول إن) أو **ما يدش**.'],
      ['صاحب الجلسة', 'أعلى دشّة تمسك الجلسة: يعرض على الباقين فلوس **من جيبه** عشان ينسحبون، وهم يقبلون أو يرفضون أو يفاوضون.'],
      ['الكشف', 'اللي رفض يكشف معه، والأقوى ياخذ اللي في النص، **والديوانية تضاعف ربحه**. التعادل يتقاسمون.'],
      ['القرض', 'خلصت فلوسك؟ اطلب قرض من ربعك، وهو بعدين يطالبك أو يسامحك. إذا ما أحد أقرضك تطلع وتنتظر.']]]
  };
  DW.ui.RULES = RULES;
  DW.ui.showRules = function (kind, host) {
    var R = RULES[kind] || RULES.kout, h = '<div class="ov ladder-ov rules-ov"><div class="sheet mladder-sheet rules-sheet"><button class="btn-icon mclose" data-a="close" aria-label="سكّر">' + ic('i-close') + '</button>' +
      '<h2>كيف تلعب ' + R[0] + '؟</h2><p class="msub">القوانين باختصار</p><ol class="mlad rules">';
    R[1].forEach(function (r, i) {
      h += '<li><span class="rk num">' + (i + 1) + '</span><div class="rx"><b class="rt">' + r[0] + '</b><p>' + esc(r[1]).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>') + '</p></div></li>';
    });
    h += '</ol>' + (kind === 'madaq' ? '<div class="cta"><button class="btn btn-felt btn-block" data-a="ladder">' + ic('i-star') + 'ترتيب القوة</button></div>' : '') + '</div></div>';
    var el = layer('rules', h, host);
    el.addEventListener('click', function (e) {
      if (e.target.closest('[data-a="ladder"]')) { closeLayer(el, 'rules'); DW.ui.showLadder(null, null, host); return; }
      if (e.target.closest('[data-a="close"]') || e.target === el) closeLayer(el, 'rules');
    });
    return el;
  };

  /* «سلسلة الليلة»: match wins in this browser session, for this game and these players (kept across «قيم ثاني»).
     names = real names by table seat; groups = [{label, seats:[..], mine?}] (a team or one player); won = index of the winning
     group (recorded once), or null to only read. Returns [{label, n, mine}] for the over sheets (data.series). */
  DW.ui.series = function (kind, names, groups, won) {
    var k = 'dw.series.' + kind + '.' + names.slice().sort().join('|'), t = {};
    function key(g) { return g.seats.map(function (s) { return names[s]; }).sort().join('+'); }
    try { t = JSON.parse(window.sessionStorage.getItem(k)) || {}; } catch (e) { t = {}; }
    if (won != null && groups[won]) { var w = key(groups[won]); t[w] = (t[w] || 0) + 1; try { window.sessionStorage.setItem(k, JSON.stringify(t)); } catch (e) { } }
    return groups.map(function (g) { return { label: g.label, n: t[key(g)] || 0, mine: !!g.mine }; });
  };
  function seriesHTML(rows) {
    if (!rows || !rows.length) return '';
    var top = Math.max.apply(null, rows.map(function (r) { return r.n; }));
    return '<div class="series" style="position:relative"><span class="sk">' + ic('i-crown') + 'سلسلة الليلة</span>' + rows.slice().sort(function (a, b) { return b.n - a.n; }).map(function (r) {
      return '<span class="sr' + (r.mine ? ' me' : '') + (r.n && r.n === top ? ' lead' : '') + '"><span class="nm">' + esc(r.label) + '</span><b class="num">' + r.n + '</b></span>';
    }).join('') + '</div>';
  }
  // match stats for the team games: rows = [[label, us, them], ...]
  function statsHTML(rows) {
    if (!rows || !rows.length) return '';
    return '<div class="tally mstats" style="position:relative"><span></span><span class="h us">لنا</span><span class="h them">لهم</span>' + rows.map(function (r) {
      return '<span class="k">' + esc(r[0]) + '</span><span class="v num">' + r[1] + '</span><span class="v num">' + r[2] + '</span>';
    }).join('') + '</div>';
  }

  /* Entering: data = {balance, min:1000, amount?, high:{seat, amount}|null, cat}. onEnter(amount) for «دش», onSkip() for «ما أدش».
     Slider + quick chips (1K 5K 10K 50K 100K set the amount) + «أول إن» (everything). A bar drains to state.turnDeadline. */
  DW.ui.showEnter = function (data, onEnter, onSkip, root) {
    var st = DW.ui.state, max = data.balance, min = Math.min(max, data.min || 1000), v = Math.min(max, Math.max(min, data.amount || (data.high ? data.high.amount : 10000)));
    var cb = once(function (x) { DW.ui.hide('enter'); if (x === 'skip') { if (onSkip) onSkip(); } else if (onEnter) onEnter(x); });
    var tf = turnFrac(st), left = ((st.turnTime || 20) * tf).toFixed(2);
    var h = '<div class="dock menter">' + (st.turnDeadline || st.turnLeft != null ? '<div class="dock-timer"><b style="--f0:' + tf.toFixed(3) + ';animation-duration:' + left + 's"></b></div>' : '') +
      '<div class="dock-head"><h3>تدش؟</h3>' + (data.cat ? '<span class="mcatp">يدك: <b>' + DW.madaqCat(data.cat) + '</b></span>' : '') + '<span class="grow"></span><span class="sub">' +
      (data.high ? 'أعلى دشّة <b class="num">' + DW.money(data.high.amount) + '</b> · ' + esc(seatName(st, data.high.seat)) : 'ما أحد دش للحين') + '</span></div>' +
      '<div class="mamt"><b class="num" data-v>' + DW.money(v) + '</b><small>من <span class="num">' + DW.money(max) + '</span></small></div>' +
      '<input class="mrange" type="range" min="' + min + '" max="' + max + '" step="1000" value="' + v + '">' +
      '<div class="mquick">' + [1000, 5000, 10000, 50000, 100000].map(function (q) { return '<button data-q="' + q + '"' + (q > max ? ' disabled' : '') + '>' + DW.moneyShort(q) + '</button>'; }).join('') +
      '<button data-q="all" class="allin">أول إن</button></div>' +
      '<div class="macts"><button class="btn btn-ghost" data-a="skip">ما أدش</button><button class="btn btn-gold" data-a="enter">' + chipIc() + 'دش <span class="num" data-v2>' + DW.money(v) + '</span></button></div></div>';
    var el = mount('enter', h, root), rng = el.querySelector('.mrange');
    function set(x) {
      v = Math.max(min, Math.min(max, x)); rng.value = v; rng.style.setProperty('--p', ((v - min) / Math.max(1, max - min) * 100).toFixed(1) + '%');
      el.querySelector('[data-v]').textContent = DW.money(v); el.querySelector('[data-v2]').textContent = DW.money(v);
      el.querySelectorAll('[data-q]').forEach(function (b) { b.classList.toggle('on', b.getAttribute('data-q') === 'all' ? v === max : +b.getAttribute('data-q') === v); });
    }
    rng.addEventListener('input', function () { set(+rng.value); });
    el.addEventListener('click', function (e) {
      var q = e.target.closest('[data-q]'); if (q && !q.disabled) set(q.getAttribute('data-q') === 'all' ? max : +q.getAttribute('data-q'));
      var a = e.target.closest('[data-a]'); if (a) cb(a.getAttribute('data-a') === 'skip' ? 'skip' : v);
    });
    set(v); return el;
  };

  /* The boss's table: data = {balance, rows:[{seat, entry, offer?, counter?, state:'open'|'sent'|'countered'|'accepted'|'refused',
       history:[{by:'me'|'him', kind:'offer'|'counter'|'refuse'|'accept', amount}]}]}
     cb = {offer(seat, amount), accept(seat) (take his counter), reveal() («نكشف»)}. Offers are paid from the boss's own balance.
     The layer stays open while haggling: call it again with new data to update it. «نكشف» closes it. */
  DW.ui.showHaggle = function (data, cb, root) {
    var st = DW.ui.state, K = { offer: 'عرضت', counter: 'طلب', refuse: 'رفض', accept: 'قبل' };
    var h = '<div class="ov mhag-ov"><div class="sheet mhag"><div class="mhag-head"><span class="crown">' + ic('i-crown') + '</span><div><h2>صاحب الجلسة</h2><p>اعرض على الداشّين ينسحبون — العرض من فلوسك</p></div>' +
      '<span class="grow"></span><span class="mbal-s">فلوسك ' + chipIc() + '<b class="num">' + DW.money(data.balance) + '</b></span></div><div class="mrows">';
    data.rows.forEach(function (r) {
      var p = st.players[r.seat];
      var hist = (r.history || []).slice(-3).map(function (x) { return '<span class="hx ' + x.by + ' ' + x.kind + '">' + K[x.kind] + (x.amount ? ' <b class="num">' + DW.moneyShort(x.amount) + '</b>' : '') + '</span>'; }).join('<i class="hsep"></i>');
      h += '<div class="mrow s-' + r.state + '" data-seat="' + r.seat + '">' + avatar(p) + '<div class="who"><b>' + esc(seatName(st, r.seat)) + '</b><span>دش <span class="num">' + DW.money(r.entry) + '</span></span></div>' +
        '<div class="hist">' + (hist || '<span class="hx none">ما عرضت عليه للحين</span>') + '</div><div class="act">';
      if (r.state === 'accepted') h += '<span class="mok">' + ic('i-check') + 'انسحب بـ <b class="num">' + DW.money(r.offer) + '</b></span>';
      else if (r.state === 'refused') h += '<span class="mno">رفض — يكشف معك</span>';
      else {
        if (r.state === 'countered') h += '<button class="btn btn-gold btn-sm" data-a="accept">قبول <span class="num">' + DW.money(r.counter) + '</span></button>';
        h += amtHTML(r.offer || Math.round(r.entry * 1.2 / 1000) * 1000) + '<button class="btn btn-felt btn-sm" data-a="offer"' + (r.state === 'sent' ? ' disabled' : '') + '>' + (r.state === 'sent' ? 'بانتظاره…' : 'أرسل') + '</button>';
      }
      h += '</div></div>';
    });
    h += '</div><div class="mhag-foot"><span class="note">اللي ما انسحب يكشف ورقه معك</span><button class="btn btn-gold" data-a="reveal">' + ic('i-cards') + 'نكشف</button></div></div></div>';
    var el = mount('haggle', h, root);
    el.querySelectorAll('.mrow .mstep').forEach(function (b) { amtBind(b, 1000, data.balance, 5000); });
    el.addEventListener('click', function (e) {
      var a = e.target.closest('[data-a]'); if (!a || a.disabled) return;
      var row = e.target.closest('.mrow'), seat = row ? +row.getAttribute('data-seat') : null, k = a.getAttribute('data-a');
      if (k === 'offer' && cb.offer) cb.offer(seat, amtVal(row.querySelector('.mstep')));
      if (k === 'accept' && cb.accept) cb.accept(seat);
      if (k === 'reveal') { DW.ui.hide('haggle'); if (cb.reveal) cb.reveal(); }
    });
    return el;
  };

  /* An offer to me: data = {from:seat, amount, entry (mine), history:[...]}. cb = {accept(), refuse(), counter(amount)}. */
  DW.ui.showOffer = function (data, cb, root) {
    var st = DW.ui.state, p = st.players[data.from], fire = once(function (x) { DW.ui.hide('offer'); if (cb[x.k]) cb[x.k](x.v); });
    var K = { offer: 'عرض', counter: 'طلبت', refuse: 'رفضت', accept: 'قبلت' };
    var hist = (data.history || []).slice(-3).map(function (x) { return '<span class="hx ' + x.by + ' ' + x.kind + '">' + K[x.kind] + (x.amount ? ' <b class="num">' + DW.moneyShort(x.amount) + '</b>' : '') + '</span>'; }).join('<i class="hsep"></i>');
    var h = '<div class="dock moffer"><div class="mo-head">' + avatar(p) + '<div class="mo-t"><span class="tag tag-boss">' + ic('i-crown') + 'صاحب الجلسة</span>' +
      '<p>عرض من <b>' + esc(p.name) + '</b>: <b class="amt num">' + DW.money(data.amount) + '</b> وتنسحب</p>' +
      '<small>دشّيت بـ <span class="num">' + DW.money(data.entry) + '</span></small>' + (hist ? '<div class="hist">' + hist + '</div>' : '') + '</div></div>' +
      '<div class="mo-acts"><button class="btn btn-gold" data-a="accept">' + ic('i-check') + 'قبول</button><button class="btn btn-ghost" data-a="counter">عرض مضاد</button><button class="btn btn-red" data-a="refuse">رفض</button></div>' +
      '<div class="mo-counter"><span>اطلب</span>' + amtHTML(Math.round(data.amount * 1.5 / 1000) * 1000) + '<button class="btn btn-felt btn-sm" data-a="send">أرسل الطلب</button></div></div>';
    var el = mount('offer', h, root), box = el.querySelector('.mo-counter .mstep');
    amtBind(box, data.amount + 1000, 1e7, 5000);
    el.addEventListener('click', function (e) {
      var a = e.target.closest('[data-a]'); if (!a) return; var k = a.getAttribute('data-a');
      if (k === 'counter') { el.classList.toggle('countering'); return; }
      fire(k === 'send' ? { k: 'counter', v: amtVal(box) } : { k: k });
    });
    return el;
  };

  /* Chips flying: from a seat avatar to the pot (enter) or from the pot to winners (payout). Decoration only; done() always fires. */
  DW.madaq = {
    chips: function (root, fromEl, toEl, count, done, duration) {
      var ms = dur(duration, 460); count = Math.max(1, Math.min(8, count || 4)); var left = count;
      if (!ms || !fromEl || !toEl) { if (done) done(); return; }
      var a = fromEl.getBoundingClientRect(), b = toEl.getBoundingClientRect(), L = document.querySelector('.fly-layer');
      if (!L) { L = document.createElement('div'); L.className = 'fly-layer'; document.body.appendChild(L); }
      for (var i = 0; i < count; i++) (function (i) {
        var c = document.createElement('i'); c.className = 'mfly'; c.style.cssText = 'left:' + (a.left + a.width / 2 - 13) + 'px;top:' + (a.top + a.height / 2 - 13) + 'px';
        L.appendChild(c);
        var dx = b.left + b.width / 2 - a.left - a.width / 2 + (i % 3 - 1) * 8, dy = b.top + b.height / 2 - a.top - a.height / 2 - i * 3;
        c.animate([{ transform: 'translate(0,0) scale(.7)', opacity: 0 }, { opacity: 1, offset: .15 }, { transform: 'translate(' + dx * .5 + 'px,' + (dy * .5 - 40) + 'px) scale(1.1)', offset: .5 },
          { transform: 'translate(' + dx + 'px,' + dy + 'px) scale(.9)', opacity: 1 }], { duration: ms, delay: i * 55, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' })
          .addEventListener('finish', function () { c.remove(); if (!--left && done) done(); });
      })(i);
    },
    // events «enter» / «payout»: chips from a seat to the pot, or from the pot to each winner (split pots: several positions)
    enter: function (root, pos, amount, done) { var t = root.querySelector('.tbl') || root; DW.madaq.chips(root, t.querySelector('.seat.p' + pos + ' .av'), t.querySelector('.mpot'), Math.ceil(amount / 20000) + 1, done); },
    payout: function (root, positions, done) {
      var t = root.querySelector('.tbl') || root, pot = t.querySelector('.mpot'), left = positions.length;
      if (!left) { if (done) done(); return; }
      positions.forEach(function (pos) { DW.madaq.chips(root, pot, t.querySelector('.seat.p' + pos + ' .av'), 6, function () { if (!--left && done) done(); }); });
    }
  };

  /* Broke: «خلصت فلوسك». data = {amount (suggested loan)}. onAsk(amount) for «اطلب قرض», onWait() to sit out («ينطر»). */
  DW.ui.showBroke = function (data, onAsk, onWait, root) {
    var fire = once(function (x) { DW.ui.hide('broke'); if (x.k === 'ask') { if (onAsk) onAsk(x.v); } else if (onWait) onWait(); });
    var h = '<div class="ov"><div class="sheet mbroke"><div class="mempty">' + chipIc() + '<b class="num">0</b></div><h2>خلصت فلوسك</h2>' +
      '<p class="msub">اطلب قرض من ربعك وكمّل، أو انطر لين تخلص الجولة</p><div class="mbr-amt"><span>المبلغ</span>' + amtHTML(data.amount || 50000) + '</div>' +
      '<div class="acts"><button class="btn btn-gold" data-a="ask">' + ic('i-users') + 'اطلب قرض</button><button class="btn btn-ghost" data-a="wait">أنطر</button></div></div></div>';
    var el = mount('broke', h, root), box = el.querySelector('.mstep'); amtBind(box, 5000, 1e6, 5000);
    el.addEventListener('click', function (e) { var a = e.target.closest('[data-a]'); if (a) fire({ k: a.getAttribute('data-a'), v: amtVal(box) }); });
    return el;
  };
  /* Someone asks me for a loan: data = {from:seat, amount, balance (mine)}. onLend(amount), onNo(). */
  DW.ui.showLoanAsk = function (data, onLend, onNo, root) {
    var st = DW.ui.state, p = st.players[data.from], fire = once(function (x) { DW.ui.hide('loan'); if (x.k === 'lend') { if (onLend) onLend(x.v); } else if (onNo) onNo(); });
    var h = '<div class="dock mloan"><div class="mo-head">' + avatar(p) + '<div class="mo-t"><span class="tag tag-out">خلصت فلوسه</span><p>طلب قرض من <b>' + esc(p.name) + '</b>: <b class="amt num">' + DW.money(data.amount) + '</b></p>' +
      '<small>يرجّعها من أرباحه · فلوسك <span class="num">' + DW.money(data.balance) + '</span></small></div></div>' +
      '<div class="mo-acts">' + amtHTML(data.amount) + '<button class="btn btn-gold" data-a="lend">' + chipIc() + 'أقرضه</button><button class="btn btn-ghost" data-a="no">لا</button></div></div>';
    var el = mount('loan', h, root), box = el.querySelector('.mstep'); amtBind(box, 1000, data.balance, 5000);
    el.addEventListener('click', function (e) { var a = e.target.closest('[data-a]'); if (a && !a.closest('.mstep')) fire({ k: a.getAttribute('data-a'), v: amtVal(box) }); });
    return el;
  };
  /* Debts: data = {rows:[{debtor, lender, amount}]}. Rows where I am the lender get «طالب» / «سامح». cb = {demand(debtor), forgive(debtor), close()}. */
  DW.ui.showDebts = function (data, cb, root) {
    var st = DW.ui.state, h = '<div class="ov"><div class="sheet mdebts"><button class="btn-icon mclose" data-a="close">' + ic('i-close') + '</button><h2>الديون</h2><div class="mdl">';
    if (!data.rows.length) h += '<p class="msub">ما على أحد شي</p>';
    data.rows.forEach(function (r) {
      var mine = r.lender === st.me, me = r.debtor === st.me;
      h += '<div class="mdr' + (mine ? ' mine' : '') + (me ? ' me' : '') + '" data-d="' + r.debtor + '">' + avatar(st.players[r.debtor]) + '<span class="t">' + (me ? 'عليك لـ <b>' + esc(seatName(st, r.lender)) + '</b>' : mine ? 'لك على <b>' + esc(seatName(st, r.debtor)) + '</b>' : 'على <b>' + esc(seatName(st, r.debtor)) + '</b> لـ <b>' + esc(seatName(st, r.lender)) + '</b>') + '</span>' +
        '<b class="amt num">' + DW.money(r.amount) + '</b>' + (mine ? '<button class="btn btn-gold btn-sm" data-a="demand">طالب</button><button class="btn btn-ghost btn-sm" data-a="forgive">سامح</button>' : '') + '</div>';
    });
    var el = mount('debts', h + '</div></div></div>', root);
    el.addEventListener('click', function (e) {
      var a = e.target.closest('[data-a]'); if (!a) return; var k = a.getAttribute('data-a'), row = a.closest('.mdr');
      if (k === 'close') { DW.ui.hide('debts'); if (cb && cb.close) cb.close(); return; }
      if (cb && cb[k]) cb[k](+row.getAttribute('data-d'));
    });
    return el;
  };
  /* Match over: data = {winner:seat, target, rows:[{seat, money}]}. onAgain(), onLobby(). */
  DW.ui.showMadaqOver = function (data, onAgain, onLobby, root) {
    var st = DW.ui.state, a = once(function () { DW.ui.hide('over'); onAgain && onAgain(); }), l = once(function () { DW.ui.hide('over'); onLobby && onLobby(); });
    var w = st.players[data.winner], mine = data.winner === st.me, rows = '';
    data.rows.slice().sort(function (x, y) { return y.money - x.money; }).forEach(function (r, i) {
      rows += '<div class="lo-row' + (r.seat === data.winner ? ' top' : '') + '"><span class="rk num">' + (i + 1) + '</span>' + avatar(st.players[r.seat]) + '<span class="nm">' + esc(seatName(st, r.seat)) + '</span>' +
        '<span class="mtr"><b style="width:' + Math.min(100, r.money / data.target * 100).toFixed(1) + '%"></b></span><span class="rd num">' + DW.money(r.money) + '</span></div>';
    });
    var h = '<div class="ov over-ov"><div class="sheet over liar-over madaq-over' + (mine ? ' kout' : '') + '">' + (mine ? '<div class="burst"></div>' + confetti() : '') +
      '<div style="position:relative"><div class="lo-win">' + avatar(w) + '<span class="crown">' + ic('i-crown') + '</span></div>' +
      '<h2>' + (mine ? 'وصلت ' + DW.money(data.target) + '!' : esc(w.name) + ' أول من وصل ' + DW.money(data.target)) + '</h2><p class="lo-sub">' + (mine ? 'أول واحد يوصل الهدف — الديوانية لك' : 'الهدف راح لغيرك هالمرة') + '</p></div>' +
      '<div class="lo-list" style="position:relative">' + rows + '</div>' + seriesHTML(data.series) +
      '<div class="acts" style="position:relative"><button class="btn btn-gold" data-a="again">' + ic('i-cards') + 'قيم ثاني</button><button class="btn btn-ghost" data-a="lobby">' + ic('i-door') + 'رجوع للغرفة</button></div></div></div>';
    var el = mount('over', h, root);
    el.addEventListener('click', function (e) { if (e.target.closest('[data-a="again"]')) a(); if (e.target.closest('[data-a="lobby"]')) l(); });
    return el;
  };

  var rt; addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { document.querySelectorAll('[data-table]').forEach(DW.layoutHand); }, 60); });
})();
