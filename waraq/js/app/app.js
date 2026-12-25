// App shell: home -> Kout setup -> table; sound button, volume popover. Classic script, works from file://.
(function (root) {
  var DW = root.DW, cur = null, opts = { players: 4, target: 101 }, KEY = 'dw.kout';
  try {
    var s = JSON.parse(root.localStorage.getItem(KEY));
    if (s && (s.players === 4 || s.players === 6)) opts.players = s.players;
    if (s && DW.kout.TARGETS.indexOf(s.target) >= 0) opts.target = s.target;
  } catch (e) { /* no storage */ }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(opts)); } catch (e) { } }
  // Hand (vs bots): players 2..6 or partners (2 v 2), first down Saudi rising or «51 للكل», rounds (default 5)
  var hopts = { players: 4, partners: false, firstDown: 'rising', rounds: 5 }, HKEY = 'dw.hand';
  try {
    var hs = JSON.parse(root.localStorage.getItem(HKEY));
    if (hs && hs.players >= 2 && hs.players <= 6) hopts.players = hs.players;
    if (hs) { hopts.partners = !!hs.partners; hopts.firstDown = hs.firstDown === '51' ? '51' : 'rising'; if ([3, 5, 7].indexOf(hs.rounds) >= 0) hopts.rounds = hs.rounds; }
  } catch (e) { /* no storage */ }
  function hopt(k, v) { // a seg's data-v as the option's own type
    if (k === 'partners') return v === 'true';
    if (k === 'firstDown') return v === '51' ? '51' : 'rising';
    return +v;
  }
  // «الكذّاب» (players 2..6) and «مداقش» (players 2..6, target 1M..5M), vs bots; kept like the others
  var xopts = { players: 4 }, mopts = { players: 4, target: 1000000 };
  try {
    var xs = JSON.parse(root.localStorage.getItem('dw.liar')), ms = JSON.parse(root.localStorage.getItem('dw.madaq'));
    if (xs && xs.players >= 2 && xs.players <= 6) xopts.players = xs.players;
    if (ms && ms.players >= 2 && ms.players <= 6) mopts.players = ms.players;
    if (ms && DW.madaqish.TARGETS.indexOf(ms.target) >= 0) mopts.target = ms.target;
  } catch (e) { /* no storage */ }
  function syncXSetup() {
    [].forEach.call(document.querySelectorAll('.seg[data-xopt] button'), function (b) { b.classList.toggle('on', +b.getAttribute('data-v') === xopts.players); });
    [].forEach.call(document.querySelectorAll('.seg[data-mopt] button'), function (b) { b.classList.toggle('on', +b.getAttribute('data-v') === mopts[b.parentNode.getAttribute('data-mopt')]); });
  }
  function syncHSetup() {
    if (hopts.partners) hopts.players = 4;
    [].forEach.call(document.querySelectorAll('.seg[data-hopt] button'), function (b) {
      b.classList.toggle('on', String(hopts[b.parentNode.getAttribute('data-hopt')]) === b.getAttribute('data-v'));
    });
  }

  function show(id) {
    [].forEach.call(document.querySelectorAll('.screen'), function (s) { s.classList.toggle('on', s.id === id); });
    decorate(document);
  }
  var curApi = null;
  function stopMatch() { if (cur) { curApi.stop(cur); cur = null; } }
  function home() { stopMatch(); show('home'); }
  function startBaloot(test) { // test: browser tests only ({scores, auto})
    test = test && test.auto != null ? test : undefined; // a click event is not a test
    stopMatch(); show('table'); curApi = DW.balootTable;
    cur = DW.balootTable.start(document.getElementById('table'), { test: test }, { onExit: home, onAgain: function () { startBaloot(test); } });
  }
  function startHand(test) { // test: browser tests only ({last, auto})
    test = test && test.auto != null ? test : undefined;
    stopMatch(); show('table'); curApi = DW.handTable;
    cur = DW.handTable.start(document.getElementById('table'), { players: hopts.partners ? 4 : hopts.players, partners: hopts.partners,
      firstDown: hopts.firstDown, rounds: hopts.rounds, test: test }, { onExit: home, onAgain: function () { startHand(test); } });
  }
  function startLiar(test) {
    stopMatch(); show('table'); curApi = DW.liarTable;
    cur = DW.liarTable.start(document.getElementById('table'), { players: xopts.players, test: test }, { onExit: home, onAgain: function () { startLiar(test); } });
  }
  function startMadaq(test) {
    stopMatch(); show('table'); curApi = DW.madaqishTable;
    cur = DW.madaqishTable.start(document.getElementById('table'), { players: mopts.players, target: mopts.target, test: test }, { onExit: home, onAgain: function () { startMadaq(test); } });
  }
  function startMatch(test) { // test: browser tests only ({scores, auto})
    test = test && test.auto != null ? test : undefined;
    stopMatch(); show('table'); curApi = DW.koutTable;
    cur = DW.koutTable.start(document.getElementById('table'), { players: opts.players, target: opts.target, test: test },
      { onExit: home, onAgain: function () { startMatch(test); } });
  }
  function syncSetup() {
    [].forEach.call(document.querySelectorAll('.seg[data-opt] button'), function (b) {
      b.classList.toggle('on', +b.getAttribute('data-v') === opts[b.parentNode.getAttribute('data-opt')]);
    });
  }

  // sound buttons: data-app="sound" on home/setup, data-act="sound" in the table bar (the table draws its icon from state.muted)
  var SOUND = '[data-app="sound"],[data-act="sound"]', GEAR = '[data-app="settings"],[data-act="gear"]';
  function decorate(scope) {
    [].forEach.call((scope || document).querySelectorAll(SOUND), function (b) {
      var u = b.querySelector('use'); if (u) u.setAttribute('href', DW.sfx.muted ? '#i-mute' : '#i-sound');
      b.title = DW.sfx.muted ? 'الصوت مكتوم' : 'الصوت';
    });
  }
  var pop = document.getElementById('settings'), vol = document.getElementById('vol'), mute = document.getElementById('mute'), vib = document.getElementById('vib');
  function syncPop() { vol.value = Math.round(DW.sfx.volume * 100); mute.checked = DW.sfx.muted; vib.checked = DW.sfx.vibrate; }
  vib.addEventListener('change', function () { DW.sfx.setVibrate(vib.checked); });
  vol.addEventListener('input', function () { DW.sfx.setVolume(vol.value / 100); if (DW.sfx.muted) { DW.sfx.setMuted(false); syncPop(); decorate(); } });
  vol.addEventListener('change', function () { DW.sfx.play('card_play'); });
  mute.addEventListener('change', function () { DW.sfx.setMuted(mute.checked); decorate(); });

  document.addEventListener('click', function (e) {
    if (e.target.closest(SOUND)) { DW.sfx.setMuted(!DW.sfx.muted); decorate(); syncPop(); DW.sfx.play('ui_click'); return; }
    if (e.target.closest(GEAR)) { syncPop(); pop.classList.toggle('on'); DW.sfx.play('ui_click'); return; }
    if (!e.target.closest('#settings')) pop.classList.remove('on');
    // «كيف تلعب؟»: the table bar's button (rules of the game on the table) and the «مع البوتات / مع ربعك» picker's (the picked game)
    if (e.target.closest('[data-act="rules"]')) { DW.sfx.play('ui_click'); DW.ui.showRules((DW.ui.state && DW.ui.state.kind) || 'kout', document.getElementById('table')); return; }
    if (e.target.closest('#modepick [data-mp="rules"]')) {
      var mp = document.getElementById('modepick'), g = mp.dataset.game; mp.classList.remove('on'); DW.sfx.play('ui_click');
      DW.ui.showRules(g === 'madaqish' ? 'madaq' : g, document.getElementById('home')); return;
    }
    if (e.target.closest('[data-app="baloot"]')) { DW.sfx.play('ui_click'); startBaloot(); return; }
    var go = e.target.closest('[data-go]');
    if (go) { DW.sfx.play('ui_click'); var to = go.getAttribute('data-go'); if (to === 'home') home(); else { syncSetup(); show(to); } return; }
    var seg = e.target.closest('.seg[data-opt] button');
    if (seg) { opts[seg.parentNode.getAttribute('data-opt')] = +seg.getAttribute('data-v'); save(); syncSetup(); DW.sfx.play('ui_click'); return; }
    var hseg = e.target.closest('.seg[data-hopt] button');
    if (hseg) {
      var k = hseg.parentNode.getAttribute('data-hopt'); hopts[k] = hopt(k, hseg.getAttribute('data-v'));
      if (k === 'players' && hopts.players !== 4) hopts.partners = false;
      try { root.localStorage.setItem(HKEY, JSON.stringify(hopts)); } catch (err) { }
      syncHSetup(); DW.sfx.play('ui_click'); return;
    }
    if (e.target.closest('[data-app="hstart"]')) { DW.sfx.play('ui_click'); startHand(); return; }
    var xseg = e.target.closest('.seg[data-xopt] button, .seg[data-mopt] button');
    if (xseg) {
      var xk = xseg.parentNode.getAttribute('data-xopt') || xseg.parentNode.getAttribute('data-mopt'), xo = xseg.parentNode.hasAttribute('data-xopt') ? xopts : mopts;
      xo[xk] = +xseg.getAttribute('data-v');
      try { root.localStorage.setItem('dw.liar', JSON.stringify(xopts)); root.localStorage.setItem('dw.madaq', JSON.stringify(mopts)); } catch (err) { }
      syncXSetup(); DW.sfx.play('ui_click'); return;
    }
    if (e.target.closest('[data-app="lstart"]')) { DW.sfx.play('ui_click'); startLiar(); return; }
    if (e.target.closest('[data-app="mstart"]')) { DW.sfx.play('ui_click'); startMadaq(); return; }
    if (e.target.closest('[data-app="ladder"]')) { DW.sfx.play('ui_click'); DW.ui.showLadder(null, null, e.target.closest('.screen')); return; }
    if (e.target.closest('[data-liar]')) { DW.sfx.play('ui_click'); modes(); return; }
    if (e.target.closest('[data-app="start"]')) { DW.sfx.play('ui_click'); startMatch(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') pop.classList.remove('on'); });

  syncSetup(); decorate(document);
  // CC BY: the revolver model's credit (DW.revolver.CREDIT) in the settings popover, the game's only «about» spot
  (function () {
    var c = DW.revolver && DW.revolver.CREDIT, el = document.getElementById('credits');
    if (!c || !el) return;
    el.textContent = c.ar + ' · ';
    var a = document.createElement('a'); a.href = c.license; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'الرخصة';
    var m = document.createElement('a'); m.href = c.url; m.target = '_blank'; m.rel = 'noopener'; m.textContent = 'النموذج';
    el.appendChild(m); el.appendChild(document.createTextNode(' · ')); el.appendChild(a);
  })();
  // decode all card faces while the player is still on the home screen, so the first deal never stalls on images
  (root.requestIdleCallback || function (f) { setTimeout(f, 300); })(function () { if (DW.preloadCards) DW.preloadCards(); });
  // local(game): the vs-bots path of a home tile (js/app/online.js asks «مع البوتات / مع ربعك» first)
  function local(game) {
    if (game === 'baloot') startBaloot();
    else if (game === 'hand') { syncHSetup(); show('hsetup'); }
    else if (game === 'liar' || game === 'madaqish') { syncXSetup(); show(game === 'liar' ? 'lsetup' : 'msetup'); }
    else { syncSetup(); show('setup'); }
  }
  // The «الكذّاب» tile: pick a mode («الكذّاب» / «مداقش»), then «مع البوتات / مع ربعك» as for every game
  function modes() {
    var h = document.getElementById('home');
    DW.ui.showModes(h, function (m) {
      var g = m === 'liar' ? 'liar' : 'madaqish';
      if (DW.online && DW.online.pick) DW.online.pick(g); else local(g);
    }, null, function () { // the ladder sheet stacks under the picker: the picker steps aside and comes back when the ladder closes
      var ov = h.querySelector('.modes-ov'); if (ov) ov.parentNode.removeChild(ov);
      DW.ui.showLadder(null, modes, h);
    }, { liar: true, madaq: true });
  }
  DW.app = { decorate: decorate, current: function () { return cur; }, home: home, start: startMatch, local: local, show: show,
    startLiar: startLiar, startMadaq: startMadaq, startBaloot: startBaloot, startHand: startHand }; // the test hooks reach the tables through these (opts.test)
})(window);
