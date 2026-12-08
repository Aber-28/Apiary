#!/usr/bin/env bash
# Offline backup for the isolated preview's installer-managed system Docker DB.
# Run as the installing user after stopping Apiary. No restore or deletion here.
set -euo pipefail
umask 077
die(){ printf 'Apiary backup: %s\n' "$*" >&2; exit 1; }
[ "$#" = 1 ] || die "Usage: bash scripts/preview-backup.sh EXISTING_BACKUP_DIRECTORY"
[ "$(id -u)" != 0 ] || die "Run as the normal installing user, not root"
DATA="$HOME/.apiary-preview"
DIR="$HOME/.local/share/apiary-preview"
for cmd in flock git tar sha256sum realpath docker; do command -v "$cmd" >/dev/null || die "Required command unavailable: $cmd"; done
[ -d "$DATA" ] && [ ! -L "$DATA" ] && [ -O "$DATA" ] || die "Missing or unsafe preview data directory"
[ -d "$DIR/.git" ] && [ ! -L "$DIR" ] || die "Missing preview checkout"
for f in db-mode db-url db-password state.json install.lock; do
 [ -f "$DATA/$f" ] && [ ! -L "$DATA/$f" ] && [ -O "$DATA/$f" ] || die "Missing or unsafe configuration: $f"
done
[ ! -e "$DATA/recovery-hold" ] && [ ! -L "$DATA/recovery-hold" ] || die "Recovery hold is active; finish and review restoration first"
if [ -n "${APIARY_PREVIEW_BACKUP_LOCK_FD:-}" ]; then
 [[ "$APIARY_PREVIEW_BACKUP_LOCK_FD" =~ ^[0-9]+$ ]] &&
 [[ /proc/$$/fd/$APIARY_PREVIEW_BACKUP_LOCK_FD -ef "$DATA/install.lock" ]] || die "Inherited installation lock does not match preview data"
 exec 9<&"$APIARY_PREVIEW_BACKUP_LOCK_FD"
else
 exec 9<>"$DATA/install.lock"
fi
flock -n 9 || die "Stop Apiary and any installer first; backup requires exclusive access"
[ "$(cat "$DATA/db-mode")" = local ] || die "External PostgreSQL is not supported by this backup command; use a coordinated offline VM and external database backup"
PW=$(cat "$DATA/db-password")
[[ "$PW" =~ ^[a-f0-9]{48}$ ]] || die "Unexpected local database password format"
[ "$(cat "$DATA/db-url")" = "postgresql://postgres:$PW@127.0.0.1:55432/apiary_preview" ] || die "Saved database does not match the installer-managed local database"
DEST=$(realpath -e -- "$1") || die "Backup destination must already exist"
[ -d "$DEST" ] && [ -w "$DEST" ] && [ -O "$DEST" ] || die "Choose a writable directory owned by the installing user"
DATA_REAL=$(realpath -e "$DATA")
DIR_REAL=$(realpath -e "$DIR")
case "$DEST/" in "$DATA_REAL/"*|"$DIR_REAL/"*) die "Backup destination must be outside the installation and data directories";; esac
DOCKER=(docker --host unix:///var/run/docker.sock)
if ! "${DOCKER[@]}" info >/dev/null 2>&1; then
 sudo -v || die "Administrator access is required to read the system Docker database"
 DOCKER=(sudo docker --host unix:///var/run/docker.sock)
fi
"${DOCKER[@]}" info >/dev/null 2>&1 || die "System Docker is unavailable"
mount=$("${DOCKER[@]}" inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' apiary-preview-db)
[ "$mount" = apiary-preview-db ] || die "Database volume mismatch"
[ "$("${DOCKER[@]}" port apiary-preview-db 5432/tcp)" = '127.0.0.1:55432' ] || die "Database port mapping mismatch"
[ "$("${DOCKER[@]}" inspect -f '{{.State.Running}}' apiary-preview-db)" = true ] || die "Start the dedicated database container, but leave Apiary stopped"
"${DOCKER[@]}" exec -i -u postgres apiary-preview-db sh -c 'IFS= read -r expected; [ "$expected" = "$POSTGRES_PASSWORD" ]' <<<"$PW" || die "Container credentials do not match the saved preview database"
unset PW
PIN=$(git -C "$DIR" rev-parse HEAD)
[[ "$PIN" =~ ^[a-f0-9]{40}$ ]] || die "Invalid installed commit"
[ -z "$(git -C "$DIR" status --porcelain --untracked-files=no)" ] || die "Modified preview checkout; record and back up your changes separately"
TMP=$(mktemp -d "$DEST/.apiary-backup-XXXXXXXX")
trap 'if [ -n "${TMP:-}" ] && [ -d "$TMP" ]; then rm -rf -- "$TMP"; fi' EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# Use the container's existing secret only inside the container. Never put the
# saved connection URL or its password in host process arguments or output.
"${DOCKER[@]}" exec -u postgres apiary-preview-db sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump --no-password -h 127.0.0.1 -U postgres -d apiary_preview --format=custom --no-owner --no-acl' >"$TMP/database.dump" || die "PostgreSQL dump failed"
"${DOCKER[@]}" exec -i -u postgres apiary-preview-db pg_restore --list <"$TMP/database.dump" >"$TMP/database.contents" || die "Cannot read PostgreSQL archive"
for table in tasks attempts evidence verifications execution_schedule apiary_migrations; do
 grep -Eq "TABLE DATA public $table " "$TMP/database.contents" || die "Expected database table absent: $table"
done
tar -C "$HOME" --exclude='.apiary-preview/install.lock' -czf "$TMP/local-state.tar.gz" .apiary-preview || die "Local-state archive failed"
tar -tzf "$TMP/local-state.tar.gz" >"$TMP/local-state.contents" || die "Cannot read local-state archive"
grep -Fxq '.apiary-preview/state.json' "$TMP/local-state.contents" || die "State file is missing from archive"
printf 'format=apiary-preview-offline-v1\ncommit=%s\ncreated_utc=%s\ndatabase_mode=local\nsource_home=%s\n' "$PIN" "$(date -u +%FT%TZ)" "$(dirname "$DATA_REAL")" >"$TMP/manifest.txt"
(cd "$TMP" && sha256sum database.dump database.contents local-state.tar.gz local-state.contents manifest.txt >SHA256SUMS && sha256sum -c SHA256SUMS >/dev/null)
NAME=${TMP##*/}
FINAL="$DEST/$(date -u +%Y%m%dT%H%M%SZ)-${NAME#.}"
mv -T --no-clobber -- "$TMP" "$FINAL"
[ ! -e "$TMP" ] || die "Backup destination already exists"
TMP=''
printf 'Verified offline backup created: %s\n' "$FINAL"
printf 'Contains private credentials and potentially confidential project data; protect or encrypt the backup. External workspace paths and other databases are not included. Apiary remains stopped.\n'
