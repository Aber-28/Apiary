#!/usr/bin/env bash
# Only for a disposable Ubuntu/Debian test machine. Never run as root.
set -euo pipefail
umask 077
DRY=0
MODE=ask
for arg in "$@"; do
 case "$arg" in
  --dry-run|-n) DRY=1;;
  --apiary-only) MODE=apiary;;
  --full) MODE=full;;
  *) printf 'Usage: reset-test-vm.sh [--dry-run] [--apiary-only|--full]\n'; exit 2;;
 esac
done
say(){ printf '%s\n' "$*"; }
die(){ say "Reset stopped: $*" >&2; exit 1; }
[ "$(id -u)" != 0 ] || die "Run as your normal Apiary user, not sudo/root."
H=$(realpath -e -- "${HOME:?HOME required}")
[ -d "$H" ] && [ "$H" != / ] && [ "$H" != /root ] && [ "$H" != /home ] && [ -O "$H" ] || die "Unsafe or unowned home directory"
[ "$(printf '%s' "$H" | tr -cd / | wc -c)" -ge 2 ] || die "Unexpected home directory"
TTY=0
if ( : </dev/tty ) 2>/dev/null; then exec 3<>/dev/tty; TTY=1; fi
ask(){ local answer; [ "$TTY" = 1 ] || die "Interactive confirmation is required"; printf '%s [%s]: ' "$1" "$2" >&3; IFS= read -r answer <&3 || die "Cancelled"; printf '%s' "${answer:-$2}"; }
confirm(){ local answer; answer=$(ask "$1" "$2"); case "$answer" in y|Y|yes|YES) return 0;; *) return 1;; esac; }
say "Apiary — disposable test VM reset"
say "This is NOT a factory reset of Ubuntu. Only the listed local software and data will be removed."
say "Account: $(id -un); home: $H"
if [ "$MODE" = ask ]; then
 if [ "$DRY" = 1 ]; then MODE=full; else
  MODE=$(ask "Reset scope: full (ALL local Docker/PostgreSQL data) or apiary (only Apiary)" full)
 fi
fi
case "$MODE" in full|apiary) ;; *) die "Choose full or apiary";; esac
TOOLS=0
RUNTIME=0
BOOTSTRAP=0
if [ "$MODE" = full ]; then
 if [ "$DRY" = 1 ]; then TOOLS=1; RUNTIME=1; else
  if confirm "Also remove local Claude Code, Codex and GitHub CLI programs, login files and history? (shared with other projects)" y; then TOOLS=1; fi
  if confirm "Also purge system Node.js/npm and NodeSource repository configuration?" y; then RUNTIME=1; fi
  if confirm "Also purge Git and curl to retest the initial prerequisite bootstrap? (normally keep these)" n; then BOOTSTRAP=1; fi
 fi
fi
# Only known default locations. Never follow a symlink outside the home directory.
paths=("$H/.apiary" "$H/.apiary-preview" "$H/.local/share/apiary" "$H/.local/share/apiary-preview" "$H/.config/apiary" "$H/.local/bin/apiary" "$H/.config/systemd/user/apiary.service" "$H/.config/systemd/user/apiary-preview.service" "$H/.config/systemd/user/default.target.wants/apiary.service" "$H/.config/systemd/user/default.target.wants/apiary-preview.service")
if [ -n "${XDG_CONFIG_HOME:-}" ] && [ "$XDG_CONFIG_HOME" != "$H/.config" ]; then
 say "NOTE: custom XDG_CONFIG_HOME=$XDG_CONFIG_HOME is not automatically wiped."
fi
for var in APIARY_HOME APIARY_DIR APIARY_KEYFILE APIARY_BIN CLAUDE_CONFIG_DIR CODEX_HOME GH_CONFIG_DIR; do
 if [ -n "${!var:-}" ]; then say "NOTE: $var is set; nondefault locations are not automatically wiped."; fi
done
if [ "$TOOLS" = 1 ]; then
 paths+=("$H/.claude" "$H/.claude.json" "$H/.codex" "$H/.config/gh" "$H/.local/bin/claude" "$H/.local/bin/codex" "$H/.local/bin/gh" "$H/.local/share/claude" "$H/.local/lib/node_modules/@openai/codex" "$H/.local/lib/node_modules/@anthropic-ai/claude-code" "$H/.cache/claude" "$H/.local/state/claude")
