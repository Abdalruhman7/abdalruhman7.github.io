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
  function startBaloot() {
    stopMatch(); show('table'); curApi = DW.balootTable;
    cur = DW.balootTable.start(document.getElementById('table'), {}, { onExit: home, onAgain: startBaloot });
  }
  function startHand() {
    stopMatch(); show('table'); curApi = DW.handTable;
    cur = DW.handTable.start(document.getElementById('table'), { players: hopts.partners ? 4 : hopts.players, partners: hopts.partners,
      firstDown: hopts.firstDown, rounds: hopts.rounds }, { onExit: home, onAgain: startHand });
  }
  function startMatch() {
    stopMatch(); show('table'); curApi = DW.koutTable;
    cur = DW.koutTable.start(document.getElementById('table'), { players: opts.players, target: opts.target },
      { onExit: home, onAgain: startMatch });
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
  var pop = document.getElementById('settings'), vol = document.getElementById('vol'), mute = document.getElementById('mute');
  function syncPop() { vol.value = Math.round(DW.sfx.volume * 100); mute.checked = DW.sfx.muted; }
  vol.addEventListener('input', function () { DW.sfx.setVolume(vol.value / 100); if (DW.sfx.muted) { DW.sfx.setMuted(false); syncPop(); decorate(); } });
  vol.addEventListener('change', function () { DW.sfx.play('card_play'); });
  mute.addEventListener('change', function () { DW.sfx.setMuted(mute.checked); decorate(); });

  document.addEventListener('click', function (e) {
    if (e.target.closest(SOUND)) { DW.sfx.setMuted(!DW.sfx.muted); decorate(); syncPop(); DW.sfx.play('ui_click'); return; }
    if (e.target.closest(GEAR)) { syncPop(); pop.classList.toggle('on'); DW.sfx.play('ui_click'); return; }
    if (!e.target.closest('#settings')) pop.classList.remove('on');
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
    if (e.target.closest('[data-app="start"]')) { DW.sfx.play('ui_click'); startMatch(); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') pop.classList.remove('on'); });

  syncSetup(); decorate(document);
  // decode all card faces while the player is still on the home screen, so the first deal never stalls on images
  (root.requestIdleCallback || function (f) { setTimeout(f, 300); })(function () { if (DW.preloadCards) DW.preloadCards(); });
  // local(game): the vs-bots path of a home tile (js/app/online.js asks «مع البوتات / مع ربعك» first)
  function local(game) { if (game === 'baloot') startBaloot(); else if (game === 'hand') { syncHSetup(); show('hsetup'); } else { syncSetup(); show('setup'); } }
  DW.app = { decorate: decorate, current: function () { return cur; }, home: home, start: startMatch, local: local, show: show };
})(window);
