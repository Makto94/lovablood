#!/bin/sh
# The second half of scripts/build.sh: the documents, and the source with its commit. Compiles nothing.
set -eu
# Blood refuses a cache that others can write to.
umask 022
cd "$(dirname "$0")/.."

mkdir -p dist/share/demo
cp demo/* dist/share/demo/
rm -rf dist/share/veintap && mkdir dist/share/veintap
cp veintap/*.js veintap/*.wasm dist/share/veintap/
cp prompts/guide.md prompts/lab.md prompts/improve.md dist/share/
# What blood_guide answers with, by topic: see own_page in cli/mcp.blood.
rm -rf dist/share/docs && mkdir -p dist/share/docs
cp docs/mistakes.md docs/studio.md dist/share/docs/
cp docs/reference.md dist/share/docs/functions.md
cp examples/README.md dist/share/docs/examples.md
cp -r examples dist/share/docs/examples

# The Lab changes a copy of exactly this source (cli/lab.blood).
if [ -f COMMIT ]; then cp COMMIT dist/share/COMMIT
elif [ -e .git ]; then git describe --always --dirty --abbrev=40 --match='' >dist/share/COMMIT 2>/dev/null || : >dist/share/COMMIT
else : >dist/share/COMMIT; fi
set --
for f in .dockerignore .github .gitignore *; do
  [ ! -e "$f" ] || [ "$f" = dist ] || [ "$f" = COMMIT ] || [ "$f" = RELEASE ] || [ "$f" = SUMS ] || set -- "$@" "$f"
done
tar -czf dist/share/source.tar.gz --exclude=.db "$@"
