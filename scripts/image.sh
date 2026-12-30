#!/bin/sh
# Makes the Docker image "lovablood", for scripts/docker.sh and install.sh. When these files are exactly a release,
# it downloads the image that the release published, which saves the compiling. Anything else is built here.
#   scripts/image.sh        make it
#   scripts/image.sh seal   remember these files as the release that was just downloaded; install.sh does this
set -eu
cd "$(dirname "$0")/.."
# Another address is for tests.
IMAGES=${LOVABLOOD_IMAGES:-ghcr.io/adirbenyossef/lovablood}

# Every file with its checksum, and which of them are programs.
sums() {
  if command -v sha256sum >/dev/null; then sum=sha256sum; else sum="shasum -a 256"; fi
  { files -print; files -type f -perm -u=x -exec echo program {} \;; files -exec $sum {} +; } | LC_ALL=C sort
}
# Without what the installer, a build or a Mac's Finder leaves here.
files() {
  find . \( -name .git -o -name .db -o -path ./dist \) -prune -o \
    ! -type d ! -name .DS_Store ! -path ./COMMIT ! -path ./RELEASE ! -path ./SUMS "$@"
}

# Sets TAG when these files come from a release, and COMMIT to the commit they come from.
origin() {
  if [ -e .git ]; then
    COMMIT=$(git rev-parse HEAD 2>/dev/null) || COMMIT=""
    TAG=$(git tag --points-at HEAD 2>/dev/null | grep -E '^v[0-9]+\.[0-9]+\.[0-9]+$' | tail -n 1) || TAG=""
  else
    COMMIT=$(cat COMMIT 2>/dev/null) || COMMIT=""
    TAG=$(cat RELEASE 2>/dev/null) || TAG=""
  fi
}
# Whether nobody changed anything since. When it can't tell, somebody did.
untouched() {
  if [ -e .git ]; then
    # Files that git ignores count too, except those that a build makes, and so do changes it was told to overlook.
    changes=$(git status --porcelain --ignored) || return 1
    changes=$(echo "$changes" | grep -vE '^(!!|\?\?) (dist/|studio/web/(web|smoke_tests)\.blood|starter/vein/|COMMIT|RELEASE|SUMS|landing/server/\.wrangler/|(.*/)?\.db/|(.*/)?\.DS_Store)$') || true
    [ -z "$changes" ] && ! git ls-files -v | grep -q '^[a-zS]'
  else
    [ -s SUMS ] && [ "$(sums)" = "$(cat SUMS)" ]
  fi
}

# The published image and, on top, what it may not contain: see scripts/add-tools.sh.
download() {
  image=$IMAGES:${TAG#v}
  [ -n "$COMMIT" ] || { echo "This copy doesn't say which commit it comes from"; return 1; }
  echo "Downloading the ready image of Lovablood $TAG"
  docker pull "$image" || return 1
  # A tag is only a name. The commit inside says whether it was made from these files.
  if [ "$(docker image inspect -f '{{index .Config.Labels "org.opencontainers.image.revision"}}' "$image")" = "$COMMIT" ]; then
    echo "Adding Claude Code and Google Cloud's program from their makers"
    docker build -t lovablood - <<IMAGE && done=yes || done=""
FROM $image
USER root
RUN /opt/lovablood/scripts/add-tools.sh
USER lovablood
IMAGE
  else echo "That image was made from another commit"; done=""; fi
  # Only its name goes: "lovablood" keeps the parts it uses.
  docker image rm "$image" >/dev/null 2>&1 || true
  [ -n "$done" ]
}

case "${1:-}" in
  "") ;;
  seal) sums >SUMS; exit ;;
  *) sed -n '4,5p' "$0"; exit 2 ;;
esac
origin
if [ -n "$TAG" ]; then
  if ! untouched; then echo "This copy of $TAG was changed, so it is built here. The first time takes several minutes"
  elif download; then exit
  else echo "The ready image can't be used, so Lovablood is built here. The first time takes several minutes"; fi
fi
exec docker build -t lovablood .
