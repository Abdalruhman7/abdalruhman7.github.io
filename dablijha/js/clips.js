// دبلجها! the clips library (owner 2026-12-15: a clip saved in a room stays in the room and can be downloaded again).
// Every scene the room finished is kept on this device: who voiced whom, the voices themselves, and the video file once it
// was made here. js/app.js fills it from the room's blobs, so everyone in the room has the same list, also after it closes.
//   DB.clips.read(text)      -> clip | null        checks what came over the network
//   DB.clips.all()           -> Promise<[clip]>    newest first; clip = { key, code, ts, scene, who: [{ n, k, o, b }] }
//   DB.clips.put(clip, voices) · voices(key) · file(key) -> { blob, ext } · putFile(key, f)
(function (root) {
  var DB = root.DB, db = null;
  var MAX_FILES = 20; // shortcut: newest 20 video files (~40 MB each) stay; older ones are made again from the voices

  // { s: scene id or custom scene, t: time, who: [{ n: name, k: role, o: offset, b: voice blob name }] }
  function read(text) {
    var o; try { o = JSON.parse(text); } catch (e) { return null; }
    var sc = o && DB.game.scene(o.s);
    if (!sc || !Array.isArray(o.who) || !o.who.length || o.who.length > 8) return null;
    var ok = o.who.every(function (w) {
      return w && typeof w.n === 'string' && w.n.length <= 24 && sc.roles[w.k] !== undefined && typeof w.o === 'number' && w.o >= 0 && w.o <= 5 &&
        typeof w.b === 'string' && /^[\w.-]{1,40}$/.test(w.b);
    });
    return ok ? { ts: +o.t || 0, scene: sc, who: o.who.map(function (w) { return { n: w.n, k: w.k, o: w.o, b: w.b }; }) } : null;
  }

  function open() {
    return db || (db = new Promise(function (ok, fail) {
      var r = root.indexedDB.open('dablijha', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('clips', { keyPath: 'key' }); r.result.createObjectStore('voices'); r.result.createObjectStore('files'); };
      r.onsuccess = function () { ok(r.result); };
      r.onerror = function () { db = null; fail(r.error); };
    }));
  }
  // one transaction; resolves with the result of the request fn returns, once everything is written
  function tx(stores, mode, fn) {
    return open().then(function (d) {
      return new Promise(function (ok, fail) {
        var t = d.transaction(stores, mode), q = fn(t);
        t.oncomplete = function () { ok(q && q.result); };
        t.onerror = t.onabort = function () { fail(t.error); };
      });
    });
  }
  function get(store, key) { return tx([store], 'readonly', function (t) { return t.objectStore(store).get(key); }); }

  DB.clips = {
    read: read,
    all: function () {
      return tx(['clips'], 'readonly', function (t) { return t.objectStore('clips').getAll(); })
        .then(function (a) { return a.sort(function (x, y) { return y.ts - x.ts; }); });
    },
    put: function (clip, voices) {
      return tx(['clips', 'voices'], 'readwrite', function (t) { t.objectStore('clips').put(clip); t.objectStore('voices').put(voices, clip.key); });
    },
    voices: function (key) { return get('voices', key); },
    file: function (key) { return get('files', key); },
    putFile: function (key, f) {
      return tx(['files'], 'readwrite', function (t) { t.objectStore('files').put({ blob: f.blob, ext: f.ext, ts: Date.now() }, key); }).then(function () {
        return tx(['files'], 'readwrite', function (t) {
          var s = t.objectStore('files'), seen = [];
          s.openCursor().onsuccess = function (e) {
            var c = e.target.result;
            if (c) { seen.push({ key: c.key, ts: c.value.ts }); return c.continue(); }
            seen.sort(function (a, b) { return b.ts - a.ts; }).slice(MAX_FILES).forEach(function (x) { s.delete(x.key); });
          };
        });
      });
    }
  };
})(typeof window !== 'undefined' ? window : globalThis);
