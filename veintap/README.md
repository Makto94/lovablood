# The picker in the preview

[Veintap](https://github.com/Traves-Theberge/veintap) shows where an element of the preview is written, copies it, and attaches it to the next request. Lovablood's server gives these files out with a preview only. They are never part of an app, its export or what is published.

| File | From |
| --- | --- |
| `veintap.js`, `veintap.wasm`, `LICENSE` | Veintap's `main` at `a25122ae5917`, unchanged, built with Blood 0.0.28, until a release has it |
| `blood-dom.min.js`, `LICENSE-blood` | Veintap's release v0.2.5, which has it from [blood-web](https://github.com/anomalyco/blood-web), unchanged |
| `preview.js` | Lovablood: connects the picker to the preview and the studio |

`cli/place.blood` finds the places. `tests/select.mjs` tests all of it. For a newer picker, replace the files with those of the new release and change this page.
