#!/bin/sh
# Makes the first cache smaller: scripts/seed.sh DIR, where DIR/db is what compiling a blank app left behind.
# Most of it is what the compiler knows about its own library, in folders named std, and no app changes that. On
# Linux they move to DIR/files, which every sandbox sees read-only as /seed, and links take their place. A folder
# is linked and not its files, because Blood takes a link to a file for a missing one.
# macOS has no mounts. There a new project's copy shares its blocks with this one instead: see cli/cache.blood.
set -eu
umask 022
cd "$1"
[ "$(uname)" = Linux ] && [ ! -d files ] || exit 0
mkdir files
find db -type d -name std | while read -r d; do
  [ "$(cd "$d" && echo *)" = "intern.pack memo.pack" ] || continue
  sum=$(cat "$d/intern.pack" "$d/memo.pack" | sha256sum); sum=${sum%% *}
  if [ -d "files/$sum" ]; then rm -r "$d"; else mv "$d" "files/$sum"; fi
  ln -s "/seed/$sum" "$d"
done
