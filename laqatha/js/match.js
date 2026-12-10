// Is a typed guess one of the board's answers? Forgiving on purpose (the owner: near words always count):
// hamza/ta-marbuta/alef-maqsura forms, diacritics, a leading «ال», spaces and case are ignored, small typos pass,
// and a longer sentence that holds an answer word counts. Each answer lists its other spellings in `alt`.
(function (root) {
  var LQ = root.LQ || (root.LQ = {});

  function norm(s) {
    return String(s || '').toLowerCase()
      .replace(/[٠-٩]/g, function (d) { return String(d.charCodeAt(0) - 0x660); }).replace(/[۰-۹]/g, function (d) { return String(d.charCodeAt(0) - 0x6F0); })
      .replace(/[ً-ٰٟـ]/g, '')            // tashkeel, dagger alef, tatweel
      .replace(/[أإآٱ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[^ء-يa-z0-9 ]+/g, ' ')
      .split(/\s+/).filter(Boolean)
      .map(function (w) { return w.length > 3 && w.indexOf('ال') === 0 ? w.slice(2) : w; });
  }
  function key(s) { return norm(s).join(''); }

  function lev(a, b, max) { // edit distance, gives up past max
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], cur, i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      cur = [i]; var low = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < low) low = cur[j];
      }
      if (low > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }
  function slack(n) { return n <= 3 ? 0 : n <= 6 ? 1 : 2; } // typos allowed for a word of n letters

  // answers: [{ t, alt }] -> index of the best answer, or -1. Lower cost wins; a tie goes to the bigger answer (lower index).
  function match(guess, answers) {
    var words = norm(guess), g = words.join('');
    if (!g) return -1; // one letter only counts when it IS a listed spelling (e.g. «x»): short words get no typo slack
    var best = -1, bestCost = 99;
    answers.forEach(function (a, i) {
      [a.t].concat(a.alt || []).forEach(function (form) {
        var f = key(form); if (!f) return;
        var cost = f === g ? 0 : 99, d = lev(g, f, slack(f.length));
        if (d <= slack(f.length)) cost = Math.min(cost, d);
        // «عندي سرير كبير» holds «سرير»: one word of the guess (or two in a row) is the answer
        if (cost > 0 && f.length >= 3 && words.length > 1) {
          for (var k = 0; k < words.length; k++) {
            var one = words[k], two = one + (words[k + 1] || '');
            if (one === f || two === f) { cost = Math.min(cost, 0.5); break; }
            if (lev(one, f, slack(f.length)) <= slack(f.length)) cost = Math.min(cost, 1.5);
          }
        }
        if (cost < bestCost) { bestCost = cost; best = i; }
      });
    });
    return best;
  }

  LQ.norm = norm; LQ.key = key; LQ.lev = lev; LQ.match = match;
  if (typeof module !== 'undefined') module.exports = LQ;
})(typeof window !== 'undefined' ? window : globalThis);
