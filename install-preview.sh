#!/usr/bin/env bash
# Guided, isolated Ubuntu/Debian personal preview. Do not run this as root.
set -euo pipefail
umask 077
DIR="$HOME/.local/share/apiary-preview"
DATA="$HOME/.apiary-preview"
PORT="${APIARY_PREVIEW_PORT:-7790}"
UNIT="$HOME/.config/systemd/user/apiary-preview.service"
SERVICE=apiary-preview.service
UNIT_MARKER='# Managed by the Apiary preview installer'
USER_SYSTEMD=0
REPO="${APIARY_PREVIEW_REPO:-https://github.com/Aber-28/Apiary.git}"
PIN="${APIARY_PREVIEW_COMMIT:-}"
YES="${APIARY_PREVIEW_YES:-0}"
TTY=0
if [ "$YES" != 1 ] && ( : </dev/tty ) 2>/dev/null; then exec 3<>/dev/tty; TTY=1; fi
say(){ printf '%s\n' "$*"; }
die(){ say "Setup stopped: $*" >&2; exit 1; }
ask(){ local answer; if [ "$TTY" = 1 ]; then printf '%s [%s]: ' "$1" "$2" >&3; IFS= read -r answer <&3 || die "Input cancelled"; printf '%s' "${answer:-$2}"; else printf '%s' "$2"; fi; }
confirm(){ local answer; answer=$(ask "$1" "$2"); case "$answer" in y|Y|yes|YES) return 0;; *) return 1;; esac; }
secret() (
 local answer saved
 [ "$TTY" = 1 ] || die "Interactive credential input requires a terminal"
 saved=$(stty -g <&3) || die "Cannot read terminal settings"
 trap 'stty "$saved" <&3 2>/dev/null || true' EXIT
 trap 'exit 130' INT
 trap 'exit 143' TERM
 stty -echo <&3 || die "Cannot hide terminal input"
 printf '%s: ' "$1" >&3
 IFS= read -r answer <&3 || die "Input cancelled"
 printf '\n' >&3
 printf '%s' "$answer"
)
[ "$(id -u)" != 0 ] || die "Run as your normal Ubuntu user, not sudo/root. The installer will request sudo when needed."
[ "$TTY" = 1 ] || [ "$YES" = 1 ] || die "Use an interactive terminal or explicitly set APIARY_PREVIEW_YES=1 for unattended setup."
[[ "$PIN" =~ ^[0-9a-f]{40}$ ]] || die "Set APIARY_PREVIEW_COMMIT to the full commit SHA from the reviewed release instructions"
[ ! -e "$DATA/recovery-hold" ] && [ ! -L "$DATA/recovery-hold" ] || die "Recovery hold is active; review the restored installation before enabling Apiary"
[ ! -e "$DATA/upgrade-hold" ] && [ ! -L "$DATA/upgrade-hold" ] || die "Upgrade hold is active; leave Apiary stopped"
# The database configuration is written before the first server start.
# A saved database needs the same upgrade protection before state.json exists.
configured_preview(){ [ -f "$DATA/db-url" ] || [ -f "$DATA/state.json" ]; }
if configured_preview && [ -d "$DIR/.git" ] &&
   [ "$(git -C "$DIR" rev-parse HEAD)" != "$PIN" ] &&
   git -C "$DIR" cat-file -e HEAD:db/migrations/006_recurring_execution.sql; then
 die "Use the pinned offline upgrade procedure for an existing DP9 or later installation"
fi
say "Apiary Next — guided personal developer preview"
say "Existing normal Apiary installations and AI credentials will not be removed."
if [ -e "$DIR" ] || [ -e "$DATA" ]; then
 say "Existing preview detected. Its database and data will be preserved."
 confirm "Continue with the existing preview installation?" y || die "No changes made"
