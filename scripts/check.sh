#!/bin/sh
# Everything a change must pass. The tests in tests/ need Node 22 and Playwright: see scripts/prepare.sh.
#   scripts/check.sh              all of it
#   scripts/check.sh code         all but the suites that use the built program
#   scripts/check.sh suites 2 6   build, and the second of six parts of those suites
#   scripts/check.sh list 2 6     only say which suites these are
# GitHub runs the parts beside each other for each pull request: see .github/workflows/checks.yml.
set -eu
# Blood refuses folders that others can write to, also those that a test makes.
umask 022
cd "$(dirname "$0")/.."
BLOOD=${BLOOD:-"$HOME/.blood/toolchains/v0.0.25/blood"}
export BLOOD_TOOLCHAIN=local

# The suites of part $1 of $2. Whatever is in tests/ is one, except what is named here: what suites share,
# a program that only makes pictures, and the website's own, which "code" runs after it built the site.
# The parts take turns, so a new suite lands in one of them by itself.
list() {
  for f in tests/*.mjs; do
    case $f in tests/suite.mjs|tests/fake_*.mjs|tests/example_pictures.mjs|tests/site*.mjs) ;; *) echo "$f" ;; esac
  done | awk -v part="$1" -v parts="$2" 'NR % parts == part % parts'
}

# Runs the suites it is given to the end, also after one failed, and then names those that did.
FAILED=""
suites() {
  for f in "$@"; do
    if [ "$f" = tests/claude_code.mjs ] && ! command -v claude >/dev/null; then echo "skipped: $f, because Claude Code is not installed"; continue; fi
    if [ "$f" = tests/codex.mjs ] && ! command -v codex >/dev/null; then echo "skipped: $f, because Codex is not installed"; continue; fi
    echo "== $f"
    began=$(date +%s)
    if node "$f"; then echo "== $f passed in $(($(date +%s) - began)) s"
    else FAILED="$FAILED $f"; echo "== $f FAILED after $(($(date +%s) - began)) s"; fi
  done
}
report() { [ -z "$FAILED" ] || { echo "Failed:$FAILED. Each says why above, below its own name." >&2; exit 1; }; }

code() {
  scripts/landing.sh
  "$BLOOD" check
  "$BLOOD" test
  tests/lob.sh
  node scripts/reference.mjs --check
  suites tests/site*.mjs
}

case "${1:-all}" in
  all) scripts/build.sh; code; suites $(list 1 1); report ;;
  code) scripts/build.sh; code; report ;;
  suites|list)
    part=${2:-1}; parts=${3:-1}
    [ "$part" -ge 1 ] && [ "$part" -le "$parts" ] || { echo "There is no part $part of $parts." >&2; exit 2; }
    if [ "$1" = list ]; then list "$part" "$parts"; else scripts/build.sh; suites $(list "$part" "$parts"); report; fi ;;
  *) sed -n '3,6p' "$0"; exit 2 ;;
esac
