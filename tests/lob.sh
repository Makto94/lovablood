#!/bin/bash
# "lob" and the installer's part in it, with stand-ins for docker and the network. Needs only Bash, git and Node.
set -euo pipefail
cd "$(dirname "$0")/.."
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
export HOME=$T/home T
mkdir -p "$HOME/.local/share/lovablood/cli" "$HOME/.local/share/lovablood/scripts" "$HOME/.local/bin" "$T/bin"
D=$HOME/.local/share/lovablood
cp scripts/lob.sh "$D/scripts/"; cp scripts/version.sh "$D/scripts/"; cp cli/version.blood "$D/cli/"; echo 1111111aaaa >"$D/COMMIT"
printf '#!/bin/sh\necho "docker.sh $*"\n' >"$D/scripts/docker.sh"
cat >"$T/bin/docker" <<'END'
#!/bin/sh
case "$1 $2" in
  "info "*) [ ! -e "$T/docker-off" ] ;;
  "image inspect") case "$*" in *revision*) cat "$T/made-from" ;; *) [ ! -e "$T/no-image" ] ;; esac ;;
  "pull "*) echo "pull $2" >>"$T/did"; [ ! -e "$T/no-pull" ] ;;
  "build "*) shift; echo "build $*" >>"$T/did"; case "$*" in *" -") cat >"$T/on-top"; [ ! -e "$T/no-tools-today" ] ;; esac ;;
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
# $T/release holds the newest release. $T/compare says what it is, seen from any other commit.
case "$*" in
  *releases/latest*)
    [ ! -e "$T/offline" ] || { echo "https://github.com/x/releases/latest"; exit 6; }
    if [ -s "$T/release" ]; then echo "https://github.com/x/releases/tag/$(cat "$T/release")"; else echo "https://github.com/x/releases"; fi ;;
  *api.github.com*/compare/*)
    [ ! -e "$T/offline" ] && [ ! -e "$T/limited" ] || exit 22
    printf '{\n  "status": "%s",\n  "files": [{ "status": "modified" }]\n}\n' "$(cat "$T/compare")" ;;
  *api.github.com*) [ ! -e "$T/offline" ] && [ ! -e "$T/limited" ] && cat "$T/latest" ;;
  *localhost*) [ ! -e "$T/silent" ] ;;
  *github.com/*/archive/*)
    ref=${*##*/archive/}; ref=${ref%%.tar.gz*}; echo "$ref" >"$T/asked"
    while [ "$1" != -o ]; do shift; done
    git -C "$T/repo" archive --format=tar.gz --prefix="lovablood-${ref#v}/" "$ref" >"$2" ;;
esac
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
state() { rm -f "$T"/{docker-off,no-image,stopped,no-tools,signed-out,offline,limited,silent}; for s in "$@"; do touch "$T/$s"; done; }

# Everything in install.sh except its last line, which runs it.
sed '$d' install.sh >"$T/install.sh"
write() { bash -c 'source "$T/install.sh"; WORK=$(mktemp -d); write_command >&2; echo "$NAME"' 2>/dev/null; }
[ "$(write)" = lob ]; [ "$(write)" = lob ]
rm "$HOME/.local/bin/lob"; echo other >"$HOME/.local/bin/lob"
[ "$(write)" = lovablood ]; [ "$(cat "$HOME/.local/bin/lob")" = other ]
rm "$HOME/.local/bin/lob"; printf '#!/bin/sh\n' >"$T/bin/lob"; chmod +x "$T/bin/lob"
[ "$(write)" = lovablood ]; [ ! -e "$HOME/.local/bin/lob" ]
rm "$T/bin/lob"; [ "$(write)" = lob ]

N=$(scripts/version.sh)
expect 0 "Lovablood $N (1111111)" version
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
state limited; expect 0 "Could not check" doctor
# With a release, that is what counts, and not the newest commit.
echo v9.0.0 >"$T/release"; state
echo ahead >"$T/compare"; expect 0 "There is a newer release, v9.0.0" doctor
echo behind >"$T/compare"; expect 0 "newer than the newest release, v9.0.0" doctor
echo identical >"$T/compare"; expect 0 "the same as the newest release" doctor
echo diverged >"$T/compare"; expect 0 "the other way round" doctor
state limited; expect 0 "Could not compare" doctor
state offline; expect 0 "Could not check" doctor
echo v9.0.0 >"$D/RELEASE"; state limited; expect 0 "(release v9.0.0, 1111111), the newest version" doctor
echo v8.0.0 >"$D/RELEASE"; expect 0 "The newest release is v9.0.0" doctor
rm "$D/RELEASE" "$T/release"

