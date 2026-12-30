# Phonema local voice-to-prompt demo (experiment)

A small standalone demo for [issue #90](https://github.com/adirbenyossef/lovablood/issues/90): pick a short audio clip (up to 30 seconds), transcribe it on your own computer with [Phonema](https://github.com/tedin7/phonema) `v0.3.0` (pure Blood, `caps: [.Scheduler]` only), and land the transcript in an editable text box.

Nothing leaves the computer, no audio clip is ever written to disk, and there is no "Send" button.

## Build and start

Needs Blood `0.0.28` (pinned in `experiments/phonema/workspace.blood`; Lovablood's root workspace pins `0.0.25`) and `clang` 16+. No AI key, Python, or Whisper model is needed to build or run the checks.

Build (checks, tests, and compiles `./experiments/phonema/dist/phonema-demo`):

```sh
./experiments/phonema/build.sh
```

Start (listens on `127.0.0.1:4610` only; pass a port as `--port PORT` or positional `PORT`, and `--full-ctx` to disable dynamic encoder context shrinking):

```sh
# Without a model (starts cleanly and explains what is missing)
./experiments/phonema/dist/phonema-demo

# With a local Whisper GGML (.bin) or Phonema (.phnz) model
./experiments/phonema/dist/phonema-demo --model /path/to/ggml-small-q5_1.bin

# Optional CLI one-shot mode (decodes WAV in memory, prints JSON)
./experiments/phonema/dist/phonema-demo --transcribe clip.wav --model /path/to/ggml-small-q5_1.bin --lang en
```

Then open `http://127.0.0.1:4610` in your browser (tested in Firefox and Chromium). `PHONEMA_MODEL` also works instead of `--model`.

## Getting a model (optional, never automatic)

Nothing downloads by itself. If you do not already have a Whisper GGML model, run the opt-in helper script, which prints the exact size, license, pinned commit URL, and SHA-256 digest, asks before downloading into `experiments/phonema/models/` (gitignored), and verifies SHA-256 before saving:

```sh
./experiments/phonema/download-model.sh              # list sizes, licenses, and notes
./experiments/phonema/download-model.sh small-q5_1   # 181.3 MiB (MIT, multilingual, highest accuracy incl. Hebrew)
./experiments/phonema/download-model.sh hnf2-qat-v2  #  93.4 MiB (MIT, 2.5-bit QAT v2: multilingual + native Hebrew, faster)
./experiments/phonema/download-model.sh tiny         #  74.1 MiB (MIT, multilingual, fastest, lower accuracy)
./experiments/phonema/download-model.sh hnf2-qat     #  86.7 MiB (MIT, 2.5-bit QAT v1: EN/ES/FR/IT Latin script; transliterates Hebrew)
```

## Reproducible check (no model needed)

Needs `curl` and standard POSIX shell tools (`dd`, `printf`, `grep`); no Python or model required:

```sh
./experiments/phonema/check.sh
```

Runs:
- Blood unit tests (`blood test`): 16 kHz mono PCM16 WAV decode, 32 kHz stereo downmix + anti-aliased resampling, `data`-before-`fmt` chunk order, `WAVE_FORMAT_EXTENSIBLE` full GUID validation, IEEE float WAV decode, raw 16 kHz `f32` PCM decode, rejection of empty/corrupt/truncated/`0xFFFFFFFF`/non-audio/NaN/`>30 s` clips, missing-model status (with all 99 Whisper languages) & refusal, and loopback `Host`/`Origin`/`Sec-Fetch-Site`/URL-decoded query checks.
- Live loopback HTTP checks against `dist/phonema-demo` started without a model on `127.0.0.1`: editable `<textarea dir="auto">`, no Send button or `<form action=...>`, exact CSP (`default-src 'self'`, `frame-ancestors 'none'`), `/api/status` missing-model hint + `Host: localhost:<port>`, `/api/check-clip` valid WAV decoding in memory, `/api/transcribe` `503 missing_model`, `400 invalid_audio` on PNG and `31 s` clips, `413` on `>12 MB` payloads, `403` on missing `x-phonema-demo` (both routes) and empty `x-phonema-demo` (`/api/transcribe`), cross-origin `Origin`, `Sec-Fetch-Site: same-site`, and spoofed `Host` (`evil.example` and `127.0.0.1.evil.com`), zero files written in the server working directory, and non-zero exit on a nonexistent `--model` path.

## How it works

- **Browser (`web/`):** Reads supported languages from `/api/status` (`Auto-detect` plus all 99 Whisper v1/v2 languages, or 100 for v3 / 1 for English-only models). Decodes any browser-supported audio clip (WAV, MP3, OGG, FLAC, M4A, WebM) locally with `OfflineAudioContext` directly at 16 kHz mono `Float32Array` PCM and POSTs the raw samples to `/api/transcribe` on `127.0.0.1` with header `x-phonema-demo: 1`. Falls back to raw WAV upload only for RIFF/WAVE files within the 12 MB limit.
- **Server (`audio.blood`, `engine.blood`, `server.blood`, `main.blood`):** Binds `http.LOOPBACK` (`127.0.0.1`) only, checks `Host`, `Origin`, `Sec-Fetch-Site`, and non-empty `x-phonema-demo` on `POST`, sends strict CSP (`default-src 'self'; frame-ancestors 'none'`), validates and decodes clips strictly in memory, keeps the loaded `phonema.WhisperModel` in RAM across requests, handles one request at a time (a second request waits in line until the current transcription finishes), and calls `phonema.transcribe_par` inside `provide { std.tasks.PoolTasks }` (same shape as `cli/main.blood`).
- **Capabilities:** `phonema` itself declares `caps: [.Scheduler]` only. The standalone demo server adds Blood's `http` package (`[.Clock, .Fs, .Net, .Process, .Random, .Scheduler]` plus `http`'s standard transitive grants) solely to serve `127.0.0.1` and read the local model file.
- **Editable box:** Uses `<textarea dir="auto">` (with `unicode-bidi: plaintext` and multi-script font fallbacks) so LTR and RTL transcripts can be reviewed and edited before a person copies or uses them. If a person edits the box (before or while a transcription runs), the next transcription appends instead of replacing their words until they clear or empty the box.

## Tested on Linux x86_64

- **Machine:** Linux x86_64 (Debian 13, kernel 6.12, 16-vCPU AMD KVM VM with AVX2/FMA, 31 GiB RAM), Blood `0.0.28`, Phonema `v0.3.0` (`dynamic_audio_ctx: true` by default; model loaded once in RAM; earlier `small-q5_1` / `tiny` / `v1` rows captured on `v0.2.0` and `hnf2-qat-v2` captured on `v0.3.0`).
- **Apple Silicon:** Not tried (no Apple Silicon machine available here).
- **Clips (not committed):** Six public clips from [Google FLEURS](https://huggingface.co/datasets/google/fleurs) (`test` split, CC-BY-4.0):
  - English (`en_us`, [`test.tsv`](https://huggingface.co/datasets/google/fleurs/resolve/main/data/en_us/test.tsv)):
    - `id=1675` (8.76 s): `All nouns, alongside the word Sie for you, always begin with a capital letter, even in the middle of a sentence.`
    - `id=1728` (5.76 s): `The cabbage juice changes color depending on how acidic or basic (alkaline) the chemical is.`
    - `id=1972` (4.32 s): `Many people don't think about them as dinosaurs because they have feathers and can fly.`
  - Hebrew (`he_il`, [`test.tsv`](https://huggingface.co/datasets/google/fleurs/resolve/main/data/he_il/test.tsv)):
    - `id=1703` (7.44 s): `מרטלי השביע אתמול ועדת בחירות זמנית (CEP) חדשה בת תשעה חברים.`
    - `id=1822` (9.84 s): `סולטאן מרוקו בנה את העיר מחדש בתור דאר אל-ביידא והיא קיבלה את השם קזבלנקה מסוחרים ספרדים שהקימו בה מרכזי סחר.`
    - `id=1991` (7.32 s): `בזמן תקופה זו בהיסטוריה האירופאית, הכנסייה הקתולית, שהפכה לעשירה ורבת כוח, ספגה ביקורת קפדנית.`

### Model load & warm transcription times (`dynamic_audio_ctx: true`)

Models are read and parsed once at server startup (`load_ms`, covering both file read and `phonema.load_model`) and reused from memory for each clip (`transcribe_ms`).

| Model | Size | Load | EN (`1675` / `1728` / `1972`) | HE (`1703` / `1822` / `1991`) |
|---|---:|---:|---|---|
| [`ggml-small-q5_1.bin`](https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin) | 181.3 MiB | 214 ms | 4.86 s / 2.90 s / 2.34 s | 5.11 s / 7.69 s / 8.91 s |
| [`ggml-small-qat-hnf2-v2-q5emb.phnz`](https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/da498552614c379af560da7496c2d157a6e9cc5c/ggml-small-qat-hnf2-v2-q5emb.phnz) | 93.4 MiB | 240 ms | 3.22 s / 2.16 s / 2.00 s | 3.46 s / 5.43 s / 4.35 s |
| [`ggml-tiny.bin`](https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin) | 74.1 MiB | 160 ms | 1.20 s / 0.93 s / 0.97 s | 1.47 s / 1.88 s / 1.60 s |
| [`ggml-small-qat-hnf2.phnz`](https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/46011a8959f2201af7302aa879fc118277d6a744/ggml-small-qat-hnf2.phnz) | 86.7 MiB | 223 ms | 4.03 s / 4.23 s / 5.63 s | 4.22 s / 7.08 s / 5.19 s |

*(On an isolated 16-vCPU pass without concurrent browser runs, `ggml-small-q5_1.bin` with `dynamic_audio_ctx: true` ran in 1.92–4.00 s EN and 3.63–5.70 s HE, roughly 2×–3.4× faster than `--full-ctx` at 6.61–7.86 s EN and 7.52–10.27 s HE.)*

### Raw transcripts (verbatim, mistakes included)

#### `ggml-small-q5_1.bin` (181.3 MiB)
- **EN `1675` (`lang=en`, 4.86 s):** `All nouns alongside the words "safe" for you always begin with a capital letter, even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 2.90 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 2.34 s):** `Many people don't think about them as dinosaurs because they have feathers and can fly.` *(also run with `lang=auto` → detected `en`, 2.35 s, identical text)*
- **HE `1703` (`lang=he`, 5.11 s):** `מרק להשביע את מול ועדת חדשה ועדת בחירות זמנית חדשה בת תשע חברים`
- **HE `1822` (`lang=he`, 7.69 s):** `סולטן מרוק ובנה את העיר מחדש בתור דר על בי דב וקיבלה את השם כזה בלנקה מסוכרים ספרדים שיקימו במרכזי שחר.`
- **HE `1991` (`lang=he`, 8.91 s):** `בזמן תקופה זו בהיסטוריה אירופאית, הכנסייה הקטולית שהפכה להשירה ורבת כוח, ספגה ביקורת כבדנית.` *(also run with `lang=auto` → detected `he`, 6.92 s, identical text)*

#### `ggml-tiny.bin` (74.1 MiB)
- **EN `1675` (`lang=en`, 1.20 s):** `All now is alongside the world's safe for you, always begin with a capital letter, even the middle of a sentence.`
- **EN `1728` (`lang=en`, 0.93 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 0.97 s):** `Many people don't think about them as senators because they have feathers and conflite.` *(`lang=auto` → detected `en`, 0.76 s, identical text)*
- **HE `1703` (`lang=he`, 1.47 s):** `מרק לי שביע את מול ועדת חדשה מדת פרירוז מנית חדשה, בטתי שחברי`
- **HE `1822` (`lang=he`, 1.88 s):** `סולטן מרוק ובנה את העיר מחדש ובתור דר על בי דבוקי בלה את השם כזה בלמק המסוכרים ספרדים שהקימו במארכזי סכר`
- **HE `1991` (`lang=he`, 1.60 s):** `בזמת כופע זו בייסטוריה אירופית, הכנסייה כתולית שהפחה לשירה ורבט כוח סבגה ביקור את קבדנית.` *(`lang=auto` → detected `he`, 1.78 s, identical text)*

#### `ggml-small-qat-hnf2-v2-q5emb.phnz` (93.4 MiB, 2.5-bit multilingual QAT v2 + Q5_1 embeddings, `v0.3.0`)
- **EN `1675` (`lang=en`, 3.22 s):** `All now is alongside the world's safe for you always begin with a capital letter, even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 2.16 s):** `The cabbage juice changes color depending on how aesthetic, basic, alkaline the chemical is.`
- **EN `1972` (`lang=en`, 2.00 s):** `Many people don't think about them as dinosaurs because they have feathers and can fly.` *(`lang=auto` → detected `en`, 1.90 s, identical text)*
- **HE `1703` (`lang=he`, 3.46 s):** `מרק להשביע את מול ועדת חדשה, ועדת פירות זמנית חדשה, בת 9 חברים.`
- **HE `1822` (`lang=he`, 5.43 s):** `סולטן מרוק ובנה את העיר מחדש בתור דר על בי דבו קיבלה את השם כזה בלמק מסוכרים ספרדים שייקימו במרכזי שחר.`
- **HE `1991` (`lang=he`, 4.35 s):** `בזמן קופה זו בהיסטוריה אירופאית, הכנסייה הקטולית שאפרה להשירה ורבת כוח ספגה ביקורת קבדנית.` *(`lang=auto` → detected `he`, 4.44 s, identical text)*

#### `ggml-small-qat-hnf2.phnz` (86.7 MiB, 2.5-bit QAT v1)
- **EN `1675` (`lang=en`, 4.03 s):** `All nows alongside the world say for you always begin with a capital letter even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 4.23 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 5.63 s):** `Many people don't think about them as dinosaur because they have feathers and can fly.` *(`lang=auto` → detected `en`, 4.07 s, identical text)*
- **HE `1703` (`lang=he`, 4.22 s):** `Markly, ישbia et Mool, ועדת חדשה, ועדת פירוזמנית חדשה, battetishah averim.`
- **HE `1822` (`lang=he`, 7.08 s):** `Sultan Marokobana, etä-eer מחדash, בתor Dar, al-Beidavu, kibla, etashem, kazablanca, misochrims, faradim, shaykimu, b'amerkaze, sacha.`
- **HE `1991` (`lang=he`, 5.19 s):** `Besmant Kufa זob, by history, European, a Klesia-Katollich, afrala Shiravir Abad-Kuach, savgabi Kourt Kabdanit.` *(`lang=auto` → detected `he`, 4.79 s, identical text)*

### Notes from these runs

- **Real browser end-to-end checks (Firefox 157.0 and Chromium):** Verified on `127.0.0.1` against both no-model and `ggml-small-q5_1.bin` servers (`en_3_1972.wav` and `he_3_1991.wav`): both browsers loaded all 99 Whisper languages plus `Auto-detect`, resampled both clips locally via `AudioContext` / `OfflineAudioContext`, sent zero requests outside `127.0.0.1`, landed English and RTL Hebrew transcripts into the editable `<textarea dir="auto">`, and accepted keyboard edits directly on the result.
- **Language auto-detection:** On the two clips tested (`1972` and `1991`), all three models detected `en` and `he` under `lang=auto`, producing the same text as explicit language selection.
- **Why `hnf2-qat` (v1) transliterated Hebrew vs `hnf2-qat-v2` (v2):** The v1 checkpoint (`86.7 MiB`) was distilled on Latin-script languages only (EN/ES/FR/IT), so it emitted Latin transliteration on Hebrew. The new multilingual `hnf2-qat-v2` checkpoint (`93.4 MiB`, frozen 5.5-bit `Q5_1` embeddings + multilingual QAT) stays in native Hebrew script on all three Hebrew clips while using ~80 MiB less RAM/disk and running faster than `small-q5_1` (standard `ggml-small-q5_1.bin` remains slightly more accurate when the extra ~80 MiB is available).
