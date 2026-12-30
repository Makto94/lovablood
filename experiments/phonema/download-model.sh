#!/bin/sh
# Explicitly downloads a Whisper GGML or Phonema (.phnz) model into experiments/phonema/models/.
# Never runs automatically. Always shows the exact size, license, and URL before downloading.
set -eu
DIR="$(cd "$(dirname "$0")" && pwd)"
OUT_DIR="$DIR/models"

usage() {
  cat <<'EOF'
Usage:
  ./experiments/phonema/download-model.sh <model> [--yes]

Available models (all MIT licensed, 99 languages, saved into experiments/phonema/models/):
  hnf2-qat    ggml-small-qat-hnf2.phnz   86.7 MiB (90.9 MB)   Tomd7/whisper-small-phonema-hnf2-qat
  small-q5_1  ggml-small-q5_1.bin       181.3 MiB (190.1 MB)  ggerganov/whisper.cpp
  tiny        ggml-tiny.bin              74.1 MiB (77.7 MB)   ggerganov/whisper.cpp

Nothing downloads without your confirmation unless --yes is passed.
EOF
}

MODEL="${1:-}"
AUTO_YES=0
if [ "${2:-}" = "--yes" ] || [ "${2:-}" = "-y" ]; then
  AUTO_YES=1
fi

case "$MODEL" in
  hnf2-qat)
    FILE="ggml-small-qat-hnf2.phnz"
    SIZE="86.7 MiB (90,860,637 bytes)"
    URL="https://huggingface.co/Tomd7/whisper-small-phonema-hnf2-qat/resolve/main/ggml-small-qat-hnf2.phnz"
    ;;
  small-q5_1)
    FILE="ggml-small-q5_1.bin"
    SIZE="181.3 MiB (190,085,487 bytes)"
    URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small-q5_1.bin"
    ;;
  tiny)
    FILE="ggml-tiny.bin"
    SIZE="74.1 MiB (77,691,713 bytes)"
    URL="https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.bin"
    ;;
  ""|-h|--help)
    usage
    exit 0
    ;;
  *)
    echo "Unknown model: $MODEL" >&2
    usage >&2
    exit 2
    ;;
esac

DEST="$OUT_DIR/$FILE"
echo "Model:       $MODEL ($FILE)"
echo "Size:        $SIZE"
echo "License:     MIT"
echo "Source URL:  $URL"
echo "Destination: $DEST"

if [ -f "$DEST" ]; then
  echo "Already downloaded at $DEST"
  exit 0
fi

if [ "$AUTO_YES" -ne 1 ]; then
  printf "Download %s now? [y/N] " "$SIZE"
  read -r REPLY
  case "$REPLY" in
    y|Y|yes|YES) ;;
    *) echo "Cancelled."; exit 0 ;;
  esac
fi

mkdir -p "$OUT_DIR"
TMP="$DEST.part"
trap 'rm -f "$TMP"' EXIT
curl -fL --progress-bar "$URL" -o "$TMP"
mv "$TMP" "$DEST"
trap - EXIT
echo "Saved: $DEST"
echo "Start demo with: ./experiments/phonema/dist/phonema-demo --model \"$DEST\""
