#!/bin/sh
# Explicitly downloads a Whisper GGML or Phonema (.phnz) model into experiments/phonema/models/.
# Never runs automatically. Always prints the exact size, license, pinned commit URL, and SHA-256
# before downloading, and verifies SHA-256 before moving the file into place.
set -eu
CDPATH=
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT_DIR="$DIR/models"

usage() {
  cat <<'EOF'
Usage:
  ./experiments/phonema/download-model.sh <model> [--yes]

Available models (all MIT licensed, saved into experiments/phonema/models/):
  small-q5_1  ggml-small-q5_1.bin                181.3 MiB (190.1 MB)  Multilingual (99 langs, highest accuracy incl. Hebrew)
  hnf2-qat-v2 ggml-small-qat-hnf2-v2-q5emb.phnz   93.4 MiB ( 98.0 MB)  2.5-bit QAT v2 (multilingual + native Hebrew, -46% size vs zstd q5_1)
  tiny        ggml-tiny.bin                       74.1 MiB ( 77.7 MB)  Multilingual (99 langs, fastest, lower accuracy)
  hnf2-qat    ggml-small-qat-hnf2.phnz            86.7 MiB ( 90.9 MB)  2.5-bit QAT v1 (EN/ES/FR/IT Latin script; transliterates Hebrew)

Nothing downloads without your confirmation unless --yes (or -y) is passed.
EOF
}

MODEL=""
AUTO_YES=0
for arg in "$@"; do
  case "$arg" in
    -y|--yes) AUTO_YES=1 ;;
    -h|--help) usage; exit 0 ;;
    -*) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
    *)
      if [ -n "$MODEL" ]; then
        echo "Unexpected extra argument: $arg" >&2
        usage >&2
        exit 2
      fi
      MODEL="$arg"
      ;;
  esac
done

case "$MODEL" in
  small-q5_1)
    FILE="ggml-small-q5_1.bin"
    SIZE="181.3 MiB (190,085,487 bytes)"
    SHA256="ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb"
    URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-small-q5_1.bin"
    ;;
  tiny)
    FILE="ggml-tiny.bin"
    SIZE="74.1 MiB (77,691,713 bytes)"
    SHA256="be07e048e1e599ad46341c8d2a135645097a538221678b7acdd1b1919c6e1b21"
    URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-tiny.bin"
    ;;
  hnf2-qat-v2)
    FILE="ggml-small-qat-hnf2-v2-q5emb.phnz"
    SIZE="93.4 MiB (97,962,641 bytes)"
    SHA256="30e9de1e9e3dfa3eead9a4f03dadac0b8bf6cc21c8ac8adda01990e4c2b645ae"
    URL="https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/da498552614c379af560da7496c2d157a6e9cc5c/ggml-small-qat-hnf2-v2-q5emb.phnz"
    ;;
  hnf2-qat)
    FILE="ggml-small-qat-hnf2.phnz"
    SIZE="86.7 MiB (90,860,637 bytes)"
    SHA256="a05eb8842c58bdca3a6f4da218f125b416ea994d469ded594b9182c5a310d25c"
    URL="https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/46011a8959f2201af7302aa879fc118277d6a744/ggml-small-qat-hnf2.phnz"
    ;;
  "")
    usage
    exit 0
    ;;
  *)
    echo "Unknown model: $MODEL" >&2
    usage >&2
    exit 2
    ;;
esac

verify_sha256() {
  target="$1"
  expected="$2"
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$target" | awk '{print $1}')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$target" | awk '{print $1}')"
  else
    echo "Error: neither sha256sum nor shasum is installed; refusing unverified download." >&2
    return 1
  fi
  if [ "$actual" != "$expected" ]; then
    echo "Error: SHA-256 mismatch for $target" >&2
    echo "  expected: $expected" >&2
    echo "  actual:   $actual" >&2
    return 1
  fi
  return 0
}

DEST="$OUT_DIR/$FILE"
echo "Model:       $MODEL ($FILE)"
echo "Size:        $SIZE"
echo "License:     MIT"
echo "SHA-256:     $SHA256"
echo "Source URL:  $URL"
echo "Destination: $DEST"

if [ -f "$DEST" ]; then
  if verify_sha256 "$DEST" "$SHA256"; then
    echo "Already downloaded and SHA-256 verified at $DEST"
    exit 0
  fi
  echo "Existing file at $DEST failed SHA-256 check; remove it and retry." >&2
  exit 1
fi

if [ "$AUTO_YES" -ne 1 ]; then
  printf "Download %s now? [y/N] " "$SIZE"
  if ! read -r REPLY; then
    echo "Cancelled."
    exit 0
  fi
  case "$REPLY" in
    y|Y|yes|YES) ;;
    *) echo "Cancelled."; exit 0 ;;
  esac
fi

mkdir -p "$OUT_DIR"
TMP="$(mktemp "$OUT_DIR/.download.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
curl --proto '=https' --proto-redir '=https' --tlsv1.2 --connect-timeout 20 --speed-limit 10240 --speed-time 60 --max-time 1800 -fL --progress-bar "$URL" -o "$TMP"
verify_sha256 "$TMP" "$SHA256"
mv "$TMP" "$DEST"
trap - EXIT
echo "Saved & verified (SHA-256 OK): $DEST"
echo "Start demo with: ./experiments/phonema/dist/phonema-demo --model \"$DEST\""
