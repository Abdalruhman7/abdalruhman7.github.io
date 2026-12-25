// دبلجها! rules as a DW.engine spec (js/core/engine-api.js). Pure: no DOM, no clock, no Math.random.
// A round = one scene. The host picks it, the game hands its characters out (turning each round, so everyone gets a go),
// every cast player records their character over the muted clip on their own device, and when all are in (or the host
// stops waiting) everyone watches it together with the recorded voices.
// Moves (seat 0 = the host): { t:'scene', s } host in pick/watch · { t:'done', r, o } cast player, o = when the recording
// started, in seconds after the clip start · { t:'skip', r } host in record · { t:'play', r } host in watch · { t:'pick', r } host in record or watch
// · { t:'vote', r, p } any seat in watch once the scene has played: the best dub is seat p (not yourself, one vote a round);
// every vote is a star for p, kept for the whole session; when everyone who can vote has voted the round's star is named
// · { t:'cast', r, k, p } host in record: character k is voiced by seat p (-1 = nobody); a seat that had another
// character swaps with the old voice, and both record again · { t:'end' } host: back to the lobby so room.start() seats
// players who joined later.
(function (root) {
  var DW = root.DW, DB = root.DB;
  var MAX_LEN = 90, MAX_ROLES = 6, NAME = 16, TITLE = 40;

  function create(o) {
    var n = Math.max(1, Math.min(8, o.players | 0 || 1));
    return { n: n, round: 0, phase: 'pick', scene: null, cast: fill(n, -1), done: fill(n, false), offs: fill(n, null), takes: fill(n, 0), plays: 0, votes: fill(n, -1), stars: fill(n, 0) };
  }
  function fill(n, v) { var a = []; for (var i = 0; i < n; i++) a.push(v); return a; }
  function str(x, max) { return typeof x === 'string' && x.trim().length > 0 && x.length <= max; }
  function int(x, lo, hi) { return typeof x === 'number' && x % 1 === 0 && x >= lo && x <= hi; }

  // A library id, or a YouTube clip the host typed in. Returns the full scene or null.
  function scene(s) {
    if (!s || typeof s !== 'object') return null;
    if (typeof s.id === 'string') return DB.scenes.byId[s.id] || null;
    if (typeof s.yt !== 'string' || !/^[\w-]{11}$/.test(s.yt) || !int(s.a, 0, 36000) || !int(s.b, s.a + 5, s.a + MAX_LEN)) return null;
    if (!Array.isArray(s.roles) || !s.roles.length || s.roles.length > MAX_ROLES || !s.roles.every(function (r) { return str(r, NAME); })) return null;
    if (!str(s.title, TITLE) || (s.credit != null && s.credit !== '' && !str(s.credit, TITLE))) return null;
    return { id: 'custom', yt: s.yt, a: s.a, b: s.b, title: s.title.trim(), film: '', year: 0, credit: (s.credit || '').trim(),
      roles: s.roles.map(function (r) { return r.trim(); }) };
  }
  // Role k goes to seat (start + k) % n; start moves on every round so the parts turn.
  function castFor(n, roles, round) {
    var c = fill(n, -1), k = Math.min(n, roles), start = ((round - 1) * k) % n;
    for (var i = 0; i < k; i++) c[(start + i) % n] = i;
    return c;
  }

  // Seats that recorded this round (they can get a vote), and seats with someone other than themselves to vote for.
  function voiced(s) { var a = []; for (var i = 0; i < s.n; i++) if (s.cast[i] >= 0 && s.done[i]) a.push(i); return a; }
  function voters(s) { var v = voiced(s), a = []; for (var i = 0; i < s.n; i++) if (v.some(function (j) { return j !== i; })) a.push(i); return a; }
  function tally(s) { var t = fill(s.n, 0); (s.votes || []).forEach(function (p) { if (p >= 0) t[p]++; }); return t; }
  function top(s) {
    var t = tally(s), max = Math.max.apply(null, t), a = [];
    if (max > 0) t.forEach(function (c, i) { if (c === max) a.push(i); });
    return a;
  }

  function isLegal(s, seat, m) {
    if (!m || typeof m !== 'object' || seat < 0 || seat >= s.n) return false;
    var host = seat === 0, now = m.r === s.round;
    if (m.t === 'scene') return host && (s.phase === 'pick' || s.phase === 'watch') && !!scene(m.s);
    if (m.t === 'done') return now && s.phase === 'record' && s.cast[seat] >= 0 && !s.done[seat] && typeof m.o === 'number' && m.o >= 0 && m.o <= 5;
    if (m.t === 'skip') return host && now && s.phase === 'record';
    if (m.t === 'play') return host && now && s.phase === 'watch';
    if (m.t === 'pick') return host && now && (s.phase === 'record' || s.phase === 'watch'); // didn't like the scene: back to the list
    if (m.t === 'vote') return now && s.phase === 'watch' && s.plays > 0 && int(m.p, 0, s.n - 1) && m.p !== seat && s.cast[m.p] >= 0 && s.done[m.p] &&
      !(s.votes && s.votes[seat] >= 0);
    if (m.t === 'cast') return host && now && s.phase === 'record' && int(m.k, 0, s.scene.roles.length - 1) && int(m.p, -1, s.n - 1) && s.cast[m.p] !== m.k;
    if (m.t === 'end') return host && s.phase !== 'over';
    return false;
  }

  function step(s, seat, m) {
    if (m.t === 'scene') {
      var sc = scene(m.s);
      s.round++; s.scene = sc; s.phase = 'record'; s.plays = 0;
      s.cast = castFor(s.n, sc.roles.length, s.round); s.done = fill(s.n, false); s.offs = fill(s.n, null);
      s.takes = fill(s.n, 0); // a recast seat records again: the number keeps its new voice apart from the one already sent
      s.votes = fill(s.n, -1); if (!s.stars) s.stars = fill(s.n, 0); // a room saved before 1.9 has no stars yet
      return [{ type: 'scene', round: s.round }];
    }
    if (m.t === 'done') {
      s.done[seat] = true; s.offs[seat] = Math.round(m.o * 1000) / 1000;
      var ev = [{ type: 'done', seat: seat }];
      if (s.cast.every(function (c, i) { return c < 0 || s.done[i]; })) { s.phase = 'watch'; ev.push({ type: 'ready' }); }
      return ev;
    }
    if (m.t === 'skip') { s.phase = 'watch'; return [{ type: 'ready' }]; }
    if (m.t === 'vote') {
      if (!s.votes) s.votes = fill(s.n, -1);
      if (!s.stars) s.stars = fill(s.n, 0);
      s.votes[seat] = m.p; s.stars[m.p]++;
      var out = [{ type: 'vote', seat: seat, p: m.p }];
      if (voters(s).every(function (i) { return s.votes[i] >= 0; })) out.push({ type: 'star', seats: top(s) });
      return out;
    }
    if (m.t === 'play') { s.plays++; return [{ type: 'play', n: s.plays }]; }
    if (m.t === 'cast') {
      if (!s.takes) s.takes = fill(s.n, 0); // a room saved before 1.6
      var old = s.cast.indexOf(m.k), mine = m.p >= 0 ? s.cast[m.p] : -1;
      if (old >= 0) { s.cast[old] = mine; s.done[old] = false; s.offs[old] = null; s.takes[old]++; } // the old voice takes the new one's part
      if (m.p >= 0) { s.cast[m.p] = m.k; s.done[m.p] = false; s.offs[m.p] = null; s.takes[m.p]++; }
      return [{ type: 'cast', k: m.k, seat: m.p, from: old }];
    }
    if (m.t === 'end') { s.phase = 'over'; return [{ type: 'over' }]; }
    s.phase = 'pick'; return [{ type: 'pick' }]; // 'pick'
  }

  var game = DW.engine.define({
    id: 'dablijha', create: create, isLegal: isLegal, step: step,
    view: function (s) { return DW.engine.clone(s); }, // nothing secret
    current: function () { return -1; }, // nobody waits for a turn; also keeps room.js from scheduling bots
    legalMoves: function () { return []; },
    isOver: function (s) { return s.phase === 'over'; } // only via 'end' (host seating newcomers): scene after scene until then
  });
  game.anySeq = true; game.openSeats = true; game.publicView = game.view;
  game.scene = scene; game.castFor = castFor; game.tally = tally; game.voters = voters; game.MAX_LEN = MAX_LEN;
  DW.engine.games.dablijha = game;
  DB.game = game;
  if (typeof module !== 'undefined') module.exports = game;
})(typeof window !== 'undefined' ? window : globalThis);