# What the installer downloads. The stand-in for GitHub has a release and a newer commit.
git init -q "$T/repo"
save() { git -C "$T/repo" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -q --allow-empty -m "$1"; git -C "$T/repo" rev-parse HEAD; }
echo code >"$T/repo/file"; git -C "$T/repo" add file
OLD=$(save old); git -C "$T/repo" tag v9.0.0; NEW=$(save new); git -C "$T/repo" branch -f topic
# With a copy of commit $1 and release $2 here ("" for none), it asks for $3, records commit $4 and release $5, and says $6.
gets() {
  local out
  rm -rf "$D"; rm -f "$T/asked"
  [ -z "$1" ] || { mkdir -p "$D"; echo "$1" >"$D/COMMIT"; }
  [ -z "$2" ] || echo "$2" >"$D/RELEASE"
  out=$(bash -c 'source "$T/install.sh"; download; put_in_place' 2>&1) || { echo "FAILED: the download: $out"; exit 1; }
  if [ "$(cat "$T/asked")" != "$3" ] || [ "$(cat "$D/COMMIT")" != "$4" ] || [ "$(cat "$D/RELEASE" 2>/dev/null)" != "$5" ] || [[ "$out" != *"$6"* ]]; then
    printf 'FAILED: from "%s" "%s" wanted %s, got %s, commit %s, release "%s" and:\n%s\n' "$1" "$2" "$3" "$(cat "$T/asked")" "$(cat "$D/COMMIT")" "$(cat "$D/RELEASE" 2>/dev/null)" "$out"; exit 1
  fi
}
# No release yet: the newest code, and not a word more than before.
state; for from in "" "$OLD"; do gets "$from" "" HEAD "$NEW" "" "Downloading Lovablood"; done
[ "$(bash -c 'source "$T/install.sh"; choose_ref; echo "$REF"')" = HEAD ]
state limited; gets "$OLD" "" HEAD "$NEW" "" "Downloading Lovablood"
state offline; gets "" "" HEAD "$NEW" "" "takes the newest code"
# With one: the release, also when the API answers nobody.
echo v9.0.0 >"$T/release"
state limited; gets "" "" v9.0.0 "$OLD" v9.0.0 "Downloading Lovablood v9.0.0"
gets "$OLD" v8.0.0 v9.0.0 "$OLD" v9.0.0 "You have v8.0.0"
state offline; gets "$OLD" v9.0.0 v9.0.0 "$OLD" v9.0.0 "stays at v9.0.0"
# A copy that isn't from a release goes forward to it, and never back.
state; echo ahead >"$T/compare"; gets "$OLD" "" v9.0.0 "$OLD" v9.0.0 ""
for how in behind diverged; do echo "$how" >"$T/compare"; gets "$NEW" "" "$NEW" "$NEW" "" "LOVABLOOD_REF=v9.0.0 lovablood update"; done
state limited; gets "$NEW" "" HEAD "$NEW" "" "Can't tell"
state; gets main "" HEAD "$NEW" "" "Can't tell"
# LOVABLOOD_REF still picks.
export LOVABLOOD_REF
LOVABLOOD_REF=topic; gets "$OLD" v9.0.0 topic "$NEW" "" "Lovablood topic"
LOVABLOOD_REF=$OLD; gets "$NEW" "" "$OLD" "$OLD" "" ""
LOVABLOOD_REF=v9.0.0; gets "$NEW" "" v9.0.0 "$OLD" v9.0.0 ""
unset LOVABLOOD_REF
# Both scripts ask GitHub in the same words.
shared() { sed -n '/^# The next two are the same/,/^# Prints nothing when/p;/^release_is()/,/^}/p' "$1"; }
[ -n "$(shared install.sh)" ] && [ "$(shared install.sh)" = "$(shared scripts/lob.sh)" ]