fi
if [ "$MODE" = full ]; then
 paths+=("$H/.docker" "$H/.local/share/docker" "$H/.config/docker" "$H/.config/systemd/user/docker.service" "$H/.config/systemd/user/docker.socket" "$H/.config/systemd/user/default.target.wants/docker.service")
fi
safe_home(){ local p="$1" parent; parent=$(realpath -m -- "$(dirname -- "$p")"); case "$parent/" in "$H/"*) return 0;; *) return 1;; esac; }
for p in "${paths[@]}"; do safe_home "$p" || die "Parent of $p points outside your home; remove it manually if appropriate"; done
# Select installed and residual-config packages, not every package matching an apt glob.
packages=()
if [ "$MODE" = full ]; then
 command -v dpkg-query >/dev/null && command -v apt-get >/dev/null || die "Full package removal supports Ubuntu/Debian only"
 for cmd in pgrep findmnt mountpoint; do command -v "$cmd" >/dev/null || die "$cmd is required to safely stop and inspect local services"; done
 while IFS=$'\t' read -r status pkg; do
  case "$status" in ii*|rc*) ;; *) continue;; esac
  case "${pkg%%:*}" in
   docker.io|docker-ce|docker-ce-cli|docker-ce-rootless-extras|docker-buildx-plugin|docker-compose-plugin|docker-compose-v2|docker-compose|docker-doc|containerd|containerd.io|runc|postgresql|postgresql-*) packages+=("$pkg");;
   nodejs|npm) if [ "$RUNTIME" = 1 ]; then packages+=("$pkg"); fi;;
   gh) if [ "$TOOLS" = 1 ]; then packages+=("$pkg"); fi;;
   git|git-man|curl) if [ "$BOOTSTRAP" = 1 ]; then packages+=("$pkg"); fi;;
  esac
 done < <(dpkg-query -W -f='${db:Status-Abbrev}\t${binary:Package}\n')
fi
say ""
say "Planned removal:"
for p in "${paths[@]}"; do if [ -e "$p" ] || [ -L "$p" ]; then say "  $p"; fi; done
say "  Apiary processes and the Apiary user services"
say "  Docker container apiary-preview-db and volume apiary-preview-db (when present)"
if [ "$MODE" = full ]; then
 say "  ALL local Docker containers, images, networks, volumes and Docker/containerd default data directories"
 say "  ALL local native PostgreSQL clusters and default PostgreSQL data/configuration/log directories"
 say "  Selected apt packages: ${packages[*]:-(none detected)}"
 say "  Rootless Docker local data and configuration"
 if command -v pg_lsclusters >/dev/null; then pg_lsclusters || true; fi
 if command -v docker >/dev/null && docker info >/dev/null 2>&1; then
  say "Docker container inventory:"; docker ps -a --format '{{.Names}} {{.Image}}' || true
  say "Docker volume inventory:"; docker volume ls --format '{{.Name}}' || true
 fi
 if [ "${#packages[@]}" -gt 0 ]; then
  say "APT removal simulation (review for other affected packages):"
  apt-get -s purge "${packages[@]}" || die "APT could not calculate the removal plan"
 fi
fi
say "External databases, externally stored backups, custom paths, remote credentials and repositories outside Apiary directories are NOT deleted."
say "Apt dependency autoremove is deliberately not run; base OS files and unrelated software are not a factory image."
if [ "$DRY" = 1 ]; then say "Dry run: nothing changed."; exit 0; fi
[ "$TTY" = 1 ] || die "Run interactively; destructive resets cannot be confirmed over an unattended pipe."
if [ "$MODE" = full ]; then
 say "WARNING: Full mode destroys ALL local Docker and PostgreSQL workloads and their default storage, including unrelated workloads."
 phrase="WIPE TEST VM"
else
 phrase="REMOVE APIARY"