fi
mkdir -p "$DATA"; chmod 700 "$DATA"
nodeok(){ command -v node >/dev/null && node -e 'process.exit(+process.versions.node.split(".")[0]>=20?0:1)'; }
sudo_ready(){ command -v sudo >/dev/null || die "sudo is required to install missing Ubuntu packages"; if [ "$TTY" = 1 ]; then sudo -v </dev/tty || die "Administrator permission was not granted"; else sudo -n -v || die "Unattended prerequisites require noninteractive sudo"; fi; }
apt_ready(){ command -v apt-get >/dev/null || die "Automatic prerequisites are supported on Ubuntu/Debian; use a supported test VM"; sudo_ready; }
missing=()
for cmd in git curl flock; do command -v "$cmd" >/dev/null || missing+=("$cmd"); done
if [ "${#missing[@]}" -gt 0 ] || ! nodeok || ! command -v npm >/dev/null; then
 say "Required software: Git, curl, Node.js 20+ (22 recommended), npm."
 confirm "Install missing prerequisites using apt and, if needed, the official NodeSource Node.js 22 repository?" y || die "Prerequisites were not installed"
 apt_ready
 sudo apt-get update </dev/null
 sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y git curl ca-certificates util-linux </dev/null
 if ! nodeok; then
  setup=$(mktemp)
  if ! curl -fsSL https://deb.nodesource.com/setup_22.x -o "$setup" || ! sudo env DEBIAN_FRONTEND=noninteractive bash "$setup" </dev/null; then rm -f "$setup"; die "NodeSource setup failed"; fi
  rm -f "$setup"
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y nodejs </dev/null
 elif ! command -v npm >/dev/null; then sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y npm </dev/null; fi
fi
nodeok && command -v npm >/dev/null || die "Node.js 20+ and npm are required"
if [ "$TTY" = 1 ]; then command -v stty >/dev/null || die "stty is required for secure credential entry"; fi
say "Prerequisites OK: $(node -v), npm $(npm -v), $(git --version)"
command -v flock >/dev/null || die "util-linux (flock) is required"
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then USER_SYSTEMD=1; fi
if [ -e "$UNIT" ] || [ -L "$UNIT" ]; then
 [ -f "$UNIT" ] && [ ! -L "$UNIT" ] && [ -O "$UNIT" ] && grep -Fxq "$UNIT_MARKER" "$UNIT" || die "An unrelated or unsafe $SERVICE exists; inspect it before continuing"
 [ "$USER_SYSTEMD" = 1 ] || die "Existing preview service found, but the user systemd manager is unavailable; sign into the VM and rerun"
 fragment=$(systemctl --user show -p FragmentPath --value "$SERVICE")
 [ -z "$fragment" ] || [ "$fragment" = "$UNIT" ] || die "Unexpected systemd unit location: $fragment"
 if systemctl --user is-active --quiet "$SERVICE" || systemctl --user is-enabled --quiet "$SERVICE"; then
  [ "$TTY" = 1 ] || die "Stop and disable the existing preview service before unattended setup"
  confirm "Stop the existing Apiary preview service for this upgrade? Running agent work may be interrupted." y || die "No upgrade performed"
  systemctl --user stop "$SERVICE" || die "Could not stop preview service"
 fi
elif [ "$USER_SYSTEMD" = 1 ]; then
 fragment=$(systemctl --user show -p FragmentPath --value "$SERVICE")
 [ -z "$fragment" ] || die "A different $SERVICE already exists: $fragment"
fi
if [ -z "${APIARY_PREVIEW_PORT:-}" ] && [ -f "$DATA/service-port" ]; then PORT=$(cat "$DATA/service-port"); fi
exec 9>"$DATA/install.lock"
flock -n 9 || die "This preview is already running or being installed. Stop it before running setup again."
portfree(){ node -e 'const net=require("node:net"),p=Number(process.argv[1]);if(!Number.isInteger(p)||p<1024||p>65535)process.exit(1);const s=net.createServer();s.on("error",()=>process.exit(1));s.listen(p,"127.0.0.1",()=>s.close());' "$1"; }
while ! portfree "$PORT"; do
 [ "$TTY" = 1 ] || die "Port $PORT is occupied or invalid; choose APIARY_PREVIEW_PORT"
 say "Port $PORT is occupied or invalid. Stop an existing preview, or choose another port."
 PORT=$(ask "Preview HTTP port" 7791)
