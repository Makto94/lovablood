#!/usr/bin/env sh
set -eu

DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$DIR"

BLOOD_BIN="${BLOOD:-}"
if [ -z "$BLOOD_BIN" ]; then
    if [ -x "$HOME/.blood/toolchains/v0.0.30/blood" ]; then
        BLOOD_BIN="$HOME/.blood/toolchains/v0.0.30/blood"
    else
        BLOOD_BIN="blood"
    fi
fi

mkdir -p dist
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" check --all-errors
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" test --release
BLOOD_TOOLCHAIN=local "$BLOOD_BIN" build quota_proxy.main --release -o dist/quota-proxy
echo "Built: $DIR/dist/quota-proxy"
