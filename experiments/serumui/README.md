# SerumUI in Vein (experiment)

A small Vein port of one [SerumUI](https://github.com/rishabhx29/serumui) palette (**CrimsonNocturne**) and two components (**Button** and **Card**), built for [issue #73](https://github.com/adirbenyossef/lovablood/issues/73).

SerumUI normally draws with Blood's `pkg/ui` (no CSS). Here, the component names and visual tokens carry over while Vein draws HTML and `app/style.css` handles layout, hover, pressed, disabled, and focus states.

## What's included

- `app/serumui.blood`: `ButtonKind` (`Primary`, `Secondary`, `Ghost`, `Danger`), `ButtonSize` (`Sm`, `Md`, `Lg`), `ButtonSpec`, `button_class`, `srm_button`, and `srm_card`.
- `app/style.css`: `CrimsonNocturne` CSS variables (`--paper` and `--accent` as `#rrggbb`) plus `.srm-btn*` and `.srm-card*` styles with `:focus-visible` outlines.
- `app/app.blood`: Demo app showing the live state card, all four button kinds, three button sizes, and disabled buttons. Pressing any enabled button increments the counter and updates the card and live `status` region.
- `app/app_tests.blood`: Unit tests for model updates, `button_class`, rendered markup, and inert disabled buttons.
- `build.sh`: Stages a temporary workspace from this repo's `starter/` and `vein/`, then checks, tests, and builds the app.

## Run it

Needs Blood 0.0.25, `clang` 16+, and `wasm-ld`. No AI key is needed.

```sh
./experiments/serumui/build.sh
cd experiments/serumui/dist && ./server 8080
```

`./experiments/serumui/build.sh` runs `blood pkg fetch`, `blood check`, `blood test`, builds `app.wasm` and `server`, and ends with `PASS: ...` (or exits non-zero on failure).

## Copy into another Lovablood app

1. Copy `experiments/serumui/app/serumui.blood` into your app's `app/` folder.
2. Copy the `:root` palette tokens and the `.srm-card*` / `.srm-btn*` blocks from `experiments/serumui/app/style.css` into your app's `app/style.css`.
3. Call `srm_card` and `srm_button` from `draw` in `app/app.blood`:

```blood
srm_card(mut v, "settings", "Settings", "Saved in this browser.") { mut v =>
    srm_button(mut v, "save", "Save", ButtonSpec { kind: .Primary }, .Save)
    srm_button(mut v, "delete", "Delete", ButtonSpec { kind: .Danger, disabled: true }, .Delete)
}
```

## Notes from porting to Vein

- **Disabled buttons:** `vein.View` doesn't expose an HTML `disabled` attribute or a `type="button"` option on `v.el`/`v.text`. Disabled buttons in `srm_button` use `v.aria("disabled", "true")` and `v.text("button", ...)` with no `data-click` handler so neither clicks nor Enter fire `msg`. If a disabled button is ever placed inside a `v.form`, Vein would need a native `disabled` flag (or `type="button"` on non-submit buttons) so it can't submit the form.
- **Primary button contrast:** Native SerumUI uses `#ffffff` text on `#e8605b` (`3.36:1`). This CSS port uses `#080b0f` (`--srm-accent-ink`) on `#e8605b` (`5.87:1`) to clear 4.5:1 WCAG AA contrast while keeping the `CrimsonNocturne` accent.
