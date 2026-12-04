// Crypto helpers for the room layer (WebCrypto only: works on https://, localhost and file:// in Edge/Chrome).
//   room key  = AES-GCM key from SHA-256('dwq-room|' + code + '|' + roomSecret)  -> lobby, table, events, chat
//   pair key  = AES-GCM key from SHA-256('dwq-pair|' + ECDH(P-256) bits)         -> one client <-> host (hand, intents)
// Every sealed message carries its topic as AES-GCM additional data, so a ciphertext copied to another topic fails.
(function (root) {
  var DW = root.DW || (root.DW = {});
  var net = DW.net || (DW.net = {});
  var C = root.crypto, S = C && C.subtle;
  var te = new TextEncoder(), td = new TextDecoder();
  var EC = { name: 'ECDH', namedCurve: 'P-256' };

  function b64(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += String.fromCharCode(u8[i]); return btoa(s); }
  function unb64(s) { var b = atob(s), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
  function hex(u8) { var s = ''; for (var i = 0; i < u8.length; i++) s += (u8[i] < 16 ? '0' : '') + u8[i].toString(16); return s; }
  function rand(n) { return C.getRandomValues(new Uint8Array(n)); }
  function bytes(x) { return typeof x === 'string' ? te.encode(x) : x; }
  function sha256(x) { return S.digest('SHA-256', bytes(x)).then(function (b) { return new Uint8Array(b); }); }
  function aes(raw) { return S.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']); }

  function roomKey(code, secret) { return sha256('dwq-room|' + code + '|' + secret).then(aes); }
  function genPair() { return S.generateKey(EC, true, ['deriveBits']); }
  function pubOf(pair) { return S.exportKey('raw', pair.publicKey).then(function (b) { return b64(new Uint8Array(b)); }); }
  function importPub(s) { return S.importKey('raw', unb64(s), EC, true, []); }
  function pairKey(priv, pub) {
    return S.deriveBits({ name: 'ECDH', public: pub }, priv, 256).then(function (bits) {
      return sha256('dwq-pair|' + hex(new Uint8Array(bits)));
    }).then(aes);
  }
  // A key pair as JSON (the host saves it so a reopened tab keeps the same key and every client's pair key still works).
  function savePair(pair) { return S.exportKey('jwk', pair.privateKey); }
  function loadPair(jwk) {
    var pub = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y, ext: true };
    return Promise.all([S.importKey('jwk', jwk, EC, true, ['deriveBits']), S.importKey('jwk', pub, EC, true, [])])
      .then(function (k) { return { privateKey: k[0], publicKey: k[1] }; });
  }
  function seal(key, obj, aad) {
    var iv = rand(12);
    return S.encrypt({ name: 'AES-GCM', iv: iv, additionalData: te.encode(aad) }, key, te.encode(JSON.stringify(obj)))
      .then(function (d) { return { v: 1, iv: b64(iv), d: b64(new Uint8Array(d)) }; });
  }
  // Rejects on a wrong key, a changed byte or a wrong topic.
  function open(key, env, aad) {
    return Promise.resolve().then(function () {
      return S.decrypt({ name: 'AES-GCM', iv: unb64(env.iv), additionalData: te.encode(aad) }, key, unb64(env.d));
    }).then(function (p) { return JSON.parse(td.decode(p)); });
  }

  net.crypto = { ok: !!(S && C.getRandomValues), b64: b64, unb64: unb64, hex: hex, rand: rand, sha256: sha256,
    roomKey: roomKey, genPair: genPair, pubOf: pubOf, importPub: importPub, pairKey: pairKey,
    savePair: savePair, loadPair: loadPair, seal: seal, open: open, td: td };
  if (typeof module !== 'undefined') module.exports = net.crypto;
})(typeof window !== 'undefined' ? window : globalThis);
