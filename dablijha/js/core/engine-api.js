// The ONE interface every game implements. A game is written as a spec and wrapped by DW.engine.define():
//
//   spec.id                         'kout', 'baloot', ...
//   spec.create(options, seed)      -> state (plain JSON; keep the RNG as state.rng = DW.rng.make(seed).s)
//   spec.current(state)             -> seat whose turn it is, or -1 when the game is over
//   spec.legalMoves(state, seat)    -> array of moves (plain JSON); [] when it is not that seat's turn
//   spec.step(state, seat, move)    -> events[]; MUTATES the (already copied, already checked) state
//   spec.view(state, seat)          -> what that seat may see: other hands as counts, no rng, no deck
//   spec.isOver(state)              -> boolean
//   spec.isLegal(state, seat, move) -> optional: own legality check (moves that cannot be listed, e.g. out-of-turn calls)
//
// The wrapped game exposes create / current / legalMoves / view / isOver unchanged, plus
//   game.apply(state, seat, move) -> { state, events } ; illegal -> { state (same object), events: [], error }
// apply never mutates its input, bumps state.seq (snapshots for online rooms carry it) and is pure:
// same state + same move = same result. Events are plain objects { type: 'deal' | 'bid' | 'play' |
// 'trick-won' | 'round-end' | 'game-over' | ..., ... } that drive the animations.
// No DOM here or in any game file.
(function (root) {
  var DW = root.DW || (root.DW = {});

  // Deep copy of plain JSON data (same result as a JSON round-trip, ~10x faster; tests check the round-trip).
  function clone(x) {
    if (x === null || typeof x !== 'object') return x;
    var i, o;
    if (Array.isArray(x)) { o = new Array(x.length); for (i = 0; i < x.length; i++) o[i] = clone(x[i]); return o; }
    o = {};
    for (i in x) if (x[i] !== undefined) o[i] = clone(x[i]);
    return o;
  }
  function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

  function define(spec) {
    ['id', 'create', 'current', 'legalMoves', 'step', 'view', 'isOver'].forEach(function (k) {
      if (!spec[k]) throw new Error('game spec missing ' + k);
    });
    return {
      id: spec.id,
      create: function (options, seed) { var s = spec.create(options || {}, seed >>> 0); s.seq = 0; return s; },
      current: spec.current,
      legalMoves: spec.legalMoves,
      view: spec.view,
      isOver: spec.isOver,
      apply: function (state, seat, move) {
        if (spec.isOver(state)) return { state: state, events: [], error: 'game over' };
        var legal = spec.isLegal ? spec.isLegal(state, seat, move)
          : spec.legalMoves(state, seat).some(function (m) { return same(m, move); });
        if (!legal) return { state: state, events: [], error: 'illegal move' };
        var s = clone(state);
        var events = spec.step(s, seat, clone(move)) || [];
        s.seq = (state.seq || 0) + 1;
        return { state: s, events: events };
      }
    };
  }

  DW.engine = { define: define, clone: clone, same: same, games: {} };
  if (typeof module !== 'undefined') module.exports = DW.engine;
})(typeof window !== 'undefined' ? window : globalThis);
