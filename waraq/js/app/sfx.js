// Sounds: decodes window.SFX_DATA (base64 Opus, assets/sfx/sfx.js) once with Web Audio after the first user
// gesture, then DW.sfx.play(name, delayMs) picks a random variant from SFX_MAP at ±4 % playback rate.
// Volume and mute are remembered in localStorage (wrapped: storage may be blocked on file:// or private windows).
(function (root) {
  var DW = root.DW || (root.DW = {});
  var KEY = 'dw.sound', ctx = null, master = null, buffers = {}, decoded = 0, prefs = { vol: 0.8, muted: false, vib: true };
  try {
    var saved = JSON.parse(root.localStorage.getItem(KEY));
    if (saved) { prefs.vol = Math.max(0, Math.min(1, +saved.vol || 0)); prefs.muted = !!saved.muted; if (saved.vib === false) prefs.vib = false; }
  } catch (e) { /* no storage: defaults */ }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(prefs)); } catch (e) { } }
  function applyGain() { if (master) master.gain.value = prefs.muted ? 0 : prefs.vol; }

  function bytes(dataUrl) {
    var b = atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), a = new Uint8Array(b.length);
    for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
    return a.buffer;
  }
  function unlock() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!AC || !root.SFX_DATA) return;
    ctx = new AC();
    master = ctx.createGain(); master.connect(ctx.destination); applyGain();
    Object.keys(root.SFX_DATA).forEach(function (n) {
      ctx.decodeAudioData(bytes(root.SFX_DATA[n]), function (buf) { buffers[n] = buf; decoded++; },
        function () { console.warn('sfx: could not decode ' + n); });
    });
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(function (e) {
    root.addEventListener(e, unlock, { capture: true, passive: true });
  });

  function play(name, delayMs) {
    if (name === 'your_turn') buzz();
    if (!ctx || prefs.muted) return;
    var map = root.SFX_MAP || {}, list = map[name];
    if (!list) return;
    var buf = buffers[list[Math.floor(Math.random() * list.length)]];
    if (!buf) return;
    var src = ctx.createBufferSource(), g = ctx.createGain(), vol = (map._volume || {})[name];
    src.buffer = buf;
    src.playbackRate.value = 0.96 + Math.random() * 0.08;
    g.gain.value = vol == null ? 1 : vol;
    src.connect(g); g.connect(master);
    src.start(ctx.currentTime + Math.max(0, delayMs || 0) / 1000);
  }
  // «دورك» on a phone: a short buzz too (Android; iPhones have no vibrate API). Off with the setting or with mute.
  function buzz() {
    try { if (prefs.vib && !prefs.muted && root.navigator.vibrate && root.matchMedia('(pointer: coarse)').matches) root.navigator.vibrate(35); } catch (e) { }
  }
  // A looping sound (heartbeat_loop): returns stop(); a short fade so it never clicks off.
  function loop(name) {
    var map = root.SFX_MAP || {}, list = map[name], buf = list && buffers[list[0]];
    if (!ctx || prefs.muted || !buf) return function () { };
    var src = ctx.createBufferSource(), g = ctx.createGain(), vol = (map._volume || {})[name];
    src.buffer = buf; src.loop = true; g.gain.value = vol == null ? 1 : vol;
    src.connect(g); g.connect(master); src.start();
    return function () {
      try { g.gain.setTargetAtTime(0, ctx.currentTime, 0.06); src.stop(ctx.currentTime + 0.3); } catch (e) { }
    };
  }
  function duration(name) { // ms of the first variant (0 until decoded)
    var list = (root.SFX_MAP || {})[name], buf = list && buffers[list[0]];
    return buf ? buf.duration * 1000 : 0;
  }

  DW.sfx = {
    play: play, loop: loop, duration: duration, unlock: unlock,
    get volume() { return prefs.vol; }, get muted() { return prefs.muted; }, get vibrate() { return prefs.vib; },
    setVibrate: function (v) { prefs.vib = !!v; save(); },
    get decoded() { return decoded; },
    setVolume: function (v) { prefs.vol = Math.max(0, Math.min(1, v)); applyGain(); save(); },
    setMuted: function (m) { prefs.muted = !!m; applyGain(); save(); }
  };
})(window);
