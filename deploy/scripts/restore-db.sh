#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/instructorroutepilot"
BACKUP_DIR="$BASE_DIR/backups"
COMPOSE_FILE="$BASE_DIR/docker-compose.yml"
ENV_FILE="$BASE_DIR/.env"
SCRIPT_DIR="$BASE_DIR/scripts"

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

# Check optional sidecar SHA-256
META_PATH="${BACKUP_PATH}.meta.json"
if [ -f "$META_PATH" ]; then
  EXPECTED_SHA=$(grep -E '"sha256"' "$META_PATH" | sed -E 's/.*"sha256": *"([^"]+)".*/\1/' || true)
  ACTUAL_SHA=$(sha256sum "$BACKUP_PATH" | awk '{print $1}')
  if [ -n "$EXPECTED_SHA" ] && [ "$EXPECTED_SHA" != "$ACTUAL_SHA" ]; then
    echo "ABBRUCH: SHA-256-Pruefsumme stimmt nicht ueberein! Erwartet=$EXPECTED_SHA, Ist=$ACTUAL_SHA" >&2
    exit 1
  fi
  echo "[restore-db] SHA-256-Pruefsumme verifiziert: $ACTUAL_SHA"
fi

if ! docker inspect -f '{{.State.Running}}' irp-postgres 2>/dev/null | grep -q "true"; then
  echo "Fehler: Container irp-postgres laeuft nicht. Bei korrupter DB bitte recover-corrupt-db.sh nutzen." >&2
  exit 1
fi

LOWER_NAME=$(basename "$BACKUP_PATH" | tr '[:upper:]' '[:lower:]')
FORMAT=""
case "$LOWER_NAME" in
  *.dump)
    FORMAT="pg_custom"
    if ! docker exec -i irp-postgres pg_restore --list < "$BACKUP_PATH" >/dev/null 2>&1; then
      echo "Fehler: Ungueltige pg_dump-Datei (pg_restore --list fehlgeschlagen)." >&2
      exit 1
    fi
    ;;
  *.sql.gz)
    FORMAT="sql_gz"
    if ! gzip -t "$BACKUP_PATH" 2>/dev/null; then
      echo "Fehler: Beschaedigtes gzip-Archiv." >&2
      exit 1
    fi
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
  echo "ACHTUNG: Der aktuelle Stand von Datenbank '$PG_DB' wird durch '$BACKUP_PATH' ($FORMAT) ueberschrieben."
  read -r -p "Zum Fortfahren exakt RESTORE eingeben: " CONFIRM
  if [ "$CONFIRM" != "RESTORE" ]; then
    echo "Abgebrochen."
    exit 1
  fi
fi

echo "[restore-db] Stoppe Backend-Container irp-api (Schreibschutz)..."
docker compose -f "$COMPOSE_FILE" stop api >/dev/null 2>&1 || true

SAFETY_OUT=""
if [ -x "$SCRIPT_DIR/backup-db.sh" ]; then
  echo "[restore-db] Erstelle Sicherheits-Snapshot des aktuellen Standes..."
  SAFETY_OUT=$("$SCRIPT_DIR/backup-db.sh" --note "Pre-Restore vor CLI-Restore $(basename "$BACKUP_PATH")" || true)
  echo "$SAFETY_OUT"
fi

echo "[restore-db] Trenne offene DB-Verbindungen und setze Schema 'public' zurueck..."
docker exec irp-postgres psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d postgres -c \
  "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '$PG_DB' AND pid <> pg_backend_pid();" >/dev/null
docker exec irp-postgres psql -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" -c \
  "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO CURRENT_USER;"

echo "[restore-db] Spiele Backup ($FORMAT) ein..."
RESTORE_OK=0
if [ "$FORMAT" = "pg_custom" ]; then
  if docker exec -i irp-postgres pg_restore -U "$PG_USER" -d "$PG_DB" --no-owner --no-privileges --single-transaction --exit-on-error < "$BACKUP_PATH"; then
    RESTORE_OK=1
  fi
elif [ "$FORMAT" = "sql_gz" ]; then
  if gunzip -c "$BACKUP_PATH" | docker exec -i irp-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U "$PG_USER" -d "$PG_DB"; then
    RESTORE_OK=1
  fi
else
  if docker exec -i irp-postgres psql -v ON_ERROR_STOP=1 --single-transaction -U "$PG_USER" -d "$PG_DB" < "$BACKUP_PATH"; then
    RESTORE_OK=1
  fi
fi

if [ "$RESTORE_OK" -ne 1 ]; then
  echo "[restore-db] FEHLER beim Restore! Pruefe Sicherheits-Snapshot in $BACKUP_DIR." >&2
  exit 1
fi

echo "[restore-db] Starte Backend irp-api (inkl. automatischer Schema-Nachmigration)..."
docker compose -f "$COMPOSE_FILE" up -d api

for i in $(seq 1 30); do
  if curl -fsS "http://127.0.0.1:${API_PORT}/health" >/dev/null 2>&1; then
    echo "[restore-db] Wiederherstellung abgeschlossen und API gesund nach ${i}s:"
    curl -fsS "http://127.0.0.1:${API_PORT}/health"
    echo ""
    exit 0
  fi
  sleep 1
done

echo "Warnung: Restore abgeschlossen, aber /health hat innerhalb 30s nicht geantwortet." >&2
docker logs --tail 30 irp-api >&2 || true
exit 1
