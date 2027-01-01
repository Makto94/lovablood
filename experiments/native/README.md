# Native GPU desktop window (experiment)

Two ways to run a Lovablood app (`examples/tip-splitter`) as a native GPU desktop window with Blood's `ui` package, keeping its `app.blood` (`Model`, `Msg`, `start`, `on`, and `draw`) completely unchanged:

1. **Generic `vein.View` → `ui.View` bridge (default, [#113](https://github.com/adirbenyossef/lovablood/issues/113)):** renders directly from `app.blood`'s own `draw(m, vein.View<Msg>)` — zero per-app view code.
2. **Hand-written `ui` view (`--hand`, [#110](https://github.com/adirbenyossef/lovablood/issues/106)):** custom `native/view.blood` beside `app.blood` for full layout control and native shortcuts.

All code in this folder is original and shared under Lovablood's MIT license.

| Bridged from `app.draw` (default) | Hand-written `view.blood` (`--hand`) |
| --- | --- |
| ![Tip splitter via vein.View to ui.View bridge on Windows 11](./screenshot-bridge.png) | ![Tip splitter hand-written native view on Windows 11](./screenshot.png) |

## Tested environment

- **Windows (verified by author):** Microsoft Windows 11 Home (`10.0.26300`, Build `26300`, x64), Blood `0.0.28` (`#905363dd`), Direct3D 12 (no browser, no WebView, no Electron).
  - Bridged default binary (`tip-splitter.exe`): `1,849,856` bytes (~1.76 MB release). Verified live typing (`84.50`), clicking `25%` and `+` (`3 people` -> `$35.21`), and JSON persistence (`{"tip":"25"}` in `%LOCALAPPDATA%\lovablood-native\tip-splitter.json`).
  - Hand-written mode (`tip-splitter.exe --hand`): verified opening cleanly; originally captured at `1,625,088` bytes (~1.55 MB) in #110 with `$84.50 + $21.13 (25%) / 3` -> `$35.21`.
- **Linux (verified during PR #110 review, before the bridge):** Ubuntu 24.04 x86_64, Blood `0.0.28`, Clang 19, `wgpu-native v29.0.0.0`, and Mesa software Vulkan on a virtual X11 screen (`1.46 MB` binary).
- **Not yet tested:** the new bridge on Linux/macOS, real Linux hardware GPU drivers, and Wayland.

## Build and run (one command)

The entrypoint remains `native_app.main` so packaging experiments like [#112](https://github.com/adirbenyossef/lovablood/issues/112) work with either view.

On Windows (PowerShell):

```powershell
.\experiments\native\build.ps1 -Run
# Or open the hand-written view:
.\experiments\native\dist\tip-splitter.exe --hand
```

On macOS / Linux (needs Blood `0.0.28` plus the platform's `pkg/ui` toolchain):

```sh
./experiments/native/build.sh
./experiments/native/dist/tip-splitter
# Or: LOVABLOOD_VIEW=hand ./experiments/native/dist/tip-splitter
```

On Linux, the build still passes without a GPU renderer, and launching the binary exits with code `2`: with the desktop packages installed but no `wgpu-native`, it prints `"ui linux: built without the wgpu-native v29 renderer"` (and without the desktop window headers, `"native window host unavailable"`).

The build script stages this repo's `vein/`, `starter/app/package.blood`, the untouched `examples/tip-splitter/app.blood` and `app_tests.blood`, `experiments/native/native/`, and `experiments/native/package.lock` into a temporary folder, then runs:

1. `blood pkg fetch` (from the committed `package.lock`, verifying `ui` and its 9 dependencies)
2. `blood check`
3. `blood test --engine native` (`31/31` passed: `app_tests.blood` + `vein` tests + `native_tests.blood`)
4. `blood build --release native -o experiments/native/dist/tip-splitter.exe`

### Web version still builds from the same `app.blood`

Nothing in `examples/tip-splitter/` or `vein/` was modified. Staging `starter/` + `vein/` + `examples/tip-splitter/app.blood` and `app_tests.blood` under Blood `0.0.28` passed:

- `blood pkg lock` -> `5 verified dependencies`
- `blood check app vein` -> `ok: check`
- `blood test app vein` -> `24/24 passed`
- `starter/build.sh` built `app.wasm` and the server during PR #110 review on Ubuntu 24.04 (`wasm-ld` was not installed on the test Windows host).

## What is included

- `native/package.blood`: Declares `native_app` depending on `vein`, `app`, and `ui` (`source: .Blood`, `allow_ffi: true`, `allow_callbacks: ["blood_ui_live_relayout_cb"]`), with `caps: [.Fs, .Env, .Stdio]`.
- `package.lock`: Pinned dependency lockfile copied into the staged workspace before `blood pkg fetch`.
- `native/host.blood`: Local `vein.Cmds<app.Msg>` bridge that runs `app.start` and `app.on`, backs `cmds.save` / `cmds.load` with a JSON file (logging save errors to stderr), and records any unhandled browser command in `unhandled_ops` without crashing.
- `native/bridge.blood`: Generic `vein.View<Msg>` → `ui.View<BridgeMsg<Msg>>` bridge (zero references to `tip-splitter`). Parses the HTML emitted by `vein.View`, decodes entities, renders `el`, `text`, `field`, `toggle`, and `press`, wires clicks via `vv.clicks` and typing via `vein.View.asking`, and renders visible `[unsupported: <kind> (<key>)]` placeholders for everything else (`form`, `textarea`, `select`, `img`, `a`, `iframe`, `hold`, `voice`, `files`, `dialog`, `popup`, `status`, or unknown tags).
- `native/view.blood`: Hand-written native GPU view from #110 (`--hand` / `LOVABLOOD_VIEW=hand`).
- `native/main.blood`: Keeps `native_app.main`; opens the `ui.Window` (`440x560`) and selects bridged (default) or hand-written (`--hand`) view.
- `native/native_tests.blood`: 7 tests covering HTML parsing, clicking `25%` + `+` and typing `84.50` through the bridge (asserting `m.tip`, `m.people`, `m.bill`, `$35.21`, and the rendered `each` node), visible placeholders for unsupported Vein elements, headless + interactive hand-written view tests, `save`/`load` persistence, and unhandled-op safety.

## Bridge vs. hand-written view

| Aspect | `bridge.blood` (generic, #113) | `view.blood` (hand-written, #110) |
| --- | --- | --- |
| Code size | `460` lines once (shared across apps) | `186` lines **per app** |
| Per-app native code | **0 lines** (reuses `app.draw`) | Full view rewritten in `pkg/ui` |
| Visual polish | Clean and readable; follows HTML order/nesting | Tighter hierarchy (labels, breakdown line, centered card) |
| Extra desktop shortcuts | None yet (`app.draw` has no keymap) | `Up`/`Down` (people), `Esc` (clear bill) |
| Unsupported Vein elements | Shown explicitly as `[unsupported: <kind>]` | Hand-mapped or omitted by author |
| Binary size (Win x64 release) | `1.76 MB` (includes both views) | `1.55 MB` (standalone in #110) |
| `vein/` changes needed | **None** | **None** |

## Stretch probe: `examples/habits`

We staged `vein/` + the untouched `examples/habits/app.blood` + our untouched `native/bridge.blood` under Blood `0.0.28` with a headless `ui.Scene` test (`date: "2026-12-31"`, `habits: ["Walk"]`):

- `blood pkg fetch` -> `10 verified dependencies`
- `blood check` -> `ok: check`
- `blood test --engine native` -> `21/21 passed` (nodes `title`, `add`, `habit-Walk/tick`, and `choose` all produced rects in `ui.Scene`).

What `examples/habits` needs before it works interactively in a desktop window:

1. **Bridge `form`:** `v.form("add", ...)` currently renders as a visible `[unsupported: form (add)]` placeholder, hiding the input and Add button inside it. Supporting `form` as a row/col container that forwards Enter in child fields to `data-submit` is the single highest-value next primitive.
2. **Host `vein.Cmds` ops:** `cmds.now` (local clock/date), `cmds.after` (via `ui.Cmds.after`), and `cmds.random` (for "Pick one for me"). Without `cmds.now`, `m.date` stays empty so `habits` stays on `"Looking at the calendar"`.

## What we learned

- **Zero changes to `vein/` are needed for a working prototype.** Reading `vein.View.out` + `vv.clicks` and calling `vein.View.asking` inside `ui.View.field` works cleanly in Blood `0.0.28` and keeps `app.blood` completely untouched.
- **One subtle thing to know about `vein/`:** `v.form`, `v.dialog`, `v.popup`, and `v.status` carry semantics (`data-submit`, `data-close`, `aria-live`) that a bridge can parse directly from HTML attributes — though if a native bridge ever becomes a real feature, exposing a lightweight typed node tree from `vein` would eliminate the 110-line HTML parser and entity round-trip.
- **Typing through `vein.View.asking` works cleanly in both headless tests and live D3D12,** though calling `app.draw` on every keystroke could become noticeable on very large lists.

## Recommendation

**Build the generic `vein.View` → `ui.View` bridge first, and keep hand-written `view.blood` as an optional escape hatch.**

For small Lovablood apps like `tip-splitter`, the bridge gets ~85–90% of the visual quality of a hand-written window with **zero extra code per app** and zero risk of the web and native views drifting apart. Hand-written `ui` views are still better when an app wants custom desktop chrome, keyboard shortcuts, or dense layouts (like Aorta), so supporting both side by side is the sweet spot.

### Next steps

1. Add `form` container + Enter-to-submit, `dialog`/`popup`, `select`, `textarea`, and `status` to `bridge.blood`.
2. Add `now`, `zone`, `after`, `random`, and clipboard `copy` to `host.blood` — that unlocks `examples/habits` end to end without network access.
3. Run `build.sh` on Linux/macOS to confirm the bridged window renders cleanly across all three platforms.
4. If the bridge graduates beyond `experiments/`, consider having `vein` optionally emit a typed tree directly instead of serializing/parsing HTML.
