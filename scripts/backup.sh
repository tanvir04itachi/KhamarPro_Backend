#!/usr/bin/env bash
# Weekly prototype backup (FreeTierDeployment §9): pg_dump through the Supabase session pooler with a
# postgres client of the same major version, piped straight into age. Nothing unencrypted touches disk.
#
#   DATABASE_MIGRATION_URL  session-pooler URL (owner role)
#   BACKUP_AGE_PUBLIC_KEY   age recipient; the private key is kept offline by the owner
#
# Usage: scripts/backup.sh <output-file.dump.age>
# Restore: age -d -i key.txt backup.dump.age | pg_restore --no-owner -d khamarpro_restore
set -euo pipefail

out="${1:?usage: backup.sh <output-file.dump.age>}"
: "${DATABASE_MIGRATION_URL:?DATABASE_MIGRATION_URL is not set}"
: "${BACKUP_AGE_PUBLIC_KEY:?BACKUP_AGE_PUBLIC_KEY is not set}"
PG_IMAGE="${PG_IMAGE:-postgres:17-alpine}"

docker run --rm -e PGURL="$DATABASE_MIGRATION_URL" "$PG_IMAGE" \
  sh -c 'pg_dump --format=custom --no-owner --no-privileges --schema=public "$PGURL"' \
  | age -r "$BACKUP_AGE_PUBLIC_KEY" -o "$out"

size=$(wc -c < "$out")
if [ "$size" -lt 1024 ]; then
  echo "Backup looks empty ($size bytes)" >&2
  exit 1
fi
echo "Wrote $out ($size bytes, encrypted)"
