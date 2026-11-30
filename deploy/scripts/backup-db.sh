#!/usr/bin/env bash
set -euo pipefail

BASE_DIR="/opt/instructorroutepilot"
BACKUP_DIR="$BASE_DIR/backups"
ENV_FILE="$BASE_DIR/.env"
REPO_DIR="$BASE_DIR/repo"

KEEP_COUNT=""
NOTE="CLI-Sicherung auf Server"

while [ $# -gt 0 ]; do
  case "$1" in
    --keep)
      KEEP_COUNT="${2:-}"
      shift 2
      ;;
    --note)
      NOTE="${2:-CLI-Sicherung}"
      shift 2
      ;;
    -h|--help)
      echo "Verwendung: $0 [--keep N] [--note \"Beschreibung\"]"
      exit 0
      ;;
    *)
      echo "Unbekannte Option: $1" >&2
      exit 1
      ;;
  esac
done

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

mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

if ! docker inspect -f '{{.State.Running}}' irp-postgres 2>/dev/null | grep -q "true"; then
  echo "Fehler: Container irp-postgres laeuft nicht." >&2
  exit 1
fi

TS=$(date -u +"%Y%m%d-%H%M%S")
CREATED_AT=$(date -u +"%Y-%m-%dT%H:%M:%SZ")
RAND=$(head -c 2 /dev/urandom | od -An -tx1 | tr -d ' \n')
FILENAME="irp-backup-${TS}-cli-${RAND}.dump"
TARGET_FILE="$BACKUP_DIR/$FILENAME"
TMP_FILE="${TARGET_FILE}.tmp"

echo "[backup-db] Erstelle pg_dump (Custom-Format) aus irp-postgres ($PG_DB)..."
docker exec irp-postgres pg_dump -U "$PG_USER" -Fc --no-owner --no-privileges "$PG_DB" > "$TMP_FILE"

if [ ! -s "$TMP_FILE" ]; then
  rm -f "$TMP_FILE"
  echo "Fehler: Erzeugter Dump ist leer." >&2
  exit 1
fi

if ! docker exec -i irp-postgres pg_restore --list < "$TMP_FILE" >/dev/null 2>&1; then
  rm -f "$TMP_FILE"
  echo "Fehler: pg_restore --list Validierung fehlgeschlagen." >&2
  exit 1
fi

mv -f "$TMP_FILE" "$TARGET_FILE"
chmod 600 "$TARGET_FILE"

SHA256=$(sha256sum "$TARGET_FILE" | awk '{print $1}')
SIZE_BYTES=$(stat -c%s "$TARGET_FILE")

APP_VERSION="cli"
if [ -f "$REPO_DIR/server/package.json" ]; then
  APP_VERSION=$(grep -E '"version"' "$REPO_DIR/server/package.json" | head -n 1 | sed -E 's/.*"version": *"([^"]+)".*/\1/' || echo "cli")
fi

MIG_LINES=$(docker exec irp-postgres psql -U "$PG_USER" -d "$PG_DB" -At -c "SELECT version FROM schema_migrations ORDER BY version ASC;" 2>/dev/null || true)
MIG_JSON="[]"
LATEST_MIG="null"
if [ -n "$MIG_LINES" ]; then
  MIG_JSON="["
  FIRST=1
  while IFS= read -r m; do
    [ -z "$m" ] && continue
    ESC_M=${m//\"/\\\"}
    if [ "$FIRST" -eq 1 ]; then
      MIG_JSON="${MIG_JSON}\"${ESC_M}\""
      FIRST=0
    else
      MIG_JSON="${MIG_JSON},\"${ESC_M}\""
    fi
    LATEST_MIG="\"${ESC_M}\""
  done <<< "$MIG_LINES"
  MIG_JSON="${MIG_JSON}]"
fi

ESC_NOTE=${NOTE//\"/\\\"}
META_FILE="${TARGET_FILE}.meta.json"
cat > "$META_FILE" <<EOF
{
  "id": "$FILENAME",
  "filename": "$FILENAME",
  "createdAt": "$CREATED_AT",
  "trigger": "cli",
  "format": "pg_custom",
  "appVersion": "$APP_VERSION",
  "schemaMigrations": $MIG_JSON,
  "latestMigration": $LATEST_MIG,
  "sizeBytes": $SIZE_BYTES,
  "sha256": "$SHA256",
  "note": "$ESC_NOTE",
  "lastVerifiedAt": null,
  "lastVerifiedOk": null,
  "lastVerifiedSummary": null
}
EOF
chmod 600 "$META_FILE"

if [ -n "$KEEP_COUNT" ] && [ "$KEEP_COUNT" -ge 1 ] 2>/dev/null; then
  ALL_DUMPS=$(ls -1t "$BACKUP_DIR"/irp-backup-*.dump 2>/dev/null || true)
  IDX=0
  while IFS= read -r f; do
    [ -z "$f" ] && continue
    IDX=$((IDX + 1))
    if [ "$IDX" -gt "$KEEP_COUNT" ]; then
      rm -f "$f" "${f}.meta.json"
      echo "[backup-db] Altes Backup entfernt (Retention $KEEP_COUNT): $(basename "$f")"
    fi
  done <<< "$ALL_DUMPS"
fi

echo "[backup-db] OK: $TARGET_FILE ($SIZE_BYTES Bytes, SHA-256: $SHA256)"
