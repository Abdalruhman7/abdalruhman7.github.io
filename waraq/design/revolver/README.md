# design/revolver — the 3D revolver for «الكذّاب»

| file | what |
|---|---|
| `revolver.js` | Classic script, `DW.revolver` (API in `design/DESIGN.md`, section «الكذّاب»). On first use it loads `three.min.js`, then `GLTFLoader.classic.js` and `revolver-model.js` as plain `<script>` tags (no fetch, works from `file://`). If the model cannot load it falls back to the older procedural gun (still in the file), and without WebGL to the 2D cylinder. |
| `revolver-model.js` | **The gun**: `window.DW_REVOLVER_MODEL = {parts, load, glb}` — a 2.6 MB GLB as base64 (3.46 MB file). Built by `design/tools/make_revolver_model.py`. sha256 `466c47d9245a00605114338c3751dce15e1cef6d597e29c270bc034394ab045f` |
| `GLTFLoader.classic.js` | three r160.1 `examples/jsm/loaders/GLTFLoader.js` turned into a classic script (imports read from `window.THREE`, `toTrianglesDrawMode` copied in from `BufferGeometryUtils.js`, class put on `THREE.GLTFLoader`; nothing else changed). sha256 `555b265e309381f2b699937874b2707a7214e279497d6178570c58a900fe0f6b` |
| `three.min.js` | three.js **r160.1** UMD build (`window.THREE`), vendored. |
| `three.LICENSE.txt` | three.js MIT licence (copied from the package). |
| `revolver.png` | 720 px transparent still of the gun (home tile, mode picker), rendered from `demo.html?clean&bare`. |
| `demo.html` | The gun alone: `demo.html?pose=hero|open&used=2&clean` (`&proc` = the old procedural gun) with buttons for load / cock / click / bang / spin. |

## The model (CC BY 4.0 — attribution required)
- **"Webley Revolver" by Chris** (https://sketchfab.com/cholmes2131), source page https://sketchfab.com/3d-models/webley-revolver-5d0160be631846c7819cb1896de6dc7e, licence **CC BY 4.0** (https://creativecommons.org/licenses/by/4.0/). The licence was checked on the Sketchfab API (`license: CC Attribution`) and is written in the file's own `asset.extras`.
- Copy used (direct download, no login): https://zenodo.org/records/10282005, file `5d0160be631846c7819cb1896de6dc7e.glb`, 13,002,420 bytes, sha256 `9564eb31ac4cba9e8783e70fa521691146a58c3f88ce8d6204c14016d23caa51` (Objaverse 1.0 mirror of the Sketchfab model).
- **Our changes** (CC BY asks to say so): the merged meshes were split into moving parts (cylinder, hammer spur, trigger, barrel); every metal part was re-coloured dark blued steel (owner's pick «فولاذ غامق»: the gold engraving lines, the ivory/brass screws, rings and medallions all became steel; the texture's own light scratches stay as worn edges; the walnut is untouched); textures were re-encoded as JPEG (1024 px, 512 px for screws and internals, q85). No brand text was on the textures (every base-colour map was checked by eye). Our old gold «الكذّاب» inlay was dropped: it did not belong on a real engraved Webley.
- Credit line for the «عن اللعبة» screen: `DW.revolver.CREDIT` (`ar`, `en`, `url`, `license`). The mode picker already shows it under the two modes.
- The gun is a top-break: the «تعبئة» ceremony tips the barrel and cylinder down on the front hinge, one round goes in, the cylinder spins and the gun snaps shut.

## three.js provenance
- Package `three@0.160.1`, `https://registry.npmjs.org/three/-/three-0.160.1.tgz`, npm integrity `sha512-Bgl2wPJypDOZ1stAxwfWAcJ0WQf7QzlptsxkjYiURPz+n5k4RBDLsq+6f9Y75TYxn6aHLcWz+JNmwTOXWrQTBQ==` (checked), tarball sha256 `d462f9bb4a53d0a75f5ebba49ec1c69847f166cd1bd6cbfdd98ce0b5b7988609`.
- `package/build/three.min.js` as shipped, sha256 `170c6789f43217c96b3170f4b42fafe135de7f7cd48497a4218f9757ee1d49fa`. **One change:** its first statement, a deprecation `console.warn(...),` that fires on every load, was replaced by `void 0,`. Vendored file sha256 `866b76c431f29d20877daadfd584059fb69bc859e2dd7488814a25cb10633771`. MIT, © 2010-2023 three.js authors.

## Our own art
The flash, smoke, the round (brass case, lead nose), the studio reflections and the shadow are generated in `revolver.js`. The older procedural gun (frame, fluted cylinder, walnut grip) stays in the file as the fallback.

## Rebuild
- Model: `python -I design/tools/make_revolver_model.py <source .glb> design/revolver/revolver-model.js`
- PNG: `node design/tools/capture-gl.mjs jobs.json` with `{"name":"gunpng","url":"file:///…/design/revolver/demo.html?clean&bare","w":1400,"h":900,"transparent":true,"wait":3000}`, then crop to the gun and scale to 720 px.

## Numbers
13.7k triangles, 45 draw calls, 21 JPEG textures, one 1024² shadow map, at most ~2 Mpx of shading per frame. `DW.revolver.warm()` (decode + parse + compile) takes 0.3–0.4 s on a desktop CPU and 1.0–1.2 s at a 4× CPU slowdown: call it when the Liar table opens. One WebGL context for the whole app: `mount()` moves the same canvas between hosts, `dispose()` detaches it, `destroy()` frees it.
