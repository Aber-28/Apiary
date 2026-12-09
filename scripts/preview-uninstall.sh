#!/usr/bin/env bash
# Removes an Apiary developer preview that install-preview.sh created for this user:
# its user service, its checkout, its data folder and, for the installer-managed Docker
# database, the apiary-preview-db container and volume. This deletes the preview's
# projects, tasks and history. It does not touch AI sign-ins (~/.claude, ~/.codex),
# backups you made, a normal Apiary installation, an external PostgreSQL database,
# Docker itself or systemd lingering.
#
#   bash scripts/preview-uninstall.sh          asks before deleting
#   bash scripts/preview-uninstall.sh --yes    no questions (for scripts)
set -euo pipefail
DIR="$HOME/.local/share/apiary-preview"
DATA="$HOME/.apiary-preview"
UNIT="$HOME/.config/systemd/user/apiary-preview.service"
SERVICE=apiary-preview.service
YES=0
for a in "$@"; do
 case "$a" in
  --yes) YES=1 ;;
  -h|--help) sed -n '2,10p' "$0"; exit 0 ;;
  *) echo "Unknown option: $a" >&2; exit 2 ;;
 esac
done
die(){ echo "$*" >&2; exit 1; }
[ "$(id -u)" != 0 ] || die "Run this as the user who installed the preview, not as root."

local_db=0
[ -f "$DATA/docker-db.env" ] && local_db=1
echo "This removes the Apiary developer preview for $(id -un):"
[ -e "$UNIT" ] && echo "  - the $SERVICE user service"
[ -d "$DIR" ] && echo "  - the checkout $DIR"
[ -d "$DATA" ] && echo "  - the data folder $DATA (settings, sign-in, workspaces)"
if [ "$local_db" = 1 ]; then echo "  - the Docker database container and volume apiary-preview-db (all preview records)"
else echo "  - no Docker database: none was created by the installer (an external database is left alone)"; fi
echo "AI sign-ins, your backups and any normal Apiary installation are kept."
if [ "$YES" != 1 ]; then
 [ -t 0 ] || die "Not a terminal. Re-run with --yes to remove without asking."
 read -r -p "Type REMOVE to delete the preview: " answer
 [ "$answer" = REMOVE ] || die "Nothing was removed."
fi

if command -v systemctl >/dev/null 2>&1 && [ -e "$UNIT" ]; then
 systemctl --user disable --now "$SERVICE" >/dev/null 2>&1 || true
 rm -f -- "$UNIT"
 systemctl --user daemon-reload >/dev/null 2>&1 || true
 echo "Removed the service."
fi

if [ "$local_db" = 1 ]; then
 DOCKER=(docker)
 if ! docker info >/dev/null 2>&1; then DOCKER=(sudo docker); fi
 # Only remove a container that really is the installer's (its data lives in the apiary-preview-db volume).
 if "${DOCKER[@]}" container inspect apiary-preview-db >/dev/null 2>&1; then
  mount=$("${DOCKER[@]}" inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' apiary-preview-db)
  [ "$mount" = apiary-preview-db ] || die "The apiary-preview-db container does not use the installer's volume; nothing more was removed."
  "${DOCKER[@]}" rm -f apiary-preview-db >/dev/null
 fi
 if "${DOCKER[@]}" volume inspect apiary-preview-db >/dev/null 2>&1; then "${DOCKER[@]}" volume rm apiary-preview-db >/dev/null; fi
 echo "Removed the Docker database."
fi

rm -rf -- "$DIR" "$DATA"
echo "Removed the checkout and data folder. The preview is uninstalled."
