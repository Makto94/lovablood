#!/bin/sh
# Writes llms.txt and llms-full.txt for the website into a folder: scripts/llms.sh dist/landing
set -eu
cd "$(dirname "$0")/.."
OUT=${1:-dist/llms}
mkdir -p "$OUT"
cp llms.txt "$OUT/llms.txt"
{
  sed '/^## Docs$/,$d' llms.txt
  sed -n '/^## Who is Ash?$/,$p' llms.txt; echo
  for f in docs/agents.md prompts/guide.md docs/mistakes.md docs/reference.md docs/studio.md docs/project.md docs/support.md docs/architecture.md; do
    printf -- '---\n\nSource: %s\n\n' "$f"; cat "$f"; echo
  done
  for f in examples/README.md examples/*.blood examples/*/app.blood examples/*/app_tests.blood; do
    case $f in *.md) printf -- '---\n\nSource: %s\n\n' "$f"; cat "$f"; echo ;; *) printf 'Source: %s\n\n```blood\n' "$f"; cat "$f"; printf '```\n\n' ;; esac
  done
} > "$OUT/llms-full.txt"
