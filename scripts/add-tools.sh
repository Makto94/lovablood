#!/bin/sh
# Adds the programs of other makers to the Docker image, each from its maker: Google's for Publish, and Claude Code.
# The image that a release publishes has neither. Claude Code isn't ours to hand out, and Google's package holds parts
# of many others. So this runs on the computer that uses Lovablood: as a step of the Dockerfile, or on top of a
# published image (scripts/image.sh).
set -eu
export HOME=/opt
curl -fsSL https://packages.cloud.google.com/apt/doc/apt-key.gpg | gpg --dearmor --yes -o /usr/share/keyrings/cloud.google.gpg
echo "deb [signed-by=/usr/share/keyrings/cloud.google.gpg] https://packages.cloud.google.com/apt cloud-sdk main" >/etc/apt/sources.list.d/google-cloud-sdk.list
apt-get update
apt-get install -y --no-install-recommends google-cloud-cli
rm -rf /var/lib/apt/lists/*

curl -fsSL https://claude.ai/install.sh -o /tmp/claude.sh
bash /tmp/claude.sh
rm /tmp/claude.sh
# Opens only what is closed: touching the rest would copy it into this layer.
find /opt ! -perm -o=r -exec chmod a+rX {} +
command -v gcloud
/opt/.local/bin/claude --version
