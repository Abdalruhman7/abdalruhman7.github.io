// Copied from لقطها! (itself from ديوانية الورق) for دبلجها!: changes marked «دبلجها» (own topics and storage keys, voice blobs). Online rooms over a public MQTT broker. The host's browser is authoritative: it runs the
// engine and the bots; clients only send intents and draw the snapshots they get. API and protocol: js/net/README.md.
// Needs (loaded before): js/core/rng.js, engine-api.js, bot.js, the game files, js/net/crypto.js, js/vendor/mqtt.min.js.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var net = DW.net || (DW.net = {});
  var X = net.crypto;

  // Free public brokers, no uptime promise, so never just one. The host takes the first that passes a retained-message
  // self-test and the room code's first letter says which (slot = letter index % 8). APPEND ONLY: reordering the list
  // sends joiners of a live room to the wrong broker. shortcut: public brokers, move to a paid one if all keep failing.
  // checked 2026-12-04 with tests/net/brokers.mjs: mosquitto OK 2.1 s, hivemq OK 2.3 s, emqx connects but drops
  // retained (kept last in case it recovers), mqtt-dashboard.com = HiveMQ under another name (OK 1.3 s)
  var BROKERS = ['wss://test.mosquitto.org:8081/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://broker.emqx.io:8084/mqtt',
    'wss://mqtt-dashboard.com:8884/mqtt'];
  var SLOTS = 8;
  var ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
  var MAX_MSG = 32 * 1024, MAX_MOVE = 2048, MAX_PLAYERS = 12, NAME_MAX = 24, CHAT_MAX = 200, RENAME_MAX = 16;
  var TIMING = { hb: 4000, offline: 12000, takeover: 20000, hostWait: 90000, botDelay: 700, chatGap: 1000,
    claim: 1500, join: 20000, helloRetry: 3000, sync: 1500, connect: 12000, probe: 4000 };
  // { brokers: [url...], broker: one url that overrides the list (tests), timing, transport(opts, url), storage, bot, publicView }
  var cfg = net.config || (net.config = {});
  function brokers() { return cfg.broker ? [cfg.broker] : (cfg.brokers || BROKERS).slice(0, SLOTS); }

  function T(k) { return (cfg.timing && cfg.timing[k] != null) ? cfg.timing[k] : TIMING[k]; }
  function now() { return Date.now(); }
  function isInt(n, lo, hi) { return typeof n === 'number' && n % 1 === 0 && n >= lo && n <= hi; }
  function isObj(o) { return !!o && typeof o === 'object' && !Array.isArray(o); }
  function parse(s) { try { return JSON.parse(s); } catch (e) { return null; } }
  function asText(p) { // mqtt.js hands Buffers; size is checked before decoding
    if (typeof p === 'string') return p.length > MAX_MSG ? null : p;
    if (!p || typeof p.length !== 'number' || p.length > MAX_MSG) return null;
    try { return X.td.decode(p); } catch (e) { return null; }
  }
  // Text only: control and bidi-override characters out (UI renders it with textContent, never as HTML).
  function clean(s, max, cut) {
    if (typeof s !== 'string') return null;
    s = s.replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, '').trim();
    if (cut && s.length > max) s = s.slice(0, max).trim();
    return s && s.length <= max ? s : null;
  }
  function normalizeCode(c) {
    if (typeof c !== 'string') return null;
    c = c.toUpperCase().replace(/[\s-]/g, '');
    return /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{5}$/.test(c) ? c : null;
  }
  function newCode(slot) { // first letter = one of the 4 letters of that broker slot
    var r = X.rand(5), s = ALPHA[slot + SLOTS * (r[0] & 3)];
    for (var i = 1; i < 5; i++) s += ALPHA[r[i] & 31];
    return s;
  }
  function slotOf(code) { return ALPHA.indexOf(code[0]) % SLOTS; }
  function rid(n) { return X.hex(X.rand(n)); }
  function u32() { var r = X.rand(4); return ((r[0] << 24) | (r[1] << 16) | (r[2] << 8) | r[3]) >>> 0; }
  function base(code) { return X.sha256('dbl-topic|' + code).then(function (h) { return 'dbl/v1/' + X.hex(h).slice(0, 20); }); }
  function cidOf(pub) { return X.sha256(X.unb64(pub)).then(function (h) { return X.hex(h).slice(0, 16); }); }

  // localStorage can be missing or throw (private mode, blocked site data): every access is guarded.
  function store(st) { try { return st || cfg.storage || root.localStorage || null; } catch (e) { return null; } }
  function sget(k, st) { try { var s = store(st), v = s && s.getItem(k); return v ? JSON.parse(v) : null; } catch (e) { return null; } }
  function sset(k, v, st) { try { var s = store(st); if (s) s.setItem(k, JSON.stringify(v)); } catch (e) { } }
  function sdel(k, st) { try { var s = store(st); if (s) s.removeItem(k); } catch (e) { } }

  function connect(opts, url) {
    if (cfg.transport) return cfg.transport(opts, url);
    if (!root.mqtt) throw new Error('no-mqtt');
    return root.mqtt.connect(url, opts);
  }
  function onUp(mq, fn) { if (mq.connected) fn(); else mq.once('connect', fn); }
  function kill(mq) { try { if (mq) mq.end(true); } catch (e) { } }
  function emitter(o) {
    var h = {};
    o.on = function (ev, fn) { (h[ev] = h[ev] || []).push(fn); return o; };
    o.off = function (ev, fn) { h[ev] = (h[ev] || []).filter(function (f) { return f !== fn; }); return o; };
    o._emit = function (ev, d) {
      (h[ev] || []).slice().forEach(function (fn) { try { fn(d); } catch (e) { setTimeout(function () { throw e; }); } });
    };
    return o;
  }
  // دبلجها: voice recordings ride beside the game state. A blob (base64 text) is cut into chunks, each sealed with the room
  // key and retained on its own topic B/a/<name>/<i>, so a player who reconnects still gets it. room.sendBlob(name, text)
  // resolves once the broker has every chunk; room.on('blob', { name, data }) fires once per complete blob.
  // shortcut: old chunks stay retained on the public broker (sealed, behind the hashed topic); wipe them if brokers complain.
  var CHUNK = 16000, MAX_CHUNKS = 60;
  function attachBlobs(room, mq, B, Kr) {
    var got = {}, pre = B + '/a/';
    room.blobs = {}; // every complete blob so far, for a page that starts listening after they arrived
    room.sendBlob = function (name, text) {
      var n = Math.ceil(text.length / CHUNK);
      if (!/^[\w.-]{1,40}$/.test(name) || !n || n > MAX_CHUNKS) return Promise.reject(new Error('too-big'));
      var jobs = [];
      for (var i = 0; i < n; i++) (function (i, topic) {
        jobs.push(X.seal(Kr, { i: i, n: n, d: text.slice(i * CHUNK, (i + 1) * CHUNK) }, topic).then(function (e) {
          return new Promise(function (ok, fail) { mq.publish(topic, JSON.stringify(e), { qos: 1, retain: true }, function (err) { if (err) fail(err); else ok(); }); });
        }));
      })(i, pre + name + '/' + i);
      return Promise.all(jobs);
    };
    mq.on('message', function (topic, payload) {
      if (topic.indexOf(pre) !== 0) return;
      var m = topic.slice(pre.length).match(/^([\w.-]{1,40})\/(\d{1,2})$/), s = m && asText(payload), env = s && parse(s);
      if (!isObj(env) || typeof env.iv !== 'string' || typeof env.d !== 'string') return;
      X.open(Kr, env, topic).then(function (c) {
        if (!isObj(c) || !isInt(c.n, 1, MAX_CHUNKS) || c.i !== +m[2] || c.i >= c.n || typeof c.d !== 'string') return;
        var g = got[m[1]] || (got[m[1]] = { n: c.n, parts: [], have: 0 });
        if (g.done || c.n !== g.n || g.parts[c.i] != null) return;
        g.parts[c.i] = c.d;
        if (++g.have === g.n) { g.done = true; room.blobs[m[1]] = g.parts.join(''); g.parts = null; room._emit('blob', { name: m[1], data: room.blobs[m[1]] }); }
      }, function () { });
    });
    mq.subscribe(pre + '#', { qos: 1 });
  }

  // One promise chain per room: decrypting is async, but messages must be handled in arrival order.
  function queue() {
    var q = Promise.resolve();
    return function (fn) { q = q.then(fn).catch(function (e) { if (cfg.debug) console.error('[net]', e); }); return q; };
  }

  function botFor(gameId) {
    var b = DW.bot && DW.bot[gameId];
    return cfg.bot || (b && (b.medium || b.easy)) || (DW.bot && DW.bot.random);
  }
  function publicOf(game, state) {
    if (cfg.publicView) return cfg.publicView(game, state);
    if (game.publicView) return game.publicView(state);
    var v = game.view(state, 0); delete v.hand; delete v.seat; // engine rule: a view hides everything but `hand`
    return v;
  }
  function newer(at, gid, seq) { return gid > at[0] || (gid === at[0] && seq > at[1]); }
  function seatCount(o) { var n = o && o.players; return isInt(n, 2, 8) ? n : 4; } // لقطها: up to 8

  // ============================================================ host
  function startHost(H, pair, opts) {
    var game = DW.engine.games[H.game];
    var room = emitter({ code: H.code, isHost: true, pid: H.hostPid, lobby: null });
    var run = queue(), out = queue();
    var B, Kr, mq, clients = {}, live = {}, botTimer = null, callTimer = null, hbTimer = null, closed = false, newIn = [];
    var mine = { snap: [-1, -1], priv: [-1, -1, -1] }, hostMsg;
    var bot = opts.bot || botFor(H.game);

    function t(n) { return B + '/' + n; }
    function pub(topic, env, retain, qos) {
      if (!closed || topic === t('lobby')) mq.publish(topic, typeof env === 'string' ? env : JSON.stringify(env), { retain: !!retain, qos: qos == null ? 1 : qos });
    }
    function wipe(topic) { out(function () { pub(topic, '', true); }); } // queued: after any sealed copy still on its way
    function sealTo(topic, key, obj, retain, qos) { out(function () { return X.seal(key, obj, topic).then(function (e) { pub(topic, e, retain, qos); }); }); }
    function save() {
      H.ts = now();
      Object.keys(H.players).forEach(function (pid) { var p = H.players[pid], c = p.cid && clients[p.cid]; if (c) p.n = c.n; });
      sset('dbnet.host.' + H.code, H, opts.storage);
      sset('dbnet.host', { code: H.code, game: H.game, ts: H.ts }, opts.storage);
    }
    function seatOf(pid) { for (var i = 0; i < H.seats.length; i++) if (H.seats[i].pid === pid) return i; return -1; }
    function L(pid) { return live[pid] || (live[pid] = { on: pid === H.hostPid, off: now(), chat: 0 }); }
    function online(p) { return p.pid === H.hostPid || L(p.pid).on; }

    function lobby() {
      var watchers = [];
      Object.keys(H.players).forEach(function (pid) {
        var p = H.players[pid]; if (seatOf(pid) < 0) watchers.push({ pid: pid, name: p.name, online: online(p) });
      });
      return { v: 1, rev: H.rev, code: H.code, game: H.game, options: H.options, phase: H.phase, gid: H.gid, hostPid: H.hostPid,
        seats: H.seats.map(function (s, i) {
          if (s.kind === 'human') { var p = H.players[s.pid]; return { kind: 'human', pid: s.pid, name: p.name, online: online(p), bot: !!s.bot }; }
          return s.kind === 'bot' ? { kind: 'bot', name: 'بوت ' + (i + 1) } : { kind: 'empty' };
        }), watchers: watchers };
    }
    function pubLobby() {
      H.rev++; save();
      var l = room.lobby = lobby();
      sealTo(t('lobby'), Kr, l, true);
      room._emit('lobby', l);
    }
    function pubGame() {
      if (!H.state) return;
      var s = H.state, snap = { v: 1, gid: H.gid, seq: s.seq, publicState: publicOf(game, s), events: H.events || [] };
      sealTo(t('snap'), Kr, snap, true);
      if (newer(mine.snap, H.gid, s.seq)) { mine.snap = [H.gid, s.seq]; room._emit('snapshot', snap); }
      Object.keys(H.players).forEach(function (pid) {
        var p = H.players[pid], seat = seatOf(pid);
        var priv = seat >= 0 ? { v: 1, gid: H.gid, seq: s.seq, seat: seat, view: game.view(s, seat), legal: game.legalMoves(s, seat) } : null;
        if (pid === H.hostPid) {
          if (priv && (newer(mine.priv, H.gid, s.seq) || mine.priv[2] !== seat)) { mine.priv = [H.gid, s.seq, seat]; room._emit('private', priv); }
          return;
        }
        var c = p.cid && clients[p.cid]; if (!c) return;
        if (priv) { sealTo(t('p/' + p.cid), c.key, priv, true); c.priv = true; }
        else if (c.priv) { wipe(t('p/' + p.cid)); c.priv = false; } // lost its seat: wipe the old hand
      });
    }
    function direct(cid, key, obj) { sealTo(t('d/' + cid), key, obj, false); }
    function reject(cid, reason) { var c = clients[cid]; if (c) direct(cid, c.key, { t: 'reject', reason: reason, seq: H.state ? H.state.seq : -1 }); }

    function apply(seat, move) {
      var r = game.apply(H.state, seat, move);
      if (r.error) return r.error;
      H.state = r.state; H.events = r.events;
      if (game.isOver(H.state)) H.phase = 'over';
      save(); pubGame();
      if (H.phase === 'over') pubLobby();
      schedule(); scheduleCalls();
      return null;
    }
    function schedule() {
      clearTimeout(botTimer); botTimer = null;
      if (H.phase !== 'playing' || closed) return;
      var cur = game.current(H.state), s = H.seats[cur];
      if (!s || !(s.kind === 'bot' || (s.kind === 'human' && s.bot))) return;
      var seq = H.state.seq, wait = bot.delay && bot.delay(game.view(H.state, cur));
      botTimer = setTimeout(function () {
        run(function () {
          if (closed || H.phase !== 'playing' || H.state.seq !== seq) return;
          var legal = game.legalMoves(H.state, cur); if (!legal.length) return;
          var r = DW.rng.make(H.botS), mv = bot.chooseMove(game.view(H.state, cur), legal, r);
          H.botS = r.s;
          if (apply(cur, mv)) apply(cur, legal[0]); // a confused bot never stalls the table
        });
      }, wait || T('botDelay'));
    }
    // Bots' out-of-turn calls (Kout/Baloot «كشف»): one pending at a time, worked out again when the pause ends
    // (by then another call may have settled the round, or a new round may be dealt).
    function botSeats() { return H.seats.map(function (s, i) { return s.kind === 'bot' || (s.kind === 'human' && s.bot) ? i : -1; }).filter(function (i) { return i >= 0; }); }
    function scheduleCalls() {
      if (callTimer || H.phase !== 'playing' || closed || !bot.accuse) return;
      var who = botSeats().filter(function (i) { return bot.accuse(game.view(H.state, i)); })[0];
      if (who == null) return;
      callTimer = setTimeout(function () {
        run(function () {
          callTimer = null;
          if (closed || H.phase !== 'playing') return;
          var s = H.seats[who], mv = s && (s.kind === 'bot' || s.bot) && bot.accuse(game.view(H.state, who));
          if (mv && !apply(who, mv)) return; // apply() schedules the next call
          scheduleCalls();
        });
      }, (T('callDelay') || 1000) + Math.random() * 2000);
    }
    function setOnline(p, on) {
      var l = L(p.pid); if (l.on === on) return false;
      l.on = on; if (!on) l.off = now();
      var seat = seatOf(p.pid);
      if (on && seat >= 0 && H.seats[seat].bot) { H.seats[seat].bot = false; schedule(); }
      room._emit('presence', { pid: p.pid, online: on });
      return true;
    }
    function tick() {
      sealTo(t('hb'), Kr, { t: now(), gid: H.gid, seq: H.state ? H.state.seq : -1 }, false, 0);
      var changed = false, tnow = now();
      Object.keys(H.players).forEach(function (pid) {
        var p = H.players[pid]; if (pid === H.hostPid) return;
        var c = p.cid && clients[p.cid];
        if (setOnline(p, !!c && tnow - c.seen < T('offline'))) changed = true;
        var seat = seatOf(pid), l = L(pid);
        if (H.phase === 'playing' && seat >= 0 && !l.on && !H.seats[seat].bot && tnow - l.off >= T('takeover')) {
          H.seats[seat].bot = true; changed = true; schedule();
        }
      });
      if (changed) pubLobby();
    }
    function removePlayer(pid) {
      var p = H.players[pid], seat = seatOf(pid); if (!p) return;
      if (seat >= 0) H.seats[seat] = H.phase === 'lobby' ? { kind: 'empty' } : { kind: 'bot' };
      if (p.cid) { wipe(t('p/' + p.cid)); delete clients[p.cid]; }
      delete H.players[pid]; delete live[pid];
      pubLobby(); schedule();
    }

    // دبلجها: a new device waits at the door until the host lets it in (room.admit / room.refuse). Players already
    // in the room (same device id) come back without asking. Knocks the host never answers fade after 12 s of silence.
    var knocks = {}, admitted = {};
    function knockList() {
      var t0 = now();
      Object.keys(knocks).forEach(function (d) { if (t0 - knocks[d].at > 12000) delete knocks[d]; });
      return Object.keys(knocks).map(function (d) { return { dev: d, name: knocks[d].m.name }; });
    }
    room.knocks = knockList;
    room.admit = function (dev) {
      run(function () {
        var k = knocks[dev]; if (!k) return;
        delete knocks[dev]; admitted[dev] = true; hello(k.cid, k.c, k.m); room._emit('knock', knockList());
      });
    };
    room.refuse = function (dev) {
      run(function () {
        var k = knocks[dev]; if (!k) return;
        delete knocks[dev]; H.kicked.push(dev); direct(k.cid, k.c.key, { t: 'deny', reason: 'refused' }); room._emit('knock', knockList());
      });
    };
    function hello(cid, c, m) {
      var name = clean(m.name, NAME_MAX, true);
      if (typeof m.dev !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(m.dev) || !name) return;
      if (H.kicked.indexOf(m.dev) >= 0) return direct(cid, c.key, { t: 'deny', reason: 'kicked' });
      var p = null;
      Object.keys(H.players).forEach(function (pid) { if (H.players[pid].dev === m.dev && pid !== H.hostPid) p = H.players[pid]; });
      if (!p) {
        if (Object.keys(H.players).length >= MAX_PLAYERS) return direct(cid, c.key, { t: 'deny', reason: 'full' });
        if (!admitted[m.dev]) {
          var fresh = !knocks[m.dev];
          knocks[m.dev] = { cid: cid, c: c, m: { dev: m.dev, name: name }, at: now() };
          direct(cid, c.key, { t: 'wait' });
          if (fresh) room._emit('knock', knockList());
          return;
        }
        delete admitted[m.dev];
        var pid = rid(4);
        p = H.players[pid] = { pid: pid, dev: m.dev, name: name };
        if (H.phase === 'lobby') for (var i = 0; i < H.seats.length; i++) if (H.seats[i].kind === 'empty') { H.seats[i] = { kind: 'human', pid: p.pid }; break; }
      }
      if (p.cid && p.cid !== cid && clients[p.cid]) { wipe(t('p/' + p.cid)); delete clients[p.cid]; }
      p.cid = cid; p.pub = c.pub; p.name = name;
      c.pid = p.pid; clients[cid] = c;
      direct(cid, c.key, { t: 'welcome', rs: H.rs, pid: p.pid });
      setOnline(p, true);
      pubLobby(); pubGame();
    }
    function onIn(topic, payload) {
      var m = topic.slice(B.length).match(/^\/in\/([0-9a-f]{16})$/); if (!m) return;
      var cid = m[1], s = asText(payload); if (s == null) return;
      var c = clients[cid];
      if (s === 'bye') { if (c) { c.seen = 0; tick(); } return; } // last will: only a hint, heartbeats decide
      var env = parse(s);
      if (!isObj(env) || env.v !== 1 || typeof env.iv !== 'string' || typeof env.d !== 'string' || env.iv.length > 32) return;
      var ready = Promise.resolve(c);
      if (!c) {
        if (typeof env.pub !== 'string' || env.pub.length > 128) return;
        var t0 = now(); newIn = newIn.filter(function (x) { return t0 - x < 1000; });
        if (newIn.length >= 5) return; // handshake flood guard
        newIn.push(t0);
        ready = cidOf(env.pub).then(function (real) {
          if (real !== cid) return null;
          return X.importPub(env.pub).then(function (k) { return X.pairKey(pair.privateKey, k); })
            .then(function (key) { return { key: key, pub: env.pub, n: 0, seen: 0 }; });
        }).catch(function () { return null; });
      }
      return ready.then(function (c) {
        if (!c) return null;
        return X.open(c.key, env, topic).then(function (msg) { return [c, msg]; }, function () { return null; });
      }).then(function (r) {
        if (!r || closed) return;
        var c = r[0], msg = r[1], tn = now();
        if (!isObj(msg) || !isInt(msg.n, 1, 1e15) || msg.n <= c.n) return; // replays and garbage
        c.n = msg.n;
        if (msg.t === 'hello') { c.seen = tn; return hello(cid, c, msg); }
        var p = c.pid && H.players[c.pid];
        if (!clients[cid] || !p || p.cid !== cid) return;
        c.seen = tn;
        if (setOnline(p, true)) pubLobby();
        if (msg.t === 'move') {
          var seat = seatOf(p.pid);
          if (H.phase !== 'playing' || seat < 0) return reject(cid, 'not-playing');
          if (!isInt(msg.seq, 0, 1e9) || (msg.seq !== H.state.seq && !game.anySeq)) return reject(cid, 'stale'); // لقطها: everyone answers at once, the engine dedups
          if (!isObj(msg.move) || JSON.stringify(msg.move).length > MAX_MOVE) return reject(cid, 'bad');
          var err = apply(seat, msg.move); if (err) reject(cid, err);
        } else if (msg.t === 'chat') {
          chat(p, msg.text, msg.kind, cid);
        } else if (msg.t === 'name') {
          rename(p, msg.name, cid);
        } else if (msg.t === 'leave') {
          removePlayer(p.pid);
        } else if (msg.t === 'sync' && tn - (c.sync || 0) > 1000) { // a client missed a message: send the latest again
          c.sync = tn; pubGame();
        }
      });
    }
    // A player's new name: text only (same cleaning as chat), 1..16 characters, at most once per 2 s; everyone sees the lobby.
    function rename(p, name, cid) {
      var n = clean(name, RENAME_MAX), l = L(p.pid), tn = now();
      if (!n) return cid ? reject(cid, 'bad') : room._emit('error', { code: 'bad' });
      if (tn - (l.ren || 0) < 2000) return cid ? reject(cid, 'rate') : room._emit('error', { code: 'rate' });
      l.ren = tn;
      if (n !== p.name) { p.name = n; pubLobby(); }
    }
    function chat(p, text, kind, cid) {
      var l = L(p.pid), tn = now();
      if (tn - l.chat < T('chatGap')) return cid ? reject(cid, 'rate') : room._emit('error', { code: 'rate' });
      text = clean(text, CHAT_MAX);
      if (!text) return cid ? reject(cid, 'bad') : room._emit('error', { code: 'bad' });
      l.chat = tn;
      var msg = { v: 1, pid: p.pid, name: p.name, text: text, kind: kind === 'react' ? 'react' : 'text', ts: tn };
      sealTo(t('chat'), Kr, msg, false);
      room._emit('chat', msg);
    }

    // ---- host API (all calls go through the same queue as incoming messages)
    room.sendMove = function (move) {
      run(function () {
        var seat = seatOf(H.hostPid);
        var err = H.phase !== 'playing' || seat < 0 ? 'not-playing' : !isObj(move) ? 'bad' : apply(seat, move);
        if (err) room._emit('error', { code: 'rejected', reason: err, seq: H.state ? H.state.seq : -1 });
      });
    };
    room.chat = function (text, kind) { run(function () { chat(H.players[H.hostPid], text, kind); }); };
    room.rename = function (name) { run(function () { rename(H.players[H.hostPid], name); }); };
    // setSeat(seat, 'bot' | 'empty' | pid): put a bot / nobody / that player there; whoever sat there swaps or watches.
    room.setSeat = function (seat, what) {
      run(function () {
        if (!isInt(seat, 0, H.seats.length - 1)) return;
        var cur = H.seats[seat];
        if (what === 'bot') H.seats[seat] = { kind: 'bot' };
        else if (what === 'empty') { if (H.phase === 'playing') return; H.seats[seat] = { kind: 'empty' }; }
        else if (H.players[what]) {
          var from = seatOf(what); if (from === seat) return;
          H.seats[seat] = { kind: 'human', pid: what };
          if (from >= 0) H.seats[from] = cur.kind === 'empty' && H.phase === 'playing' ? { kind: 'bot' } : cur;
        } else return;
        pubLobby(); pubGame(); schedule();
      });
    };
    room.kick = function (pid) {
      run(function () {
        var p = H.players[pid]; if (!p || pid === H.hostPid) return;
        H.kicked.push(p.dev);
        var c = p.cid && clients[p.cid]; if (c) direct(p.cid, c.key, { t: 'kicked' });
        removePlayer(pid);
      });
    };
    room.setGame = function (gameId, options) {
      run(function () {
        options = options || {};
        if (H.phase === 'playing' || !DW.engine.games[gameId] || !isObj(options) || JSON.stringify(options).length > MAX_MOVE) return room._emit('error', { code: 'bad' });
        H.game = gameId; H.options = JSON.parse(JSON.stringify(options)); game = DW.engine.games[gameId];
        if (!opts.bot) bot = botFor(gameId);
        var n = seatCount(options);
        while (H.seats.length < n) H.seats.push({ kind: 'empty' });
        H.seats.length = n;
        if (seatOf(H.hostPid) < 0) { H.seats[0] = { kind: 'human', pid: H.hostPid }; }
        H.phase = 'lobby'; H.state = null;
        pubLobby();
      });
    };
    room.start = function () {
      run(function () {
        if (H.phase === 'playing') return;
        var st, o = H.options;
        if (game.openSeats) { // لقطها: no bots; every player in the room who is online plays (host first), up to the seat count
          var ps = Object.keys(H.players).filter(function (pid) { return pid !== H.hostPid && online(H.players[pid]); });
          var seats = [H.hostPid].concat(ps).slice(0, seatCount(o)).map(function (pid) { return { kind: 'human', pid: pid }; });
          o = JSON.parse(JSON.stringify(o)); o.players = seats.length;
          try { st = game.create(o, u32()); } catch (e) { return room._emit('error', { code: 'bad-options', reason: String(e.message || e) }); }
          H.seats = seats;
        } else {
          try { st = game.create(o, u32()); } catch (e) { return room._emit('error', { code: 'bad-options', reason: String(e.message || e) }); }
          H.seats = H.seats.map(function (s) { return s.kind === 'empty' ? { kind: 'bot' } : s.kind === 'human' ? { kind: 'human', pid: s.pid } : s; });
        }
        H.state = st; H.gid++; H.phase = 'playing'; H.botS = u32(); H.events = [{ type: 'start' }];
        pubLobby(); pubGame(); schedule();
      });
    };
    // Host leaving closes the room for everyone and wipes its retained messages.
    room.leave = function () {
      return run(function () {
        H.phase = 'closed'; H.rev++;
        return X.seal(Kr, lobby(), t('lobby')).then(function (e) {
          closed = true; clearTimeout(botTimer); clearTimeout(callTimer); clearInterval(hbTimer);
          pub(t('lobby'), e, false);
          ['host', 'lobby', 'snap'].forEach(function (n) { mq.publish(t(n), '', { retain: true, qos: 1 }); });
          Object.keys(clients).forEach(function (cid) { mq.publish(t('p/' + cid), '', { retain: true, qos: 1 }); });
          sdel('dbnet.host.' + H.code, opts.storage); sdel('dbnet.host', opts.storage);
          return out(function () { }).then(function () { return new Promise(function (ok) { mq.end(false, {}, ok); setTimeout(ok, 3000); }); });
        });
      });
    };
    room.seat = function () { return seatOf(H.hostPid); };
    // tab death without leave (tests, and pagehide): stop everything, keep the saved room for resumeRoom
    room._stop = function () { closed = true; clearTimeout(botTimer); clearTimeout(callTimer); clearInterval(hbTimer); };

    // ---- boot: keys, clients known from a saved room, connection
    return base(H.code).then(function (b) {
      B = b;
      return X.roomKey(H.code, H.rs);
    }).then(function (k) {
      Kr = k;
      return Promise.all(Object.keys(H.players).map(function (pid) {
        var p = H.players[pid]; if (!p.pub || !p.cid) return null;
        return X.importPub(p.pub).then(function (pk) { return X.pairKey(pair.privateKey, pk); })
          .then(function (key) { clients[p.cid] = { key: key, pub: p.pub, pid: pid, n: p.n || 0, seen: 0 }; }, function () { });
      }));
    }).then(function () { return X.pubOf(pair); }).then(function (hostPub) {
      mq = connect({ clientId: 'lqt_' + rid(8), clean: true, reconnectPeriod: 1000, connectTimeout: 8000,
        will: { topic: t('hb'), payload: 'off', qos: 0, retain: false } }, H.broker || brokers()[slotOf(H.code)]);
      hostMsg = JSON.stringify({ v: 1, pub: hostPub });
      var flood = {}, floodT = 0;
      mq.on('message', function (topic, payload) {
        if (topic.indexOf(B + '/in/') === 0) {
          // flood guard on arrival (not when handled, or a busy host would punish its own backlog): a real client sends
          // a few messages a second
          var tn = now(); if (tn - floodT > 1000) { flood = {}; floodT = tn; }
          if ((flood[topic] = (flood[topic] || 0) + 1) > 50) return;
          run(function () { return onIn(topic, payload); });
        }
        // someone overwrote our retained public key (a would-be man in the middle): put ours back
        else if (topic === t('host') && !closed && asText(payload) !== hostMsg) pub(t('host'), hostMsg, true);
      });
      function ready() {
        mq.subscribe([t('in/+'), t('host')], { qos: 1 });
        pub(t('host'), hostMsg, true);
        run(function () { pubLobby(); pubGame(); schedule(); });
      }
      mq.on('connect', ready);
      if (mq.connected) ready();
      hbTimer = setInterval(function () { run(tick); }, T('hb'));
      room._mq = mq;
      attachBlobs(room, mq, B, Kr); // دبلجها
      save();
      return room;
    });
  }

  // A broker is only good for rooms if it keeps retained messages (late joiners read the host key and the table from
  // them): publish one on a random topic, read it back on a second connection. Resolves with the first connection.
  function probe(url) {
    var topic = 'lqt/v1/probe/' + rid(8), token = rid(8), a, b, done = false, up = 0, t0 = now();
    function opts() { return { clientId: 'lqt_' + rid(8), clean: true, reconnectPeriod: 0, connectTimeout: T('connect') }; }
    return new Promise(function (ok, fail) {
      var to = setTimeout(function () { fin(new Error('no-connect')); }, T('connect'));
      function fin(err) {
        if (done) return; done = true; clearTimeout(to);
        kill(b);
        if (err) { kill(a); return fail(err); }
        a.publish(topic, '', { retain: true, qos: 1 }); // clean up our probe
        net.probes.push({ url: url, ok: true, ms: now() - t0 });
        ok(a);
      }
      function both() {
        if (++up < 2) return;
        clearTimeout(to); to = setTimeout(function () { fin(new Error('no-retained')); }, T('probe'));
        a.publish(topic, token, { retain: true, qos: 1 }, function () { b.subscribe(topic, { qos: 1 }); });
      }
      try { a = connect(opts(), url); b = connect(opts(), url); } catch (e) { return fin(e); }
      [a, b].forEach(function (c) { c.on('error', function () { }); onUp(c, both); });
      b.on('message', function (tp, p) { if (tp === topic && asText(p) === token) fin(null); });
    }).catch(function (e) { net.probes.push({ url: url, ok: false, ms: now() - t0, why: e.message }); throw e; });
  }
  // A fresh code nobody holds on this broker: no retained host key on its topic.
  function claim(mq, slot, tries) {
    var code = newCode(slot);
    return base(code).then(function (B) {
      return new Promise(function (ok) {
        var taken = false;
        function seen(topic, p) { if (topic === B + '/host' && asText(p)) taken = true; }
        mq.on('message', seen);
        mq.subscribe(B + '/host', { qos: 1 }, function () {
          setTimeout(function () { mq.removeListener('message', seen); mq.unsubscribe(B + '/host'); ok(taken); }, T('claim'));
        });
      });
    }).then(function (taken) {
      if (!taken) return code;
      if (tries >= 5) throw new Error('no-code');
      return claim(mq, slot, tries + 1);
    });
  }
  // Every broker is tried at once and the first that passes the self-test hosts the room. دبلجها 2026-12-15: one after
  // the other with 5 s each failed every time mosquitto was down and hivemq took 5.4 s to answer.
  function pickBroker(list) {
    return new Promise(function (ok, fail) {
      var left = list.length, won = false;
      function lost() {
        if (--left) return;
        var e = new Error('no-server'); e.ar = 'السيرفرات مشغولة، جرّب بعد شوي'; fail(e);
      }
      list.forEach(function (url, i) {
        probe(url).then(function (mq) {
          if (won) { kill(mq); return; }
          won = true;
          return claim(mq, i, 0).then(function (code) { kill(mq); ok({ code: code, url: url }); }, function (e) { kill(mq); won = false; throw e; });
        }).catch(lost);
      });
    });
  }

  function createRoom(o) {
    o = o || {};
    if (!X.ok) return Promise.reject(new Error('no-crypto'));
    var gameId = o.game || 'kout', options = o.options || {};
    if (!DW.engine.games[gameId]) return Promise.reject(new Error('no-game'));
    var name = clean(o.name, NAME_MAX, true) || 'صاحب الغرفة', pair;
    net.probes = [];
    return X.genPair().then(function (p) { pair = p; return pickBroker(brokers()); }).then(function (got) {
      var code = got.code;
      return X.savePair(pair).then(function (jwk) {
        var hostPid = rid(4), players = {};
        players[hostPid] = { pid: hostPid, dev: 'host', name: name };
        var seats = []; for (var i = 0; i < seatCount(options); i++) seats.push({ kind: 'empty' });
        seats[0] = { kind: 'human', pid: hostPid };
        var H = { v: 1, code: code, broker: got.url, rs: X.b64(X.rand(16)), jwk: jwk, game: gameId, options: JSON.parse(JSON.stringify(options)),
          phase: 'lobby', rev: 0, gid: 0, seats: seats, players: players, kicked: [], state: null, events: [], botS: 0, hostPid: hostPid };
        return startHost(H, pair, o);
      });
    });
  }
  // The host's tab came back (phone switched apps, page reloaded): pick the saved room up where it stopped.
  function savedRoom(st) { var s = sget('dbnet.host', st); return s && now() - s.ts < 6 * 3600e3 && sget('dbnet.host.' + s.code, st) ? s : null; }
  function resumeRoom(code, o) {
    o = o || {};
    var s = code ? { code: normalizeCode(code) } : savedRoom(o.storage);
    var H = s && s.code && sget('dbnet.host.' + s.code, o.storage);
    if (!H || H.v !== 1 || !X.ok || !DW.engine.games[H.game]) return Promise.resolve(null);
    return X.loadPair(H.jwk).then(function (pair) { return startHost(H, pair, o); });
  }

  // ============================================================ client
  function joinRoom(code, o) {
    o = o || {};
    code = normalizeCode(code);
    var url = code && brokers()[slotOf(code)];
    if (!url) return Promise.reject(new Error('bad-code'));
    if (!X.ok) return Promise.reject(new Error('no-crypto'));
    var name = clean(o.name, NAME_MAX, true) || 'لاعب';
    var devKey = 'dbnet.dev.' + code, dev = sget(devKey, o.storage);
    if (typeof dev !== 'string' || !/^[A-Za-z0-9_-]{16,64}$/.test(dev)) { dev = rid(12); sset(devKey, dev, o.storage); }
    var room = emitter({ code: code, isHost: false, pid: null, lobby: null, stats: { sync: 0, resend: 0 } });
    var run = queue(), out = queue(), B, cid, myPub, pair, Kc = null, Kr = null, mq, n = 0;
    var lastRev = -1, snapAt = [-1, -1], privAt = [-1, -1, -1], hostSeen = 0, hostUp = true, gone = false, timers = [], ended = false;
    var pending = null, lastSnapT = 0, quiet = -1, hostAt = [-1, -1], syncT = 0; // pending: the last move, sent again if the host was away when it went out

    function t(x) { return B + '/' + x; }
    function send(obj, withPub) {
      if (ended || !Kc) return;
      obj.n = ++n;
      var topic = t('in/' + cid);
      out(function () { // in n order: the host drops anything not newer than the last n it saw
        return X.seal(Kc, obj, topic).then(function (e) { if (withPub) e.pub = myPub; mq.publish(topic, JSON.stringify(e), { qos: 1 }); });
      });
    }
    function end() {
      ended = true; timers.forEach(clearInterval);
      try { mq.end(false); } catch (e) { }
    }

    return X.genPair().then(function (p) {
      pair = p; return X.pubOf(p);
    }).then(function (pb) {
      myPub = pb; return Promise.all([base(code), cidOf(pb)]);
    }).then(function (r) {
      B = r[0]; cid = r[1];
      return new Promise(function (ok, fail) {
        var joined = false, hostKeyed = false, wasUp = false, retry, waiting = false;
        var failT = setTimeout(function () { end(); fail(new Error(!wasUp ? 'no-broker' : hostKeyed ? 'no-answer' : 'no-room')); }, T('join'));
        function helloLoop() { send({ t: 'hello', dev: dev, name: name }, true); retry = setTimeout(helloLoop, T('helloRetry')); }

        function handle(topic, payload) {
          var s = asText(payload); if (s == null || ended) return;
          var key = topic.slice(B.length + 1);
          if (key === 'hb') {
            if (s === 'off') { hostSeen = Math.min(hostSeen, now() - T('offline') - 1); return watch(); }
            return Kr && X.open(Kr, parse(s) || {}, topic).then(function (m) {
              hostSeen = now();
              if (isObj(m) && isInt(m.gid, 0, 1e9) && isInt(m.seq, -1, 1e9)) hostAt = [m.gid, m.seq];
              watch();
            }, function () { });
          }
          if (!s) return; // a wiped retained message
          var env = parse(s);
          if (key === 'host') {
            if (hostKeyed || !isObj(env) || typeof env.pub !== 'string' || env.pub.length > 128) return;
            return X.importPub(env.pub).then(function (hk) { return X.pairKey(pair.privateKey, hk); }).then(function (k) {
              if (hostKeyed) return;
              hostKeyed = true; Kc = k; helloLoop();
            }, function () { });
          }
          if (!isObj(env) || typeof env.iv !== 'string' || typeof env.d !== 'string') return;
          var k = key === 'd/' + cid || key === 'p/' + cid ? Kc : Kr;
          if (!k) return;
          return X.open(k, env, topic).then(function (m) { if (isObj(m) && !ended) onMsg(key, m); }, function () { });
        }
        function onMsg(key, m) {
          if (key === 'd/' + cid) {
            if (m.t === 'welcome' && !joined && typeof m.rs === 'string' && typeof m.pid === 'string') {
              joined = true; clearTimeout(retry); clearTimeout(failT);
              room.pid = m.pid; hostSeen = now();
              return X.roomKey(code, m.rs).then(function (k) {
                Kr = k;
                mq.subscribe([t('lobby'), t('snap'), t('chat'), t('hb'), t('p/' + cid)], { qos: 1 });
                attachBlobs(room, mq, B, Kr); // دبلجها
                timers.push(setInterval(function () { send({ t: 'hb' }); watch(); }, T('hb')));
                timers.push(setInterval(resync, T('sync')));
                ok(room);
              });
            }
            if (m.t === 'wait' && !joined && !waiting) { // دبلجها: the host has to let us in
              waiting = true; clearTimeout(failT);
              failT = setTimeout(function () { end(); fail(new Error('no-answer')); }, 120000);
              if (o.onWait) o.onWait();
            }
            if (m.t === 'deny' && !joined) { clearTimeout(retry); clearTimeout(failT); end(); var why = String(m.reason); return fail(new Error(why === 'full' || why === 'refused' ? why : 'kicked')); }
            if (m.t === 'kicked') { room._emit('error', { code: 'kicked' }); return end(); }
            if (m.t === 'reject' && m.reason === 'stale' && quiet >= 0 && m.seq > quiet) return; // our repeat lost the race: fine
            if (m.t === 'reject') { pending = null; room._emit('error', { code: 'rejected', reason: String(m.reason).slice(0, 40), seq: m.seq }); }
            return;
          }
          if (key === 'lobby') {
            if (!isInt(m.rev, 0, 1e12) || m.rev <= lastRev || !Array.isArray(m.seats) || m.seats.length > MAX_PLAYERS) return; // دبلجها: was 6, dropped لقطها's 8-seat lobby
            lastRev = m.rev; room.lobby = m;
            room._emit('lobby', m);
            if (m.phase === 'closed') { room._emit('error', { code: 'closed' }); end(); }
            return;
          }
          if (key === 'snap') {
            if (!isInt(m.gid, 0, 1e9) || !isInt(m.seq, 0, 1e9) || !isObj(m.publicState) || !Array.isArray(m.events)) return;
            if (!newer(snapAt, m.gid, m.seq)) return;
            snapAt = [m.gid, m.seq]; lastSnapT = now(); pending = null; room._emit('snapshot', m);
            return;
          }
          if (key === 'p/' + cid) {
            if (!isInt(m.gid, 0, 1e9) || !isInt(m.seq, 0, 1e9) || !isObj(m.view)) return;
            if (!newer(privAt, m.gid, m.seq) && privAt[2] === m.seat) return;
            privAt = [m.gid, m.seq, m.seat]; room._emit('private', m);
            return;
          }
          if (key === 'chat') {
            var text = clean(m.text, CHAT_MAX);
            if (!text || typeof m.pid !== 'string') return;
            room._emit('chat', { pid: m.pid, name: clean(m.name, NAME_MAX, true) || '', text: text, kind: m.kind === 'react' ? 'react' : 'text', ts: m.ts });
          }
        }
        // The broker is best effort. The host's heartbeat says which seq it is at: if we are behind, or our hand and the
        // table disagree, ask for the latest again; if the host is still where our move left it, send that move once more.
        function resync() {
          var tn = now();
          if (!hostUp || tn - lastSnapT < T('sync')) return;
          var torn = room.seat() >= 0 && snapAt[0] >= 0 && (privAt[0] !== snapAt[0] || privAt[1] !== snapAt[1]);
          if (pending && hostAt[0] === snapAt[0] && hostAt[1] === pending.seq && tn - pending.t > 3 * T('sync')) {
            pending.t = tn; quiet = pending.seq; room.stats.resend++; // the seq check makes a repeat harmless
            send({ t: 'move', seq: pending.seq, move: pending.move });
          }
          if ((torn || newer(snapAt, hostAt[0], hostAt[1])) && tn - syncT > 2 * T('sync')) { syncT = tn; room.stats.sync++; send({ t: 'sync' }); }
        }
        function watch() {
          var away = now() - hostSeen;
          if (away > T('offline') && hostUp) { hostUp = false; room._emit('presence', { host: false, since: hostSeen }); }
          else if (away <= T('offline') && !hostUp) {
            hostUp = true; gone = false; room._emit('presence', { host: true });
            if (pending && pending.seq === snapAt[1]) send({ t: 'move', seq: pending.seq, move: pending.move });
          }
          if (!hostUp && away > T('hostWait') && !gone) { gone = true; room._emit('error', { code: 'host-gone' }); }
        }

        mq = connect({ clientId: 'lqt_' + rid(8), clean: true, reconnectPeriod: 1000, connectTimeout: 8000,
          will: { topic: t('in/' + cid), payload: 'bye', qos: 0, retain: false } }, url);
        mq.on('message', function (topic, payload) { if (topic.indexOf(B + '/') === 0 && topic.indexOf(B + '/a/') !== 0) run(function () { return handle(topic, payload); }); }); // دبلجها: voice chunks go to attachBlobs
        var first = true;
        function up() { // our reply topic first, then the host key that triggers the hello
          wasUp = true;
          if (first) { first = false; mq.subscribe(t('d/' + cid), { qos: 1 }, function () { mq.subscribe(t('host'), { qos: 1 }); }); }
        }
        mq.on('connect', up);
        if (mq.connected) up();
      });
    }).then(function () {
      room.sendMove = function (move) {
        if (!isObj(move)) return room._emit('error', { code: 'bad' });
        pending = { seq: Math.max(snapAt[1], 0), move: move, t: now() };
        send({ t: 'move', seq: pending.seq, move: move });
      };
      room.chat = function (text, kind) { send({ t: 'chat', text: String(text == null ? '' : text).slice(0, CHAT_MAX + 1), kind: kind === 'react' ? 'react' : 'text' }); };
      room.rename = function (name) { send({ t: 'name', name: String(name == null ? '' : name).slice(0, RENAME_MAX + 1) }); };
      ['setSeat', 'kick', 'start', 'setGame'].forEach(function (f) { room[f] = function () { room._emit('error', { code: 'not-host' }); }; });
      room.seat = function () {
        var l = room.lobby; if (!l) return -1;
        for (var i = 0; i < l.seats.length; i++) if (l.seats[i].pid === room.pid) return i;
        return -1;
      };
      room._stop = end; room._send = send; room._cid = cid; room._mq = mq;
      room.leave = function () {
        if (ended) return Promise.resolve();
        send({ t: 'leave' });
        return out(function () { }).then(function () { // sealed and handed to mqtt first, or a busy page loses it
          return new Promise(function (ok) { setTimeout(function () { end(); ok(); }, 300); });
        });
      };
      return room;
    });
  }

  net.BROKERS = BROKERS;
  net.brokers = brokers;
  net.brokerFor = function (code) { code = normalizeCode(code); return code ? brokers()[slotOf(code)] || null : null; };
  net.probe = function (url) { return probe(url).then(function (mq) { kill(mq); return true; }); };
  net.probes = []; // what the last createRoom found per broker: { url, ok, ms, why }
  net.ALPHABET = ALPHA;
  net.supported = function () { return X.ok && (!!cfg.transport || !!root.mqtt); };
  net.normalizeCode = normalizeCode;
  net.createRoom = createRoom;
  net.joinRoom = joinRoom;
  net.resumeRoom = resumeRoom;
  net.savedRoom = savedRoom;
  if (typeof module !== 'undefined') module.exports = net;
})(typeof window !== 'undefined' ? window : globalThis);
