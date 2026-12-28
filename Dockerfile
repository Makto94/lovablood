# Lovablood in a Linux container, for computers that Blood has no compiler for, such as Intel Macs.
# scripts/docker.sh builds and starts it.
FROM ubuntu:24.04
RUN apt-get update && apt-get install -y --no-install-recommends \
    bubblewrap ca-certificates clang curl git gnupg lld perl procps tzdata tzdata-legacy
# Google's own package, for Publish.
RUN curl -fsSL https://packages.cloud.google.com/apt/doc/apt-key.gpg | gpg --dearmor -o /usr/share/keyrings/cloud.google.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/cloud.google.gpg] https://packages.cloud.google.com/apt cloud-sdk main" > /etc/apt/sources.list.d/google-cloud-sdk.list \
 && apt-get update && apt-get install -y --no-install-recommends google-cloud-cli
# GitHub's own package, for Send to GitHub.
RUN curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
 && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh
RUN useradd --create-home --uid 1001 lovablood

# Tools live in /opt, so that the home folder holds only what is yours: projects and sign-ins.
# Each step opens its own files to the user: one chmod at the end would copy them all into a new layer.
ENV HOME=/opt PATH=/opt/.local/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN curl -fsSL https://claude.ai/install.sh | bash && chmod -R a+rX /opt
WORKDIR /opt/lovablood
COPY scripts/install-blood.sh scripts/
RUN scripts/install-blood.sh && chmod -R a+rX /opt/.blood
# Only what is compiled, so that an update of anything else skips this step.
COPY package.lock workspace.blood ./
COPY cli cli
COPY starter starter
COPY studio studio
COPY vein vein
COPY scripts/compile.sh scripts/seed.sh scripts/
# A container can't be sandboxed while it is being built, so the first compile of the blank app runs
# here by itself. It is our own code, at the path that the sandbox uses later.
RUN scripts/compile.sh \
 && mkdir -p dist/share/seed-db/db /work && cp -R vein starter/app starter/web /work/ && cd /work \
 && echo 'Workspace { members: ["vein", "app", "web"], toolchain: "0.0.25" }' > workspace.blood \
 && B="/opt/.blood/toolchains/v0.0.25/blood --db /opt/lovablood/dist/share/seed-db/db" \
 && $B check && $B test && $B build web --cdylib --target wasm32-unknown-unknown -o /tmp/app.wasm \
 && cd /opt/lovablood && scripts/seed.sh dist/share/seed-db \
 && chmod -R a+rX /opt/lovablood && rm -rf /opt/.cache/blood /work /tmp/app.wasm
COPY . .
# Opens only what is closed: touching the rest would copy it into this layer.
RUN scripts/pack.sh && find . ! -perm -o=r -exec chmod a+rX {} +

USER lovablood
ENV HOME=/home/lovablood LOVABLOOD_TOOLCHAIN=/opt/.blood/toolchains/v0.0.25 LOVABLOOD_CONTAINER=1 DISABLE_AUTOUPDATER=1
WORKDIR /home/lovablood
VOLUME /home/lovablood
EXPOSE 4600
CMD ["/opt/lovablood/dist/lovablood"]
