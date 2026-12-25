// لقطها! game rules as a DW.engine spec (js/core/engine-api.js). Pure: no DOM, no clock, no Math.random.
// Everyone answers at the same time. The first to type an answer on the board takes its points; a wrong guess is a
// strike and 3 strikes sit you out of the round. A round ends when the board is full, everyone is out, or the host's
// timer sends 'time'. After a pause the host sends 'next'. The last round can count double.
// Moves: { t:'g', w:text, k:id } any player · { t:'time', r } and { t:'next', r } seat 0 (the host) only.
// Screen mode (o.screen): seat 0 is a TV that shows the board and runs the clock, it never answers or scores.
// s.aw keeps per-seat counts for the end-of-game awards (hits, first hit of a round, top answers, misses, biggest hit).
(function (root) {
  var DW = root.DW, LQ = root.LQ;
  var STRIKES = 3, MAXW = 40;

  function bank() { return root.LQ_BANK; }
  function question(s) { return bank().byId[s.qids[s.round]]; }

  function create(o, seed) {
    var B = bank(), r = DW.rng.make(seed);
    var rounds = [3, 5, 7, 10].indexOf(o.rounds) >= 0 ? o.rounds : 5;
    var time = [20, 30, 45, 60].indexOf(o.time) >= 0 ? o.time : 30;
    var cats = (Array.isArray(o.cats) ? o.cats : []).filter(function (c) { return B.cats.some(function (k) { return k.id === c; }); });
    if (!cats.length) cats = B.cats.map(function (k) { return k.id; });
    var pool = B.qs.filter(function (q) { return cats.indexOf(q.cat) >= 0; });
    var avoid = Array.isArray(o.avoid) ? o.avoid : [];
    var fresh = pool.filter(function (q) { return avoid.indexOf(q.id) < 0; });
    if (fresh.length >= rounds) pool = fresh;
    if (pool.length < rounds) rounds = pool.length;
    if (!rounds) throw new Error('no questions');
    pool = pool.slice();
    var qids = [];
    for (var i = 0; i < rounds; i++) qids.push(pool.splice(r.int(pool.length), 1)[0].id);
    var n = Math.max(1, Math.min(9, o.players | 0 || 1)), screen = o.screen === true && n > 1;
    var s = { rng: r.s, n: n, rounds: rounds, time: time, double: o.double !== false, screen: screen, qids: qids, round: 0, phase: 'play',
      scores: zeros(n), strikes: zeros(n), wrong: lists(n), found: lists(0, question({ qids: qids, round: 0 }).a.length), keys: lists(n),
      aw: { hits: zeros(n), firsts: zeros(n), tops: zeros(n), miss: zeros(n), big: zeros(n) } };
    if (screen) s.strikes[0] = STRIKES; // the TV is never in the round
    return s;
  }
  function resetRound(s) { s.strikes = zeros(s.n); if (s.screen) s.strikes[0] = STRIKES; s.wrong = lists(s.n); s.keys = lists(s.n); }
  function zeros(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }
  function lists(n, nulls) { var a = []; for (var i = 0; i < (nulls || n); i++) a.push(nulls ? null : []); return a; }
  function mult(s) { return s.double && s.rounds > 1 && s.round === s.rounds - 1 ? 2 : 1; }

  function isLegal(s, seat, m) {
    if (!m || typeof m !== 'object' || seat < 0 || seat >= s.n) return false;
    if (m.t === 'g') return s.phase === 'play' && !(s.screen && seat === 0) && s.strikes[seat] < STRIKES && typeof m.w === 'string' && m.w.trim().length > 0
      && m.w.length <= MAXW && typeof m.k === 'string' && m.k.length <= 12 && s.keys[seat].indexOf(m.k) < 0;
    if (m.t === 'time') return seat === 0 && s.phase === 'play' && m.r === s.round;
    if (m.t === 'next') return seat === 0 && s.phase === 'reveal' && m.r === s.round;
    return false;
  }

  function step(s, seat, m) {
    if (m.t === 'time') return reveal(s, 'time');
    if (m.t === 'next') {
      if (s.round + 1 >= s.rounds) { s.phase = 'over'; return [{ type: 'over' }]; }
      s.round++; s.phase = 'play';
      resetRound(s);
      s.found = lists(0, question(s).a.length);
      return [{ type: 'round', round: s.round, double: mult(s) > 1 }];
    }
    // a guess
    var keys = s.keys[seat]; keys.push(m.k); if (keys.length > 30) keys.shift(); // a re-sent guess counts once
    var w = m.w.trim().slice(0, MAXW), q = question(s), i = LQ.match(w, q.a);
    if (i >= 0 && s.found[i] == null) {
      var pts = q.a[i].p * mult(s), aw = s.aw;
      if (s.found.every(function (f) { return f == null; })) aw.firsts[seat]++;
      s.found[i] = seat; s.scores[seat] += pts;
      aw.hits[seat]++; if (i === 0) aw.tops[seat]++; if (pts > aw.big[seat]) aw.big[seat] = pts;
      var ev = [{ type: 'hit', seat: seat, i: i, pts: pts }];
      if (s.found.every(function (f) { return f != null; })) ev = ev.concat(reveal(s, 'full'));
      return ev;
    }
    if (i >= 0) return [{ type: 'taken', seat: seat, i: i, by: s.found[i] }];
    if (s.wrong[seat].some(function (x) { return LQ.key(x) === LQ.key(w); })) return [{ type: 'again', seat: seat }];
    s.wrong[seat].push(w); s.strikes[seat]++; s.aw.miss[seat]++;
    var out = [{ type: 'miss', seat: seat, strikes: s.strikes[seat] }];
    if (s.strikes.every(function (x) { return x >= STRIKES; })) out = out.concat(reveal(s, 'out'));
    return out;
  }
  function reveal(s, why) { s.phase = 'reveal'; return [{ type: 'reveal', why: why }]; }

  // End-of-game awards: [{ id, seats:[tied seats], v }] for every count somebody has (the TV seat never wins one).
  function awards(s) {
    var out = [], aw = s.aw || {};
    ['fast', 'top', 'big', 'miss'].forEach(function (id) {
      var list = aw[{ fast: 'firsts', top: 'tops', big: 'big', miss: 'miss' }[id]] || [], v = 0, seats = [];
      list.forEach(function (x, seat) {
        if (s.screen && seat === 0) return;
        if (x > v) { v = x; seats = [seat]; } else if (x === v && x > 0) seats.push(seat);
      });
      if (v > 0) out.push({ id: id, seats: seats, v: v });
    });
    return out;
  }

  function view(s) { // nothing secret in the state (every device has the bank), so all seats see the same
    var v = DW.engine.clone(s); delete v.rng; delete v.keys; return v;
  }

  var game = DW.engine.define({
    id: 'laqatha', create: create, isLegal: isLegal, step: step, view: view,
    current: function (s) { return -1; }, // nobody waits for a turn; also keeps room.js from scheduling bots
    legalMoves: function () { return []; },
    isOver: function (s) { return s.phase === 'over'; }
  });
  game.anySeq = true; game.openSeats = true; game.publicView = view;
  game.STRIKES = STRIKES; game.question = question; game.mult = mult; game.awards = awards;
  DW.engine.games.laqatha = game;
  LQ.game = game;
  if (typeof module !== 'undefined') module.exports = game;
})(typeof window !== 'undefined' ? window : globalThis);
