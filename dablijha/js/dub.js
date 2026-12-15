// دبلجها! media: one YouTube player for the page (the official IFrame API: the clip streams from YouTube, nothing is
// downloaded), the microphone recorder, and the mixer that plays recorded voices over the muted clip.
//   DB.dub.clip(scene, { muted, onStart(t), onTime(t), onEnd() }) -> { stop() }   t = seconds after scene.a
//   DB.dub.record(scene, hooks)  -> { stop(), done: Promise<{ data, off }> }      data = 'mime,base64'
//   DB.dub.voices(datas)         -> Promise<[AudioBuffer|null]>
//   DB.dub.watch(scene, tracks, hooks) -> { stop() }                              tracks = [{ buf, off }]
// Needs http(s) or localhost: YouTube refuses to embed in a file:// page and browsers only give the mic to secure pages.
(function (root) {
  var DB = root.DB, Y = null, ready = null, onState = null, ctx = null, mic = null;
  var BITRATE = 24000; // 90 s of voice ~ 270 KB, well inside the room's 60 x 16 KB blob limit

  function load() {
    if (ready) return ready;
    ready = new Promise(function (ok, fail) {
      var t = setTimeout(function () { ready = null; fail(new Error('no-yt')); }, 15000);
      root.onYouTubeIframeAPIReady = function () {
        new root.YT.Player('yt', { width: '100%', height: '100%',
          playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, iv_load_policy: 3, cc_load_policy: 1, cc_lang_pref: 'en', origin: location.origin },
          events: {
            onReady: function (e) { clearTimeout(t); Y = e.target; ok(Y); },
            onStateChange: function (e) { if (onState) onState(e.data); },
            onError: function (e) { if (onState) onState('error:' + e.data); }
          } });
      };
      var s = document.createElement('script');
      s.src = 'https://www.youtube.com/iframe_api';
      s.onerror = function () { clearTimeout(t); ready = null; fail(new Error('no-yt')); };
      document.head.appendChild(s);
    });
    return ready;
  }
  function audio() {
    var AC = root.AudioContext || root.webkitAudioContext;
    if (!ctx) ctx = new AC();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // Plays scene.a..scene.b once. onStart fires at the first real frame with how late it is; onTime keeps going (also after
  // a stall, with playing=false while it waits).
  var current = null;
  function clip(scene, h) {
    if (current) current.stop();
    // A YouTube ad can play before the clip. The clip counts as playing only once its own time moves, so voices and
    // recordings never start on the ad; while nothing moves the video takes clicks, so the player can press «Skip».
    var me = { stopped: false }, started = false, poll = null, real = false, playing = false, t1 = scene.a, since = Date.now(), ad = false;
    function adMode(on) { if (ad !== on) { ad = on; if (DB.dub.onAd) DB.dub.onAd(on); } }
    function fire() {
      var v = Math.max(0, Y.getCurrentTime() - scene.a);
      if (!started) { started = true; if (h.onStart) h.onStart(v); }
      if (h.onPlaying) h.onPlaying(v);
    }
    function end() {
      if (me.stopped) return;
      me.stopped = true; clearInterval(poll); onState = null; current = null; adMode(false);
      try { Y.pauseVideo(); } catch (e) { }
      if (h.onEnd) h.onEnd();
    }
    me.stop = end;
    current = me;
    load().then(function () {
      if (me.stopped) return;
      onState = function (st) {
        if (typeof st === 'string') { if (h.onError) h.onError(st); return end(); }
        if (st === 1) { // playing
          if (h.muted) Y.mute(); else { Y.unMute(); Y.setVolume(100); }
          try { Y.setOption('captions', 'track', { languageCode: scene.lang === 'en' || !scene.lang ? 'en' : 'ar' }); } catch (e) { }
          playing = true;
          if (real) fire(); else t1 = Y.getCurrentTime();
        } else if (st === 3 || st === 2) { playing = false; if (started && h.onStall) h.onStall(); } // buffering / paused
        else if (st === 0) end(); // ended (endSeconds reached)
      };
      if (h.muted) Y.mute();
      Y.loadVideoById({ videoId: scene.yt, startSeconds: scene.a, endSeconds: scene.b });
      since = Date.now();
      poll = setInterval(function () {
        if (!real) {
          if (playing && Y.getCurrentTime() > t1 + 0.15) { real = true; adMode(false); fire(); }
          else if (Date.now() - since > 2500) adMode(true);
          return;
        }
        var t = Y.getCurrentTime() - scene.a;
        if (started && h.onTime) h.onTime(Math.max(0, t), (scene.b - scene.a));
        if (started && t >= scene.b - scene.a - 0.05) end();
      }, 100);
    }, function (e) { me.stopped = true; current = null; if (h.onError) h.onError(e.message); });
    return me;
  }

  function getMic() {
    if (mic && mic.active) return Promise.resolve(mic);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !root.MediaRecorder) return Promise.reject(new Error('no-mic'));
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      .then(function (s) { mic = s; return s; }, function () { throw new Error('mic-denied'); });
  }
  function mimeType() {
    var c = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm'];
    for (var i = 0; i < c.length; i++) if (root.MediaRecorder.isTypeSupported && root.MediaRecorder.isTypeSupported(c[i])) return c[i];
    return '';
  }
  function toText(blob) {
    return new Promise(function (ok, fail) {
      var r = new FileReader();
      r.onload = function () { var s = String(r.result), i = s.indexOf(','); ok((blob.type || 'audio/webm').split(';')[0] + ',' + s.slice(i + 1)); };
      r.onerror = fail; r.readAsDataURL(blob);
    });
  }
  // Records the mic for the length of the muted clip. hooks.onLevel(0..1) drives the meter.
  function record(scene, h) {
    var rec = null, clipC = null, meter = null, cancelled = false, fin, fail;
    var done = new Promise(function (a, b) { fin = a; fail = b; });
    DB.dub.getMic().then(function (stream) { // through DB.dub so tests can swap the mic
      if (cancelled) return fail(new Error('cancelled'));
      var ac = audio(), an = ac.createAnalyser(), src = ac.createMediaStreamSource(stream), buf = new Uint8Array(256);
      an.fftSize = 512; src.connect(an);
      meter = setInterval(function () {
        an.getByteTimeDomainData(buf); var m = 0;
        for (var i = 0; i < buf.length; i++) m = Math.max(m, Math.abs(buf[i] - 128));
        if (h.onLevel) h.onLevel(Math.min(1, m / 90));
      }, 60);
      var off = 0, chunks = [], type = mimeType();
      clipC = clip(scene, { muted: true, onTime: h.onTime, onError: function (e) { fail(new Error(e)); },
        onStart: function (t) {
          off = t;
          rec = new root.MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: BITRATE } : { audioBitsPerSecond: BITRATE });
          rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
          rec.onstop = function () {
            clearInterval(meter); src.disconnect();
            if (cancelled) return fail(new Error('cancelled'));
            toText(new Blob(chunks, { type: rec.mimeType || type || 'audio/webm' })).then(function (data) { fin({ data: data, off: off }); }, fail);
          };
          rec.start(1000);
          if (h.onStart) h.onStart();
        },
        onEnd: function () { if (rec && rec.state !== 'inactive') rec.stop(); else { clearInterval(meter); if (!rec) fail(new Error('cancelled')); } }
      });
    }, fail);
    return { done: done, stop: function (cancel) { cancelled = !!cancel; if (clipC) clipC.stop(); else { cancelled = true; fail(new Error('cancelled')); } } };
  }

  function voices(datas) {
    var ac = audio();
    return Promise.all(datas.map(function (d) {
      if (!d) return null;
      var bin = atob(d.slice(d.indexOf(',') + 1)), u = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return new Promise(function (ok) {
        var p = ac.decodeAudioData(u.buffer, ok, function () { ok(null); });
        if (p && p.then) p.then(ok, function () { ok(null); });
      });
    }));
  }
  // The clip muted, every voice started at its own offset. A stall stops the voices; playing again puts them back in step.
  function watch(scene, tracks, h) {
    var ac = audio(), out = ac.createGain(), live = [];
    out.gain.value = 1.4; out.connect(ac.destination); if (h.tap) out.connect(h.tap);
    function hush() { live.forEach(function (s) { try { s.stop(); } catch (e) { } }); live = []; }
    function from(v) {
      hush();
      var t0 = ac.currentTime + 0.05;
      tracks.forEach(function (tr) {
        if (!tr || !tr.buf) return;
        var at = tr.off - v, s = ac.createBufferSource();
        s.buffer = tr.buf; s.connect(out);
        if (at >= 0) s.start(t0 + at); else if (-at < tr.buf.duration) s.start(t0, -at); else return;
        live.push(s);
      });
    }
    var c = clip(scene, { muted: true, onStart: h.onStart, onPlaying: from, onStall: hush, onTime: h.onTime, onError: h.onError,
      onEnd: function () { hush(); out.disconnect(); if (h.onEnd) h.onEnd(); } });
    return { stop: function () { c.stop(); } };
  }

  // Saves the scene with the voices as a video file. The clip streams from YouTube and is never downloaded, so the browser
  // records what this tab shows (it asks the player to share «this tab»), cut to the video box when the browser can
  // (Region Capture: Chrome/Edge), with the voices taken straight from the mixer. -> { stop(), done: Promise<{ blob, ext }> }
  function save(scene, tracks, el, h) {
    var md = navigator.mediaDevices, fin, fail, rec = null, w = null, s = null, stopped = false;
    var done = new Promise(function (a, b) { fin = a; fail = b; });
    if (!md || !md.getDisplayMedia || !root.MediaRecorder) { fail(new Error('no-save')); return { stop: function () { }, done: done }; }
    md.getDisplayMedia({ video: { displaySurface: 'browser', frameRate: 30 }, audio: false, preferCurrentTab: true,
      selfBrowserSurface: 'include', surfaceSwitching: 'exclude' }).then(function (st) {
      s = st;
      var v = s.getVideoTracks()[0];
      return root.CropTarget && v.cropTo ? root.CropTarget.fromElement(el).then(function (ct) { return v.cropTo(ct); }).catch(function () { }) : null;
    }, function () { throw new Error('save-denied'); }).then(function () {
      if (stopped) { s.getTracks().forEach(function (t) { t.stop(); }); throw new Error('cancelled'); }
      var ac = audio(), dest = ac.createMediaStreamDestination(), chunks = [];
      var types = ['video/mp4;codecs=avc3,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'], type = '';
      for (var i = 0; i < types.length; i++) if (root.MediaRecorder.isTypeSupported(types[i])) { type = types[i]; break; }
      rec = new root.MediaRecorder(new MediaStream([s.getVideoTracks()[0], dest.stream.getAudioTracks()[0]]),
        type ? { mimeType: type, videoBitsPerSecond: 4000000 } : {});
      rec.ondataavailable = function (e) { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = function () {
        s.getTracks().forEach(function (t) { t.stop(); });
        var mt = rec.mimeType || type || 'video/webm';
        if (!chunks.length) return fail(new Error('cancelled'));
        fin({ blob: new Blob(chunks, { type: mt }), ext: mt.indexOf('mp4') >= 0 ? 'mp4' : 'webm', cut: stopped }); // cut = stopped half-way
      };
      s.getVideoTracks()[0].onended = function () { stopped = true; if (w) w.stop(); }; // player pressed the browser's «stop sharing»
      w = watch(scene, tracks, { tap: dest, onTime: h.onTime, onError: h.onError,
        onStart: function () { if (rec.state === 'inactive') rec.start(1000); },
        onEnd: function () { setTimeout(function () { if (rec.state !== 'inactive') rec.stop(); else rec.onstop(); }, 400); } });
    }).catch(fail);
    return { done: done, stop: function () { stopped = true; if (w) w.stop(); } };
  }

  DB.dub = { load: load, clip: clip, record: record, voices: voices, watch: watch, save: save, getMic: getMic,
    stopAll: function () { if (current) current.stop(); } };
})(typeof window !== 'undefined' ? window : globalThis);