fi
printf '\nThis cannot be undone. Type %s to continue: ' "$phrase" >&3
IFS= read -r answer <&3 || die "Cancelled"
[ "$answer" = "$phrase" ] || die "Cancelled; nothing was removed."
# Obtain privileges before changing anything when the full system stack must be removed.
if [ "$MODE" = full ]; then
 command -v sudo >/dev/null || die "sudo is required"
 sudo -v </dev/tty || die "Administrator permission denied"
 # Refuse custom PostgreSQL cluster locations before apt maintainer scripts can remove them.
 if command -v pg_lsclusters >/dev/null; then
  while read -r ver name port status owner datadir rest; do
   [ -n "$ver" ] || continue
   [ "$(realpath -m -- "$datadir")" = "/var/lib/postgresql/$ver/$name" ] || die "Custom PostgreSQL cluster storage detected; review it manually before full reset"
  done < <(pg_lsclusters --no-header)
 fi
 # Refuse mounted storage or nested mountpoints before any package purge.
 command -v findmnt >/dev/null || die "findmnt is required to review mounted data"
 while IFS= read -r target; do
  case "$target" in
   /var/lib/docker|/var/lib/docker/*|/var/lib/containerd|/var/lib/containerd/*|/var/lib/postgresql|/var/lib/postgresql/*)
    # Live Docker overlay mounts normally vanish when the daemon is stopped; do not remove a separate mounted data root.
    case "$target" in /var/lib/docker|/var/lib/containerd|/var/lib/postgresql) die "$target is a mountpoint; review and unmount manually";; esac;;
  esac
 done < <(findmnt -rn -o TARGET)
fi
# Stop only the named user services, never another application's generic node process.
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then
 for svc in apiary.service apiary-preview.service; do
  if systemctl --user cat "$svc" >/dev/null 2>&1; then systemctl --user disable --now "$svc" || die "Could not stop $svc"; fi
 done
fi
apiary_pids(){
 local d pid cwd exe arg resolved
 local -a argv=()
 for d in /proc/[0-9]*; do
  [ -O "$d" ] || continue
  pid=${d#/proc/}; [ "$pid" != "$$" ] && [ "$pid" != "$PPID" ] || continue
  exe=$(readlink "$d/exe" 2>/dev/null) || continue
  case "${exe##*/}" in node|nodejs) ;; *) continue;; esac
  cwd=$(readlink "$d/cwd" 2>/dev/null) || continue
  argv=()
  { mapfile -d '' -t argv <"$d/cmdline"; } 2>/dev/null || continue
  for arg in "${argv[@]:1}"; do
   case "$arg" in /*) resolved=$(realpath -m -- "$arg");; *) resolved=$(realpath -m -- "$cwd/$arg");; esac
   case "$resolved" in
    "$H/.local/share/apiary/src/server.js"|"$H/.local/share/apiary/bin/apiary.js"|"$H/.local/share/apiary-preview/src/server.js"|"$H/.local/share/apiary-preview/bin/apiary.js"|"$H/.local/bin/apiary")
     printf '%s\n' "$pid"; break;;
   esac
  done
 done
}
mapfile -t pids < <(apiary_pids)
if [ "${#pids[@]}" -gt 0 ]; then
 say "Stopping Apiary processes: ${pids[*]}"
 for pid in "${pids[@]}"; do kill -TERM "$pid" 2>/dev/null || true; done
 for i in $(seq 1 20); do
  mapfile -t pids < <(apiary_pids)
  [ "${#pids[@]}" -eq 0 ] && break
  sleep 0.5
 done
 [ "${#pids[@]}" -eq 0 ] || die "Apiary is still running; stop the remaining processes and retry (not force-killing unrelated work)"
fi
# A foreground preview owns this lock. Do not remove its data while another setup is active.
if [ -e "$H/.apiary-preview/install.lock" ] && command -v flock >/dev/null; then
 exec 9<>"$H/.apiary-preview/install.lock"
 flock -n 9 || die "Preview installation or another process still holds its lock; stop it and retry"
fi
DOCKER=()
if command -v docker >/dev/null; then
 if docker info >/dev/null 2>&1; then DOCKER=(docker)
 elif command -v sudo >/dev/null; then
  if [ "$MODE" = apiary ]; then
   if confirm "Docker needs sudo to inspect its local resources. Allow this?" y; then sudo -v </dev/tty || die "Administrator permission denied"; fi
  fi
  if sudo -n docker info >/dev/null 2>&1; then DOCKER=(sudo docker)
  elif [ "$MODE" = apiary ] && [ -e "$H/.apiary-preview/db-password" ]; then
   die "Docker daemon unavailable; start it and rerun so the named database is actually removed"
  fi
 fi
fi
if [ "${#DOCKER[@]}" -gt 0 ]; then
 # Don't target a remote Docker context/DOCKER_HOST. Check the effective endpoint.
 endpoint=$("${DOCKER[@]}" context inspect --format '{{.Endpoints.docker.Host}}' 2>/dev/null || true)
 if [ -n "${DOCKER_HOST:-}" ]; then endpoint=$DOCKER_HOST; fi
 case "$endpoint" in unix://*) ;; *) die "Docker endpoint is not a local Unix socket; refusing to remove remote workloads";; esac
 if [ "$MODE" = full ]; then
  root=$("${DOCKER[@]}" info --format '{{.DockerRootDir}}')
  case "$root" in /var/lib/docker|"$H/.local/share/docker"|/var/snap/docker/common/var-lib-docker) ;; *) die "Custom Docker data root detected ($root); review it manually before full reset";; esac
 fi
 if "${DOCKER[@]}" container inspect apiary-preview-db >/dev/null 2>&1; then
  mount=$("${DOCKER[@]}" inspect -f '{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}' apiary-preview-db)
  [ "$mount" = apiary-preview-db ] || die "Container name collision: apiary-preview-db does not have the expected database volume"
  "${DOCKER[@]}" rm -f apiary-preview-db
 fi
 if "${DOCKER[@]}" volume inspect apiary-preview-db >/dev/null 2>&1; then
  "${DOCKER[@]}" volume rm apiary-preview-db || die "Database volume is in use; stop its consumers before retrying"
 fi
elif [ "$MODE" = apiary ] && [ -f "$H/.apiary-preview/db-password" ]; then
 die "Local Docker database could not be inspected; not claiming that it has been removed"
fi
if [ "$TOOLS" = 1 ] && command -v npm >/dev/null; then
 npm uninstall -g --prefix "$H/.local" @openai/codex @anthropic-ai/claude-code --no-audit --no-fund </dev/null || die "Could not remove local npm AI tools"
 # The system npm prefix can contain separately installed tools. Full mode explicitly authorized their removal.
 prefix=$(npm prefix -g)
 if [ "$prefix" != "$H/.local" ]; then
  case "$prefix/" in
   "$H/"*) npm uninstall -g @openai/codex @anthropic-ai/claude-code --no-audit --no-fund </dev/null || die "Could not remove user npm AI tools";;
   /usr/|/usr/local/) sudo npm uninstall -g @openai/codex @anthropic-ai/claude-code --no-audit --no-fund </dev/null || die "Could not remove system npm AI tools";;
   *) say "NOTE: custom global npm prefix $prefix is not modified.";;
  esac
 fi
fi
if [ "$MODE" = full ]; then
 # Stop both system and rootless Docker/PG services before removing data.
 if command -v systemctl >/dev/null; then
  if systemctl --user show-environment >/dev/null 2>&1; then
   for svc in docker.socket docker.service; do
    if systemctl --user cat "$svc" >/dev/null 2>&1; then systemctl --user disable --now "$svc" || die "Could not stop rootless $svc"; fi
   done
  fi
  if [ -d /run/systemd/system ]; then
   for svc in docker.socket docker.service containerd.service postgresql.service; do
    if sudo systemctl is-active --quiet "$svc"; then sudo systemctl stop "$svc" || die "Could not stop $svc"; fi
   done
  fi
 fi
 if command -v pg_lsclusters >/dev/null && command -v pg_ctlcluster >/dev/null; then
  while read -r ver name port status rest; do
   case "$status" in online*) sudo pg_ctlcluster "$ver" "$name" stop || die "Could not stop PostgreSQL cluster $ver/$name";; esac
  done < <(pg_lsclusters --no-header)
 fi
 # Refuse a custom data-root configuration even if the Docker daemon was unreachable.
 for config in /etc/docker/daemon.json "$H/.config/docker/daemon.json"; do
  if [ -f "$config" ] && grep -q '"data-root"' "$config"; then
   die "Explicit Docker data-root configuration in $config; review/remove it manually before full reset"
  fi
 done
 # If installed as a snap, explicitly remove the local snap and its data.
 if command -v snap >/dev/null && snap list docker >/dev/null 2>&1; then sudo snap remove docker --purge || die "Could not remove Docker snap"; fi
 # Do not delete files underneath an active daemon or running native database.
 for daemon in dockerd containerd postgres; do
  if pgrep -x "$daemon" >/dev/null 2>&1; then die "$daemon is still running; stop it and retry"; fi
 done
 while IFS= read -r target; do
  case "$target" in
   /var/lib/docker|/var/lib/docker/*|/var/lib/containerd|/var/lib/containerd/*|/var/lib/postgresql|/var/lib/postgresql/*)
    die "Mounted data remains at $target; refusing package purge until it is reviewed and unmounted";;
  esac
 done < <(findmnt -rn -o TARGET)
 if [ "${#packages[@]}" -gt 0 ]; then
  sudo env DEBIAN_FRONTEND=noninteractive apt-get purge -y "${packages[@]}" </dev/null || die "Package purge failed"
 fi
 # Known default directories only. Refuse mountpoints rather than deleting a mounted data filesystem.
 systempaths=(/var/lib/docker /var/lib/containerd /etc/docker /etc/containerd /var/lib/postgresql /etc/postgresql /etc/postgresql-common /var/log/postgresql /var/log/docker)
 if [ "$RUNTIME" = 1 ]; then
  systempaths+=(/etc/apt/sources.list.d/nodesource.list /etc/apt/sources.list.d/nodesource.sources /etc/apt/keyrings/nodesource.gpg /usr/share/keyrings/nodesource.gpg)
 fi
 for p in "${systempaths[@]}"; do
  if [ -e "$p" ] || [ -L "$p" ]; then
   if mountpoint -q -- "$p"; then die "$p is a mountpoint; unmount/review it manually before removing data"; fi
   # --one-file-system avoids crossing other mounted filesystems beneath a default data directory.
   sudo rm -rf --one-file-system -- "$p" || die "Could not remove $p"
  fi
 done
fi
for p in "${paths[@]}"; do
 safe_home "$p" || die "Unsafe parent path: $p"
 if [ -e "$p" ] || [ -L "$p" ]; then
  if mountpoint -q -- "$p"; then die "$p is a mountpoint; review it manually"; fi
  rm -rf --one-file-system -- "$p" || die "Could not remove $p"
 fi
done
# Only Apiary-specific temporary settings/logs owned by the current user.
for p in /tmp/apiary-*; do
 if [ -d "$p" ] && [ ! -L "$p" ] && [ -O "$p" ] && [ -f "$p/mcp.json" ]; then rm -rf --one-file-system -- "$p"; fi
done
if [ -f /tmp/apiary.log ] && [ ! -L /tmp/apiary.log ] && [ -O /tmp/apiary.log ]; then rm -f /tmp/apiary.log; fi
if command -v systemctl >/dev/null && systemctl --user show-environment >/dev/null 2>&1; then systemctl --user daemon-reload || die "Could not reload user services"; fi
# Verify known paths and the stopped server before reporting success.
for p in "${paths[@]}"; do
 if [ -e "$p" ] || [ -L "$p" ]; then die "Remaining local path: $p"; fi
done
mapfile -t pids < <(apiary_pids)
[ "${#pids[@]}" -eq 0 ] || die "Apiary is still running"
if [ "$MODE" = full ]; then
 for pkg in "${packages[@]}"; do
  status=$(dpkg-query -W -f='${db:Status-Abbrev}' "$pkg" 2>/dev/null || true)
  case "$status" in ii*|rc*) die "Package still present: $pkg";; esac
 done
 for p in "${systempaths[@]}"; do
  if [ -e "$p" ] || [ -L "$p" ]; then die "Remaining system path: $p"; fi
 done
fi
say ""
say "Selected reset scope completed. Known Apiary installations, data and local credentials were removed."
if [ "$MODE" = full ]; then say "Selected Docker/PostgreSQL packages and default storage were purged. Custom storage, other users and manual tool installations may remain."; fi
say "Remote SQL databases, external backups, GitHub branches and remote API grants were not deleted or revoked."
say "Reboot before the next clean installation if convenient. This is not a complete Ubuntu reinstall."