done
if [ -f "$DATA/db-url" ]; then
 saved=$(cat "$DATA/db-url")
 if [ -n "${APIARY_PREVIEW_DATABASE_URL:-}" ] && [ "$APIARY_PREVIEW_DATABASE_URL" != "$saved" ]; then die "Database differs from the saved preview configuration; refusing to switch databases"; fi
 export APIARY_PREVIEW_DATABASE_URL="$saved"
fi
mode=""
if [ -f "$DATA/db-mode" ]; then mode=$(cat "$DATA/db-mode"); fi
if [ -z "${APIARY_PREVIEW_DATABASE_URL:-}" ]; then
 if [ -z "$mode" ]; then
  if [ -f "$DATA/db-password" ]; then mode=local; else mode=$(ask "Database: local (automatic Docker) or external" local); fi
 fi
 case "$mode" in
  external)
   say "Use a dedicated empty PostgreSQL database, not your production database."
   say "Connection format: postgresql://USER:PASSWORD@HOST:5432/DATABASE?sslmode=verify-full"
   say "Percent-encode special characters in the username/password. The URL will be hidden while you enter it."
   APIARY_PREVIEW_DATABASE_URL="$(secret "PostgreSQL connection URL")" || die "Database setup cancelled"
   export APIARY_PREVIEW_DATABASE_URL
   [ -n "$APIARY_PREVIEW_DATABASE_URL" ] || die "A database URL is required";;
  local) ;;
  *) die "Choose local or external";;
 esac
