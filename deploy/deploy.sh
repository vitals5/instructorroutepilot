#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/instructorroutepilot"
REPO_DIR="$BASE_DIR/repo"
COMPOSE_FILE="$BASE_DIR/docker-compose.yml"
ENV_FILE="$BASE_DIR/.env"
BACKUP_DIR="$BASE_DIR/backups"
SCRIPTS_DIR="$BASE_DIR/scripts"

cd "$BASE_DIR"

if [ ! -d "$REPO_DIR/.git" ]; then
  echo "Fehler: Repository unter $REPO_DIR nicht gefunden." >&2
  exit 1
fi

echo "[deploy] Aktualisiere Code in $REPO_DIR..."
git -C "$REPO_DIR" fetch origin main
git -C "$REPO_DIR" checkout main
git -C "$REPO_DIR" pull --ff-only origin main

cp "$REPO_DIR/deploy/docker-compose.yml" "${COMPOSE_FILE}.tmp"
mv -f "${COMPOSE_FILE}.tmp" "$COMPOSE_FILE"

if [ -f "$REPO_DIR/deploy/deploy.sh" ]; then
  cp "$REPO_DIR/deploy/deploy.sh" "$BASE_DIR/deploy.sh.tmp"
  chmod +x "$BASE_DIR/deploy.sh.tmp"
  mv -f "$BASE_DIR/deploy.sh.tmp" "$BASE_DIR/deploy.sh"
fi

# Ensure backup dir exists with strict permissions before Docker creates bind mounts
mkdir -p "$BACKUP_DIR" "$SCRIPTS_DIR"
chmod 700 "$BACKUP_DIR"

if [ -d "$REPO_DIR/deploy/scripts" ]; then
  for s in "$REPO_DIR/deploy/scripts/"*.sh; do
    [ -f "$s" ] || continue
    target="$SCRIPTS_DIR/$(basename "$s")"
    cp "$s" "${target}.tmp"
    chmod 750 "${target}.tmp"
    mv -f "${target}.tmp" "$target"
  done
fi

API_PORT="3000"
if [ -f "$ENV_FILE" ]; then
  PORT_LINE=$(grep -E '^API_PORT=' "$ENV_FILE" | tail -n 1 || true)
  if [ -n "$PORT_LINE" ]; then
    API_PORT="${PORT_LINE#API_PORT=}"
  fi
fi

echo "[deploy] Baue und starte irp-api (Host-Port 127.0.0.1:${API_PORT})..."
docker compose -f "$COMPOSE_FILE" up -d --build api

echo "[deploy] Warte auf Healthcheck http://127.0.0.1:${API_PORT}/health ..."
for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    echo "[deploy] Healthcheck OK nach ${i}s:"
    curl -fsS "http://127.0.0.1:${API_PORT}/health"
    echo ""
    docker ps --format "table {{.Names}}\t{{.Status}}\t{{.Ports}}"
    exit 0
  fi
  sleep 1
done

echo "[deploy] Healthcheck fehlgeschlagen. Letzte Logs:" >&2
docker logs --tail 40 irp-api >&2 || true
exit 1
