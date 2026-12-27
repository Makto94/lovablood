#!/bin/sh
# Writes llms.txt and llms-full.txt for the website into a folder: scripts/llms.sh dist/landing
set -eu
cd "$(dirname "$0")/.."
OUT=${1:-dist/llms}
mkdir -p "$OUT"
cp llms.txt "$OUT/llms.txt"
{
  sed '/^## Docs$/,$d' llms.txt
  for f in docs/agents.md prompts/guide.md docs/project.md docs/support.md docs/architecture.md; do
    printf -- '---\n\nSource: %s\n\n' "$f"; cat "$f"; echo
  done
  printf -- '---\n\nA complete example, demo/app.blood:\n\n```blood\n'; cat demo/app.blood; echo '```'
} > "$OUT/llms-full.txt"
