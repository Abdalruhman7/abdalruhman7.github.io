// Cards are short string ids: suit letter + rank, e.g. "SA", "H10", "D7", "C2".
// Jokers: "XR" (red), "XB" (black). Suits: S spades, H hearts, D diamonds, C clubs.
(function (root) {
  var DW = root.DW || (root.DW = {});

  var SUITS = ['S', 'H', 'D', 'C'];
  var RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];

  function suit(id) { return id[0]; }            // 'X' for jokers
  function rank(id) { return id.slice(1); }      // 'R' / 'B' for jokers
  function isJoker(id) { return id[0] === 'X'; }
  function rankValue(id) { return RANKS.indexOf(rank(id)) + 2; } // 2..14 (A = 14); jokers: 1

  // opts: { minRank: 2, remove: ['H6', ...], jokers: ['XR', 'XB'] }
  // Kout bo 6: buildDeck({ jokers: ['XR','XB'] }) -> 54 cards.
  // Kout bo 4: buildDeck({ minRank: 6, remove: ['H6','D6'], jokers: ['XR','XB'] }) -> 36 cards.
  function buildDeck(opts) {
    opts = opts || {};
    var min = opts.minRank || 2, remove = opts.remove || [], deck = [];
    SUITS.forEach(function (s) {
      RANKS.forEach(function (r, i) {
        var id = s + r;
        if (i + 2 >= min && remove.indexOf(id) < 0) deck.push(id);
      });
    });
    return deck.concat(opts.jokers || []);
  }

  // Fisher-Yates on a copy; rng from DW.rng.make().
  function shuffle(deck, rng) {
    var a = deck.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = rng.int(i + 1), t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  // One card at a time in seat order (seat 0 first). Returns players arrays of perPlayer cards.
  function deal(deck, players, perPlayer) {
    if (players * perPlayer > deck.length) throw new Error('deal: deck too small');
    var hands = [];
    for (var p = 0; p < players; p++) hands.push([]);
    for (var k = 0; k < players * perPlayer; k++) hands[k % players].push(deck[k]);
    return hands;
  }

  DW.cards = { SUITS: SUITS, RANKS: RANKS, suit: suit, rank: rank, isJoker: isJoker,
    rankValue: rankValue, buildDeck: buildDeck, shuffle: shuffle, deal: deal };
  if (typeof module !== 'undefined') module.exports = DW.cards;
})(typeof window !== 'undefined' ? window : globalThis);
