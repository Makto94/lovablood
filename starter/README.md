# An app made with Lovablood

It is written in [Blood](https://blood-lang.org) 0.0.25 and doesn't need Lovablood to build or run.

    ./build.sh
    cd dist && ./server 8080

| Folder | What it is |
|---|---|
| `app/` | The app: its state, screens, rules, tests, style and pictures |
| `vein/` | The small view layer that turns `draw` into HTML. `host.js` is the only JavaScript |
| `web/` | The browser build |
| `heart/` | What the server keeps: tables, accounts, files and calls to other services |
| `server/` | The program that serves the app |

`data()` in `app/app.blood` says what the server keeps and who may see it. Started like this, the server listens on this computer only and keeps everything in the folder `data`: copy that folder to back it up. `./server --public` listens on every address at `$PORT`, for a container behind HTTPS. The `Dockerfile` runs it that way.

| Variable | What it does |
|---|---|
| `HEART_DIR` | Another folder for the data |
| `HEART_BUCKET` | Keeps the data in this Google Cloud Storage bucket instead, with the identity Google gives the server |
| `HEART_SECRETS` | `{"key": "...", "secrets": [{"name": "WEATHER_KEY", "host": "api.example.com", "value": "..."}]}`. `key`, of 32 characters or more, lets its holder manage the data through `/_manage` |

A container's own disk is lost when it stops. Mount a volume at `HEART_DIR`, or use a bucket.
