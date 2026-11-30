#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/instructorroutepilot"
BACKUP_DIR="$BASE_DIR/backups"
COMPOSE_FILE="$BASE_DIR/docker-compose.yml"
ENV_FILE="$BASE_DIR/.env"
PG_DATA_DIR="$BASE_DIR/postgres-data"

if [ $# -lt 1 ]; then
  echo "Verwendung: $0 <backup-datei-oder-name> [--yes]" >&2
  exit 1
fi

INPUT_FILE="$1"
shift
AUTO_YES=0
if [ "${1:-}" = "--yes" ] || [ "${1:-}" = "-y" ]; then
  AUTO_YES=1
fi

if [ -f "$INPUT_FILE" ]; then
  BACKUP_PATH="$INPUT_FILE"
elif [ -f "$BACKUP_DIR/$INPUT_FILE" ]; then
  BACKUP_PATH="$BACKUP_DIR/$INPUT_FILE"
else
  echo "Fehler: Backup-Datei nicht gefunden: $INPUT_FILE" >&2
  exit 1
fi

get_env_val() {
  local key="$1"
  local default_val="$2"
  if [ -f "$ENV_FILE" ]; then
    local line
    line=$(grep -E "^${key}=" "$ENV_FILE" | tail -n 1 || true)
    if [ -n "$line" ]; then
      echo "${line#${key}=}" | tr -d '\r"'
      return
    fi
  fi
  echo "$default_val"
}

PG_USER=$(get_env_val "POSTGRES_USER" "postgres")
PG_DB=$(get_env_val "POSTGRES_DB" "instructorroutepilot")
API_PORT=$(get_env_val "API_PORT" "3000")

# Verify backup BEFORE touching postgres-data
META_PATH="${BACKUP_PATH}.meta.json"
if [ -f "$META_PATH" ]; then
  EXPECTED_SHA=$(grep -E '"sha256"' "$META_PATH" | sed -E 's/.*"sha256": *"([^"]+)".*/\1/' || true)
  ACTUAL_SHA=$(sha256sum "$BACKUP_PATH" | awk '{print $1}')
  if [ -n "$EXPECTED_SHA" ] && [ "$EXPECTED_SHA" != "$ACTUAL_SHA" ]; then
    echo "ABBRUCH: SHA-256 stimmt nicht ueberein! Erwartet=$EXPECTED_SHA, Ist=$ACTUAL_SHA" >&2
    exit 1
  fi
fi

LOWER_NAME=$(basename "$BACKUP_PATH" | tr '[:upper:]' '[:lower:]')
FORMAT=""
case "$LOWER_NAME" in
  *.dump)
    FORMAT="pg_custom"
    MAGIC=$(head -c 5 "$BACKUP_PATH" 2>/dev/null || true)
    if [ "$MAGIC" != "PGDMP" ]; then
      echo "Fehler: Datei ist kein gueltiges pg_dump Custom-Format (PGDMP fehlt)." >&2
      exit 1
    fi
    ;;
  *.sql.gz)
    FORMAT="sql_gz"
    gzip -t "$BACKUP_PATH"
    ;;
  *.sql)
    FORMAT="sql"
    ;;
  *)
    echo "Fehler: Unterstuetzte Formate sind .dump, .sql.gz oder .sql" >&2
    exit 1
    ;;
esac

if [ "$AUTO_YES" -ne 1 ]; then
  echo "NOTFALL-WIEDERHERSTELLUNG BEI KORRUPTER DATENBANK:"
  echo "1. Container irp-api und irp-postgres werden gestoppt."
  echo "2. '$PG_DATA_DIR' wird nach '${PG_DATA_DIR}-corrupt-<Zeitstempel>' gesichert (nicht geloescht)."
  echo "3. Ein frischer PostgreSQL-Container wird gestartet und '$BACKUP_PATH' ($FORMAT) eingespielt."
  read -r -p "Zum Starten exakt RECOVER eingeben: " CONFIRM
  if [ "$CONFIRM" != "RECOVER" ]; then
    echo "Abgebrochen."
    exit 1
  fi
fi

echo "[recover-corrupt-db] Stoppe Backend und PostgreSQL..."
docker compose -f "$COMPOSE_FILE" stop api db >/dev/null 2>&1 || true

TS=$(date -u +"%Y%m%d-%H%M%S")
if [ -d "$PG_DATA_DIR" ]; then
  CORRUPT_ARCHIVE="${PG_DATA_DIR}-corrupt-${TS}"
  echo "[recover-corrupt-db] Sichern des bisherigen Datenverzeichnisses nach $CORRUPT_ARCHIVE..."
  mv "$PG_DATA_DIR" "$CORRUPT_ARCHIVE"
fi
mkdir -p "$PG_DATA_DIR"

echo "[recover-corrupt-db] Starte frische PostgreSQL-Instanz..."
docker compose -f "$COMPOSE_FILE" up -d db

echo "[recover-corrupt-db] Warte auf pg_isready..."
READY=0
for i in $(seq 1 45); do
  if docker exec irp-postgres pg_isready -U "$PG_USER" -d "$PG_DB" >/dev/null 2>&1; then
    READY=1
    break
  fi
  sleep 1
done

if [ "$READY" -ne 1 ]; then
  echo "Fehler: Frischer PostgreSQL-Container wurde nicht rechtzeitig bereit." >&2
  docker logs --tail 30 irp-postgres >&2 || true
  exit 1
fi

echo "[recover-corrupt-db] Spiele Backup ($FORMAT) in frische DB '$PG_DB' ein..."
if [ "$FORMAT" = "pg_custom" ]; then
  docker exec -i irp-postgres pg_restore -U "$PG_USER" -d "$PG_DB" --no-owner --no-privileges --single-transaction --exit-on-error < "$BACKUP_PATH"
elif [ "$FORMAT" = "sql_gz" ]; then
  gunzip -c "$BACKUP_PATH" | docker exec -i irp-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U "$PG_USER" -d "$PG_DB"
else
  docker exec -i irp-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U "$PG_USER" -d "$PG_DB" < "$BACKUP_PATH"
fi

echo "[recover-corrupt-db] Starte irp-api..."
docker compose -f "$COMPOSE_FILE" up -d api

for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    echo "[recover-corrupt-db] Notfall-Wiederherstellung erfolgreich nach ${i}s:"
    curl -fsS "http://127.0.0.1:${API_PORT}/health"
    echo ""
    exit 0
  fi
  sleep 1
done

echo "Warnung: Datenbank wiederhergestellt, aber /health antwortet noch nicht." >&2
docker logs --tail 30 irp-api >&2 || true
exit 1