# One version number: the copies are the same, the code has no other, and a new one reaches them all.
scripts/version.sh --check
if grep -nE 'Lovablood [0-9]+\.[0-9]|\\"version\\":\\"[0-9]' cli/*.blood; then echo "FAILED: a version number outside cli/version.blood"; exit 1; fi
mkdir -p "$T/v/scripts" "$T/v/cli" "$T/v/npm"
cp scripts/version.sh "$T/v/scripts/"; cp cli/version.blood "$T/v/cli/"; cp npm/package.json "$T/v/npm/"; cp plugin.json CHANGELOG.md "$T/v/"
"$T/v/scripts/version.sh" 98.7.6 >/dev/null
[ "$("$T/v/scripts/version.sh")" = 98.7.6 ]
for f in npm/package.json plugin.json; do [ "$(diff "$f" "$T/v/$f" | grep -c '^>')" = 1 ] && grep -q '"version": "98.7.6"' "$T/v/$f"; done
if "$T/v/scripts/version.sh" --check 2>/dev/null; then echo "FAILED: a version that CHANGELOG.md doesn't have"; exit 1; fi
echo "## 98.7.6" >>"$T/v/CHANGELOG.md"; "$T/v/scripts/version.sh" --check
if "$T/v/scripts/version.sh" 1.2 2>/dev/null; then echo "FAILED: 1.2 is no version"; exit 1; fi

# The Lab's port in Docker: open when it is free, and no reason to fail when it isn't.
touch "$T/stopped" "$T/none"
scripts/docker.sh start | grep -q "Lovablood is running"
[ "$(grep -c 'LOVABLOOD_TRIAL_PORT=4601' "$T/ran")" = 1 ] && [ "$(wc -l <"$T/ran")" = 1 ]
rm "$T/ran"; touch "$T/port-taken"
scripts/docker.sh start | grep -q "Lovablood is running"
[ "$(wc -l <"$T/ran")" = 2 ] && ! tail -n 1 "$T/ran" | grep -q 4601

# The ready image of a release: only for files that are exactly that release. The stand-in for docker says what it did.
IMAGE=ghcr.io/adirbenyossef/lovablood:9.0.0
READY="pull $IMAGE
build -t lovablood -"
HERE="build -t lovablood ."
S=$T/src
fresh() {
  rm -rf "$S"; mkdir -p "$S/scripts"; cp scripts/image.sh scripts/docker.sh "$S/scripts/"; cp .gitignore "$S/"; echo code >"$S/file"
  if [ "$1" = clone ]; then
    git init -q "$S"; git -C "$S" add .; git -C "$S" -c user.name=t -c user.email=t@example.com -c commit.gpgsign=false commit -qm one
    git -C "$S" rev-parse HEAD >"$T/made-from"
    [ -z "${2:-}" ] || git -C "$S" tag "$2"
  else
    echo "$OLD" | tee "$T/made-from" >"$S/COMMIT"; [ -z "${2:-}" ] || echo "$2" >"$S/RELEASE"
    "$S/scripts/image.sh" seal
  fi
}
# Making the image does $1 and says $2.
makes() {
  local out
  rm -f "$T/did"
  out=$("$S/scripts/image.sh" 2>&1 </dev/null) || { echo "FAILED: image.sh: $out"; exit 1; }
  if [ "$(cat "$T/did")" != "$1" ] || [[ "$out" != *"$2"* ]] || { [ -z "$2" ] && [ -n "$out" ]; }; then
    printf 'FAILED: image.sh wanted "%s" and "%s", did "%s" and said:\n%s\n' "$1" "$2" "$(cat "$T/did")" "$out"; exit 1
  fi
}
for kind in clone download; do
  # Not a release: built here as always, and not a word about it.
  fresh $kind; makes "$HERE" ""
  fresh $kind v9.0.0; makes "$READY" "ready image of Lovablood v9.0.0"
  grep -qx "FROM $IMAGE" "$T/on-top" && grep -q add-tools.sh "$T/on-top"
  # What a build or a Mac leaves behind changes nothing.
  mkdir -p "$S/dist"; touch "$S/dist/x" "$S/.DS_Store"; makes "$READY" "ready image"
  # Somebody's own change stays, whatever it is, and nothing is downloaded.
  echo mine >>"$S/file"; makes "$HERE" "was changed, so it is built here"
  fresh $kind v9.0.0; echo mine >"$S/new file"; makes "$HERE" "was changed"
  fresh $kind v9.0.0; rm "$S/file"; makes "$HERE" "was changed"
  fresh $kind v9.0.0; chmod +x "$S/file"; makes "$HERE" "was changed"
  # No image yet, one that was made from other code, or the makers of the tools not answering.
  fresh $kind v9.0.0; touch "$T/no-pull"; makes "pull $IMAGE
$HERE" "can't be used, so Lovablood is built here"; rm "$T/no-pull"
  echo "$NEW" >"$T/made-from"; makes "pull $IMAGE
$HERE" "can't be used"
  fresh $kind v9.0.0; touch "$T/no-tools-today"; makes "$READY
$HERE" "can't be used"; rm "$T/no-tools-today"
done
rm "$S/SUMS"; makes "$HERE" "was changed"
# Without a commit here there is nothing to compare: an image that names none isn't a match.
fresh download v9.0.0; rm "$S/COMMIT"; echo >"$T/made-from"; makes "$HERE" "doesn't say which commit"
# Git was told to overlook these.
fresh clone v9.0.0; echo '/hidden' >>"$S/.git/info/exclude"; echo mine >"$S/hidden"; makes "$HERE" "was changed"
fresh clone v9.0.0; echo mine >>"$S/file"; git -C "$S" update-index --assume-unchanged file; makes "$HERE" "was changed"
# "docker.sh update" and a first start go the same way, and "mcp" keeps its output for the protocol.
fresh clone v9.0.0; touch "$T/stopped" "$T/none"
rm -f "$T/did"; "$S/scripts/docker.sh" update >/dev/null; [ "$(cat "$T/did")" = "$READY" ]
touch "$T/no-image"; rm -f "$T/did"; "$S/scripts/docker.sh" start >/dev/null; [ "$(cat "$T/did")" = "$READY" ]
rm -f "$T/did"; [ -z "$("$S/scripts/docker.sh" mcp 2>/dev/null)" ]; [ "$(cat "$T/did")" = "$READY" ]
rm "$T/no-image"

# The installer does too. Code without a release, or from before there were images, is built as it always was.
fresh clone; rm -rf "$T/repo"; mv "$S" "$T/repo"; R=$(git -C "$T/repo" rev-parse HEAD)
installs() {
  local out
  rm -rf "$D"; rm -f "$T/did"
  out=$(bash -c 'source "$T/install.sh"; need_docker() { :; }; install_docker' 2>&1) || { echo "FAILED: the installer: $out"; exit 1; }
  if [[ "$(cat "$T/did")" != $1 ]] || [[ "$out" != *"$2"* ]]; then printf 'FAILED: the installer did "%s" and said:\n%s\n' "$(cat "$T/did")" "$out"; exit 1; fi
}
AS_ALWAYS="build -t lovablood $HOME/.local/share/lovablood.*/code"
rm "$T/release"; installs "$AS_ALWAYS" "Building it in Docker. The first time takes several minutes"
git -C "$T/repo" tag v9.0.0; echo v9.0.0 >"$T/release"; echo "$R" >"$T/made-from"
installs "$READY" "ready image of Lovablood v9.0.0"
[ "$(cat "$D/COMMIT")" = "$R" ]
# The installed copy still knows that it is the release, and notices a change.
rm "$T/did"; "$D/scripts/docker.sh" update >/dev/null; [ "$(cat "$T/did")" = "$READY" ]
rm "$T/did"; echo mine >>"$D/file"; "$D/scripts/docker.sh" update >/dev/null; [ "$(cat "$T/did")" = "$HERE" ]
git -C "$T/repo" rm -q scripts/image.sh; R=$(cd "$T" && save older); git -C "$T/repo" tag -f v9.0.0 >/dev/null
installs "$AS_ALWAYS" "Building it in Docker"
rm "$T/release" "$T/stopped" "$T/none"

