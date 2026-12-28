#!/bin/sh
# Lovablood's version number is in cli/version.blood. npm and the agent plugin need it in files of their own.
#   scripts/version.sh           say it
#   scripts/version.sh 0.2.0     change it, everywhere
#   scripts/version.sh --check   fail unless the copies are the same and CHANGELOG.md has this version
set -eu
cd "$(dirname "$0")/.."
SOURCE=cli/version.blood
COPIES="npm/package.json plugin.json"

now=$(sed -n 's/^pub const VERSION: str = "\(.*\)"$/\1/p' "$SOURCE")
[ -n "$now" ] || { echo "There is no version number in $SOURCE." >&2; exit 1; }

# Changes the number that follows $2 in the file $1. Not "sed -i", which differs on a Mac.
stamp() {
  sed "s/^\($2\"\)[^\"]*\"/\1$new\"/" "$1" >"$1.new"
  cat "$1.new" >"$1"
  rm "$1.new"
}

case "${1:-}" in
  "") echo "$now" ;;
  --check)
    for f in $COPIES; do
      grep -q "^  \"version\": \"$now\",\$" "$f" || { echo "$f has another version than $SOURCE. Run: scripts/version.sh $now" >&2; exit 1; }
    done
    grep -qE "^## $(echo "$now" | sed 's/\./\\./g')([ ,]|\$)" CHANGELOG.md || { echo "CHANGELOG.md says nothing about $now." >&2; exit 1; } ;;
  *)
    new=$1
    echo "$new" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$' || { echo "A version is three numbers, such as 0.2.0." >&2; exit 2; }
    stamp "$SOURCE" 'pub const VERSION: str = '
    for f in $COPIES; do stamp "$f" '  "version": '; done
    echo "The version is $new now. Say in CHANGELOG.md what it brings." ;;
esac
