// The player's name: «لاعب» + a short number until he picks one. 1..16 characters, text only (control and bidi-override
// characters out, trimmed); shown with textContent / escaped everywhere. Kept in localStorage (try/catch: file:// and
// private windows may refuse) and in memory, so a blocked storage still gives one name per visit.
(function (root) {
  var DW = root.DW || (root.DW = {}), KEY = 'dw.name', MAX = 16, cur = null;
  function clean(v) {
    var s = String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g, '').trim();
    return s.length >= 1 && s.length <= MAX ? s : null;
  }
  function save(n) { try { root.localStorage.setItem(KEY, n); } catch (e) { } }
  function name() {
    if (cur) return cur;
    try { cur = clean(root.localStorage.getItem(KEY)); } catch (e) { }
    if (!cur) { cur = 'لاعب ' + (100 + Math.floor(Math.random() * 900)); save(cur); }
    return cur;
  }
  function set(v) { var n = clean(v); if (!n) return null; cur = n; save(n); paint(); return n; }
  function paint() { // the home chip
    var b = document.querySelector('#me-pill .me-name'), a = document.querySelector('#me-pill .av');
    if (b) b.textContent = name();
    if (a) a.textContent = name().charAt(0);
  }
  // The chip opens a small editor (the same popover look as the sound settings).
  function openEdit() {
    var pop = document.getElementById('name-pop'), i = document.getElementById('name-in');
    i.value = name(); document.getElementById('name-err').textContent = '';
    pop.classList.add('on'); i.focus(); i.select();
  }
  function commit() {
    var i = document.getElementById('name-in'), n = set(i.value);
    if (!n) { document.getElementById('name-err').textContent = 'الاسم من حرف إلى 16'; return; }
    document.getElementById('name-pop').classList.remove('on');
    if (DW.sfx) DW.sfx.play('ui_click');
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('#me-pill')) { openEdit(); return; }
    if (e.target.closest('#name-save')) { commit(); return; }
    var pop = document.getElementById('name-pop');
    if (pop && pop.classList.contains('on') && !e.target.closest('#name-pop')) pop.classList.remove('on');
  });
  document.addEventListener('keydown', function (e) {
    if (e.target.id === 'name-in' && e.key === 'Enter') commit();
    if (e.target.id === 'name-in' && e.key === 'Escape') document.getElementById('name-pop').classList.remove('on');
    if (e.target.id === 'me-pill' && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openEdit(); }
  });
  DW.player = { name: name, set: set, clean: clean, MAX: MAX, paint: paint };
  if (document.readyState !== 'loading') paint(); else document.addEventListener('DOMContentLoaded', paint);
})(window);
