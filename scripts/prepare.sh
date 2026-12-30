#!/bin/sh
# Gets an Ubuntu 24.04 computer ready for scripts/check.sh: Ubuntu's packages, Blood, and Playwright with its
# Chromium. It asks for sudo. GitHub's runners do this before each check, and it works on your own computer too.
set -eu
cd "$(dirname "$0")/.."
# The version that the tests in tests/ were last run with. It brings its own Chromium.
PLAYWRIGHT=1.63.0
TOOLS=$HOME/.cache/lovablood-check
sudo=""
[ "$(id -u)" = 0 ] || sudo=sudo

$sudo apt-get update -qq
$sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends \
  bubblewrap ca-certificates clang curl git lld perl procps tzdata tzdata-legacy >/dev/null

# Ubuntu 24.04 lets a program make a sandbox only if AppArmor has a profile for it, and has none for bubblewrap.
# This one names bubblewrap alone, so the rule stays for everything else. The one in Ubuntu's apparmor-profiles
# doesn't do: under it nothing inside a sandbox can make another, which a second copy of Lovablood needs.
if ! bwrap --ro-bind / / true 2>/dev/null; then
  echo "Allowing bubblewrap to make a sandbox, with /etc/apparmor.d/lovablood-bwrap"
  $sudo tee /etc/apparmor.d/lovablood-bwrap >/dev/null <<'PROFILE'
# Written by Lovablood's scripts/prepare.sh. To take it back, delete this file and restart.
abi <abi/4.0>,
include <tunables/global>
profile lovablood-bwrap /usr/bin/bwrap flags=(unconfined) {
  userns,
}
PROFILE
  $sudo apparmor_parser -r /etc/apparmor.d/lovablood-bwrap
  bwrap --ro-bind / / true || { echo "bubblewrap still can't make a sandbox here, and Lovablood builds no app without one." >&2; exit 1; }
fi

[ -x "$HOME/.blood/toolchains/v$(sed -n 's/^VERSION=//p' scripts/install-blood.sh)/blood" ] || scripts/install-blood.sh

npm install --prefix "$TOOLS" --no-audit --no-fund --no-save --ignore-scripts "playwright@$PLAYWRIGHT"
"$TOOLS/node_modules/.bin/playwright" install --with-deps chromium
# Node finds Playwright through this.
if [ -n "${GITHUB_ENV:-}" ]; then echo "NODE_PATH=$TOOLS/node_modules" >>"$GITHUB_ENV"
else printf 'Ready. Before you run scripts/check.sh:\n\n  export NODE_PATH=%s\n' "$TOOLS/node_modules"; fi
