// Fullscreen button for the games on the site. One <script src="../assets/fullscreen.js"> per game page.
// Hidden where the browser has no fullscreen for pages (iPhone Safari).
(function () {
  var d = document, el = d.documentElement;
  var req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req || !(d.fullscreenEnabled || d.webkitFullscreenEnabled)) return;
  var on = function () { return d.fullscreenElement || d.webkitFullscreenElement; };
  var ICON_IN = '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>';
  var ICON_OUT = '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>';
  var b = d.createElement('button');
  b.type = 'button';
  b.style.cssText = 'position:fixed;left:14px;bottom:14px;z-index:2147483647;width:40px;height:40px;display:grid;place-items:center;' +
    'padding:0;border:1px solid rgba(255,255,255,.22);border-radius:6px;background:rgba(8,8,12,.6);color:#f1efeb;cursor:pointer;' +
    'opacity:.55;transition:opacity .2s;-webkit-tap-highlight-color:transparent';
  var draw = function () {
    var full = on();
    b.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (full ? ICON_OUT : ICON_IN) + '</svg>';
    b.title = full ? 'خروج من ملء الشاشة' : 'ملء الشاشة';
    b.setAttribute('aria-label', b.title);
  };
  b.onmouseenter = b.onfocus = function () { b.style.opacity = '1'; };
  b.onmouseleave = b.onblur = function () { b.style.opacity = '.55'; };
  b.onclick = function () {
    var p = on() ? (d.exitFullscreen || d.webkitExitFullscreen).call(d) : req.call(el);
    if (p && p.catch) p.catch(function () {});
    b.blur();
  };
  d.addEventListener('fullscreenchange', draw);
  d.addEventListener('webkitfullscreenchange', draw);
  draw();
  (d.body ? Promise.resolve() : new Promise(function (r) { d.addEventListener('DOMContentLoaded', r); })).then(function () { d.body.appendChild(b); });
})();
