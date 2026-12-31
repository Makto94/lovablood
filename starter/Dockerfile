# Builds and runs the app anywhere that runs containers, such as Google Cloud Run.
FROM ubuntu:24.04 AS build
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates clang curl git lld tzdata tzdata-legacy
RUN curl -fsSL https://raw.githubusercontent.com/anomalyco/blood/v0.0.28/tools/install/install.sh -o /tmp/install.sh && sh /tmp/install.sh --version 0.0.28
COPY . /src
WORKDIR /src
# The computer that builds may be newer than the one that runs.
RUN BLOOD_CPU=generic BLOOD=/root/.blood/bin/blood ./build.sh

FROM ubuntu:24.04
# The server speaks HTTPS through curl, and needs the time zones for its jobs.
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl tzdata tzdata-legacy && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/dist /app
WORKDIR /app
USER nobody
EXPOSE 8080
CMD ["./server", "--public"]
