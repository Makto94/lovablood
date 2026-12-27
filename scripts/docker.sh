#!/bin/sh
# Runs Lovablood in Docker. Projects and sign-ins stay in the Docker volume "lovablood".
#   scripts/docker.sh          build it if needed, start it, and open http://localhost:4600
#   scripts/docker.sh claude   sign in to Claude Code inside it
#   scripts/docker.sh gcloud   sign in to Google Cloud inside it
#   scripts/docker.sh mcp      let an AI agent use it: the command for Claude Code, Cursor and others
#   scripts/docker.sh use      the same tools as commands: use TOOL 'JSON'
#   scripts/docker.sh update   build it again after a git pull
#   scripts/docker.sh stop
set -eu
cd "$(dirname "$0")/.."
# Apps that start this themselves often know only the system's own folders.
PATH=$PATH:/usr/local/bin:/opt/homebrew/bin:/Applications/Docker.app/Contents/Resources/bin
command -v docker >/dev/null || { echo "Install Docker Desktop first: https://www.docker.com/products/docker-desktop/" >&2; exit 1; }
docker info >/dev/null 2>&1 || { echo "Docker is installed but not running. Start it and try again." >&2; exit 1; }

start() {
  docker image inspect lovablood >/dev/null 2>&1 || docker build -t lovablood .
  halt
  # The two options let bubblewrap make its own sandbox for app code inside the container. The
  # container gets no extra privileges and no folder of yours, and only this computer reaches it.
  # Port 4601 is for a second copy that the Lab starts. When another program has it, there is no such copy.
  run_it -p 127.0.0.1:4601:4601 -e LOVABLOOD_TRIAL_PORT=4601 2>/dev/null || { halt; run_it; }
  for _ in $(seq 60); do curl -fs -o /dev/null http://localhost:4600/ && return; sleep 0.5; done
  echo "Lovablood did not start. See: docker logs lovablood" >&2; exit 1
}
run_it() {
  docker run -d --rm --init --name lovablood "$@" \
    --security-opt seccomp=unconfined --security-opt systempaths=unconfined \
    -p 127.0.0.1:4600:4600 -v lovablood:/home/lovablood \
    -e ANTHROPIC_API_KEY -e OPENAI_API_KEY -e GEMINI_API_KEY -e OPENROUTER_API_KEY \
    -e LOVABLOOD_LOCAL_URL=http://host.docker.internal:11434/v1 --add-host host.docker.internal:host-gateway \
    lovablood >/dev/null
}
# Frees the container's name, also when it was left stopped or never started. Projects are in the
# volume, which this doesn't touch. Docker can still be removing it when "stop" returns, so it retries.
halt() {
  docker stop lovablood >/dev/null 2>&1 || true
  for _ in $(seq 60); do
    [ -n "$(docker ps -aq -f name='^lovablood$')" ] || return 0
    docker rm -f lovablood >/dev/null 2>&1 || true
    sleep 0.5
  done
}
running() { [ -n "$(docker ps -q -f name='^lovablood$')" ]; }

case "${1:-start}" in
  start)
    running || start
    echo "Lovablood is running at http://localhost:4600"
    command -v open >/dev/null && open http://localhost:4600 || true ;;
  claude) running || start; docker exec -it lovablood claude ;;
  gcloud) running || start; docker exec -it lovablood gcloud init --console-only --skip-diagnostics ;;
  # Standard output belongs to the protocol.
  mcp) running || start >&2; exec docker exec -i lovablood /opt/lovablood/dist/lovablood mcp ;;
  use) running || start >&2; exec docker exec -i lovablood /opt/lovablood/dist/lovablood "$@" ;;
  update) docker build -t lovablood . && halt && start && echo "Updated: http://localhost:4600" ;;
  stop) halt; echo "Stopped. Your projects are kept." ;;
  *) sed -n '2,9p' "$0"; exit 2 ;;
esac
