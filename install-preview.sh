#!/usr/bin/env bash
set -euo pipefail
umask 077
DIR="$HOME/.local/share/apiary-preview"
DATA="$HOME/.apiary-preview"
PORT="${APIARY_PREVIEW_PORT:-7790}"
REPO="${APIARY_PREVIEW_REPO:-https://github.com/Aber-28/Apiary.git}"
PIN="${APIARY_PREVIEW_COMMIT:-}"
if [ -n "$PIN" ] && ! [[ "$PIN" =~ ^[0-9a-f]{40}$ ]]; then echo "APIARY_PREVIEW_COMMIT must be a full Git commit SHA"; exit 1; fi
for cmd in git node npm; do command -v "$cmd" >/dev/null || { echo "Install git and Node.js 22 (including npm) first"; exit 1; }; done
node -e 'if(+process.versions.node.split(".")[0]<20)process.exit(1)'
mkdir -p "$DATA"
if [ -z "${APIARY_PREVIEW_DATABASE_URL:-}" ]; then
 command -v docker >/dev/null || { echo "Install Docker or supply APIARY_PREVIEW_DATABASE_URL for a dedicated empty database"; exit 1; }
 if [ ! -f "$DATA/db-password" ]; then node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))' > "$DATA/db-password"; fi
 PW=$(cat "$DATA/db-password")
 if ! docker container inspect apiary-preview-db >/dev/null 2>&1; then
  docker run -d --name apiary-preview-db -e POSTGRES_PASSWORD="$PW" -e POSTGRES_DB=apiary_preview -p 127.0.0.1:55432:5432 -v apiary-preview-db:/var/lib/postgresql/data postgres:16 >/dev/null
 else docker start apiary-preview-db >/dev/null; fi
 export APIARY_PREVIEW_DATABASE_URL="postgresql://postgres:$PW@127.0.0.1:55432/apiary_preview"
fi
if [ -d "$DIR/.git" ]; then
 [ -z "$(git -C "$DIR" status --porcelain --untracked-files=no)" ] || { echo "Preview checkout has local modifications; refusing to overwrite"; exit 1; }
 [ "$(git -C "$DIR" remote get-url origin)" = "$REPO" ] || { echo "Unexpected preview repository"; exit 1; }
else git clone --branch Gpt-branch --single-branch "$REPO" "$DIR"; fi
cd "$DIR"
if [ -n "$PIN" ]; then
 git fetch origin Gpt-branch
 git merge-base --is-ancestor "$PIN" FETCH_HEAD || { echo "Requested commit is not on Gpt-branch"; exit 1; }
 git checkout --detach "$PIN"
else
 [ "$(git branch --show-current)" = Gpt-branch ] || { echo "Pinned checkout: specify APIARY_PREVIEW_COMMIT again, or switch to Gpt-branch manually"; exit 1; }
 git pull --ff-only
fi
npm install --no-save --package-lock=false pg@8.16.3
export APIARY_HOME="$DATA" APIARY_KEYFILE="$DATA/vault.key" APIARY_PORT="$PORT" APIARY_HOST=127.0.0.1 APIARY_NO_UPDATE_CHECK=1
ready=0
for i in $(seq 1 30); do
 if node --input-type=module -e 'import pg from "pg"; const c=new pg.Client({connectionString:process.env.APIARY_PREVIEW_DATABASE_URL,connectionTimeoutMillis:1000}); try{await c.connect();await c.end()}catch{process.exit(1)}'; then ready=1; break; fi
 sleep 1
done
[ "$ready" = 1 ] || { echo "PostgreSQL connection failed"; exit 1; }
echo "Preview commit: $(git rev-parse HEAD)"
echo "Open http://127.0.0.1:$PORT/preview.html (keep this terminal open)"
exec node src/server.js
