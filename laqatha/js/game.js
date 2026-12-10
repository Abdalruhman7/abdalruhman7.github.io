// لقطها! game rules as a DW.engine spec (js/core/engine-api.js). Pure: no DOM, no clock, no Math.random.
// Everyone answers at the same time. The first to type an answer on the board takes its points; a wrong guess is a
// strike and 3 strikes sit you out of the round. A round ends when the board is full, everyone is out, or the host's
// timer sends 'time'. After a pause the host sends 'next'. The last round can count double.
// Moves: { t:'g', w:text, k:id } any player · { t:'time', r } and { t:'next', r } seat 0 (the host) only.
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
    var n = Math.max(1, Math.min(8, o.players | 0 || 1));
    return { rng: r.s, n: n, rounds: rounds, time: time, double: o.double !== false, qids: qids, round: 0, phase: 'play',
      scores: zeros(n), strikes: zeros(n), wrong: lists(n), found: lists(0, question({ qids: qids, round: 0 }).a.length), keys: lists(n) };
  }
  function zeros(n) { var a = []; for (var i = 0; i < n; i++) a.push(0); return a; }
  function lists(n, nulls) { var a = []; for (var i = 0; i < (nulls || n); i++) a.push(nulls ? null : []); return a; }
  function mult(s) { return s.double && s.rounds > 1 && s.round === s.rounds - 1 ? 2 : 1; }

  function isLegal(s, seat, m) {
    if (!m || typeof m !== 'object' || seat < 0 || seat >= s.n) return false;
    if (m.t === 'g') return s.phase === 'play' && s.strikes[seat] < STRIKES && typeof m.w === 'string' && m.w.trim().length > 0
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
      s.strikes = zeros(s.n); s.wrong = lists(s.n); s.keys = lists(s.n);
      s.found = lists(0, question(s).a.length);
      return [{ type: 'round', round: s.round, double: mult(s) > 1 }];
    }
    // a guess
    var keys = s.keys[seat]; keys.push(m.k); if (keys.length > 30) keys.shift(); // a re-sent guess counts once
    var w = m.w.trim().slice(0, MAXW), q = question(s), i = LQ.match(w, q.a);
    if (i >= 0 && s.found[i] == null) {
      var pts = q.a[i].p * mult(s);
      s.found[i] = seat; s.scores[seat] += pts;
      var ev = [{ type: 'hit', seat: seat, i: i, pts: pts }];
      if (s.found.every(function (f) { return f != null; })) ev = ev.concat(reveal(s, 'full'));
      return ev;
    }
    if (i >= 0) return [{ type: 'taken', seat: seat, i: i, by: s.found[i] }];
    if (s.wrong[seat].some(function (x) { return LQ.key(x) === LQ.key(w); })) return [{ type: 'again', seat: seat }];
    s.wrong[seat].push(w); s.strikes[seat]++;
    var out = [{ type: 'miss', seat: seat, strikes: s.strikes[seat] }];
    if (s.strikes.every(function (x) { return x >= STRIKES; })) out = out.concat(reveal(s, 'out'));
    return out;
  }
  function reveal(s, why) { s.phase = 'reveal'; return [{ type: 'reveal', why: why }]; }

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
  game.STRIKES = STRIKES; game.question = question; game.mult = mult;
  DW.engine.games.laqatha = game;
  LQ.game = game;
  if (typeof module !== 'undefined') module.exports = game;
})(typeof window !== 'undefined' ? window : globalThis);
