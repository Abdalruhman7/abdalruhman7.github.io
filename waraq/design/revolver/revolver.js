/* «ديوانية الورق» — the 3D revolver for «الكذّاب». Classic script, no fetch, works from file:// (three.min.js r160 sits next to this file).
   Everything is built in code: blued steel, a walnut grip with grain + checkering drawn on a canvas, a brass inlay, a generated studio
   environment for the reflections, and a soft shadow. One WebGL context for the whole app (reused, moved between hosts).

   DW.revolver.load()                -> Promise<bool>  loads three.min.js once (false = no WebGL: everything falls back to 2D)
   DW.revolver.mount(el, opts)       -> Promise<ctl>   puts the gun in el (sized to el). opts = {pose:'hero'|'open', used:0..5, on(evt, info)}
       ctl.cock()        -> Promise   hammer back, cylinder turns one chamber (sound: 'cock' at 0, 'tick' when the chamber locks)
       ctl.pull(bang)    -> Promise   trigger + hammer fall: 'click' (empty) or 'bang' (flash, recoil, smoke)
       ctl.spin()        -> Promise   free spin of the open cylinder ('spin' at the start, 'tick' as it settles)
       ctl.load()        -> Promise   swing the cylinder out, a round slides into a chamber, spin, swing shut ('open','load','spin','close')
       ctl.raise()       -> Promise   the gun rises into frame ('raise')
       ctl.setChambers(used)          cylinder turned to the chamber count already fired
       ctl.dispose()                  detaches the canvas, stops the loop (the GL context is kept for the next mount)
   DW.revolver.moment(root, data)    -> Promise   the big trigger moment over a table (see DW.liar in design/table.js); data = {seat, name, used, bang, on}
   DW.revolver.mini(used, total)     -> SVG string: a cylinder seen from the back, fired chambers crossed (cheap, for every seat)
   DW.revolver.destroy()             frees the GL context and every geometry/texture (leaving the game)
   DW.revolver.T                     the timing table (ms) — sync sounds to the events, or read these numbers
   Events passed to on(evt): raise, cock, tick, heartbeat, click, bang, spin, open, load, close, done. Sound map in DESIGN.md. */
