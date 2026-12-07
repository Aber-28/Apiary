#!/usr/bin/env bash
# Executed as an unprivileged user in a disposable Ubuntu 24.04 CI container.
set -euo pipefail
for cmd in curl git node npm; do
 if command -v "$cmd" >/dev/null; then echo "Invalid clean test fixture: $cmd already installed"; exit 1; fi
done
export APIARY_PREVIEW_PORT=7793 APIARY_PREVIEW_YES=1 APIARY_MOCK=1
LOG=$(mktemp)
# Same bootstrap structure as the user-facing command; file URL binds the exact CI checkout.
bash -o pipefail -c '
 set -e
 if ! command -v curl >/dev/null; then sudo apt-get update && sudo apt-get install -y curl ca-certificates; fi
 curl -fsSL file:///source/install-preview.sh | bash
' >"$LOG" 2>&1 &
PID=$!
trap 'kill "$PID" 2>/dev/null || true; wait "$PID" 2>/dev/null || true; cat "$LOG"; rm -f "$LOG"' EXIT
ready=0
for i in $(seq 1 420); do
 if command -v curl >/dev/null && curl -fsS http://127.0.0.1:7793/api/preview/health >/dev/null 2>&1; then ready=1; break; fi
 kill -0 "$PID" || exit 1
 sleep 1
done
test "$ready" = 1
for cmd in curl git node npm flock; do command -v "$cmd"; done
node -e 'if (+process.versions.node.split(".")[0]<20)process.exit(1)'
test "$(git -C "$HOME/.local/share/apiary-preview" rev-parse HEAD)" = "$APIARY_PREVIEW_COMMIT"
node --input-type=module -e 'import assert from "node:assert/strict";const r=await fetch("http://127.0.0.1:7793/api/preview/health");assert.equal(r.status,200);assert.equal((await r.json()).enabled,true)'
echo "Clean Ubuntu prerequisite bootstrap and pinned application startup passed"