elif [ -z "$mode" ]; then mode=external; fi
if [ "$mode" = local ]; then
 if [ -n "${APIARY_PREVIEW_DATABASE_URL:-}" ] && [ ! -f "$DATA/db-password" ]; then die "Local database configuration is incomplete; recover the original preview password file"; fi
 if ! command -v docker >/dev/null; then
  confirm "Install Docker for the local PostgreSQL database?" y || die "Docker is required for local database mode"
  apt_ready; sudo apt-get update </dev/null; sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y docker.io </dev/null
 fi
 DOCKER=(docker)
 if ! docker info >/dev/null 2>&1; then
  confirm "Docker needs administrator access or its service is stopped. Start it if necessary and use sudo for Docker?" y || die "Docker is unavailable"
  sudo_ready
  if command -v systemctl >/dev/null; then sudo systemctl start docker || true; fi
  DOCKER=(sudo docker)
  "${DOCKER[@]}" info >/dev/null || die "Docker is not running"
 fi
 if [ ! -f "$DATA/db-password" ]; then
  if "${DOCKER[@]}" container inspect apiary-preview-db >/dev/null 2>&1 || "${DOCKER[@]}" volume inspect apiary-preview-db >/dev/null 2>&1; then
   die "An existing preview database has no matching local password file; recover its original configuration rather than deleting data"
  fi
  node -e 'console.log(require("crypto").randomBytes(24).toString("hex"))' >"$DATA/db-password"
 fi
 PW=$(cat "$DATA/db-password")
 if ! "${DOCKER[@]}" container inspect apiary-preview-db >/dev/null 2>&1; then
  portfree 55432 || die "Local database port 55432 is occupied; free it or use an external database on a fresh VM"
  printf 'POSTGRES_PASSWORD=%s\nPOSTGRES_DB=apiary_preview\n' "$PW" >"$DATA/docker-db.env"
  "${DOCKER[@]}" run -d --name apiary-preview-db --env-file "$DATA/docker-db.env" -p 127.0.0.1:55432:5432 -v apiary-preview-db:/var/lib/postgresql/data postgres:16 >/dev/null
 else
  mount=$("${DOCKER[@]}" inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' apiary-preview-db)
  [ "$mount" = apiary-preview-db ] || die "Container name collision; refusing to use an unrelated database"
  "${DOCKER[@]}" start apiary-preview-db >/dev/null
 fi
 export APIARY_PREVIEW_DATABASE_URL="postgresql://postgres:$PW@127.0.0.1:55432/apiary_preview"
 unset PW
fi
case "${APIARY_PREVIEW_DATABASE_URL:-}" in postgres://*|postgresql://*) ;; *) die "Invalid PostgreSQL connection URL";; esac
if [ -d "$DIR/.git" ]; then
 [ -z "$(git -C "$DIR" status --porcelain --untracked-files=no)" ] || die "Preview checkout has local modifications; refusing to overwrite"
 [ "$(git -C "$DIR" remote get-url origin)" = "$REPO" ] || die "Unexpected preview repository"
else
 [ ! -e "$DIR" ] || die "Preview directory exists but is not a Git checkout"
 git clone --branch Gpt-branch --single-branch "$REPO" "$DIR"
fi
cd "$DIR"
git fetch origin Gpt-branch
git merge-base --is-ancestor "$PIN" FETCH_HEAD || die "Requested commit is not on Gpt-branch"
git merge-base --is-ancestor HEAD "$PIN" || { if configured_preview; then die "Refusing to downgrade existing preview data; use the original or a newer release"; fi; }
git checkout --detach "$PIN"
npm install --no-save --package-lock=false pg@8.16.3 </dev/null
export APIARY_HOME="$DATA" APIARY_KEYFILE="$DATA/vault.key" APIARY_PORT="$PORT" APIARY_HOST=127.0.0.1 APIARY_NO_UPDATE_CHECK=1
unset APIARY_TOKEN
ready=0
say "Checking PostgreSQL connection..."
for i in $(seq 1 30); do
 if node --input-type=module -e 'import pg from "pg"; const c=new pg.Client({connectionString:process.env.APIARY_PREVIEW_DATABASE_URL,connectionTimeoutMillis:1000}); try{await c.connect();await c.end()}catch{process.exit(1)}'; then ready=1; break; fi
 sleep 1
done
[ "$ready" = 1 ] || die "PostgreSQL connection failed. Check host, credentials and database availability; rerun setup."
printf '%s\n' "$APIARY_PREVIEW_DATABASE_URL" >"$DATA/db-url"
printf '%s\n' "$mode" >"$DATA/db-mode"
chmod 600 "$DATA/db-url" "$DATA/db-mode"
if [ "$TTY" = 1 ]; then
 if ! node bin/apiary.js user status | grep -q 'Sign-in is on'; then
  say "Create the preview web login. Your password must be at least 10 characters and will not be displayed."
  while true; do
   username=$(ask "Web login username" apiary)
   first=$(secret "Password") || die "Password entry cancelled"
   again=$(secret "Type it again") || die "Password entry cancelled"
   if [ "$first" != "$again" ]; then
    say "The passwords do not match."
   elif printf '%s\n' "$first" | node bin/apiary.js user set "$username"; then
    unset first again
    break
   fi
   unset first again
   confirm "Try entering the web login again?" y || die "Web login setup cancelled"
  done
 else say "Existing preview web login retained."; fi
else
 say "Unattended mode: no new web login is configured; keep this instance isolated."
fi
# Remote access is opt-in. Noninteractive installations remain loopback-only.
export APIARY_PREVIEW_ACCESS=local APIARY_PREVIEW_FQDN='' APIARY_PREVIEW_PROXY_IP=127.0.0.1
unset APIARY_ALLOWED_HOSTS
if [ "$TTY" = 1 ]; then
 previous=local
 if [ -f "$DATA/access-mode" ]; then previous=$(cat "$DATA/access-mode"); fi
 remote_default=n
 if [ "$previous" = lan ] || [ "$previous" = fqdn ]; then remote_default=y; fi
 if confirm "Will you access Apiary from another device?" "$remote_default"; then
  fqdn_default=n
  if [ "$previous" = fqdn ]; then fqdn_default=y; fi
  if confirm "Do you have an FQDN (fully qualified domain name) for Apiary?" "$fqdn_default"; then
   say "Use an HTTPS reverse proxy that you control, on your private network. DNS and certificates are not changed automatically."
   old_name=""
   if [ -f "$DATA/access-fqdn" ]; then old_name=$(cat "$DATA/access-fqdn"); fi
   while true; do
    name=$(ask "Apiary FQDN (hostname only, e.g. apiary.example.com)" "$old_name")
    name=${name,,}
    if node --input-type=module -e 'import {validFqdn} from "./src/preview-access.js";process.exit(validFqdn(process.argv[1])?0:1)' "$name"; then break; fi
    say "Enter a valid hostname, without https://, a path or a port."
   done
   old_proxy=127.0.0.1
   if [ -f "$DATA/access-proxy" ]; then old_proxy=$(cat "$DATA/access-proxy"); fi
   while true; do
    proxy=$(ask "Trusted reverse proxy IPv4 address (127.0.0.1 if on this VM)" "$old_proxy")
    if node --input-type=module -e 'import {privateIPv4} from "./src/preview-access.js";const v=process.argv[1];process.exit(v==="127.0.0.1"||privateIPv4(v)&&!v.includes(":")?0:1)' "$proxy"; then break; fi
    say "Enter 127.0.0.1 or a private LAN IPv4 address."
   done
   export APIARY_PREVIEW_ACCESS=fqdn APIARY_PREVIEW_FQDN="$name" APIARY_PREVIEW_PROXY_IP="$proxy"
   if [ "$proxy" != 127.0.0.1 ]; then export APIARY_HOST=0.0.0.0; fi
  else
   say "Direct LAN access uses unencrypted HTTP. Passwords and sessions are not protected from network interception."
   say "Use only a trusted private network; never port-forward this service to the Internet. HTTPS or an SSH tunnel is safer."
   if confirm "Enable direct HTTP access on your private LAN anyway?" n; then
    export APIARY_PREVIEW_ACCESS=lan APIARY_HOST=0.0.0.0
   fi
  fi
 fi
 if [ "$APIARY_PREVIEW_ACCESS" != local ]; then
  node bin/apiary.js user status | grep -q 'Sign-in is on' || die "Remote access requires a web login"
 fi
 printf '%s\n' "$APIARY_PREVIEW_ACCESS" >"$DATA/access-mode"
 printf '%s\n' "$APIARY_PREVIEW_FQDN" >"$DATA/access-fqdn"
 printf '%s\n' "$APIARY_PREVIEW_PROXY_IP" >"$DATA/access-proxy"
fi
# Validate the actual listener before startup, including the wildcard binding.
node --input-type=module -e 'import net from "node:net";import {previewAccess} from "./src/preview-access.js";previewAccess(process.env);const s=net.createServer();s.on("error",()=>process.exit(1));s.listen(Number(process.env.APIARY_PORT),process.env.APIARY_HOST,()=>s.close());' || die "Selected listener is unavailable; stop the conflicting service or choose another port."
RUN_SERVICE=0
if [ "$TTY" = 1 ]; then
 default_service=n
 if [ "$USER_SYSTEMD" = 1 ]; then default_service=y; fi
 if confirm "Install Apiary as a systemd service (start at boot and keep running after logout)?" "$default_service"; then
  [ "$USER_SYSTEMD" = 1 ] || die "User systemd is unavailable. Rerun and choose foreground mode, or configure a user systemd session first."
  command -v loginctl >/dev/null || die "loginctl is required for boot startup"
  if [ "$mode" = local ]; then
   say "Boot startup requires the system Docker daemon and the isolated Apiary database container."
   confirm "Enable system Docker at boot and set the Apiary database restart policy?" y || die "Boot startup requires a persistent database; rerun and choose foreground mode"
   sudo_ready
   system_docker=(sudo docker --host unix:///var/run/docker.sock)
   existing_id=$("${DOCKER[@]}" inspect -f '{{.Id}}' apiary-preview-db)
   system_id=$("${system_docker[@]}" inspect -f '{{.Id}}' apiary-preview-db 2>/dev/null) || die "Local database is not on system Docker; use foreground mode or a boot-managed external PostgreSQL instance"
   [ "$system_id" = "$existing_id" ] || die "Docker daemon mismatch; refusing to alter another container"
   sudo systemctl enable --now docker.service || die "Could not enable system Docker"
   "${system_docker[@]}" update --restart unless-stopped apiary-preview-db >/dev/null || die "Could not configure database restart"
  fi
  if [ "$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true)" != yes ]; then
   say "Boot startup requires systemd lingering for this user; this lets user services run without a login."
   confirm "Enable lingering for $(id -un)?" y || die "Boot startup declined; rerun and choose foreground mode"
   sudo_ready
   sudo loginctl enable-linger "$(id -un)" || die "Could not enable lingering"
  fi
  # The launcher reads private files as data; no shell-sourcing of credentials.
  printf '%s\n' "$(command -v node)" >"$DATA/service-node"
  printf '%s\n' "$PORT" >"$DATA/service-port"
  printf '%s\n' "$(git rev-parse HEAD)" >"$DATA/service-commit"
  mkdir -p "$(dirname "$UNIT")"
  unit_tmp=$(mktemp "$(dirname "$UNIT")/.apiary-preview.XXXXXX")
  cat >"$unit_tmp" <<'UNIT_EOF'
# Managed by the Apiary preview installer
[Unit]
Description=Apiary Developer Preview
StartLimitIntervalSec=0

[Service]
Type=exec
ExecStart=/bin/bash "%h/.local/share/apiary-preview/scripts/preview-service.sh"
Restart=on-failure
RestartSec=10
TimeoutStopSec=45
KillMode=control-group
UMask=0077

[Install]
WantedBy=default.target
UNIT_EOF
  mv -f "$unit_tmp" "$UNIT"
  if command -v systemd-analyze >/dev/null; then systemd-analyze --user verify "$UNIT" || die "Systemd unit validation failed"; fi
  systemctl --user daemon-reload || die "Could not reload user systemd"
  RUN_SERVICE=1
 fi
fi
if [ "$RUN_SERVICE" = 0 ] && [ -f "$UNIT" ]; then
 systemctl --user disable --now "$SERVICE" || die "Could not disable the existing service"
fi
say "Preview commit: $(git rev-parse HEAD)"
say "Open http://127.0.0.1:$PORT/"
say "Complete the browser onboarding to install/sign in to Claude or Codex and create an agent."
case "$APIARY_PREVIEW_ACCESS" in
 lan)
  say "From another device on your private LAN, open http://YOUR_VM_IP:$PORT/"
  say "VM addresses: $(hostname -I 2>/dev/null || true)"
  ;;
 fqdn)
  say "From another device, open https://$APIARY_PREVIEW_FQDN/ after configuring DNS and your HTTPS reverse proxy."
  if [ "$APIARY_PREVIEW_PROXY_IP" = 127.0.0.1 ]; then
   say "Reverse proxy upstream: http://127.0.0.1:$PORT"
  else
   say "Reverse proxy upstream: http://YOUR_VM_IP:$PORT (VM addresses: $(hostname -I 2>/dev/null || true))"
   say "Restrict the upstream port to your trusted proxy IP $APIARY_PREVIEW_PROXY_IP and local connections."
  fi
  say "Preserve the original Host header, overwrite X-Forwarded-Proto with https, disable SSE buffering, and configure a long streaming timeout."
  say "Do not forward the Apiary upstream port to the Internet. Keep access private or behind your VPN."
  ;;
 *) say "From another computer, use: ssh -N -L $PORT:127.0.0.1:$PORT $(id -un)@YOUR_VM_IP";;
esac
if [ "$RUN_SERVICE" = 1 ]; then
 # Transfer ownership of the lock to the service; the launcher reacquires it.
 flock -u 9
 exec 9>&-
 systemctl --user enable --now "$SERVICE" || die "Service could not start; inspect journalctl --user -u $SERVICE"
 service_ready=0
 for i in $(seq 1 60); do
  if systemctl --user is-active --quiet "$SERVICE"; then
   code=$(curl --noproxy '*' --max-time 2 -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/api/preview/health" || true)
   if [ "$code" = 401 ]; then service_ready=1; break; fi
  fi
  sleep 1
 done
 [ "$service_ready" = 1 ] || die "Service enabled but not ready. Inspect journalctl --user -u $SERVICE -n 100; it will retry on failure."
 say "Apiary service is running. You may close this terminal."
 say "Status: systemctl --user status $SERVICE"
 say "Logs: journalctl --user -u $SERVICE -f"
 say "Stop: systemctl --user stop $SERVICE"
 say "Restart: systemctl --user restart $SERVICE"
 exit 0
fi
say "Foreground mode: keep this terminal open. To stop, press Ctrl+C. To restart, rerun the same one-line command."
exec node src/server.js
