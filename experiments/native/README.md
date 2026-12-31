# Native GPU desktop window (experiment)

A small experiment for [issue #106](https://github.com/adirbenyossef/lovablood/issues/106): running `examples/tip-splitter` as a native GPU desktop window with Blood's `ui` package, keeping its `app.blood` (`Model`, `Msg`, `start`, `on`) completely unchanged.

All code in this folder is original and shared under Lovablood's MIT license.

![Tip splitter running in a native GPU window on Windows 11](./screenshot.png)

## Tested environment

- **Windows (verified by author):** Microsoft Windows 11 Home (`10.0.26300`, Build `26300`, x64), Blood `0.0.28` (`#905363dd`), Direct3D 12 (no browser, no WebView, no Electron), `1,625,088` bytes (~1.55 MB release `tip-splitter.exe`). Verified live keyboard typing (`84.50`), mouse clicks on `25%` and `+` (`3 people` -> `$35.21`, `$84.50 + $21.13 (25%) / 3`), and local JSON persistence (`{"tip":"25"}` in `%LOCALAPPDATA%\lovablood-native\tip-splitter.json`).
- **Linux (verified during PR #110 review):** Ubuntu 24.04 x86_64, Blood `0.0.28`, Clang 19, `wgpu-native v29.0.0.0`, and Mesa software Vulkan on a virtual X11 screen (`1.46 MB` binary). Same `$35.21` result, typing, `Up`, `Escape`, `Tab`+`Space`, and persistence (including surviving a damaged JSON file).
- **Not yet tested:** macOS, a real desktop / GPU driver on Linux, and Wayland.

## Build and run (one command)

On Windows (PowerShell):

```powershell
.\experiments\native\build.ps1 -Run
```

On macOS / Linux (needs Blood `0.0.28` plus the platform's `pkg/ui` toolchain):

```sh
./experiments/native/build.sh
./experiments/native/dist/tip-splitter
```

On Linux, without `wgpu-native` installed, the build still passes, but running the binary exits with code `2` and prints `"native window host unavailable"`.

The build script stages this repo's `vein/`, `starter/app/package.blood`, the untouched `examples/tip-splitter/app.blood` and `app_tests.blood`, `experiments/native/native/`, and `experiments/native/package.lock` into a temporary folder, then runs:

1. `blood pkg fetch` (from the committed `package.lock`, verifying `ui` and its 9 dependencies)
2. `blood check`
3. `blood test --engine native` (`28/28` passed: `app_tests.blood` + `vein` tests + `native_tests.blood`)
4. `blood build --release native -o experiments/native/dist/tip-splitter.exe`

### Web version still builds from the same `app.blood`

Staging `starter/` + `vein/` + the exact same `examples/tip-splitter/app.blood` and `app_tests.blood` under Blood `0.0.28` passed:

- `blood pkg lock` -> `5 verified dependencies`
- `blood check app vein` -> `ok: check`
- `blood test app vein` -> `24/24 passed`
- `starter/build.sh` built `app.wasm` and the server during PR #110 review on Ubuntu 24.04 (`wasm-ld` was not installed on the test Windows host).

## What is included

- `native/package.blood`: Declares `native_app` depending on `vein`, `app`, and `ui` (`source: .Blood`, `allow_ffi: true`, `allow_callbacks: ["blood_ui_live_relayout_cb"]`), with `caps: [.Fs, .Env, .Stdio]`.
- `package.lock`: Pinned dependency lockfile copied into the staged workspace before `blood pkg fetch`.
- `native/host.blood`: Local `vein.Cmds<app.Msg>` bridge that runs `app.start` and `app.on`, backs `cmds.save` / `cmds.load` with a JSON file (logging save errors to stderr), and records any unhandled browser command in `unhandled_ops` without crashing.
- `native/view.blood`: Native GPU view (`draw_native`) calling `app.cents`, `app.share`, and `app.dollars` and dispatching `app.Msg` directly. Also adds `Up`/`Down` (people) and `Esc` (clear bill) shortcuts.
- `native/main.blood`: Opens the `ui.Window` (`440x560`), picks a per-user JSON path (`%LOCALAPPDATA%\lovablood-native\tip-splitter.json` on Windows, `~/.local/share/lovablood-native/tip-splitter.json` on POSIX), and runs `win.run_with`.
- `native/native_tests.blood`: Headless `ui.Scene` render tests (empty, valid, invalid), interactive click (`25%`) + key (`Up`) dispatch test, `save`/`load` persistence round-trip, and unhandled-op safety check.

## What we learned

### What works well

- **`app.blood` carries over with zero changes.** `Model`, `Msg`, `start`, `on`, and pure helpers (`cents`, `share`, `dollars`) compile, test, and run natively on Blood `0.0.28` without touching a single line.
- **Fast, tiny native binary.** One self-contained ~1.55 MB `.exe` opens straight into Direct3D 12 with crisp text, rounded shapes, hover/pressed feedback, and real mouse/keyboard handling.
- **`ui.Scene` makes native UI testable headlessly.** Rendering `draw_native` for empty, valid, and invalid states runs inside `blood test --engine native` with `ui.FakeShell {}` and `ui.OutlineText {}` — no screen required.
- **No external fonts or assets needed** for a clean starter UI; Blood's built-in `FACE_*` slots look crisp out of the box on Windows.

### What doesn't carry over yet

- **Most `vein.Cmds` ops need a native host.** Only `save` and `load` are wired up here. `fetch`, `after`, `zone`, `now`, `random`, `copy`, `open`, `focus`, `scroll`, `post`, `routes`, and live table watches are currently recorded in `unhandled_ops` and ignored.
- **No CSS.** `app/style.css` is unused in the native window; colors, padding, borders, and layout live in `native/view.blood`.
- **Two views to maintain** if a separate `native/view.blood` sits beside `app.blood`'s `draw(m, vein.View<Msg>)`.
- **Keyboard focus / accessibility details** (e.g. `Tab` order and screen-reader labels) were not audited in this first step.
- **No `app.wasm` build check on Windows** without `wasm-ld` installed.
- **macOS and Linux hardware GPUs not tested yet.** `build.sh` ran on Ubuntu 24.04 with Mesa software Vulkan on virtual X11 during PR #110 review; macOS (Metal), hardware Vulkan on Linux, and Wayland have not been run yet. Without `wgpu-native` on Linux, the binary builds cleanly but exits with code `2` and `"native window host unavailable"`.

### Who writes what: AI vs. Lovablood

| Piece | Who provides it | Notes |
| --- | --- | --- |
| `app.blood` (`Model`, `Msg`, `on`, helpers) | AI (same file as web) | Unchanged between web and native. |
| `native/package.blood`, `native/main.blood`, `build.{ps1,sh}` | Lovablood (once, shared) | Pure boilerplate per workspace. |
| `native/host.blood` (`vein.Cmds` bridge) | Lovablood (once, shared) | Can grow to cover `after` (`ui.Cmds.after`), `random`, `now`, `copy`, `focus`, and eventually `fetch` / data sync. |
| `native/view.blood` | AI per app **or** a translator | Small apps are easy for an AI to write in `ui` directly; bigger apps benefit from a small translator (see below). |

### Alternative considered: translating `vein.View` into `ui` calls

For a prototype, writing `native/view.blood` directly gave much cleaner spacing, typography, and keyboard shortcuts than blindly converting HTML tags. Longer term, **a thin adapter over `vein.View` (or a small semantic subset: `el`, `text`, `field`, `toggle`, `press`, `form`, `dialog`)** could render *existing* Lovablood apps with zero extra AI-generated view code — just reading a small theme token map instead of full CSS. It wouldn't match every arbitrary CSS layout, so keeping the option of a custom `native/view.blood` still makes sense.

## What to do next

1. **Test `build.sh` on macOS and Linux** with a real display / GPU toolchain to confirm all three platforms open the same window.
2. **Cover the easy `vein.Cmds` ops in `host.blood`:** `after` (via `ui.Cmds.after`), `random`, `now`, `zone`, and clipboard `copy` require no network or browser.
3. **Prototype a small `vein.View -> ui.View` bridge** on 2–3 examples (`tip-splitter` plus one list/form app) to compare how far automatic translation gets versus generating `native/view.blood`.
4. **Decide whether a native app stays local-only or talks to the app's server** (which would bring in `http` + `tls.awslc`).
