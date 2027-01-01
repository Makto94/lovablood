#!/bin/sh
# Moves everything in this repository to another release of Blood: the files that name it, and both locks.
#   scripts/blood.sh 0.0.29
# Then read the difference, and run scripts/check.sh with the new release.
set -eu
# Blood refuses a cache that others can write to.
umask 022
cd "$(dirname "$0")/.."
new=${1:-}
echo "$new" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' || { sed -n '2,4p' "$0"; exit 2; }
now=$(sed -n 's/^VERSION=//p' scripts/install-blood.sh)
dots=$(echo "$now" | sed 's/\./\\./g')

# Left out is what says on which release something was once tried, which stays true, and experiments with a pin
# of their own.
for f in $(git grep -lE "(^|[^0-9.])$dots([^0-9]|\$)" -- . ':!CHANGELOG.md' ':!docs/support.md' ':!docs/mistakes.md' ':!docs/architecture.md' \
  ':!starter/heart/people.blood' ':!scripts/blood.sh' ':!*package.lock' ':!npm' ':!experiments/phonema' ':!experiments/fleam' \
  ':!experiments/native' ':!experiments/veintap' ':!veintap'); do
  # Not "sed -i", which differs on a Mac. Writing into the file keeps its mode.
  sed -E "s/(^|[^0-9.])$dots([^0-9]|\$)/\1$new\2/g" "$f" >"$f.new"
  cat "$f.new" >"$f"
  rm "$f.new"
done

BLOOD=$HOME/.blood/toolchains/v$new/blood
[ -x "$BLOOD" ] || scripts/install-blood.sh
export BLOOD_TOOLCHAIN=local
"$BLOOD" pkg update
# The starter has no vein/ of its own, so its lock is made in a copy that is put together like a project.
HOLD=$(mktemp -d)
trap 'rm -rf "$HOLD"' EXIT
cp -R starter/. "$HOLD/" && rm -rf "$HOLD/vein" && cp -R vein "$HOLD/vein"
(cd "$HOLD" && "$BLOOD" pkg update)
cp "$HOLD/package.lock" starter/package.lock
# The first cache of new projects is only good for the compiler that made it.
rm -rf dist/share/seed-db
echo "Moved from Blood $now to $new. Notes: https://github.com/anomalyco/blood/blob/v$new/releases/v$new.md"
