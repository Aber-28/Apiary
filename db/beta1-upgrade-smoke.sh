#!/usr/bin/env bash
# Run only in a disposable runner with a dedicated system Docker daemon.
set -euo pipefail
umask 077
ROOT=$(git rev-parse --show-toplevel)
PIN=$(git -C "$ROOT" rev-parse HEAD)
DP9=05876ee6ce2194383fb732f91547e331bb4c0cde
[ "$(git -C "$ROOT" rev-parse refs/heads/Gpt-branch)" = "$PIN" ]
if docker container inspect apiary-preview-db >/dev/null 2>&1 || docker volume inspect apiary-preview-db >/dev/null 2>&1; then
 echo 'Use a disposable runner without an existing preview database.' >&2
 exit 1
fi
TEST_HOME=$(mktemp -d)
pid=
cleanup(){
 if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; fi
 if [ -f "$TEST_HOME/.apiary-preview/docker-db.env" ]; then
  docker rm -f apiary-preview-db >/dev/null 2>&1 || true
  docker volume rm apiary-preview-db >/dev/null 2>&1 || true
 fi
 if [ -f "$TEST_HOME/server.log" ]; then cat "$TEST_HOME/server.log"; fi
 rm -rf -- "$TEST_HOME"
}
trap cleanup EXIT
# Restrict provider discovery to this disposable fixture. The cloud agent's
# own CLI and credentials are outside the workflow under test.
export PATH="$(dirname "$(command -v node)"):/usr/local/bin:/usr/bin:/bin"
export APIARY_PREVIEW_REPO="file://$ROOT" APIARY_PREVIEW_YES=1 APIARY_PREVIEW_PORT=7793 APIARY_MOCK=1
export PREVIEW_UPGRADE_BASELINE=DP9 PREVIEW_UPGRADE_RECORD="$TEST_HOME/baseline.json"
export PREVIEW_UPGRADE_TEST_PASSWORD="Disposable fixture $(openssl rand -hex 16)"
mkdir -p "$TEST_HOME/backups"
printf '%s\n' "$PREVIEW_UPGRADE_TEST_PASSWORD" | env HOME="$TEST_HOME" APIARY_HOME="$TEST_HOME/.apiary-preview" node "$ROOT/bin/apiary.js" user set upgrade-user
start(){
 env HOME="$TEST_HOME" APIARY_PREVIEW_COMMIT="$1" bash "$ROOT/install-preview.sh" >>"$TEST_HOME/server.log" 2>&1 &
 pid=$!
 for i in $(seq 1 90); do
  code=$(curl --noproxy '*' -s --max-time 1 -o /dev/null -w '%{http_code}' http://127.0.0.1:7793/api/preview/health || true)
  if [ "$code" = 401 ]; then return; fi
  kill -0 "$pid"
  sleep 1
 done
 return 1
}
if env HOME="$TEST_HOME" APIARY_PREVIEW_COMMIT= bash "$ROOT/install-preview.sh" >"$TEST_HOME/no-pin.log" 2>&1; then
 echo 'An unpinned install unexpectedly succeeded.' >&2
 exit 1
fi
grep -q 'full commit SHA' "$TEST_HOME/no-pin.log"
start "$DP9"
if env HOME="$TEST_HOME" APIARY_PREVIEW_COMMIT="$PIN" bash "$ROOT/install-preview.sh" >"$TEST_HOME/unsafe-upgrade.log" 2>&1; then
 echo 'The guided installer unexpectedly bypassed the offline upgrade.' >&2
 exit 1
fi
grep -q 'pinned offline upgrade' "$TEST_HOME/unsafe-upgrade.log"
node "$ROOT/db/preview-upgrade-smoke.mjs" before
if env HOME="$TEST_HOME" bash "$ROOT/scripts/preview-upgrade.sh" "$PIN" "$TEST_HOME/backups"; then
 echo 'Unexpectedly upgraded a live instance.' >&2
 exit 1
fi
kill "$pid"
wait "$pid"
pid=
env HOME="$TEST_HOME" bash "$ROOT/scripts/preview-upgrade.sh" "$PIN" "$TEST_HOME/backups"
test "$(git -C "$TEST_HOME/.local/share/apiary-preview" rev-parse HEAD)" = "$PIN"
# Simulate a process crash after a durable claim and before any result. Only
# this disposable fixture database is modified. Restart both processes.
read -r organisation task agent < <(node -p 'Object.values((({organisationId,taskId,agentId})=>({organisationId,taskId,agentId}))(JSON.parse(require("fs").readFileSync(process.env.PREVIEW_UPGRADE_RECORD)).extra.recoveryLink)).join(" ")')
docker exec -i -u postgres apiary-preview-db psql -X -v ON_ERROR_STOP=1 -d apiary_preview -v organisation="$organisation" -v task="$task" -v agent="$agent" <<'SQL'
BEGIN;
INSERT INTO attempts (organisation_id,id,task_id,agent_id,generation,status)
 VALUES (:'organisation',gen_random_uuid(),:'task',:'agent',1,'running');
INSERT INTO task_claims (organisation_id,task_id,attempt_id,generation,expires_at)
 SELECT organisation_id,task_id,id,generation,clock_timestamp()-interval '1 second'
 FROM attempts WHERE organisation_id=:'organisation' AND task_id=:'task';
UPDATE tasks SET status='running' WHERE organisation_id=:'organisation' AND id=:'task';
COMMIT;
SQL
docker restart apiary-preview-db >/dev/null
start "$PIN"
node "$ROOT/db/preview-upgrade-smoke.mjs" after