(function () {
  var DW = window.DW = window.DW || {};
  var R = DW.revolver = DW.revolver || {};
  var me = document.currentScript && document.currentScript.src;
  R.BASE = R.BASE || (me ? me.replace(/[^\/]*$/, '') : 'design/revolver/');
  var VQ = me && me.indexOf('?') > 0 ? me.slice(me.indexOf('?')) : '';   // the page's ?v= also refreshes the model file after an update
  var RM = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)');
  function reduced() { return !!(RM && RM.matches); }

  /* pacing (ms). reduced motion uses the short column (no tremble, no swing, no smoke drift) */
  R.T = { raise: 620, cock: 340, cockLock: 250, tension: 1500, beat: 720, trigger: 150, fall: 55, holdClick: 1000, holdBang: 1900,
          spin: 1300, open: 520, load: 640, close: 380, short: { raise: 0, tension: 400, holdClick: 600, holdBang: 900, spin: 300 } };
  function T(k) { return reduced() && R.T.short[k] != null ? R.T.short[k] : R.T[k]; }

  R.webgl = function () {
    if (R._gl != null) return R._gl;
    try { var c = document.createElement('canvas'), g = c.getContext('webgl2') || c.getContext('webgl'); R._gl = !!g; var l = g && g.getExtension('WEBGL_lose_context'); if (l) l.loseContext(); }
    catch (e) { R._gl = false; }
    return R._gl;
  };
  var loading;
  function script(src) {
    return new Promise(function (res) { var s = document.createElement('script'); s.src = src; s.onload = function () { res(true); }; s.onerror = function () { res(false); }; document.head.appendChild(s); });
  }
  // R.useModel = false keeps the procedural gun (no 4 MB model file); the procedural gun is also the fallback if the model fails
  R.useModel = R.useModel !== false;
  R.load = function () {
    if (R.force2d || !R.webgl()) return Promise.resolve(false);
    return loading || (loading = (window.THREE ? Promise.resolve(true) : script(R.BASE + 'three.min.js')).then(function (ok) {
      if (!ok || !window.THREE) return false;
      if (!R.useModel || window.DW_REVOLVER_MODEL) return true;
      return (THREE.GLTFLoader ? Promise.resolve(true) : script(R.BASE + 'GLTFLoader.classic.js'))
        .then(function () { return script(R.BASE + 'revolver-model.js' + VQ); }).then(function () { return true; });
    }));
  };
  // CC BY 4.0 credit for the «عن اللعبة» screen
  R.CREDIT = { ar: 'نموذج المسدس: «Webley Revolver» للفنان Chris (cholmes2131) — رخصة CC BY 4.0، مع تقسيم القطع وتلوينه فولاذاً غامقاً',
    en: '"Webley Revolver" by Chris (sketchfab.com/cholmes2131), CC BY 4.0, modified (split into moving parts, dark blued finish)',
    url: 'https://sketchfab.com/3d-models/webley-revolver-5d0160be631846c7819cb1896de6dc7e', license: 'https://creativecommons.org/licenses/by/4.0/' };

  /* ---------------- geometry helpers ---------------- */
  // closed outline with rounded corners: pts = [[x,y,r?],...], r0 = default corner radius
  function rpath(pts, r0, path) {
    var n = pts.length, s = path || new THREE.Shape();
    function P(i) { return pts[(i + n) % n]; }
    for (var i = 0; i < n; i++) {
      var p = P(i), a = P(i - 1), b = P(i + 1), r = p[2] != null ? p[2] : r0;
      var da = Math.hypot(a[0] - p[0], a[1] - p[1]), db = Math.hypot(b[0] - p[0], b[1] - p[1]);
      var ra = Math.min(r, da * .5), rb = Math.min(r, db * .5);
      var x1 = p[0] + (a[0] - p[0]) / da * ra, y1 = p[1] + (a[1] - p[1]) / da * ra, x2 = p[0] + (b[0] - p[0]) / db * rb, y2 = p[1] + (b[1] - p[1]) / db * rb;
      if (i === 0) s.moveTo(x1, y1); else s.lineTo(x1, y1);
      s.quadraticCurveTo(p[0], p[1], x2, y2);
    }
    s.closePath(); return s;
  }
  function hole(pts, r0) { return rpath(pts, r0, new THREE.Path()); }
  // ExtrudeGeometry is flat-shaded; smooth the normals across edges flatter than `deg` so curves and bevels read as metal, not facets
  function crease(g, deg) {
    var p = g.attributes.position.array, n = p.length / 3, c = Math.cos(deg * Math.PI / 180), fn = new Float32Array(n * 3), key = {}, out = new Float32Array(n * 3);
    for (var i = 0; i < n; i += 3) {
      var ax = p[i * 3], ay = p[i * 3 + 1], az = p[i * 3 + 2], ux = p[i * 3 + 3] - ax, uy = p[i * 3 + 4] - ay, uz = p[i * 3 + 5] - az,
          vx = p[i * 3 + 6] - ax, vy = p[i * 3 + 7] - ay, vz = p[i * 3 + 8] - az,
          nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx, l = Math.hypot(nx, ny, nz) || 1;
      for (var k = 0; k < 3; k++) { fn[(i + k) * 3] = nx / l; fn[(i + k) * 3 + 1] = ny / l; fn[(i + k) * 3 + 2] = nz / l; }
    }
    for (var v = 0; v < n; v++) { var h = Math.round(p[v * 3] * 1e3) + ',' + Math.round(p[v * 3 + 1] * 1e3) + ',' + Math.round(p[v * 3 + 2] * 1e3); (key[h] || (key[h] = [])).push(v); }
    for (var hk in key) {
      var L = key[hk];
      for (var a = 0; a < L.length; a++) {
        var va = L[a], sx = 0, sy = 0, sz = 0;
        for (var b = 0; b < L.length; b++) {
          var vb = L[b];
          if (fn[va * 3] * fn[vb * 3] + fn[va * 3 + 1] * fn[vb * 3 + 1] + fn[va * 3 + 2] * fn[vb * 3 + 2] >= c) { sx += fn[vb * 3]; sy += fn[vb * 3 + 1]; sz += fn[vb * 3 + 2]; }
        }
        var ll = Math.hypot(sx, sy, sz) || 1; out[va * 3] = sx / ll; out[va * 3 + 1] = sy / ll; out[va * 3 + 2] = sz / ll;
      }
    }
    g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
    return g;
  }
  // side walls get the same side-on (x, y) projection as the caps, so wood grain runs on round the edges instead of striping
  var PLANAR = {
    generateTopUV: function (g, v, a, b, c) { return [new THREE.Vector2(v[a * 3], v[a * 3 + 1]), new THREE.Vector2(v[b * 3], v[b * 3 + 1]), new THREE.Vector2(v[c * 3], v[c * 3 + 1])]; },
    generateSideWallUV: function (g, v, a, b, c, d) { return [a, b, c, d].map(function (i) { return new THREE.Vector2(v[i * 3], v[i * 3 + 1]); }); }
  };
  function ext(shape, depth, bev, segs, curve, planar) {
    var g = new THREE.ExtrudeGeometry(shape, { depth: depth, bevelEnabled: bev > 0, bevelThickness: bev, bevelSize: bev * .85, bevelSegments: segs || 3, curveSegments: curve || 14, UVGenerator: planar ? PLANAR : undefined });
    g.translate(0, 0, -depth / 2);
    return crease(g, 38);
  }
  function canvas(w, h) { var c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function tex(c, srgb) { var t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }
  // smooth value noise (deterministic)
  function noise2(seed) {
    var P = new Uint8Array(512); var s = seed || 7;
    for (var i = 0; i < 256; i++) P[i] = i;
    for (i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; var j = s % (i + 1), t = P[i]; P[i] = P[j]; P[j] = t; }
    for (i = 0; i < 256; i++) P[i + 256] = P[i];
    function f(x, y) {
      var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi; xi &= 255; yi &= 255;
      var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
      var a = P[P[xi] + yi] / 255, b = P[P[xi + 1] + yi] / 255, c = P[P[xi] + yi + 1] / 255, d = P[P[xi + 1] + yi + 1] / 255;
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    return function (x, y) { return f(x, y) * .55 + f(x * 2.1, y * 2.1) * .28 + f(x * 4.3, y * 4.3) * .17; };
  }

  /* walnut: long grain along the grip, dark pores, a checkered panel with a border line. Canvas covers the grip's shape coords
     (x -8..-2, y -10..-1 cm), so the texture lines up with the ExtrudeGeometry cap UVs. */
  var GX0 = -8, GY0 = -12.5, GW = 6, GH = 11;
  function gripTextures() {
    var W = 384, H = 704, c = canvas(W, H), b = canvas(W, H), x = c.getContext('2d'), y = b.getContext('2d'), img = x.createImageData(W, H), bm = y.createImageData(W, H), N = noise2(11);
    var ax = Math.cos(1.92), ay = Math.sin(1.92);                         // grain runs along the grip (about 110° to the bore)
    for (var j = 0; j < H; j++) for (var i = 0; i < W; i++) {
      var u = i / W * GW, v = (1 - j / H) * GH, along = u * ax + v * ay, across = -u * ay + v * ax;
      var warp = N(along * .35, across * .9) * 2.2, g = Math.sin((across * 9.5 + warp * 3.2)) * .5 + .5, fine = N(along * 3, across * 40);
      var fig = N(along * .6 + 9, across * .6) ;                          // figure: lighter / darker patches
      var t = Math.pow(g, 1.6) * .3 + fine * .2 + fig * .5;
      var r = 52 + t * 86, gg = 27 + t * 44, bb = 13 + t * 21;
      if (fine > .72) { r *= .7; gg *= .7; bb *= .7; }                  // pores
      var o = (j * W + i) * 4; img.data[o] = r; img.data[o + 1] = gg; img.data[o + 2] = bb; img.data[o + 3] = 255;
      var bump = 120 + g * 40 + (fine > .72 ? -50 : 0); bm.data[o] = bm.data[o + 1] = bm.data[o + 2] = bump; bm.data[o + 3] = 255;
    }
    x.putImageData(img, 0, 0); y.putImageData(bm, 0, 0);
    // checkering: a panel inside the grip, diamonds cut at ±40°, framed by a border groove
    function toPx(px, py) { return [(px - GX0) / GW * W, (1 - (py - GY0) / GH) * H]; }
    var panel = [[-4.0, -5.0], [-4.95, -9.9], [-6.45, -9.7], [-5.6, -4.85]].map(function (p) { return toPx(p[0], p[1]); });
    [x, y].forEach(function (ctx, k) {
      ctx.save(); ctx.beginPath(); panel.forEach(function (p, i) { if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }); ctx.closePath();
      ctx.lineWidth = 7; ctx.strokeStyle = k ? 'rgb(60,60,60)' : 'rgba(20,9,3,.5)'; ctx.stroke();
      ctx.clip();
      ctx.lineWidth = 2.6; ctx.strokeStyle = k ? 'rgb(70,70,70)' : 'rgba(18,8,3,.28)';
      for (var d = -900; d < 900; d += 11) {
        ctx.beginPath(); ctx.moveTo(d, 0); ctx.lineTo(d + H * .84, H); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(d, H); ctx.lineTo(d + H * .84, 0); ctx.stroke();
      }
      ctx.restore();
    });
    var map = tex(c, true), bump = tex(b);
    [map, bump].forEach(function (t) { t.repeat.set(1 / GW, 1 / GH); t.offset.set(-GX0 / GW, -GY0 / GH); t.wrapS = t.wrapT = THREE.RepeatWrapping; });
    return { map: map, bump: bump };
  }
  // fine machining streaks for the steel roughness (brushed along the bore)
  function steelRough() {
    var c = canvas(256, 256), x = c.getContext('2d'), N = noise2(3), im = x.createImageData(256, 256);
    for (var j = 0; j < 256; j++) for (var i = 0; i < 256; i++) {
      var v = 150 + (N(i * .02, j * .9) - .5) * 90 + (N(i * .3, j * .3) - .5) * 30, o = (j * 256 + i) * 4;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = 255;
    }
    x.putImageData(im, 0, 0);
    var t = tex(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(.25, .25); return t;
  }
  function flashTex() {
    var c = canvas(256, 256), x = c.getContext('2d'), g = x.createRadialGradient(128, 128, 0, 128, 128, 128);
    g.addColorStop(0, 'rgba(255,255,240,1)'); g.addColorStop(.18, 'rgba(255,236,170,.95)'); g.addColorStop(.42, 'rgba(255,160,50,.55)'); g.addColorStop(1, 'rgba(255,90,10,0)');
    x.fillStyle = g; x.fillRect(0, 0, 256, 256);
    x.globalCompositeOperation = 'lighter';
    for (var i = 0; i < 7; i++) {                                         // ragged flame petals
      var a = i / 7 * Math.PI * 2 + (i % 2) * .3, L = 38 + (i * 37 % 40);
      x.save(); x.translate(128, 128); x.rotate(a);
      var gg = x.createLinearGradient(0, 0, L + 40, 0); gg.addColorStop(0, 'rgba(255,230,150,.9)'); gg.addColorStop(1, 'rgba(255,120,20,0)');
      x.fillStyle = gg; x.beginPath(); x.moveTo(0, -10); x.quadraticCurveTo(L * .6, -14, L + 40, 0); x.quadraticCurveTo(L * .6, 14, 0, 10); x.fill(); x.restore();
    }
    return tex(c, true);
  }
  function smokeTex() {
    var c = canvas(128, 128), x = c.getContext('2d'), N = noise2(5), im = x.createImageData(128, 128);
    for (var j = 0; j < 128; j++) for (var i = 0; i < 128; i++) {
      var dx = (i - 64) / 64, dy = (j - 64) / 64, r = Math.sqrt(dx * dx + dy * dy), n = N(i * .06, j * .06);
      var a = Math.max(0, 1 - r * (1.05 + (n - .5) * .9)); a = a * a * (0.55 + n * .6);
      var o = (j * 128 + i) * 4; im.data[o] = im.data[o + 1] = im.data[o + 2] = 235; im.data[o + 3] = Math.min(255, a * 255);
    }
    x.putImageData(im, 0, 0); return tex(c, true);
  }
  // gold inlay on the barrel lug: «الكذّاب» in Reem Kufi with a scroll line each side
  function inlayTex() {
    var c = canvas(1024, 160), x = c.getContext('2d');
    function draw() {
      x.clearRect(0, 0, 1024, 160); x.fillStyle = '#fff'; x.strokeStyle = '#fff';
      x.font = '700 92px "Reem Kufi", "Readex Pro", Tahoma, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.direction = 'rtl';
      x.fillText('الكذّاب', 512, 84);
      x.lineWidth = 5; x.lineCap = 'round';
      [-1, 1].forEach(function (sd) {
        x.beginPath(); x.moveTo(512 + sd * 175, 84); x.bezierCurveTo(512 + sd * 260, 40, 512 + sd * 330, 128, 512 + sd * 430, 84); x.stroke();
        x.beginPath(); x.arc(512 + sd * 442, 84, 9, 0, 7); x.fill();
      });
      if (inlay.t) inlay.t.needsUpdate = true;
    }
    var inlay = {}; draw();
    if (document.fonts && document.fonts.load) document.fonts.load('700 92px "Reem Kufi"').then(draw, function () { });
    inlay.t = tex(c); return inlay.t;
  }

  /* a studio for reflections: dark warm room, a big warm softbox above, cool and warm strips at the sides, green felt bounce below */
  function envScene() {
    var s = new THREE.Scene(), box = new THREE.BoxGeometry(1, 1, 1);
    var room = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0x4e3e30, side: THREE.BackSide })); room.scale.set(30, 16, 30); s.add(room);
    function panel(c, k, x, y, z, sx, sy, sz) { var m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) })); m.position.set(x, y, z); m.scale.set(sx, sy, sz); s.add(m); }
    panel(0xffe2b8, 5.5, 0, 7.8, 0, 14, .2, 10);      // overhead lamp
    panel(0xfff2dc, 2.2, 0, 7.6, 0, 22, .2, 18);      // its soft halo
    panel(0xbcd2ff, 2.4, -14.8, 2, 0, .2, 9, 16);     // cool softbox, left
    panel(0xffc890, 2.8, 14.8, 1.5, -2, .2, 8, 12);   // warm softbox, right
    panel(0xffffff, 1.6, 0, 3, 14.8, 20, 4, .2);      // front window
    panel(0xfff0dc, 1.0, 0, 5.5, 14.7, 28, 5, .2);    // a soft gradient behind the camera: broad sheen on the flats
    panel(0xffe8d0, .45, 0, -2, 14.7, 28, 6, .2);
    panel(0x1b7a50, .35, 0, -7.8, 0, 26, .2, 26);     // felt bounce (faint: a strong one reads as see-through on dark steel)
    panel(0xffd9a0, 1.4, -4, 3, -14.8, 10, 8, .2);    // back fill
    return s;
  }

  /* the cylinder as a real turned part: a lathe-like surface whose flutes fade out before both ends (rounded flute ends),
     chamfered edges, flat faces with the six chamber mouths and dark chamber bores. Axis = X, centred. */
  function smooth01(t) { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); }
  function cylinderParts(L, R, RC, M, parent, mesh) {
    var seg = 216, X = [], pos = [], ix = [], h = L / 2, ch = .13;
    [0, .02, .05, .09, .13].forEach(function (d) { X.push(-h + d); });
    for (var j = 1; j < 30; j++) X.push(-h + .13 + (L - .26) * j / 30);
    [.13, .09, .05, .02, 0].forEach(function (d) { X.push(h - d); });
    X.forEach(function (x) {
      var e = Math.min(x + h, h - x), cr = e < ch ? ch - Math.sqrt(Math.max(0, ch * ch - (ch - e) * (ch - e))) : 0;  // rounded chamfer
      var tr = smooth01((x + h - .55) / .55) * smooth01((h - .8 - x) / .45);
      for (var i = 0; i <= seg; i++) {
        var a = i / seg * Math.PI * 2, r = R - cr, d = ((a + Math.PI / 6) % (Math.PI / 3)) - Math.PI / 6, w = .24;
        if (Math.abs(d) < w) r -= .3 * Math.sqrt(1 - (d / w) * (d / w)) * tr;
        pos.push(x, Math.sin(a) * r, Math.cos(a) * r);
      }
    });
    for (var j2 = 0; j2 < X.length - 1; j2++) for (var i2 = 0; i2 < seg; i2++) {
      var A = j2 * (seg + 1) + i2, B = A + seg + 1;
      ix.push(A, B, A + 1, B, B + 1, A + 1);
    }
    var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(ix); g.computeVertexNormals();
    var n = g.attributes.normal;                                           // close the seam (first and last column share a normal)
    for (var j3 = 0; j3 < X.length; j3++) { var a0 = j3 * (seg + 1), a1 = a0 + seg; var nx = n.getX(a0) + n.getX(a1), ny = n.getY(a0) + n.getY(a1), nz = n.getZ(a0) + n.getZ(a1), l = Math.hypot(nx, ny, nz); n.setXYZ(a0, nx / l, ny / l, nz / l); n.setXYZ(a1, nx / l, ny / l, nz / l); }
    mesh(g, M.cyl, parent).receiveShadow = false;                       // the top strap would shade it to a black hole
    [1, -1].forEach(function (sd) {                                        // faces with chamber mouths
      var sh = new THREE.Shape(); sh.absarc(0, 0, R - ch, 0, Math.PI * 2, false);
      for (var k = 0; k < 6; k++) { var ca = Math.PI / 2 + k * Math.PI / 3, p = new THREE.Path(); p.absarc(Math.cos(ca) * RC, Math.sin(ca) * RC, .45, 0, Math.PI * 2, true); sh.holes.push(p); }
      var fg = new THREE.ShapeGeometry(sh, 32); fg.rotateY(sd * Math.PI / 2); fg.translate(sd * h, 0, 0);
      mesh(fg, M.cyl, parent);
    });
    for (var k2 = 0; k2 < 6; k2++) {                                       // chamber bores
      var cb = new THREE.CylinderGeometry(.45, .45, L, 24, 1, true); cb.rotateZ(Math.PI / 2);
      var ca2 = Math.PI / 2 + k2 * Math.PI / 3; cb.translate(0, Math.sin(ca2) * RC, -Math.cos(ca2) * RC);
      mesh(cb, M.bore, parent, false);
    }
  }
  // grip panels swell in the middle like real stocks (an extrusion alone reads as a flat slab)
  function bulgeZ(x, y) {
    var ax = -4.3, ay = -2.8, bx = -5.8, by = -11.2, L = Math.hypot(bx - ax, by - ay), ux = (bx - ax) / L, uy = (by - ay) / L;
    var t = (x - ax) * ux + (y - ay) * uy, d = Math.abs((x - ax) * -uy + (y - ay) * ux);
    return .38 * Math.max(0, 1 - (d / 1.7) * (d / 1.7)) * smooth01(t / 1.5) * smooth01((L - t) / 1.2);
  }
  function bulge(g) {
    var p = g.attributes.position;
    for (var i = 0; i < p.count; i++) { var z = p.getZ(i); p.setZ(i, z + Math.sign(z) * bulgeZ(p.getX(i), p.getY(i)) * Math.min(1, Math.abs(z) / 1.6)); }
    return crease(g, 45);
  }

  /* ---------------- the gun (cm, bore axis on y = 0, muzzle towards +x) ---------------- */
  function makeGun() {
    var M = {}, rough = steelRough();
    M.blued = new THREE.MeshPhysicalMaterial({ color: 0x4a566c, metalness: 1, roughness: .25, roughnessMap: rough, clearcoat: .35, clearcoatRoughness: .2, envMapIntensity: 1.5 });
    M.cyl = M.blued.clone(); M.cyl.color.set(0x52607a); M.cyl.roughness = .22; M.cyl.clearcoat = .3; M.cyl.roughnessMap = null;
    M.bright = new THREE.MeshPhysicalMaterial({ color: 0xb9b2a6, metalness: 1, roughness: .2, roughnessMap: rough, envMapIntensity: 1.2 });
    M.brass = new THREE.MeshPhysicalMaterial({ color: 0xd6aa52, metalness: 1, roughness: .26, envMapIntensity: 1.3 });
    M.dark = new THREE.MeshBasicMaterial({ color: 0x050505 });
    M.bore = new THREE.MeshStandardMaterial({ color: 0x15171a, metalness: 1, roughness: .55, side: THREE.BackSide });
    M.copper = new THREE.MeshPhysicalMaterial({ color: 0xc87a4a, metalness: 1, roughness: .3 });
    var gt = gripTextures();
    M.wood = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: gt.map, bumpMap: gt.bump, bumpScale: 2.2, roughness: .42, metalness: 0, clearcoat: .7, clearcoatRoughness: .25, sheen: .2 });
    M.gold = new THREE.MeshPhysicalMaterial({ color: 0xe8bf63, metalness: 1, roughness: .22, alphaMap: inlayTex(), transparent: true, alphaTest: .35, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    var geos = [], root = new THREE.Group(), gun = new THREE.Group(); root.add(gun);
    function mesh(g, m, parent, cast) { geos.push(g); var x = new THREE.Mesh(g, m); x.castShadow = cast !== false; x.receiveShadow = true; (parent || gun).add(x); return x; }

    // frame: top strap, recoil shield, grip frame, with the cylinder window
    var frame = rpath([[3.0, 1.2, .3], [3.0, -2.2, .5], [2.3, -3.5, .7], [-2.7, -3.55, .4], [-3.3, -4.3, .4], [-5.9, -4.0, .4], [-5.1, -2.2, 1.0], [-4.25, -1.45, .5],
      [-3.35, -.35, .4], [-3.05, 1.2, .4], [-2.4, 1.55, .3], [2.4, 1.55, .4]], .4);
    // the grip frame (front and back straps) is narrower than the cylinder frame, as on the real thing
    mesh(ext(rpath([[-2.9, -3.6, .3], [-3.15, -4.6, .9], [-4.4, -11.4, 1.0], [-4.9, -12.0, .5], [-7.0, -11.75, .6], [-7.35, -10.9, 1.4], [-6.3, -5.2, 2.2], [-5.1, -2.2, 1.0], [-4.25, -1.45, .5], [-3.6, -2.6, .3]], .4), 1.2, .22, 4, 20), M.blued);
    frame.holes.push(hole([[2.12, .8], [2.12, -3.08], [-2.32, -3.08], [-2.32, .8]], .28));
    mesh(ext(frame, 2.95, .22, 4, 20), M.blued);                          // as wide as the cylinder, minus a hair
    // grip panels (walnut): flush with the metal straps at the edges, swelling in the middle
    var grip = rpath([[-3.55, -4.35, .6], [-4.7, -10.85, .9], [-5.05, -11.3, .4], [-6.7, -11.1, .5], [-6.92, -10.6, 1.2], [-5.95, -5.25, 2], [-4.95, -2.7, .9], [-4.3, -2.3, .5], [-3.35, -3.8, .5]], .5);
    mesh(bulge(ext(grip, 2.15, .55, 6, 24, true)), M.wood);
    [1, -1].forEach(function (sd) {                                        // brass medallion + grip screw
      var m = mesh(new THREE.CylinderGeometry(.42, .42, .12, 32), M.brass); m.rotation.x = Math.PI / 2; m.position.set(-4.85, -4.2, sd * (1.66 + bulgeZ(-4.85, -4.2)));
      var r = mesh(new THREE.TorusGeometry(.42, .05, 8, 32), M.brass); r.position.set(-4.85, -4.2, sd * (1.72 + bulgeZ(-4.85, -4.2)));
      var sc = mesh(new THREE.SphereGeometry(.22, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.bright); sc.rotation.x = sd * Math.PI / 2; sc.position.set(-5.45, -7.5, sd * (1.62 + bulgeZ(-5.45, -7.5))); sc.scale.y = .45;
    });
    // trigger guard
    var guard = rpath([[1.0, -3.3], [.75, -5.2, 1.2], [-.6, -6.15, 1.6], [-2.5, -5.95, 1.4], [-3.4, -4.6, 1], [-3.05, -3.3]], .6);
    guard.holes.push(hole([[.45, -3.5], [.25, -4.95, 1], [-.7, -5.7, 1.3], [-2.25, -5.5, 1.2], [-2.9, -4.5, .9], [-2.6, -3.5]], .5));
    mesh(ext(guard, .75, .16, 3), M.blued);
    // side plate screws and the cylinder latch (thumbpiece) on the near side
    [[-1.8, -2.95], [.95, -3.05], [-3.75, -2.75]].forEach(function (p) {
      var s = mesh(new THREE.SphereGeometry(.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.bright); s.rotation.x = Math.PI / 2; s.position.set(p[0], p[1], 1.66); s.scale.y = .4;
      var sl = mesh(new THREE.BoxGeometry(.36, .05, .06), M.dark, gun, false); sl.position.set(p[0], p[1], 1.75); sl.rotation.z = .6;
    });
    var latch = mesh(ext(rpath([[-2.45, -.55], [-2.45, -1.15], [-3.35, -1.2], [-3.5, -.55]], .2), .22, .08, 2), M.bright); latch.position.z = 1.72;
    for (var q = 0; q < 5; q++) { var gr = mesh(new THREE.BoxGeometry(.05, .45, .06), M.dark, gun, false); gr.position.set(-3.2 + q * .16, -.87, 1.86); }
    // rear sight
    [-.17, .17].forEach(function (z) { var rs = mesh(new THREE.BoxGeometry(.8, .38, .14), M.blued); rs.position.set(-2.1, 1.7, z); });

    // barrel, top rib, full underlug, front sight with a brass bead, the bore
    var barrel = mesh(new THREE.CylinderGeometry(.95, .95, 12.2, 48, 1), M.blued); barrel.rotation.z = Math.PI / 2; barrel.position.set(9.3, 0, 0);
    var crown = mesh(new THREE.TorusGeometry(.66, .3, 12, 48), M.bright); crown.rotation.y = Math.PI / 2; crown.position.set(15.38, 0, 0); crown.scale.z = .4;
    var bore = mesh(new THREE.CylinderGeometry(.36, .36, 1.6, 24, 1, true), new THREE.MeshStandardMaterial({ color: 0x0b0b0b, metalness: 1, roughness: .5, side: THREE.BackSide }), gun, false);
    bore.rotation.z = Math.PI / 2; bore.position.set(14.65, 0, 0);
    var boreEnd = mesh(new THREE.CircleGeometry(.37, 24), M.dark, gun, false); boreEnd.rotation.y = Math.PI / 2; boreEnd.position.set(13.9, 0, 0);
    var rib = mesh(ext(rpath([[3.1, .6], [15.3, .6], [15.3, 1.32, .15], [3.1, 1.48]], .1), .6, .1, 2), M.blued);
    var lug = mesh(ext(rpath([[3.0, -.2], [15.3, -.2], [15.3, -1.55, .5], [14.6, -1.95, .4], [3.0, -2.15]], .3), 1.55, .2, 3), M.blued);
    var fs = mesh(ext(rpath([[13.6, 1.3], [15.0, 1.3], [14.95, 2.15, .12], [14.45, 2.2, .2]], .05), .32, .04, 1), M.blued);
    var bead = mesh(new THREE.SphereGeometry(.1, 12, 8), M.brass); bead.position.set(14.75, 1.95, .2);
    var inlay = mesh(new THREE.PlaneGeometry(10.5, 1.64), M.gold, gun, false); inlay.position.set(9.3, -1.12, .99); inlay.renderOrder = 2;

    // cylinder: 6 chambers, 6 flutes. Its own axis is X, on y = -1.15. The crane carries it out to the near side for loading.
    var crane = new THREE.Group(); crane.position.set(0, -3.4, 0); gun.add(crane);
    var cyl = new THREE.Group(); cyl.position.set(-.12, 2.25, 0); crane.add(cyl);
    var RC = 1.15, RO = 1.86, CL = 4.2;
    cylinderParts(CL, RO, RC, M, cyl, mesh);
    var pin = mesh(new THREE.CylinderGeometry(.26, .26, 4.5, 20), M.bright, cyl); pin.rotation.z = Math.PI / 2;
    var arm = mesh(ext(rpath([[0, -.45], [2.25, -.38], [2.25, .38], [0, .45]], .2), .28, .06, 2), M.blued, crane); arm.rotation.y = Math.PI / 2; arm.rotation.z = Math.PI / 2; arm.position.x = 2.25;
    // one round: brass case with a rim and a silver primer, copper bullet nose; lives in the top chamber (index 0)
    var round = new THREE.Group();
    var cc = mesh(new THREE.CylinderGeometry(.41, .41, 3.0, 24), M.brass, round); cc.rotation.z = Math.PI / 2; cc.position.x = .1;
    var rim = mesh(new THREE.CylinderGeometry(.5, .5, .12, 24), M.brass, round); rim.rotation.z = Math.PI / 2; rim.position.x = -1.46;
    var pr = mesh(new THREE.CylinderGeometry(.16, .16, .03, 16), M.bright, round); pr.rotation.z = Math.PI / 2; pr.position.x = -1.53;
    var nose = []; for (var ni = 0; ni <= 10; ni++) { var tt = ni / 10; nose.push(new THREE.Vector2(.4 * Math.sqrt(1 - tt * tt * .85), tt * .85)); }
    var bl = mesh(new THREE.LatheGeometry(nose, 24), M.copper, round); bl.rotation.z = -Math.PI / 2; bl.position.x = 1.58;
    round.position.set(-.1, RC, 0); round.visible = false; cyl.add(round);

    // hammer (pivot behind the recoil shield) and trigger (pivot in the frame); both polished
    var hammer = new THREE.Group(); hammer.position.set(-3.75, -1.0, 0); gun.add(hammer);
    mesh(ext(rpath([[.45, -.4], [.55, 1.6, .3], [.35, 2.45, .2], [-.3, 2.6, .5], [-1.6, 3.05, .35], [-1.85, 2.7, .3], [-.95, 2.0, .6], [-.55, .3, .4], [-.3, -.5]], .3), .62, .12, 2), M.bright, hammer);
    for (q = 0; q < 6; q++) { var gq = mesh(new THREE.BoxGeometry(.05, .3, .82), M.dark, hammer, false); gq.position.set(-.75 - q * .16, 2.72 + q * .06, 0); gq.rotation.z = -.35; }
    var trigger = new THREE.Group(); trigger.position.set(-.95, -3.35, 0); gun.add(trigger);
    mesh(ext(rpath([[.42, .1], [.4, -.9, .6], [.0, -1.75, .5], [-.55, -2.15, .2], [-.52, -1.6, .4], [-.32, -.9, .6], [-.3, .1]], .2), .5, .1, 2), M.bright, trigger);

    // muzzle flash + smoke + flash light (hidden until a bang)
    var fx = addFx(root, gun, 15.6, 0), muzzle = fx.muzzle, flash = fx.flash, cone = fx.cone, light = fx.light, smoke = fx.smoke; geos.push(fx.geos[0]);

    gun.scale.setScalar(.1);
    return { root: root, gun: gun, cyl: cyl, crane: crane, hammer: hammer, trigger: trigger, round: round, muzzle: muzzle, flash: flash, cone: cone, light: light, smoke: smoke, geos: geos, mats: M,
      setHammer: function (a) { hammer.rotation.z = a; }, getHammer: function () { return hammer.rotation.z; },
      setTrigger: function (a) { trigger.rotation.z = a; },
      setCyl: function (a) { cyl.rotation.x = a; }, getCyl: function () { return cyl.rotation.x; },
      setCrane: function (k) { crane.rotation.x = 1.45 * k; crane.position.z = 1.15 * k; },
      setRound: function (k) { round.position.x = -.1 - 7 * (1 - k); round.position.z = .9 * (1 - k); } };
  }

  /* muzzle flash, flash light and smoke at a muzzle point (gun space, cm) — shared by both guns */
  function addFx(root, gun, mx, my) {
    var muzzle = new THREE.Object3D(); muzzle.position.set(mx, my, 0); gun.add(muzzle);
    var fmat = new THREE.SpriteMaterial({ map: flashTex(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
    var flash = new THREE.Sprite(fmat); flash.scale.set(9, 9, 1); muzzle.add(flash);
    var cone = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: fmat.map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
    cone.position.x = 3.2; cone.scale.set(8, 3.2, 1); muzzle.add(cone);
    var light = new THREE.PointLight(0xffa64a, 0, 6, 2); light.position.set(mx + .9, my + .5, 2); gun.add(light);
    var smt = smokeTex(), smoke = [];
    for (var si = 0; si < 14; si++) { var sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: smt, transparent: true, opacity: 0, depthWrite: false, color: 0xa8a298 })); sp.visible = false; root.add(sp); smoke.push(sp); }
    return { muzzle: muzzle, flash: flash, cone: cone, light: light, smoke: smoke, geos: [cone.geometry] };
  }

  /* the licensed model (CC BY 4.0, see README): a real double-action revolver with its own cylinder, hammer and trigger meshes.
     It is placed in the same gun space as the procedural one (cm, bore on y = 0, muzzle towards +x, grip back at x = -7.35),
     so poses, camera and effects are shared. Model space: metres, barrel along +z, y up, x = side. */
  function makeModelGun(scene0, cfg) {
    var P = cfg.parts, root = new THREE.Group(), gun = new THREE.Group(), fitG = new THREE.Group(), orientG = new THREE.Group();
    root.add(gun); gun.add(fitG); fitG.add(orientG); orientG.add(scene0);
    var meshes = {}, geos = [];
    scene0.traverse(function (o) { if (o.isMesh) { meshes[o.name] = o; o.castShadow = true; o.receiveShadow = true; if (o.material) o.material.envMapIntensity = 1.1; } });
    function group(names) { return names.map(function (n) { return meshes[n]; }).filter(Boolean); }
    // bounds of the triangles a part really uses (split parts share their source's vertex buffer, so Box3.setFromObject is too big)
    function bounds(list) {
      var b = new THREE.Box3(), p = new THREE.Vector3();
      list.forEach(function (m) {
        m.updateWorldMatrix(true, false);
        var pa = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : pa.count;
        for (var i = 0; i < n; i++) { p.fromBufferAttribute(pa, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); b.expandByPoint(p); }
      });
      return b;
    }
    // turn the source upright: longest side = barrel (+z, towards the barrel part), middle = up (+y, the barrel sits on top), shortest = side
    root.updateMatrixWorld(true);
    var allM = []; scene0.traverse(function (o) { if (o.isMesh) allM.push(o); });
    var all = bounds(allM), size = all.getSize(new THREE.Vector3()), c0 = all.getCenter(new THREE.Vector3());
    var bc = bounds(group(P.barrel)).getCenter(new THREE.Vector3()), ax = [0, 1, 2].sort(function (a, b) { return size.getComponent(b) - size.getComponent(a); });
    var ez = new THREE.Vector3().setComponent(ax[0], bc.getComponent(ax[0]) >= c0.getComponent(ax[0]) ? 1 : -1);
    var ey = new THREE.Vector3().setComponent(ax[1], bc.getComponent(ax[1]) >= c0.getComponent(ax[1]) ? 1 : -1);
    var ex = new THREE.Vector3().crossVectors(ey, ez);
    orientG.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ex, ey, ez).transpose());
    root.updateMatrixWorld(true);
    var box = bounds(allM), barrel = group(P.barrel), cylP = group(P.cylinder), hamP = group(P.hammer), trgP = group(P.trigger);
    // the bore: median height of the barrel's front-face vertices
    var ys = [], v = new THREE.Vector3(), bz = bounds(barrel).max.z;
    barrel.forEach(function (m) { var pa = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : pa.count; for (var i = 0; i < n; i++) { v.fromBufferAttribute(pa, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); if (v.z > bz - (box.max.z - box.min.z) * .012) ys.push(v.y); } });
    ys.sort(function (a, b) { return a - b; }); var boreY = ys.length ? ys[ys.length >> 1] : (box.min.y + box.max.y) / 2;
    function pivot(list, at, parent) { var g = new THREE.Group(); g.position.copy(at); (parent || fitG).add(g); root.updateMatrixWorld(true); list.forEach(function (m) { g.attach(m); }); return g; }
    var hb = bounds(hamP), tb = bounds(trgP), cb = bounds(cylP), cc = cb.getCenter(new THREE.Vector3()), L = box.max.z - box.min.z;
    // top-break hinge: under the front of the cylinder; barrel + cylinder swing on it
    // top-break hinge: the barrel's lowest point (its lug sits on the hinge pin), slightly up
    var bb0 = bounds(barrel), lugZ = [];
    barrel.forEach(function (m) { var pa = m.geometry.attributes.position, ix = m.geometry.index, n = ix ? ix.count : pa.count; for (var i = 0; i < n; i++) { v.fromBufferAttribute(pa, ix ? ix.getX(i) : i).applyMatrix4(m.matrixWorld); if (v.y < bb0.min.y + (bb0.max.y - bb0.min.y) * .06) lugZ.push(v.z); } });
    lugZ.sort(function (a, b) { return a - b; });
    var hinge = pivot(barrel, new THREE.Vector3(cc.x, bb0.min.y + (bb0.max.y - bb0.min.y) * R.HINGE[1], lugZ.length ? lugZ[lugZ.length >> 1] : cb.max.z));
    var cyl = pivot(cylP, new THREE.Vector3(cc.x, cc.y, cc.z)); root.updateMatrixWorld(true); hinge.attach(cyl);
    var hammer = pivot(hamP, new THREE.Vector3(hb.getCenter(v).x, hb.min.y + (hb.max.y - hb.min.y) * R.HPIV[0], hb.min.z + (hb.max.z - hb.min.z) * R.HPIV[1]));   // spur + body turn together on a pin low in the body
    var trigger = pivot(trgP, new THREE.Vector3(tb.getCenter(v).x, tb.max.y - (tb.max.y - tb.min.y) * .06, (tb.min.z + tb.max.z) / 2));
    // one round (the model has none): brass case, rim, lead nose, sized to the cylinder, in the top chamber
    var D = cb.max.y - cb.min.y, Lc = cb.max.z - cb.min.z, rr = D * .1, round = new THREE.Group();
    var mBrass = new THREE.MeshStandardMaterial({ color: 0xd8ae55, metalness: 1, roughness: .3 }), mLead = new THREE.MeshStandardMaterial({ color: 0x8a8d93, metalness: .8, roughness: .45 });
    [[rr, Lc * .78, 0, mBrass], [rr * 1.18, Lc * .04, -Lc * .41, mBrass]].forEach(function (q) { var g = new THREE.CylinderGeometry(q[0], q[0], q[1], 20); g.rotateX(Math.PI / 2); g.translate(0, 0, q[2]); geos.push(g); round.add(new THREE.Mesh(g, q[3])); });
    var nose = []; for (var i = 0; i <= 8; i++) { var t = i / 8; nose.push(new THREE.Vector2(rr * .96 * Math.sqrt(1 - t * t * .8), t * Lc * .2)); }
    var ng = new THREE.LatheGeometry(nose, 18); ng.rotateX(Math.PI / 2); ng.translate(0, 0, Lc * .39); geos.push(ng); round.add(new THREE.Mesh(ng, mLead));
    round.position.set(0, D * .3, 0); cyl.add(round); round.visible = false;
    // into our gun space: grip back at x = -7.35, muzzle at x = 15.6 (cm), bore on y = 0
    var S = 22.95 / L;
    if (!isFinite(S) || !isFinite(boreY) || !hamP.length || !cylP.length) throw new Error('revolver model: parts not found');   // build() falls back to the procedural gun
    fitG.rotation.y = Math.PI / 2; fitG.scale.setScalar(S); fitG.position.set(-7.35 - box.min.z * S, -boreY * S, (box.min.x + box.max.x) / 2 * S);
    var fx = addFx(root, gun, 15.6 + .2, 0);
    gun.scale.setScalar(.1);
    return { root: root, gun: gun, cyl: cyl, crane: hinge, hammer: hammer, trigger: trigger, round: round, muzzle: fx.muzzle, flash: fx.flash, cone: fx.cone, light: fx.light, smoke: fx.smoke,
      geos: geos.concat(fx.geos), model: scene0, breakOpen: cfg.load === 'break',
      // the same numbers as the procedural gun (hammer 0 .. .62 cocked, trigger 0 .. -.36), on the model's side axis
      setHammer: function (a) { hammer.rotation.x = a * R.HAMMER; }, getHammer: function () { return hammer.rotation.x / R.HAMMER; },
      setTrigger: function (a) { trigger.rotation.x = a * R.TRIGGER; },
      setCyl: function (a) { cyl.rotation.z = a; }, getCyl: function () { return cyl.rotation.z; },
      setCrane: function (k) { hinge.rotation.x = R.BREAK * k; },
      setRound: function (k) { round.position.z = -Lc * 1.6 * (1 - k); } };
  }
  R.HAMMER = -.75; R.TRIGGER = -.9; R.BREAK = 1.05; R.HINGE = [0, .1]; R.HPIV = [.15, .7];     // signs and gains for the licensed model's hammer / trigger / top-break hinge


  /* ---------------- the single GL context ---------------- */
  var G = null;
  function build(model) {
    var renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    renderer.setClearColor(0, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2;
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.className = 'rv-canvas';
    var scene = new THREE.Scene(), pm = new THREE.PMREMGenerator(renderer), env = envScene();
    scene.environment = pm.fromScene(env, .04).texture; pm.dispose();
    env.traverse(function (o) { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
    var camera = new THREE.PerspectiveCamera(26, 1, .1, 60);
    var key = new THREE.DirectionalLight(0xfff0d8, 2.4); key.position.set(-1.5, 6, 3.5); key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024); key.shadow.camera.left = key.shadow.camera.bottom = -2.4; key.shadow.camera.right = key.shadow.camera.top = 2.4;
    key.shadow.camera.near = 1; key.shadow.camera.far = 14; key.shadow.bias = -.0006; key.shadow.normalBias = .02;
    var rim = new THREE.DirectionalLight(0xa8c4ff, 1.5); rim.position.set(3, 1.5, -4);
    scene.add(key, rim);
    var catcher = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), new THREE.ShadowMaterial({ opacity: .42 }));
    catcher.rotation.x = -Math.PI / 2; catcher.position.y = -1.35; catcher.receiveShadow = true; scene.add(catcher);
    var gun = null;
    if (model) try { gun = makeModelGun(model, window.DW_REVOLVER_MODEL); } catch (e) { setTimeout(function () { throw e; }); gun = null; }
    if (!gun) gun = makeGun();
    scene.add(gun.root);
    G = { renderer: renderer, scene: scene, camera: camera, key: key, catcher: catcher, g: gun, tw: [], live: false, host: null, raf: 0, idle: true };
  }

  /* poses: where the gun sits in its little world (units = dm). The gun's own centre is about (4, -3.7) cm. */
  var POSE = {
    hero: { p: [-.42, .5, 0], r: [.07, -.2, .13], cam: [0, .5, 7.4], look: [0, 0, 0] },
    openBreak: { p: [-.42, .4, 0], r: [.1, -.3, .12], cam: [0, .5, 7.4], look: [0, 0, 0] },
    open: { p: [-.25, .62, -.05], r: [.28, .78, .08], cam: [0, .9, 6.6], look: [0, -.05, 0] }
  };
  function applyPose(name) {
    if (name === 'open' && G.g.breakOpen) name = 'openBreak';   // a top-break gun opens in profile
    var P = POSE[name] || POSE.hero, g = G.g;
    g.gun.position.set(P.p[0], P.p[1], P.p[2]); g.root.rotation.set(P.r[0], P.r[1], P.r[2]); g.root.position.set(0, 0, 0);
    G.pose = name; G.cam = P; fit();
  }
  function fit() {
    if (!G || !G.host) return;
    var w = G.host.clientWidth || 1, h = G.host.clientHeight || 1, a = w / h, P = G.cam, d = Math.hypot(P.cam[0], P.cam[1], P.cam[2]);
    var vis = 2 * d * Math.tan(13 * Math.PI / 180), need = Math.max(2.25 / vis, 2.85 / (vis * a)) * (G.fitK || 1), ly = G.lookY || 0;   // keep the whole gun (≈2.6 dm with recoil) in a narrow frame
    G.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75, Math.sqrt(2e6 / (w * h))));   // at most ~2 Mpx of physical shading per frame
    G.renderer.setSize(w, h, false);
    G.camera.aspect = a; G.camera.position.set(P.cam[0] * need, P.cam[1] * need + ly * need, P.cam[2] * need); G.camera.lookAt(P.look[0], P.look[1] + ly * need, P.look[2]);
    G.camera.updateProjectionMatrix(); G.dirty = true;
  }

  /* tiny tween engine on the render loop. Render only while something moves (or the idle sway is on). */
  function ease(k) { return k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; }
  function tween(ms, fn, ez) {
    return new Promise(function (res) {
      if (!G || !G.host) return res();                                     // gun disposed (table left): finish at once, touch nothing
      if (!ms) { fn(1); G.dirty = true; return res(); }
      G.tw.push({ t0: performance.now(), ms: ms, fn: fn, ez: ez || ease, res: res }); kick();
    });
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function kick() { if (!G.raf && G.host) G.raf = requestAnimationFrame(loop); }
  function loop(now) {
    G.raf = 0; if (!G.host) return;
    var list = G.tw; G.tw = [];
    list.forEach(function (t) { var k = Math.min(1, (now - t.t0) / t.ms); t.fn(t.ez(k)); if (k < 1) G.tw.push(t); else t.res(); });
    if (G.sway && !reduced()) {                                            // breathing hand: a slow drift + tremble while waiting
      var s = now / 1000, tr = G.tremble || 0;
      G.g.root.position.y = (G.lift || 0) + (G.kickY || 0) + Math.sin(s * 1.3) * .012 + (Math.sin(s * 31) * .004 + Math.sin(s * 47) * .003) * tr;
      G.g.root.rotation.z = (POSE[G.pose] || POSE.hero).r[2] + Math.sin(s * .9) * .012 + Math.sin(s * 39) * .004 * tr + (G.recoil || 0);
    } else { G.g.root.position.y = (G.lift || 0) + (G.kickY || 0); G.g.root.rotation.z = (POSE[G.pose] || POSE.hero).r[2] + (G.recoil || 0); }
    if (G.smokeOn) stepSmoke(now);
    if (G.tw.length || G.sway || G.smokeOn || G.dirty) { G.renderer.render(G.scene, G.camera); G.dirty = false; G.frames = (G.frames || 0) + 1; }
    if (G.tw.length || G.sway || G.smokeOn) G.raf = requestAnimationFrame(loop);
  }

  function emit(o, evt, info) { try { if (o && o.on) o.on(evt, info || {}); } catch (e) { setTimeout(function () { throw e; }); } }

  /* ---------------- moves ---------------- */
  function idx(used) { return used * Math.PI / 3; }
  var CTL = {
    raise: function () {
      var o = this.o; emit(o, 'raise');
      var r = G.g.root, P = POSE[G.pose];
      return tween(T('raise'), function (k) { G.lift = -1.4 * (1 - k); r.rotation.x = P.r[0] - .5 * (1 - k); r.rotation.y = P.r[1] + .35 * (1 - k); G.catcher.material.opacity = .42 * k; },
        function (k) { return 1 - Math.pow(1 - k, 3); });
    },
    cock: function () {
      var self = this, o = this.o, g = G.g, a0 = g.getCyl(), used = this.used;
      emit(o, 'cock');
      setTimeout(function () { emit(o, 'tick'); }, T('cockLock'));
      return tween(T('cock'), function (k) {
        g.setHammer(.62 * Math.min(1, k * 1.15));
        g.setCyl(a0 + Math.PI / 3 * Math.min(1, Math.max(0, (k - .08) / .7)));            // the hand pushes the ratchet, the bolt locks
        g.setTrigger(-.1 * Math.min(1, k * 1.4));
      }).then(function () { self.used = used + 1; });
    },
    pull: function (bang) {
      var o = this.o, g = G.g, h0 = g.getHammer();
      return tween(T('trigger'), function (k) { g.setTrigger(-.1 - .26 * k); })
        .then(function () { return tween(T('fall'), function (k) { g.setHammer(h0 * (1 - k) - .03 * k); }, function (k) { return k * k; }); })
        .then(function () {
          if (!G || !G.host) return; // table left mid-moment: the gun is already disposed
          G.tremble = 0;
          if (!bang) {
            emit(o, 'click');
            return tween(220, function (k) { if (G) G.recoil = Math.sin(k * Math.PI) * .025; }).then(function () { if (G) G.recoil = 0; return wait(T('holdClick') - 220); });
          }
          emit(o, 'bang'); return shot().then(function () { return wait(Math.max(0, T('holdBang') - 700)); });
        });
    },
    spin: function () {
      var o = this.o, g = G.g, a0 = g.getCyl(), turns = Math.PI * 2 * (reduced() ? .5 : 3) + Math.PI / 3 * (2 + Math.floor(Math.random() * 4));
      emit(o, 'spin'); setTimeout(function () { emit(o, 'tick'); }, T('spin') * .92);
      return tween(T('spin'), function (k) { g.setCyl(a0 + turns * k); }, function (k) { return 1 - Math.pow(1 - k, 3.2); });
    },
    load: function () {
      var o = this.o, g = G.g, rd = g.round, self = this;
      emit(o, 'open');
      return tween(T('open'), function (k) { g.setCrane(k); }, function (k) { return 1 - Math.pow(1 - k, 2.4); })
        .then(function () {
          if (!G) return;
          g.setCyl(0); rd.visible = true; emit(o, 'load');
          return tween(T('load'), function (k) { g.setRound(k); }, function (k) { return 1 - Math.pow(1 - k, 3); });
        })
        // every step checks G: leaving the table during the load scene disposes the gun (G = null)
        .then(function () { if (G) return self.spin(); })
        .then(function () { if (!G) return; emit(o, 'close'); return tween(T('close'), function (k) { g.setCrane(1 - k); }, function (k) { return k * k * k; }); })
        .then(function () { if (!G) return; rd.visible = false; G.recoil = 0; return tween(160, function (k) { if (G) G.recoil = Math.sin(k * Math.PI) * .02; }); })
        .then(function () { if (!G) return; G.recoil = 0; self.setChambers(0); });
    },
    setChambers: function (used) { this.used = used | 0; G.g.setCyl(idx(this.used)); G.g.setHammer(0); G.g.setTrigger(0); G.dirty = true; kick(); },
    pose: function (name) { applyPose(name); kick(); },
    sway: function (on, tremble) { G.sway = !!on; G.tremble = tremble || 0; kick(); },
    render: function () { G.dirty = true; kick(); },
    dispose: function () {
      G.sway = false; G.smokeOn = false; G.tw.forEach(function (t) { t.res(); }); G.tw = [];
      if (G.raf) cancelAnimationFrame(G.raf); G.raf = 0;
      if (G.ro) G.ro.disconnect();
      var c = G.renderer.domElement; if (c.parentNode) c.parentNode.removeChild(c);
      G.host = null;
    }
  };
  // a table can be left mid-animation: once the gun is disposed every controller call is a no-op
  Object.keys(CTL).forEach(function (k) {
    var f = CTL[k];
    CTL[k] = function () { if (!G || !G.host) return Promise.resolve(); return f.apply(this, arguments); };
  });

  function shot() {
    var g = G.g, F = g.flash.material, C = g.cone.material;
    G.smokeT0 = performance.now(); G.smokeOn = true;
    var w = new THREE.Vector3(); g.muzzle.getWorldPosition(w);
    g.smoke.forEach(function (s, i) {
      s.visible = true; s.position.copy(w); s.userData = { v: [.18 + Math.random() * .3, .05 + Math.random() * .15, (Math.random() - .5) * .2], d: i * 30, s0: .25 + Math.random() * .2, rot: (Math.random() - .5) * 1.2 };
      s.material.rotation = Math.random() * 6;
    });
    return Promise.all([
      tween(90, function (k) { var a = k < .3 ? k / .3 : 1 - (k - .3) / .7; F.opacity = C.opacity = a; g.flash.scale.setScalar(5 + 6 * k); g.light.intensity = 60 * a; F.rotation = k * .3; }, function (k) { return k; })
        .then(function () { F.opacity = C.opacity = 0; g.light.intensity = 0; }),
      tween(520, function (k) {                                               // kick up and back, then settle
        if (!G) return; // the revolver was closed mid-shot (left the table): same guard as the click/recoil tweens
        var a = k < .12 ? k / .12 : Math.exp(-(k - .12) * 5.5) * Math.cos((k - .12) * 9);
        G.recoil = .3 * a; g.root.position.x = -.14 * Math.max(0, a); G.kickY = .06 * Math.max(0, a);
      }, function (k) { return k; }).then(function () { if (!G) return; G.recoil = 0; G.kickY = 0; g.root.position.x = 0; })
    ]);
  }
  function stepSmoke(now) {
    var t = (now - G.smokeT0) / 1000, any = false, slow = reduced() ? 3 : 1;
    G.g.smoke.forEach(function (s) {
      var u = s.userData, tt = t * slow - u.d / 1000; if (tt < 0) return;
      var life = 2.8, k = tt / life; if (k >= 1) { s.visible = false; return; } any = true;
      var ease = 1 - Math.pow(1 - Math.min(1, tt * 1.6), 3);
      s.position.x += (u.v[0] * (1 - ease) + .02) * .016; s.position.y += (u.v[1] * (1 - ease) + .05) * .016; s.position.z += u.v[2] * .016;
      var sc = u.s0 + tt * .55; s.scale.set(sc, sc, 1); s.material.rotation += u.rot * .016;
      s.material.opacity = Math.min(1, tt * 6) * (1 - k) * .4;
    });
    if (!any) G.smokeOn = false;
  }

  /* Build the scene, compile every shader (flash + smoke included) and draw one tiny frame, so the first trigger moment does not stall
     (cold: ~1.7 s of main thread at a 4x CPU slowdown). Call it when the Liar table opens, e.g. in requestIdleCallback. */
  R.warm = function () {
    return R.load().then(function (ok) {
      if (!ok) return false;
      if (G && G.warm) return true;
      if (!G && window.DW_REVOLVER_MODEL && THREE.GLTFLoader && R.useModel) {
        if (!R._parsing) R._parsing = new Promise(function (res) {
          try {
            var bin = atob(window.DW_REVOLVER_MODEL.glb), u8 = new Uint8Array(bin.length);
            for (var i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            new THREE.GLTFLoader().parse(u8.buffer, '', function (gl) { res(gl.scene); }, function () { res(null); });
          } catch (e) { res(null); }
        });
        return R._parsing.then(function (sc) { if (!G) build(sc); return finishWarm(); });
      }
      if (!G) build();
      return finishWarm();
    });
  };
  function finishWarm() {
      if (G.warm) return true;
      var g = G.g, vis = [g.round].concat(g.smoke);
      vis.forEach(function (o) { o.visible = true; }); g.flash.material.opacity = g.cone.material.opacity = .01; g.light.intensity = .01;
      if (!G.host) G.renderer.setSize(64, 64, false);
      applyPose('hero'); G.renderer.compile(G.scene, G.camera); G.renderer.render(G.scene, G.camera);
      vis.forEach(function (o) { o.visible = false; }); g.flash.material.opacity = g.cone.material.opacity = 0; g.light.intensity = 0;
      G.warm = true; return true;
  }
  R.mount = function (el, opts) {
    opts = opts || {};
    return R.warm().then(function (ok) {
      if (!ok) return null;
      if (G.host) CTL.dispose();
      G.host = el; el.appendChild(G.renderer.domElement); G.fitK = opts.fit || 1; G.lookY = opts.lookY || 0;   // fit > 1 = smaller gun, lookY > 0 = gun sits lower
      var ctl = Object.create(CTL); ctl.o = opts;
      G.g.round.visible = false; G.g.setCrane(0); G.recoil = 0; G.lift = 0; G.kickY = 0; G.g.root.position.set(0, 0, 0);
      G.g.smoke.forEach(function (s) { s.visible = false; }); G.catcher.material.opacity = .42;
      applyPose(opts.pose || 'hero'); ctl.setChambers(opts.used || 0);
      if (window.ResizeObserver) { G.ro = new ResizeObserver(fit); G.ro.observe(el); }
      kick(); return ctl;
    });
  };

  R.destroy = function () {
    if (!G) return; CTL.dispose();
    G.g.geos.forEach(function (g) { g.dispose(); });
    if (G.g.model) G.g.model.traverse(function (o) { if (o.geometry) o.geometry.dispose(); });
    G.scene.traverse(function (o) { if (o.material) { var m = o.material; ['map', 'bumpMap', 'roughnessMap', 'alphaMap', 'normalMap', 'metalnessMap'].forEach(function (k) { if (m[k]) m[k].dispose(); }); m.dispose(); } });
    if (G.scene.environment) G.scene.environment.dispose();
    G.renderer.dispose(); G.renderer.forceContextLoss(); G = null;
    R._parsing = null;   // the parsed scene was taken apart into pivots and its geometry disposed: the next table must parse a fresh copy
  };
  R._dbg = function () { return G; };   // for the capture tools only
  R.stats = function () { return G ? { frames: G.frames || 0, calls: G.renderer.info.render.calls, tris: G.renderer.info.render.triangles, geos: G.renderer.info.memory.geometries } : null; };

  /* ---------------- 2D: per-seat cylinder icon ---------------- */
  // used = chambers already fired (all empty), total = 6. Seen from the back: the next chamber sits at the top.
  R.mini = function (used, total) {
    total = total || 6; used = Math.max(0, Math.min(total - 1, used | 0));
    var h = '<svg class="rv-mini" viewBox="-50 -50 100 100" aria-hidden="true"><defs><radialGradient id="rvm" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#8b8f97"/><stop offset=".55" stop-color="#3a3e46"/><stop offset="1" stop-color="#16181c"/></radialGradient></defs>';
    var o = '';
    for (var i = 0; i < 72; i++) {                                     // fluted outline
      var a = i / 72 * Math.PI * 2, r = 46;
      for (var f = 0; f < total; f++) { var fa = -Math.PI / 2 + Math.PI / total + f * Math.PI * 2 / total, d = Math.atan2(Math.sin(a - fa), Math.cos(a - fa)); if (Math.abs(d) < .3) r = 46 - 8 * Math.sqrt(1 - d * d / .09); }
      o += (i ? 'L' : 'M') + (Math.cos(a) * r).toFixed(1) + ' ' + (Math.sin(a) * r).toFixed(1);
    }
    h += '<path d="' + o + 'Z" fill="url(#rvm)" stroke="#0b0c0e" stroke-width="2"/><circle r="7" fill="#1b1d21" stroke="#9aa0a8" stroke-width="1.5"/>';
    for (var k = 0; k < total; k++) {
      var ca = -Math.PI / 2 - k * Math.PI * 2 / total + used * Math.PI * 2 / total, x = Math.cos(ca) * 26, y = Math.sin(ca) * 26, fired = k < used;
      h += '<circle cx="' + x.toFixed(1) + '" cy="' + y.toFixed(1) + '" r="10.5" fill="' + (fired ? '#2a2d33' : '#07080a') + '" stroke="' + (fired ? '#555b63' : '#c9a043') + '" stroke-width="2.2"/>';
      if (fired) h += '<path d="M' + (x - 6) + ' ' + (y - 6) + 'L' + (x + 6) + ' ' + (y + 6) + 'M' + (x + 6) + ' ' + (y - 6) + 'L' + (x - 6) + ' ' + (y + 6) + '" stroke="#E0605A" stroke-width="3" stroke-linecap="round"/>';
    }
    return h + '<path d="M0 -49 L-5 -42 L5 -42Z" fill="#F4DC92"/></svg>';
  };
})();
