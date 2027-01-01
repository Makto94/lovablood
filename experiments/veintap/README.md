# Veintap in the preview (experiment)

For [issue #94](https://github.com/adirbenyossef/lovablood/issues/94): someone clicks an element in the preview, and the agent gets the file, line and function that drew it.

Lovablood does this now, in `cli/place.blood`. This is the proof behind it, with a small command to try it alone.

The preview sends the `data-key` of the clicked element and of its parents. Those keys are looked up in the app's source with [Veintap](https://github.com/Traves-Theberge/veintap)'s `veintap.embed`. So nothing is marked: the app, its build, the export and what is published stay as they are.

    $ place where-s-the-sun page search find
    ["find" in app.controls (at app/app.blood:217:9)]
      in app.controls "search" (at app/app.blood:213:5)
      in app.draw controls(..) (at app/app.blood:180:9)
      in app.draw "page" (at app/app.blood:175:5)

## Try it

Needs Blood 0.0.25, which the app in the ZIP is pinned to, clang 16 or newer, `wasm-ld`, Node.js, `unzip`, and a checkout of Veintap (tried with `a25122ae5917`). With both workspaces in `test.sh` set to 0.0.28 and that compiler, it passes too. No AI key is needed.

    VEINTAP=/path/to/veintap ./experiments/veintap/test.sh

The test draws ["Where's the Sun?"](../fleam) in four states. In a throwaway copy, each element also says its true line. The test asks `place` about every element, using only the keys and the original source, and compares: 1531 elements, 888 different chains of keys, all found exactly. It also checks that the app's files are the same afterwards.

## What is where

- `place/main.blood`: describes the methods of `vein.View` to Veintap, and prints a place. The description has to follow `vein/view.blood`.
- `truth/main.blood`, `check.mjs`: only for the test.

## Limits

- Clicks in the preview are tested by `tests/select.mjs`, not here.
- Two calls with the same key in the same place, such as in the two halves of an `if`, both come back, and the text says so. That happened for one element each in the Duel, Classes and Contact examples.
- Only `app.draw` was tried as the start.
