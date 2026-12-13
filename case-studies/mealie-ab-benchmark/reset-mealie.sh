#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

echo "[mealie-ab] Stopping container and wiping SQLite volume..."
docker compose down -v --remove-orphans

echo "[mealie-ab] Starting fresh Mealie instance on http://127.0.0.1:9925..."
docker compose up -d

echo "[mealie-ab] Waiting for Mealie API readiness..."
for i in $(seq 1 40); do
  if curl -fsS http://127.0.0.1:9925/api/app/about >/dev/null 2>&1; then
    echo "[mealie-ab] Ready! Fresh admin login: changeme@example.com / MyPassword"
    exit 0
  fi
  sleep 2
done

echo "[mealie-ab] ERROR: Mealie did not become ready within 80s." >&2
docker compose logs --tail=50
exit 1
