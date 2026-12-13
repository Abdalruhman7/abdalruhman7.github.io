# Vendored files

Loaded with a classic `<script>` tag so the game also runs from `file://` (Edge app window) with no network for code.

| File | What | Source | sha256 |
|---|---|---|---|
| `mqtt.min.js` | MQTT.js 5.10.1 browser bundle (global `mqtt`) | `package/dist/mqtt.min.js` from the official npm tarball `https://registry.npmjs.org/mqtt/-/mqtt-5.10.1.tgz` (same file as `https://cdn.jsdelivr.net/npm/mqtt@5.10.1/dist/mqtt.min.js`) | `b088a7f9045df4e478dbc378f41125066e43d9c602755ee4c5cda0f3e9380ba0` |
| `mqtt.LICENSE.md` | its MIT licence | same tarball, `package/LICENSE.md` | - |

Checks done on 2026-11-30: fetched with `npm pack mqtt@5.10.1` into an empty folder; the tarball matched the registry
integrity `sha512-hXCOki8sANoQ7w+2OzJzg6qMBxTtrH9RlnVNV8panLZgnl+Gh0J/t4k6r8Az8+C7y3KAcyXtn0mmLixyUom8Sw==`
(tarball sha256 `0868a82a6caa7780bad2227f856bc192b98c4ba14947e687e76dc3780cbfb8a6`); the file is the real minified
bundle (329 535 bytes, starts with `"use strict";var mqtt=(()=>{`).

Licence: MIT (MQTT.js contributors). Credit kept in `mqtt.LICENSE.md`.
