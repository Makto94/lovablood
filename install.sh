#!/bin/bash
# Installs Lovablood, or updates it:
#   curl -fsSL https://lovablood.dev/install.sh | bash
#
# macOS: builds and starts it in Docker. Linux: builds it on this computer.
# Options, after "bash -s --":
#   --docker      use Docker on Linux too
#   --uninstall   remove Lovablood and keep your projects
#
# It writes ~/.local/share/lovablood and ~/.local/bin/lovablood, on Linux also Blood in ~/.blood, and
# adds ~/.local/bin to PATH in your shell's startup file if it isn't there. Only Linux packages need
# sudo, and it shows that command first. LOVABLOOD_REF picks a branch, a tag or a commit.
set -euo pipefail

REPO=adirbenyossef/lovablood
SITE=https://lovablood.dev
DIR=$HOME/.local/share/lovablood
BIN=$HOME/.local/bin
WORK=""

say() { printf '\033[1;31m●\033[0m %s\n' "$*"; }
die() { printf '\nLovablood was not installed. %s\n' "$1" >&2; exit 1; }
has() { command -v "$1" >/dev/null 2>&1; }

usable_docker() { has docker && docker info >/dev/null 2>&1; }

need_docker() {
  if [ "$(uname -s)" = Darwin ] && ! usable_docker; then
    [ -d /Applications/Docker.app ] || has docker || die "On a Mac it runs in Docker. Install Docker Desktop, open it once, and run this line again:
  https://www.docker.com/products/docker-desktop/"
    PATH=$PATH:/Applications/Docker.app/Contents/Resources/bin
    if [ -d /Applications/Docker.app ]; then
      say "Starting Docker. If it asks you something, answer it there"
      open -a Docker || true
      for _ in $(seq 90); do usable_docker && break; sleep 2; done
    fi
  fi
  has docker || die "Install Docker first: https://docs.docker.com/engine/install/"
  usable_docker || die "Docker isn't answering. Start it, check that \"docker info\" works, and run this line again."
}

# Frees the container's name, also when it was left stopped or never started. Projects are in the
# volume, which this doesn't touch. Docker can still be removing it when "stop" returns, so it retries.
stop_docker() {
  docker stop lovablood >/dev/null 2>&1 || true
  for _ in $(seq 60); do
    [ -n "$(docker ps -aq -f name='^lovablood$')" ] || return 0
    docker rm -f lovablood >/dev/null 2>&1 || true
    sleep 0.5
  done
}

# Blood needs Clang 16 or newer.
clang_ok() {
  local v
  v=$(clang -dumpversion 2>/dev/null) || return 1
  [ "${v%%.*}" -ge 16 ] 2>/dev/null
}

need_linux_tools() {
  local missing="" sudo="" tool
  for tool in git perl pgrep clang wasm-ld bwrap; do has "$tool" || missing="$missing $tool"; done
  if [ -n "$missing" ]; then
    has apt-get || die "This computer needs:$missing.
Install them with your package manager and run this line again, or use Docker instead:
  curl -fsSL $SITE/install.sh | bash -s -- --docker"
    if [ "$(id -u)" != 0 ]; then
      has sudo || die "It needs these tools, and there is no sudo to install them with:$missing."
      sudo=sudo
    fi
    say "Installing what Blood needs: $sudo apt-get install git perl procps clang lld bubblewrap"
    $sudo apt-get update -qq </dev/null
    $sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq git perl procps clang lld bubblewrap </dev/null >/dev/null
  fi
  clang_ok || die "Blood needs Clang 16 or newer, and this computer has $(clang -dumpversion 2>/dev/null || echo none).
With Docker it works anyway:
  curl -fsSL $SITE/install.sh | bash -s -- --docker"
  # Lovablood compiles app code in this sandbox only. Some systems, Ubuntu 24.04 among them, may forbid it.
  bwrap --ro-bind / / true 2>/dev/null || die "This system doesn't let bubblewrap make a sandbox, and Lovablood won't run app code without one.
With Docker it works anyway:
  curl -fsSL $SITE/install.sh | bash -s -- --docker"
}

download() {
  say "Downloading Lovablood"
  mkdir -p "$(dirname "$DIR")" "$BIN"
  # Next to its final place, so that a failed install or update leaves the old copy working.
  WORK=$(mktemp -d "$DIR.XXXXXX")
  trap 'rm -rf "$WORK"' EXIT
  curl -fsSL --retry 3 "https://github.com/$REPO/archive/${LOVABLOOD_REF:-HEAD}.tar.gz" -o "$WORK/code.tar.gz" ||
    die "The download from GitHub failed."
  mkdir "$WORK/code"
  tar -xzf "$WORK/code.tar.gz" -C "$WORK/code" --strip-components=1
}

