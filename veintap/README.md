# The picker in the preview

[Veintap](https://github.com/Traves-Theberge/veintap) shows where an element of the preview is written, copies it, and attaches it to the next request. Lovablood's server gives these files out with a preview only. They are never part of an app, its export or what is published.

| File | From |
| --- | --- |
| `veintap.js`, `page.js`, `veintap.wasm`, `hands.wasm`, `blood-dom.min.js` and the licenses | [Veintap's release v0.5.0](https://github.com/Traves-Theberge/veintap/releases/tag/v0.5.0), unchanged. `blood-dom.min.js` is from [blood-web](https://github.com/anomalyco/blood-web) |
| `preview.js` | Lovablood: connects the picker to the preview and the studio |

To check them, compare them with the files in `veintap-v0.5.0-linux-x86_64.tar.gz`. The SHA-256 of `veintap.wasm` is `196a00f92639f24d499333aff18da439a25922e4caa3a2c4ee7126ef3cc62ad3`, and that of `hands.wasm` is `07df40455c259d55b6ba8a6c6c75236c45d56399e2c6131837cafdf910d2f7ab`.

`cli/place.blood` finds the places. `tests/select.mjs` tests all of it. For a newer picker, replace the files with those of the new release, change the two `rev` in `cli/package.blood`, and change this page.
