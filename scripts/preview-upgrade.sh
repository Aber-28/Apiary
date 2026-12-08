#!/usr/bin/env bash
# Upgrade an existing, stopped preview on the installer-managed PostgreSQL.
set -euo pipefail
umask 077
die(){ printf 'Apiary upgrade: %s\n' "$*" >&2; exit 1; }
[ "$#" = 2 ] || die "Usage: bash scripts/preview-upgrade.sh APPROVED_FULL_COMMIT BACKUP_DIRECTORY"
PIN=$1
[[ "$PIN" =~ ^[a-f0-9]{40}$ ]] || die "Use the full commit hash from approved release instructions"
[ "$(id -u)" != 0 ] || die "Run as the normal installing user"
TOOLS=$(cd -- "$(dirname -- "$0")" && pwd)
DATA="$HOME/.apiary-preview"
DIR="$HOME/.local/share/apiary-preview"
[ -d "$DIR/.git" ] && [ ! -L "$DIR" ] && [ -O "$DIR" ] || die "Missing preview checkout"
[ -d "$DATA" ] && [ ! -L "$DATA" ] && [ -O "$DATA" ] || die "Missing preview data"
for name in db-url db-mode install.lock; do
 [ -f "$DATA/$name" ] && [ ! -L "$DATA/$name" ] && [ -O "$DATA/$name" ] || die "Missing or unsafe $name"
done
[ "$(cat "$DATA/db-mode")" = local ] || die "External PostgreSQL requires a coordinated offline upgrade by its operator"
for name in recovery-hold upgrade-hold; do
 [ ! -e "$DATA/$name" ] && [ ! -L "$DATA/$name" ] || die "An existing recovery or upgrade hold must be resolved first"
done
exec 8<>"$DATA/install.lock"
flock -n 8 || die "Wait for active work to finish and stop Apiary before upgrading"
[ -z "$(git -C "$DIR" status --porcelain --untracked-files=normal)" ] || die "Preview checkout has local changes"
BASE=$(git -C "$DIR" rev-parse HEAD)
[ "$BASE" != "$PIN" ] || die "This commit is already installed"
git -C "$DIR" fetch --no-tags origin refs/heads/Gpt-branch
git -C "$DIR" merge-base --is-ancestor "$PIN" FETCH_HEAD || die "Release commit is not on Gpt-branch"
git -C "$DIR" merge-base --is-ancestor "$BASE" "$PIN" || die "The release is not a forward upgrade"

STAGE=$(mktemp -d)
trap 'rm -rf -- "$STAGE"' EXIT
git -C "$DIR" archive "$PIN" | tar -xf - -C "$STAGE"
[ -f "$STAGE/db/preview-upgrade-check.mjs" ] || die "Release does not support this upgrade procedure"
for file in src/server.js src/engine.js db/preview-upgrade-check.mjs; do node --check "$STAGE/$file"; done
# DP9 and Beta 1 use the same PostgreSQL driver. Refuse an incomplete install
# rather than changing its packages in place.
(cd "$DIR" && node -e 'if (require("pg/package.json").version !== "8.16.3") process.exit(1)') || die "Expected installed PostgreSQL driver pg 8.16.3"
ln -s -- "$DIR/node_modules" "$STAGE/node_modules"
node "$STAGE/db/preview-upgrade-check.mjs" "$DATA/db-url" validate
backup_output=$(APIARY_PREVIEW_BACKUP_LOCK_FD=8 bash "$TOOLS/preview-backup.sh" "$2")
printf '%s\n' "$backup_output"
backup=$(sed -n 's/^Verified offline backup created: //p' <<<"$backup_output")
[ -d "$backup" ] || die "Verified backup path is missing"
python3 "$TOOLS/preview-verify-backup.py" "$backup"

# Leave the service fenced if anything fails once activation begins. A lost
# database response during COMMIT cannot safely be treated as a rollback.
printf 'previous_commit=%s\ncandidate_commit=%s\nbackup=%s\n' "$BASE" "$PIN" "$backup" >"$DATA/upgrade-hold"
git -C "$DIR" checkout --detach "$PIN"
node "$DIR/db/preview-upgrade-check.mjs" "$DATA/db-url" apply || die "Migration failed or its outcome is uncertain; leave Apiary stopped and inspect the backup"
node "$DIR/db/preview-upgrade-check.mjs" "$DATA/db-url" health || die "Database health check failed; leave Apiary stopped and inspect the backup"
if [ -f "$DATA/service-commit" ]; then
 service_pin=$(mktemp "$DATA/.service-commit.XXXXXXXX")
 printf '%s\n' "$PIN" >"$service_pin"
 mv -T -- "$service_pin" "$DATA/service-commit"
fi
rm -- "$DATA/upgrade-hold"
printf 'Installed %s. Start Apiary with its existing service or foreground settings, then sign in and check database health.\n' "$PIN"