# In Docker the program compiles before the documents are copied, so that updating those stays quick.
[ "$(grep -n '^RUN scripts/compile.sh' Dockerfile | cut -d: -f1)" -lt "$(grep -n '^COPY \. \.' Dockerfile | cut -d: -f1)" ]

# The parts of scripts/check.sh together are every suite once, and a new file in tests/ is one by itself.
mkdir -p "$T/c/scripts" "$T/c/tests"; cp scripts/check.sh "$T/c/scripts/"; cp tests/*.mjs "$T/c/tests/"; touch "$T/c/tests/brand_new.mjs"
[ "$(for n in 1 2 3 4 5; do "$T/c/scripts/check.sh" list $n 5; done | LC_ALL=C sort)" = "$("$T/c/scripts/check.sh" list | LC_ALL=C sort)" ]
"$T/c/scripts/check.sh" list | grep -qx tests/brand_new.mjs
for f in tests/*.mjs; do
  case $f in tests/suite.mjs|tests/fake_bucket.mjs|tests/fake_model.mjs|tests/example_pictures.mjs|tests/site.mjs|tests/site_server.mjs) wants=0 ;; *) wants=1 ;; esac
  [ "$("$T/c/scripts/check.sh" list | grep -cx "$f")" = $wants ] || { echo "FAILED: $f is in no part, or shouldn't be"; exit 1; }
done
# A suite that fails is named, and the ones after it still run.
rm "$T/c/tests/"*; for f in a b c; do echo "console.log('ran $f'); process.exitCode = '$f' === 'b' ? 1 : 0" >"$T/c/tests/$f.mjs"; done
printf '#!/bin/sh\n' >"$T/c/scripts/build.sh"; chmod +x "$T/c/scripts/build.sh"
if out=$("$T/c/scripts/check.sh" suites 2>&1); then echo "FAILED: a failed suite passed"; exit 1; fi
[[ "$out" == *"tests/b.mjs FAILED"*"ran c"*"Failed: tests/b.mjs."* ]]
echo "ok: lob"
