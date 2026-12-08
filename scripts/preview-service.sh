#!/usr/bin/env bash
# Launched as the installing user by the preview systemd unit, not as root.
set -euo pipefail
umask 077
DATA="$HOME/.apiary-preview"
DIR="$HOME/.local/share/apiary-preview"
die(){ printf 'Apiary preview service: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" != 0 ] || die "Run as the installing user"
[ -d "$DATA" ] && [ -d "$DIR" ] || die "Missing preview installation"
[ ! -e "$DATA/upgrade-hold" ] && [ ! -L "$DATA/upgrade-hold" ] || die "Upgrade hold is active; leave Apiary stopped"
exec 9>"$DATA/install.lock"
flock -n 9 || die "Another preview or installer holds the lock"
for name in db-url service-node service-port service-commit access-mode access-fqdn access-proxy; do
 [ -f "$DATA/$name" ] && [ ! -L "$DATA/$name" ] && [ -O "$DATA/$name" ] || die "Missing or unsafe configuration: $name"
done
NODE=$(cat "$DATA/service-node")
PORT=$(cat "$DATA/service-port")
PIN=$(cat "$DATA/service-commit")
[[ "$NODE" = /* && -x "$NODE" ]] || die "Saved Node.js executable unavailable; rerun guided setup"
[[ "$PIN" =~ ^[0-9a-f]{40}$ ]] || die "Invalid saved commit"
cd "$DIR"
[ "$(git rev-parse HEAD)" = "$PIN" ] || die "Checkout changed; rerun guided setup"
export PATH="$(dirname "$NODE"):$HOME/.local/bin:$HOME/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
export APIARY_HOME="$DATA" APIARY_KEYFILE="$DATA/vault.key" APIARY_PORT="$PORT" APIARY_NO_UPDATE_CHECK=1
export APIARY_PREVIEW_DATABASE_URL="$(cat "$DATA/db-url")"
export APIARY_PREVIEW_ACCESS="$(cat "$DATA/access-mode")"
export APIARY_PREVIEW_FQDN="$(cat "$DATA/access-fqdn")"
export APIARY_PREVIEW_PROXY_IP="$(cat "$DATA/access-proxy")"
export APIARY_HOST=127.0.0.1
if [ "$APIARY_PREVIEW_ACCESS" = lan ] || { [ "$APIARY_PREVIEW_ACCESS" = fqdn ] && [ "$APIARY_PREVIEW_PROXY_IP" != 127.0.0.1 ]; }; then
 export APIARY_HOST=0.0.0.0
fi
unset APIARY_TOKEN APIARY_ALLOWED_HOSTS APIARY_MOCK
# Do not inherit a developer mock flag or credentials from the user manager.
"$NODE" --input-type=module -e 'import {previewAccess} from "./src/preview-access.js";previewAccess(process.env);const p=Number(process.env.APIARY_PORT);if(!Number.isInteger(p)||p<1024||p>65535)process.exit(1);' || die "Invalid saved listener settings"
# Docker/external PostgreSQL may still be starting at boot. Retry with bounded
# connection attempts, then let systemd restart the service if necessary.
ready=0
for i in $(seq 1 30); do
 if "$NODE" --input-type=module -e 'import pg from "pg";const c=new pg.Client({connectionString:process.env.APIARY_PREVIEW_DATABASE_URL,connectionTimeoutMillis:1000});try{await c.connect();await c.end()}catch{process.exit(1)}'; then ready=1; break; fi
 sleep 2
done
[ "$ready" = 1 ] || die "PostgreSQL unavailable; will retry through systemd"
exec "$NODE" "$DIR/src/server.js"
