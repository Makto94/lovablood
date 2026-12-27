#!/bin/bash
# "lob" and the installer's part in it, with stand-ins for docker and the network. Needs only Bash.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME=$T/home T
mkdir -p "$HOME/.local/share/lovablood/cli" "$HOME/.local/share/lovablood/scripts" "$HOME/.local/bin" "$T/bin"
D=$HOME/.local/share/lovablood
cp scripts/lob.sh "$D/scripts/"; cp cli/main.blood "$D/cli/"; echo 1111111aaaa >"$D/COMMIT"
printf '#!/bin/sh\necho "docker.sh $*"\n' >"$D/scripts/docker.sh"
cat >"$T/bin/docker" <<'END'
#!/bin/sh
case "$1 $2" in
  "info "*) [ ! -e "$T/docker-off" ] ;;
  "image inspect") [ ! -e "$T/no-image" ] ;;
  "ps -q") [ -e "$T/stopped" ] || echo c1 ;;
  "ps -aq") [ -e "$T/none" ] || echo c1 ;;
  "run "*) echo "$*" >>"$T/ran"; case "$*" in *4601*) [ ! -e "$T/port-taken" ] ;; esac ;;
  "exec lovablood") shift 2
    case "$*" in *doctor) [ ! -e "$T/no-tools" ] || { echo "Lovablood needs git"; exit 1; } ;;
      claude*) [ ! -e "$T/signed-out" ] ;; gcloud*) [ -e "$T/signed-out" ] || echo me ;; esac ;;
esac
END
cat >"$T/bin/curl" <<'END'
#!/bin/sh
case "$*" in *api.github.com*) [ ! -e "$T/offline" ] && cat "$T/latest" ;; *localhost*) [ ! -e "$T/silent" ] ;; esac
END
printf '#!/bin/sh\nexit 1\n' >"$T/bin/lsof"
chmod +x "$T/bin/"* "$D/scripts/"*
export PATH="$T/bin:$PATH"
echo 1111111aaaa >"$T/latest"

# Runs lob, and fails unless it exits with $1 and prints $2.
expect() {
  local code=$1 want=$2 out rc=0; shift 2
  out=$("$HOME/.local/bin/lob" "$@" 2>&1) || rc=$?
  if [ "$rc" != "$code" ] || [[ "$out" != *"$want"* ]]; then
    printf 'FAILED: lob %s: wanted exit %s and "%s", got exit %s and:\n%s\n' "$*" "$code" "$want" "$rc" "$out"; exit 1
  fi
}
state() { rm -f "$T"/{docker-off,no-image,stopped,no-tools,signed-out,offline,silent}; for s in "$@"; do touch "$T/$s"; done; }

# Everything in install.sh except its last line, which runs it.
sed '$d' install.sh >"$T/install.sh"
write() { bash -c 'source "$T/install.sh"; WORK=$(mktemp -d); write_command >&2; echo "$NAME"' 2>/dev/null; }
[ "$(write)" = lob ]; [ "$(write)" = lob ]
rm "$HOME/.local/bin/lob"; echo other >"$HOME/.local/bin/lob"
[ "$(write)" = lovablood ]; [ "$(cat "$HOME/.local/bin/lob")" = other ]
rm "$HOME/.local/bin/lob"; printf '#!/bin/sh\n' >"$T/bin/lob"; chmod +x "$T/bin/lob"
[ "$(write)" = lovablood ]; [ ! -e "$HOME/.local/bin/lob" ]
rm "$T/bin/lob"; [ "$(write)" = lob ]

expect 0 "Lovablood 0.1.0 (1111111)" version
expect 0 "lob doctor" --help
expect 0 "docker.sh stop" stop
# Built on this computer: a stand-in for the program, and for pkill, so that a real one is left alone.
mkdir "$D/dist"; printf '#!/bin/sh\necho "started $*"\n' >"$D/dist/lovablood"; chmod +x "$D/dist/lovablood"
printf '#!/bin/sh\n[ ! -e "$T/silent" ]\n' >"$T/bin/pkill"; chmod +x "$T/bin/pkill"
expect 0 "started" ; expect 0 "started mcp" mcp; expect 0 "Stopped" stop
touch "$T/silent"; expect 0 "isn't running" stop; rm "$T/silent"
rm -r "$D/dist"
state; expect 0 "Nothing is broken" doctor; expect 0 "the newest version" doctor
state offline; expect 0 "Could not check" doctor
state signed-out; expect 0 "lob claude" doctor; expect 0 "lob gcloud" doctor
state docker-off; expect 1 "Start Docker" doctor
state no-image; expect 1 "isn't built" doctor
state no-tools; expect 1 "Lovablood needs git" doctor
state silent; expect 1 "doesn't answer" doctor
state stopped; expect 0 "The next start removes it" doctor
echo 2222222bbbb >"$T/latest"; state; expect 0 "There is a newer version" doctor

# The Lab's port in Docker: open when it is free, and no reason to fail when it isn't.
touch "$T/stopped" "$T/none"
scripts/docker.sh start | grep -q "Lovablood is running"
[ "$(grep -c 'LOVABLOOD_TRIAL_PORT=4601' "$T/ran")" = 1 ] && [ "$(wc -l <"$T/ran")" = 1 ]
rm "$T/ran"; touch "$T/port-taken"
scripts/docker.sh start | grep -q "Lovablood is running"
[ "$(wc -l <"$T/ran")" = 2 ] && ! tail -n 1 "$T/ran" | grep -q 4601

# In Docker the program compiles before the documents are copied, so that updating those stays quick.
[ "$(grep -n '^RUN scripts/compile.sh' Dockerfile | cut -d: -f1)" -lt "$(grep -n '^COPY \. \.' Dockerfile | cut -d: -f1)" ]
echo "ok: lob"
