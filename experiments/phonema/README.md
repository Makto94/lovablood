# Phonema local voice-to-prompt demo (experiment)

A small standalone demo for [issue #90](https://github.com/adirbenyossef/lovablood/issues/90): pick a short audio clip (up to 30 seconds), transcribe it on your own computer with [Phonema](https://github.com/tedin7/phonema) `v0.2.0` (pure Blood, `caps: [.Scheduler]` only), and land the transcript in an editable text box.

Nothing leaves the computer, no audio clip is ever written to disk, and there is no "Send" button.

## Build and start

Needs Blood `0.0.25` (the version Lovablood pins) and `clang` 16+. No AI key or model is needed to build or run the checks.

Build (checks, tests, and compiles `./experiments/phonema/dist/phonema-demo`):

```sh
./experiments/phonema/build.sh
```

Start (listens on `127.0.0.1:4610` only; pass a port as `--port PORT` or positional `PORT`):

```sh
# Without a model (starts cleanly and explains what is missing)
./experiments/phonema/dist/phonema-demo

# With a local Whisper GGML (.bin) or Phonema (.phnz) model
./experiments/phonema/dist/phonema-demo --model /path/to/ggml-small-q5_1.bin
```

Then open `http://127.0.0.1:4610` in your browser. `PHONEMA_MODEL` also works instead of `--model`.

## Getting a model (optional, never automatic)

Nothing downloads by itself. If you do not already have a Whisper GGML model, run the opt-in helper script, which prints the exact size, license, and URL and asks before downloading into `experiments/phonema/models/` (gitignored):

```sh
./experiments/phonema/download-model.sh            # list sizes, licenses, and URLs
./experiments/phonema/download-model.sh small-q5_1 # 181.3 MiB (MIT, ggerganov/whisper.cpp)
./experiments/phonema/download-model.sh hnf2-qat   #  86.7 MiB (MIT, Tomd7/whisper-small-phonema-hnf2-qat)
./experiments/phonema/download-model.sh tiny       #  74.1 MiB (MIT, ggerganov/whisper.cpp)
```

## Reproducible check (no model needed)

```sh
./experiments/phonema/check.sh
```

Runs:
- Blood unit tests (`blood test`): 16 kHz mono PCM16 WAV decode, 32 kHz stereo downmix + anti-aliased resampling, IEEE float WAV decode, raw 16 kHz `f32` PCM decode, rejection of empty/corrupt/non-audio/NaN/`>30 s` clips, missing-model status & refusal, and loopback `Host`/query parsing.
- Live loopback HTTP checks against `dist/phonema-demo` started without a model on `127.0.0.1`: editable page + CSP header, `/api/status` missing-model hint, `/api/check-clip` valid WAV decoding in memory, `/api/transcribe` `503 missing_model`, `400 invalid_audio` on PNG and `31 s` clips, `403` on missing `x-phonema-demo` header and spoofed `Host`, and non-zero exit on a nonexistent `--model` path.

## How it works

- **Browser (`web/`):** Decodes any browser-supported audio clip (WAV, MP3, OGG, FLAC, M4A, WebM) locally with `AudioContext` + `OfflineAudioContext` into 16 kHz mono `Float32Array` PCM and POSTs the raw samples to `/api/transcribe` on `127.0.0.1` with header `x-phonema-demo: 1`. Falls back to sending WAV bytes directly if needed.
- **Server (`audio.blood`, `engine.blood`, `server.blood`, `main.blood`):** Binds `http.LOOPBACK` (`127.0.0.1`) only, checks `Host` (`127.0.0.1:<port>` or `localhost:<port>`), requires `x-phonema-demo` on `POST`, sends strict CSP (`default-src 'self'; frame-ancestors 'none'`), validates and decodes clips strictly in memory, keeps the loaded `phonema.WhisperModel` in RAM across requests, and calls `phonema.transcribe_par` inside `provide { std.tasks.PoolTasks }` (same shape as `cli/main.blood`).
- **Editable box:** Uses `<textarea dir="auto">` so both LTR (English) and RTL (Hebrew) transcripts can be reviewed and edited before a person copies or uses them.

## Tested on Linux x86_64

- **Machine:** Linux x86_64 (Debian 13, kernel 6.12, 16-vCPU AMD KVM VM with AVX2/FMA, 31 GiB RAM), Blood `0.0.25`, Phonema `v0.2.0` (`TranscribeOptions.default()`, full 30 s encoder context, model loaded once in RAM).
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

### Model load & warm transcription times

Models are loaded once at server startup (`load_ms`) and reused from memory for each clip (`transcribe_ms`).

| Model | Size | Load | EN (`1675` / `1728` / `1972`) | HE (`1703` / `1822` / `1991`) |
|---|---:|---:|---|---|
| [`ggml-small-q5_1.bin`](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin) | 181.3 MiB | 192 ms | 7.36 s / 7.69 s / 8.24 s | 15.18 s / 14.68 s / 10.01 s |
| [`ggml-small-qat-hnf2.phnz`](https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/main/ggml-small-qat-hnf2.phnz) | 86.7 MiB | 204 ms | 7.06 s / 7.32 s / 6.74 s | 8.72 s / 10.71 s / 9.01 s |
| [`ggml-tiny.bin`](https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin) | 74.1 MiB | 59 ms | 1.10 s / 0.97 s / 0.96 s | 1.38 s / 1.78 s / 1.64 s |

*(Note: this demo runs with `TranscribeOptions.default()`, i.e. `dynamic_audio_ctx: false` for accuracy, on a shared KVM host under moderate background load.)*

### Raw transcripts (verbatim, mistakes included)

#### `ggml-small-q5_1.bin` (181.3 MiB)
- **EN `1675` (`lang=en`, 7.36 s):** `All nouns alongside the world's say for you always begin with a capital letter, even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 7.69 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 8.24 s):** `Many people don't think about them as dinosaurs because they have feathers and can fly.` *(also verified with `lang=auto` → detected `en`, 8.40 s, identical text)*
- **HE `1703` (`lang=he`, 15.18 s):** `מרק לי ישביע את מול ועדת חדשה ועדת פחירות זמנית חדשה בת תשע חברים`
- **HE `1822` (`lang=he`, 14.68 s):** `סולטן מרוק ובנה את העיר מחדש בתור דר על בי דבוק, קיבלה את השם כזה בלנקה מסוכרים ספרדים שיקימו במרכזי סחר.`
- **HE `1991` (`lang=he`, 10.01 s):** `בזמן תקופה זו בהיסטוריה האירופאית הכנסייה הקטולית שהפכה להשירה ורבת כוח ספגה ביקורת קבדנית.` *(also verified with `lang=auto` → detected `he`, 10.47 s, identical text)*

#### `ggml-small-qat-hnf2.phnz` (86.7 MiB, 2.5-bit QAT)
- **EN `1675` (`lang=en`, 7.06 s):** `All nows alongside the world say, for you always begin with a capital letter, even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 7.32 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 6.74 s):** `Many people don't think about their own dinosaur because they have feathers and can fly.` *(`lang=auto` → detected `en`, 6.86 s, identical text)*
- **HE `1703` (`lang=he`, 8.72 s):** `Markly, ישbia et Mool, ועדת חדשה, ועדת prerozumani, trדשה, bat-ti-tisha-חaveri.`
- **HE `1822` (`lang=he`, 10.71 s):** `Sultat Marokobana, etä-eer-michadash, בתor-dal, al-Beidavu, kibla, etashem, kazablanca, misochrims, faradim, shaykimu, bamer-kaze-sachan.`
- **HE `1991` (`lang=he`, 9.01 s):** `Bezmat Kufa זob, a history of Europe, a klesia katholica, afrala Shiravir Abad-Kuach, of Gabi-Korot-Kabdanit.` *(`lang=auto` → detected `he`, 9.02 s, identical text)*

#### `ggml-tiny.bin` (74.1 MiB)
- **EN `1675` (`lang=en`, 1.10 s):** `All now is alongside the world's safe for you, always begin with a capital letter, even in the middle of a sentence.`
- **EN `1728` (`lang=en`, 0.97 s):** `The cabbage juice changes color depending on how acidic, basic alkaline the chemical is.`
- **EN `1972` (`lang=en`, 0.96 s):** `Many people don't think about them as senators because they have feathers and can fly.` *(`lang=auto` → detected `en`, 0.97 s, identical text)*
- **HE `1703` (`lang=he`, 1.38 s):** `מרק לי שביע את מול ועדת חדשה מדת פרירוז מנית חדשה בטתי שחברי`
- **HE `1822` (`lang=he`, 1.78 s):** `סולטן מרוק ובנה את העיר מחדש ובתור דר על בי דבוקי בלה את השם כזה בלם כמיסוחים ספרדים שהקימו במארכזי סכר`
- **HE `1991` (`lang=he`, 1.64 s):** `בזמת כופע זו בייסטוריה אירופית, הכנסייה כתולית שהפחה לשירה ורבד כוח סבגה ביקור את קבדנית.` *(`lang=auto` → detected `he`, 1.59 s, identical text)*

### Notes from these runs

- **Browser end-to-end check:** Tested in headless Chromium against `127.0.0.1` (`en_3_1972.wav` and `he_3_1991.wav` with `ggml-small-q5_1.bin`, plus no-model state): browser `AudioContext` / `OfflineAudioContext` resampled both clips locally, zero requests left `127.0.0.1`, transcripts landed in the editable `<textarea dir="auto">`, and keyboard edits worked directly on the result.
- **Language auto-detection:** All three models detected both `en` and `he` accurately under `lang=auto`, with identical text to explicit language selection.
- **Why `ggml-small-qat-hnf2.phnz` transliterated Hebrew:** That 2.5-bit QAT checkpoint was distilled on Latin-script languages only (EN/ES/FR/IT), so while it still detects `he`, it emits mostly phonetic Latin transliteration for Hebrew. For Hebrew today, standard `ggml-small-q5_1.bin` stays in Hebrew script and is noticeably cleaner.