# Runs a long step quietly, and shows what it printed only if it fails.
quietly() {
  "$@" >"$WORK/log" 2>&1 </dev/null || { tail -n 40 "$WORK/log" >&2; die "The step above failed: $*"; }
}

put_in_place() {
  rm -rf "$DIR"
  mv "$WORK/code" "$DIR"
}

write_command() {
  cat >"$WORK/lovablood" <<END
#!/bin/sh
# Written by $SITE/install.sh
umask 022
case "\${1:-}" in
  update) curl -fsSL $SITE/install.sh | bash -s -- $1; exit ;;
  uninstall) curl -fsSL $SITE/install.sh | bash -s -- --uninstall; exit ;;
esac
exec "\$HOME/.local/share/lovablood/$2" "\$@"
END
  chmod +x "$WORK/lovablood"
  mv "$WORK/lovablood" "$BIN/lovablood"
}

# Sets RUN to what the person should type.
add_to_path() {
  local rc line='export PATH="$HOME/.local/bin:$PATH"'
  RUN=lovablood
  case ":$PATH:" in *":$BIN:"*) return ;; esac
  RUN="~/.local/bin/lovablood"
  case "$(basename "${SHELL:-sh}")" in
    zsh) rc=$HOME/.zshrc ;;
    bash) if [ "$(uname -s)" = Darwin ]; then rc=$HOME/.bash_profile; else rc=$HOME/.bashrc; fi ;;
    *) say "Add ~/.local/bin to your PATH to run it as \"lovablood\""; return ;;
  esac
  grep -qsF "$line" "$rc" || printf '\n# Lovablood\n%s\n' "$line" >>"$rc"
  say "Added ~/.local/bin to PATH in $rc. In a new terminal, \"lovablood\" is enough"
}

install_docker() {
  need_docker
  download
  say "Building it in Docker. The first time takes several minutes"
  docker build -t lovablood "$WORK/code" </dev/null || die "Docker could not build it. The reason is above."
  put_in_place
  write_command --docker scripts/docker.sh
  # A running copy is still the old version.
  stop_docker
  add_to_path
  "$DIR/scripts/docker.sh" </dev/null
  cat <<END

Lovablood is ready: http://localhost:4600

  $RUN claude   sign in to Claude Code, once (or paste an API key in the app)
  $RUN          start it and open it
  $RUN stop     stop it
END
}

install_linux() {
  need_linux_tools
  download
  say "Installing the Blood compiler"
  quietly "$WORK/code/scripts/install-blood.sh"
  say "Building Lovablood. This takes a minute or two"
  quietly "$WORK/code/scripts/build.sh"
  # The build ends by building a blank app the way Lovablood will. Without its cache, that failed.
  [ -d "$WORK/code/dist/share/seed-db" ] || { cat "$WORK/log" >&2; die "It was built, but it could not build an app on this computer."; }
  put_in_place
  write_command "" dist/lovablood
  add_to_path
  cat <<END

Lovablood is ready. Start it, then open http://localhost:4600

  $RUN
END
}

uninstall() {
  if [ -f "$DIR/scripts/docker.sh" ] && usable_docker; then
    stop_docker
    docker image rm lovablood >/dev/null 2>&1 || true
    if docker volume inspect lovablood >/dev/null 2>&1; then
      say "Your projects and sign-ins are still in Docker. To delete them too: docker volume rm lovablood"
    fi
  fi
  rm -rf "$DIR"
  rm -f "$BIN/lovablood"
  if [ -d "$HOME/Lovablood" ]; then say "Your projects are still in ~/Lovablood"; fi
  if [ -d "$HOME/.blood" ]; then say "The Blood compiler is still in ~/.blood"; fi
  say "Lovablood is removed"
}

main() {
  local docker=""
  # Blood refuses a cache that others can write to, which Ubuntu's usual umask of 002 would make.
  umask 022
  case "${1:-}" in
    "") ;;
    --docker) docker=1 ;;
    --uninstall) uninstall; return ;;
    *) die "Unknown option: $1. There are --docker and --uninstall." ;;
  esac
  if [ "$(id -u)" = 0 ] && [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != root ]; then
    die "Run it without sudo: it installs into your own home folder."
  fi
  case "$(uname -s)-$(uname -m)" in
    Darwin-*) docker=1 ;;
    Linux-x86_64|Linux-aarch64) ;;
    MINGW*|MSYS*|CYGWIN*) die "On Windows, run this line inside WSL: https://learn.microsoft.com/windows/wsl/install" ;;
    *) die "It has no build for $(uname -sm)." ;;
  esac
  if [ -n "$docker" ]; then install_docker; else install_linux; fi
}

# The last line, so that a download that was cut short does nothing.
main "$@"
