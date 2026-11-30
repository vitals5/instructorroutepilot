#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/instructorroutepilot"
COMPOSE_FILE="$BASE_DIR/docker-compose.yml"

if [ $# -eq 0 ]; then
  echo "Verwendung: $0 --email <admin-email> [--password <neues-passwort>] [--name <name>]"
  exit 1
fi

if ! docker inspect -f '{{.State.Running}}' irp-postgres 2>/dev/null | grep -q "true"; then
  echo "[break-glass-admin] Starte PostgreSQL-Container..."
  docker compose -f "$COMPOSE_FILE" up -d db
  for i in $(seq 1 30); do
    if docker exec irp-postgres pg_isready >/dev/null 2>&1; then
      break
    fi
    sleep 1
  done
fi

echo "[break-glass-admin] Fuehre Notfall-Admin-Reset / Entsperrung direkt ueber PostgreSQL aus..."
docker compose -f "$COMPOSE_FILE" run --rm --no-deps api node dist/cli/breakGlassAdmin.js "$@"
