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

Started like this, the server listens on this computer only and keeps data in `app.db`. `./server --public` listens on every address at `$PORT` and leaves saved data in each visitor's browser, because the app has no accounts. The `Dockerfile` runs it that way.
