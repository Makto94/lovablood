#!/bin/sh
# Makes and publishes the image of a release. Only .github/workflows/image.yml runs it, after a release came out:
#   scripts/publish.sh build v0.2.0   on a computer of each kind: make the image and look inside
#   scripts/publish.sh push v0.2.0    there too: send it, as 0.2.0-amd64 or 0.2.0-arm64
#   scripts/publish.sh join v0.2.0    once: put both under the one name 0.2.0, which scripts/image.sh asks for
# It holds only what may be passed on: Ubuntu's packages, GitHub's gh, Blood and Lovablood, with their licenses.
set -eu
cd "$(dirname "$0")/.."
# Another address is for tests.
IMAGES=${LOVABLOOD_IMAGES:-ghcr.io/adirbenyossef/lovablood}
[ $# = 2 ] || { sed -n '3,5p' "$0"; exit 2; }
VERSION=$(scripts/version.sh)
[ "$2" = "v$VERSION" ] || { echo "The release is $2, but this is the code of v$VERSION." >&2; exit 1; }
image=$IMAGES:$VERSION

case $1 in
  build)
    [ -z "$(git status --porcelain)" ] || { echo "The code differs from its commit." >&2; exit 1; }
    commit=$(git rev-parse HEAD)
    echo "$commit" >COMMIT
    docker build --build-arg UNDER=system -t "$image" \
      --label "org.opencontainers.image.source=https://github.com/adirbenyossef/lovablood" \
      --label "org.opencontainers.image.version=$VERSION" \
      --label "org.opencontainers.image.revision=$commit" .
    docker run --rm -i "$image" sh -eu <<'INSIDE'
for no in claude gcloud; do ! command -v $no || { echo "$no must not be in this image" >&2; exit 1; }; done
cd /opt/lovablood
[ -d dist/share/seed-db/db ] && [ -s dist/share/COMMIT ] && [ -s LICENSE ]
grep -q 'MIT License' /usr/share/doc/gh/LICENSE
[ -s /opt/.blood/toolchains/v0.0.28/LICENSE ] && [ -s /opt/.blood/toolchains/v0.0.28/THIRD-PARTY-NOTICES.md ]
gh --version
dist/lovablood 4600 &
for _ in $(seq 40); do curl -fs http://localhost:4600/ | grep -qi lovablood && { echo "It starts and answers"; exit; }; sleep 0.5; done
echo "It doesn't answer" >&2; exit 1
INSIDE
    ;;
  push)
    own=$image-$(docker image inspect -f '{{.Architecture}}' "$image")
    docker tag "$image" "$own"
    docker push "$own" ;;
  join) docker buildx imagetools create -t "$image" "$image-amd64" "$image-arm64" ;;
  *) sed -n '3,5p' "$0"; exit 2 ;;
esac
