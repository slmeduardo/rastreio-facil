#!/usr/bin/env bash
# Starts or stops what the evidence needs: database, API and web.
# Usage: env.sh up [checkout] | env.sh down
# One environment at a time (8 GB of RAM), on the fixed ports 3000 and 8081.
set -euo pipefail

listening() { lsof -tnP -iTCP:"$1" -sTCP:LISTEN 2>/dev/null || true; }

state="${TMPDIR:-/tmp}/rastreio-evidence"
export COMPOSE_PROJECT_NAME=rastreio-facil # every checkout shares one database container

down() {
  # The state is shared by every worktree: only the checkout that started the servers may stop them.
  here="$(git rev-parse --show-toplevel)"
  if [ -f "$state/owner" ] && [ "$(cat "$state/owner")" != "$here" ]; then
    echo "started by $(cat "$state/owner"), not by this checkout: left running" >&2
    return 1
  fi
  agent-browser --session evidence close >/dev/null 2>&1 || true
  if [ -f "$state/env-link" ]; then
    { read -r link; read -r target; } <"$state/env-link"
    [ -d "$(dirname "$link")" ] && ln -sf "$target" "$link"
    rm -f "$state/env-link"
  fi
  [ -f "$state/started" ] || { echo "nothing started by this script"; return; }
  # dev:api is a chain (turbo, pnpm, node --watch): end the whole process groups, not only the ports.
  while read -r group; do kill -TERM -- "-$group" 2>/dev/null || true; done <"$state/started"
  rm -f "$state/started" "$state/owner"
  for _ in $(seq 20); do
    [ -z "$(listening 3000)$(listening 8081)" ] && { echo "stopped"; return; }
    sleep 0.5
  done
  echo "ports still in use: 3000 [$(listening 3000)] 8081 [$(listening 8081)]" >&2
  exit 1
}

wait_for() {
  for _ in $(seq 120); do
    curl -sf "$1" >/dev/null && return
    sleep 1
  done
  echo "no answer from $1; see $state/*.log" >&2
  exit 1
}

up() {
  cd "${1:-$(git rev-parse --show-toplevel)}"
  if [ -n "$(listening 3000)$(listening 8081)" ]; then
    echo "port 3000 or 8081 is busy, maybe another chat: do not kill it, wait or ask the owner" >&2
    exit 1
  fi
  main="$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")"
  if [ "$main" != "$PWD" ]; then
    [ -e apps/api/.env ] || ln -s "$main/apps/api/.env" apps/api/.env
    # The shared file may hold an old LAN address, and Expo ignores the variable from the shell.
    # Only the link is replaced, and down() puts it back.
    mkdir -p "$state"
    if [ -L apps/mobile/.env.local ]; then
      printf '%s\n%s\n' "$PWD/apps/mobile/.env.local" "$(readlink apps/mobile/.env.local)" >"$state/env-link"
      rm apps/mobile/.env.local
    fi
    [ -e apps/mobile/.env.local ] || cp apps/mobile/.env.example apps/mobile/.env.local
  fi
  if ! docker info >/dev/null 2>&1; then
    open -ga Docker
    for _ in $(seq 90); do docker info >/dev/null 2>&1 && break; sleep 2; done
  fi
  mkdir -p "$state"
  echo "$PWD" >"$state/owner"
  docker compose up -d --wait >"$state/db.log" 2>&1 || { tail -5 "$state/db.log" >&2; exit 1; }
  pnpm db:migrate >"$state/migrate.log" 2>&1 || { tail -5 "$state/migrate.log" >&2; exit 1; }
  set -m # each server gets its own process group, so down() can end all of it
  pnpm dev:api >"$state/api.log" 2>&1 &
  echo $! >"$state/started"
  CI=1 pnpm web --port 8081 >"$state/web.log" 2>&1 &
  echo $! >>"$state/started"
  set +m
  wait_for http://localhost:3000/health
  wait_for http://localhost:8081
  echo "up from $PWD: API :3000, web :8081, logs in $state"
}

case "${1:-}" in
  up) up "${2:-}" ;;
  down) down ;;
  *) echo "usage: env.sh up [checkout] | env.sh down" >&2; exit 2 ;;
esac
