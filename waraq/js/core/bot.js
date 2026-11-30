// Bot interface: { chooseMove(view, legalMoves, rng) -> one of legalMoves }.
// A bot gets only the seat's view (game.view), never the full state: no peeking at other hands.
// Give bots their own rng (DW.rng.make(otherSeed)) so they never touch the game's random stream.
(function (root) {
  var DW = root.DW || (root.DW = {});

  DW.bot = {
    random: { chooseMove: function (view, legalMoves, rng) { return rng.pick(legalMoves); } }
  };
  if (typeof module !== 'undefined') module.exports = DW.bot;
})(typeof window !== 'undefined' ? window : globalThis);
