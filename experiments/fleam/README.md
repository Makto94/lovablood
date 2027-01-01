# A Lovablood app for Fleam (experiment)

`wheres-the-sun.zip` is a Lovablood app, exactly as Lovablood exported it, for trying Lovablood projects in the [Fleam code editor](https://github.com/anartz/Fleam-Code-Editor). It ranks 40 destinations by the weather on your dates, with Open-Meteo's live forecasts and past weather. It has no keys and no accounts.

![The app: a map with the best places, and the ranking beside it](wheres-the-sun.png)

    unzip wheres-the-sun.zip && cd where-s-the-sun
    ./build.sh
    cd dist && ./server 8080

After one `./build.sh`, `blood run server` in the project's folder starts the same app, which is what an editor's Run button does.

It needs Blood 0.0.25, clang 16 or newer and `wasm-ld`. To try Fleam, [download a project of your own](../../docs/project.md#edit-it-in-fleam) instead: a new one needs no changes.

Fleam 1.1.5 comes with Blood 0.0.30, which refuses this ZIP. To open it there anyway, add `source: .Blood,` before `caps:` in the three `Grant` lines of `workspace.blood`. Then press F7 in Fleam and choose "Bring it up to date". Without the first step, that button changes nothing. On 2027-01-01 on Linux, the app then built in Fleam, passed its 125 tests and ran with F5.

What it does, how the points work and Open-Meteo's terms are in `app/README.md` inside the ZIP.
