# An app made with Lovablood

It is written in [Blood](https://blood-lang.org) 0.0.25 and doesn't need Lovablood to build or run.

    ./build.sh
    cd dist && ./server 8080

Once it is built, `blood run server` in this folder starts it too.

| Folder | What it is |
|---|---|
| `app/` | The app: its state, screens, rules, tests, style and pictures |
| `vein/` | The small view layer that turns `draw` into HTML. `host.js` is the only JavaScript |
| `web/` | The browser build |
| `heart/` | What the server keeps: tables, accounts, files and calls to other services |
| `server/` | The program that serves the app |

`data()` in `app/app.blood` says what the server keeps and who may see it. Started like this, the server listens on this computer only and keeps everything in the folder `data`, in the folder it is started from: copy that folder to back it up. So `cd dist && ./server` keeps it in `dist/data`, and `blood run server` in `data` beside `dist`. The two don't share anything, unless `HEART_DIR` names one folder for both. Git ignores both. `./server --public` listens on every address at `$PORT`, for a container behind HTTPS. The `Dockerfile` runs it that way.

| Variable | What it does |
|---|---|
| `HEART_DIR` | Another folder for the data |
| `HEART_BUCKET` | Keeps the data in this Google Cloud Storage bucket instead, with the identity Google gives the server |
| `HEART_SECRETS` | `{"key": "...", "secrets": [{"name": "WEATHER_KEY", "host": "api.example.com", "value": "..."}]}`. `key`, of 32 characters or more, lets its holder manage the data through `/_manage` |

The server also gives a web app manifest and an icon, so people can put the app on a phone's home screen, where it opens without the browser's bars. The icon is the first letter of the title on the app's main color, or `app/pictures/icon.png` if that is a square PNG of at least 192 by 192 pixels.

If the app declares `jobs` in `data()`, the server does them while it runs, by its own clock. One that was missed runs once at the next start. It needs the system's time zone files, the package `tzdata`, and for emails `"mail": {"key": "...", "from": "...", "owner": "..."}` in `HEART_SECRETS`. If something puts the server to sleep, let a timer send `POST /_jobs` every hour: it does what is due, and nothing when nothing is, so a call too many does no harm. Publishing from Lovablood sets up such a timer in Google Cloud.

If the app sells something, `"pay": {"live": "sk_live_...", "hook": "whsec_..."}` in `HEART_SECRETS` holds the key of your Stripe account and the signing secret of a webhook endpoint there. `hook` is optional: with it, the server takes Stripe's events at `/_stripe`, in the format Snapshot, and asks Stripe at once about the order that one names. Without it, that address answers 404.

A container's own disk is lost when it stops. Mount a volume at `HEART_DIR`, or use a bucket. With a read-only disk (`docker run --read-only`), add `--tmpfs /tmp`: the server needs that folder for its calls to a bucket, to Resend and to other services.
