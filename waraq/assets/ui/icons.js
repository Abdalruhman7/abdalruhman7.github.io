/* «ديوانية الورق» icon sprite. Classic script (works from file://, no fetch).
   Include right after <body>; use: <svg class="ic"><use href="#i-chat"/></svg>
   Line icons use currentColor stroke; suit icons (s-S/H/D/C) are filled with currentColor. */
(function () {
  var L = 'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"';
  var sym = {
    'i-back': '<path ' + L + ' d="M9 5l7 7-7 7"/>',
    'i-gear': '<g ' + L + '><circle cx="12" cy="12" r="3.2"/><path d="M12 2.8l1.6 2.4 2.8-.7.7 2.8 2.4 1.6-1.3 2.6 1.3 2.6-2.4 1.6-.7 2.8-2.8-.7L12 21.2l-1.6-2.4-2.8.7-.7-2.8-2.4-1.6 1.3-2.6-1.3-2.6 2.4-1.6.7-2.8 2.8.7z"/></g>',
    'i-chat': '<g ' + L + '><path d="M4 5.5h16v10H10l-4.5 3.5V15.5H4z"/><path d="M8 9.2h8M8 12.2h5"/></g>',
    'i-react': '<g ' + L + '><path d="M20 11.5a8 7 0 0 1-11.6 6.2L4 19l1.4-3.6A8 7 0 1 1 20 11.5z"/><path d="M9 12.6c.8 1.2 1.8 1.8 3 1.8s2.2-.6 3-1.8"/><circle cx="9.3" cy="9.6" r=".6" fill="currentColor"/><circle cx="14.7" cy="9.6" r=".6" fill="currentColor"/></g>',
    'i-copy': '<g ' + L + '><rect x="8" y="8" width="12" height="12" rx="2.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/></g>',
    'i-share': '<g ' + L + '><circle cx="17.5" cy="6" r="2.5"/><circle cx="6.5" cy="12" r="2.5"/><circle cx="17.5" cy="18" r="2.5"/><path d="M8.7 10.8l6.6-3.6M8.7 13.2l6.6 3.6"/></g>',
    'i-bot': '<g ' + L + '><rect x="4.5" y="8" width="15" height="11" rx="3.5"/><path d="M12 8V4.8"/><circle cx="12" cy="4" r="1.2"/><circle cx="9.2" cy="13.2" r="1.3" fill="currentColor"/><circle cx="14.8" cy="13.2" r="1.3" fill="currentColor"/><path d="M2.5 12.5v3M21.5 12.5v3"/></g>',
    'i-user': '<g ' + L + '><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c.9-3.9 3.9-6 7.5-6s6.6 2.1 7.5 6"/></g>',
    'i-users': '<g ' + L + '><circle cx="9" cy="8.5" r="3.4"/><path d="M2.8 19.5c.8-3.4 3.2-5.3 6.2-5.3s5.4 1.9 6.2 5.3"/><path d="M15.2 5.4a3.3 3.3 0 0 1 0 6.3M17.4 14.6c2 .7 3.3 2.4 3.8 4.9"/></g>',
    'i-sound': '<g ' + L + '><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/></g>',
    'i-lock': '<g ' + L + '><rect x="5" y="10.5" width="14" height="9.5" rx="2.5"/><path d="M8.2 10.5V8a3.8 3.8 0 0 1 7.6 0v2.5"/><circle cx="12" cy="15.2" r="1.2" fill="currentColor"/></g>',
    'i-crown': '<path ' + L + ' d="M4 17.5h16M4.8 15l-1.3-8 5 3.8L12 5l3.5 5.8 5-3.8-1.3 8z"/>',
    'i-send': '<g ' + L + '><path d="M20.5 4L3.5 11l6.5 2.3L12.5 20z"/><path d="M10 13.3l4.5-4.5"/></g>',
    'i-close': '<path ' + L + ' d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    'i-door': '<g ' + L + '><path d="M14 4H6.5v16H14"/><path d="M10.5 12h10M17 8.5l3.5 3.5-3.5 3.5"/></g>',
    'i-clock': '<g ' + L + '><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/></g>',
    'i-cards': '<g ' + L + '><rect x="3.5" y="6" width="10" height="14" rx="1.8" transform="rotate(-10 8.5 13)"/><rect x="10.5" y="4" width="10" height="14" rx="1.8" transform="rotate(8 15.5 11)"/></g>',
    'i-key': '<g ' + L + '><circle cx="8" cy="12" r="4"/><path d="M12 12h9M18 12v3M21 12v2"/></g>',
    'i-help': '<g ' + L + '><circle cx="12" cy="12" r="8.6"/><path d="M14.4 9.4a2.5 2.5 0 0 0-4.9.7c0 1.7 2.5 2.2 2.5 3.7"/><circle cx="12" cy="16.9" r=".7" fill="currentColor"/></g>', // Arabic «؟» (mirrored)
    'i-check': '<path ' + L + ' d="M5 12.5l4.5 4.5L19 7"/>',
    'i-mute': '<g ' + L + '><path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/></g>',
    'i-search': '<g ' + L + '><circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/></g>',
    'i-arrow': '<path ' + L + ' d="M19 12H5M10 7l-5 5 5 5"/>',
    'i-star': '<path fill="currentColor" d="M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5l-5.4 3 1.2-6L3.3 9.3l6.1-.7z"/>',
    's-H': '<path fill="currentColor" transform="scale(.24)" d="M50,90 C43,81 9,60 9,34 C9,18 21,9 33,9 C42,9 48,15 50,23 C52,15 58,9 67,9 C79,9 91,18 91,34 C91,60 57,81 50,90Z"/>',
    's-D': '<path fill="currentColor" transform="scale(.24)" d="M50,4 C59,22 71,37 86,50 C71,63 59,78 50,96 C41,78 29,63 14,50 C29,37 41,22 50,4Z"/>',
    's-S': '<path fill="currentColor" transform="scale(.24)" d="M50,5 C57,21 91,39 91,62 C91,76 81,84 70,84 C62,84 56,80 52.5,74 C53.5,84 58,92 66,96 L34,96 C42,92 46.5,84 47.5,74 C44,80 38,84 30,84 C19,84 9,76 9,62 C9,39 43,21 50,5Z"/>',
    's-C': '<g fill="currentColor" transform="scale(.24)"><circle cx="50" cy="27" r="19"/><circle cx="28" cy="58" r="19"/><circle cx="72" cy="58" r="19"/><path d="M40,40 L60,40 L62,62 L38,62Z"/><path d="M47,58 C47,77 42,89 33,96 L67,96 C58,89 53,77 53,58Z"/></g>'
  };
  var h = '<svg xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">';
  for (var k in sym) h += '<symbol id="' + k + '" viewBox="0 0 24 24">' + sym[k] + '</symbol>';
  h += '</svg>';
  document.body.insertAdjacentHTML('afterbegin', h);
})();
