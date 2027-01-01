# Multi-stage build for the pure-Blood per-app spending-cap proxy (Blood 0.0.30).
FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git lld tzdata tzdata-legacy
RUN curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v0.0.30/tools/install/install.sh -o /tmp/install.sh \
 && sh /tmp/install.sh --version 0.0.30
COPY . /src
WORKDIR /src
RUN BLOOD_CPU=generic BLOOD="$HOME/.blood/bin/blood" ./build.sh

FROM ubuntu:24.04
# Outbound HTTPS + GCP metadata OIDC token calls go through curl (stdin -K -; zero secrets in argv).
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl tzdata tzdata-legacy \
 && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/dist/quota-proxy /app/quota-proxy
WORKDIR /app
USER nobody
EXPOSE 8080
CMD ["./quota-proxy", "--public"]
