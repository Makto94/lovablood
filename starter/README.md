# An app made with Lovablood

It is written in [Blood](https://blood-lang.org) 0.0.25 and doesn't need Lovablood to build or run.

    ./build.sh
    cd dist && ./server 8080

| Folder | What it is |
|---|---|
| `app/` | The app: its state, screens, rules, tests and style |
| `vein/` | The small view layer that turns `draw` into HTML. `host.js` is the only JavaScript |
| `web/` | The browser build |
| `server/` | The program that serves the app and saves its data in `app.db` |

The server listens on this computer only and has no sign-in. Put a proxy with HTTPS and sign-in in front of it before other people use it.
