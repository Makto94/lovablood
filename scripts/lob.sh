#!/bin/bash
# The command people type: "lob", or "lovablood" in full. install.sh puts it on the PATH.
# Where dist/lovablood exists, Lovablood was built on this computer. Otherwise it runs in Docker.
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
SITE=https://lovablood.dev
REPO=adirbenyossef/lovablood
URL=http://localhost:4600
[ -x dist/lovablood ] && MODE=here || MODE=docker
umask 022

has() { command -v "$1" >/dev/null 2>&1; }
answers() { curl -fs -m 5 -o /dev/null "$URL/"; }
container() { docker ps "$@" -f name='^lovablood$'; }

help() {
  cat <<'END'
lob              start Lovablood on http://localhost:4600
lob stop         stop it
lob claude       sign in to Claude Code
lob gcloud       sign in to Google Cloud, for Publish
lob mcp          let an AI agent use it
lob use          the same tools as commands, one at a time
lob doctor       find what is wrong, and how to fix it
lob version      say which version this is
lob update       get the newest version
lob uninstall    remove it and keep your projects

"lovablood" does the same as "lob".
END
}

# install.sh writes the commit it downloaded to COMMIT.
commit() { cat COMMIT 2>/dev/null || true; }
version() {
  local number c
  number=$(sed -n 's/.*"Lovablood \([0-9.]*\).*/\1/p' cli/main.blood | head -n 1)
  c=$(commit)
  echo "Lovablood $number${c:+ (${c:0:7})}"
}

PROBLEMS=0
good() { printf '\033[32m✓\033[0m %s\n' "$1"; }
note() { printf '\033[33m-\033[0m %s\n' "$1"; [ -z "${2:-}" ] || printf '    %s\n' "$2"; }
bad() { PROBLEMS=$((PROBLEMS + 1)); printf '\033[31m✗\033[0m %s\n    %s\n' "$1" "$2"; }

check_version() {
  local latest mine
  mine=$(commit)
  latest=$(curl -fsS -m 10 -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/HEAD" 2>/dev/null) || latest=""
  if [ -z "$latest" ] || [ -z "$mine" ]; then note "$(version). Could not check for a newer version"
  elif [ "$latest" = "$mine" ]; then good "$(version), the newest version"
  else note "$(version). There is a newer version" "lob update"; fi
}

# Only when Lovablood isn't running: another program there would stop it from starting.
check_port() {
  local who=""
  if (exec 3<>/dev/tcp/127.0.0.1/4600) 2>/dev/null; then
    has lsof && who=$(lsof -nP -iTCP:4600 -sTCP:LISTEN 2>/dev/null | awk 'NR == 2 { print $1 " (process " $2 ")" }')
    bad "Port 4600 is taken by ${who:-another program}, so Lovablood can't start" "Close that program, then: lob"
  else good "Port 4600 is free"; fi
}

# The rest of the arguments run a command where Lovablood runs.
check_sign_ins() {
  if "$@" claude auth status >/dev/null 2>&1; then good "Claude Code is signed in"
  else note "Claude Code isn't signed in. You need it only if you don't use an API key or a local model" "lob claude"; fi
  if [ -n "$("$@" gcloud auth list --filter=status:ACTIVE --format='value(account)' 2>/dev/null)" ]; then good "Google Cloud is signed in"
  else note "Google Cloud isn't signed in. You need it only for Publish" "lob gcloud"; fi
}

doctor_docker() {
  local ready
  if ! has docker; then bad "Docker isn't installed" "https://www.docker.com/products/docker-desktop/"; return; fi
  if ! docker info >/dev/null 2>&1; then bad "Docker is installed but isn't answering" "Start Docker and wait until it is ready, then: lob doctor"; return; fi
  good "Docker is running"
  if ! docker image inspect lovablood >/dev/null 2>&1; then bad "Lovablood isn't built in Docker" "lob update"; return; fi
  if [ -z "$(container -q)" ]; then
    [ -z "$(container -aq)" ] || note "An old container was left behind. The next start removes it"
    note "Lovablood isn't running" "lob"
    check_port
    note "Start it to check the sign-ins too"
    return
  fi
  if answers; then good "Lovablood is running at $URL"
  else bad "Lovablood is running but doesn't answer at $URL" "lob stop, then: lob. If it happens again: docker logs lovablood"; fi
  if ready=$(docker exec lovablood /opt/lovablood/dist/lovablood doctor 2>&1); then good "It can build apps"
  else bad "It can't build apps: $ready" "lob update"; fi
  check_sign_ins docker exec lovablood
}

ours() { [[ "$(curl -fs -m 5 "$URL/" 2>/dev/null)" = *[Ll]ovablood* ]]; }

# Only this person's own Lovablood on the usual port, also when an agent started it.
stop_here() {
  if pkill -u "$(id -u)" -f '^([^ ]*/)?dist/lovablood( 4600)?$'; then echo "Stopped. Your projects are kept."
  else echo "Lovablood isn't running."; fi
}

doctor_here() {
  local ready
  if ready=$(dist/lovablood doctor 2>&1); then good "This computer can build apps"
  else bad "It can't build apps: $ready" "lob update"; fi
  if ours; then good "Lovablood is running at $URL"
  else note "Lovablood isn't running" "lob"; check_port; fi
  check_sign_ins env
}

doctor() {
  check_version
  "doctor_$MODE"
  echo
  if [ "$PROBLEMS" = 0 ]; then echo "Nothing is broken."; else echo "Problems found: $PROBLEMS"; return 1; fi
}

# From the home folder, because the installer replaces the one this runs in.
installer() { cd "$HOME" && curl -fsSL "$SITE/install.sh" | bash -s -- "$@"; }

case "${1:-}" in
  -h|--help|help) help ;;
  version|--version|-v) version ;;
  doctor) doctor ;;
  # Read to the end before it runs: the update replaces this very file.
  update) if [ "$MODE" = docker ]; then installer --docker; else installer; fi; exit ;;
  uninstall) installer --uninstall; exit ;;
  *)
    if [ "$MODE" = docker ]; then exec scripts/docker.sh "$@"; fi
    case "${1:-}" in
      claude) exec claude ;;
      gcloud) exec gcloud init ;;
      stop) stop_here ;;
      "") if ours; then echo "Lovablood is running at $URL"; else exec dist/lovablood; fi ;;
      *) exec dist/lovablood "$@" ;;
    esac ;;
esac
