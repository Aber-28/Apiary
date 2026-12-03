#!/usr/bin/env bash
# Apiary uninstaller: removes Apiary and everything it created on this computer.
#   bash ~/.local/share/apiary/uninstall.sh            (or:  apiary uninstall)
#   curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/main/uninstall.sh | bash
#
# It shows exactly what it will remove and asks before doing anything. Nothing outside the places listed
# below is touched: your own repositories and the folders you pointed projects at are never deleted.
#
# Options (after `bash -s --` when piped):
#   --dry-run, -n         only show what would be removed
#   --yes, -y             do not ask (needed when there is no keyboard)
#   --tools=MODE          Claude Code, Codex and the GitHub tool that Apiary may remove:
#                           auto (default)  only those that Apiary itself installed; it asks about any other
#                           all             remove them even if you installed them yourself
#                           none            leave them alone
#   --keep-tool-settings  when removing a tool, keep its settings, login and history
#   --keep-data           keep your Apiary data (projects, chats, vault); remove the program only
#   --keep-program        keep the Apiary program; remove data, service and tools only
#   --include-backups     also delete Apiary's backup files (with --yes; otherwise it asks)
#   --force               go ahead even when the program folder has uncommitted changes
#   --everything          a complete wipe: --tools=all and --include-backups together
set -uo pipefail

main() {
  local YES=0 DRY=0 TOOLS=auto KEEP_TS=0 KEEP_DATA=0 KEEP_PROG=0 INC_BK=0 FORCE=0 a
  for a in "$@"; do case "$a" in
    --yes|-y) YES=1 ;; --dry-run|-n) DRY=1 ;; --tools=auto|--tools=all|--tools=none) TOOLS=${a#--tools=} ;;
    --keep-tool-settings) KEEP_TS=1 ;; --keep-data) KEEP_DATA=1 ;; --keep-program) KEEP_PROG=1 ;;
    --include-backups) INC_BK=1 ;; --force) FORCE=1 ;;
    --everything) TOOLS=all; INC_BK=1 ;;
    --help|-h) sed -n '2,/^set -/{/^set -/!p;}' "${BASH_SOURCE[0]:-$0}" 2>/dev/null | sed 's/^# \{0,1\}//'; return 0 ;;
    *) echo "Unknown option: $a (try --help)" >&2; return 2 ;;
  esac; done

  local H="$HOME"
  [ -n "$H" ] && [ "$H" != "/" ] && [ -d "$H" ] || { echo "HOME is not set to a normal folder; stopping." >&2; return 1; }
  local DATA="${APIARY_HOME:-$H/.apiary}" KEYF="${APIARY_KEYFILE:-$H/.config/apiary/vault.key}"
  local BIN="${APIARY_BIN:-$H/.local/bin}" DIR="${APIARY_DIR:-$H/.local/share/apiary}"
  local UNIT="${XDG_CONFIG_HOME:-$H/.config}/systemd/user/apiary.service"
  local MARK="$DATA/installed-by-apiary"
  local TMPD="${TMPDIR:-/tmp}"

  # When this file is run from inside an Apiary folder, that folder is the program to remove.
  local me="${BASH_SOURCE[0]:-}" self=""
  if [ -n "$me" ] && [ -f "$me" ]; then self="$(cd "$(dirname "$me")" 2>/dev/null && pwd -P)"; fi
  if [ -n "$self" ] && [ -f "$self/bin/apiary.js" ] && grep -q '"name"[[:space:]]*:[[:space:]]*"apiary"' "$self/package.json" 2>/dev/null; then DIR="$self"; fi

  # Where the person can answer questions (also when the script is piped from curl).
  local TTY=0; if [ "$YES" = 0 ] && { : </dev/tty; } 2>/dev/null; then TTY=1; fi
  if [ "$YES" = 0 ] && [ "$DRY" = 0 ] && [ "$TTY" = 0 ]; then
    echo "There is no keyboard to ask for confirmation. Run with --yes to go ahead, or --dry-run to only look." >&2; return 1
  fi
  ask() { # ask "question" -> 0 when the answer is yes; the default is always no
    [ "$TTY" = 1 ] || return 1
    local r; printf '%s [y/N] ' "$1" >/dev/tty; read -r r </dev/tty || r=""; case "$r" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
  }

  # ---------- safety ----------
  safe() { # a path we are willing to delete: absolute, deep enough, never the home folder or anything above it
    local p="$1"
    case "$p" in /*) ;; *) return 1 ;; esac
    [ "$p" != "/" ] && [ "$p" != "$H" ] || return 1
    case "$H/" in "$p"/*) return 1 ;; esac
    [ "$(printf '%s' "$p" | tr -cd '/' | wc -c)" -ge 2 ]
  }

  # ---------- the plan: a list of actions, shown first and run after you confirm ----------
  local -a AT=() AA=() AL=()
  add() { AT+=("$1"); AA+=("$2"); AL+=("$3"); }          # type, argument, text shown to the person
  local -a NOTES=() KEPT=()
  local mark_has; mark_has() { [ -f "$MARK" ] && grep -q "^$1[[:space:]]" "$MARK"; }

  # 1. the service, and anything still running
  [ -f "$UNIT" ] && add service "$UNIT" "Stop Apiary and remove its start-at-login service ($UNIT)"
  if mark_has linger && command -v loginctl >/dev/null 2>&1; then add linger "$(id -un)" "Turn off 'keep running after logout' (Apiary turned it on)"; fi
  local pids pid cmd d
  pids=""
  for d in /proc/[0-9]*; do
    pid="${d#/proc/}"; [ "$pid" = "$$" ] && continue; [ "$pid" = "$PPID" ] && continue
    [ "$(stat -c %u "$d" 2>/dev/null)" = "$(id -u)" ] || continue
    cmd="$(tr '\0' ' ' <"$d/cmdline" 2>/dev/null)" || continue
    case "$cmd" in *uninstall*) continue ;; esac
    case "$cmd" in *"$DIR/bin/apiary.js"*|*"$BIN/apiary "*) pids="$pids $pid" ;; esac
  done
  [ -n "${pids# }" ] && add kill "${pids# }" "Stop the running Apiary (process id${pids})"

  # 2. Claude Code, Codex and the GitHub tool installed from the web interface
  local ccfg="${CLAUDE_CONFIG_DIR:-$H/.claude}" codexd="${CODEX_HOME:-$H/.codex}" ghd="${GH_CONFIG_DIR:-${XDG_CONFIG_HOME:-$H/.config}/gh}"
  local apiary_sessions="" mangled
  mangled="$(printf '%s' "$DATA" | sed 's/[^A-Za-z0-9]/-/g')"
  want() { # want <id> <label>: should this tool be removed?
    case "$TOOLS" in none) return 1 ;; all) return 0 ;; esac
    if mark_has "$1"; then return 0; fi
    ask "$2 was found here but Apiary has no record of installing it. Remove it too?"
  }
  local removed_claude=0 removed_codex=0
  # Claude Code (the native installer: ~/.local/bin/claude -> ~/.local/share/claude/versions/...)
  if [ -e "$BIN/claude" ] || [ -L "$BIN/claude" ] || [ -d "$H/.local/share/claude" ]; then
    case "$(readlink -f "$BIN/claude" 2>/dev/null)" in
      "$H/.local/share/claude/"*|"")
        if want claude "Claude Code"; then
          removed_claude=1
          add rm "$BIN/claude" "Remove Claude Code ($BIN/claude)"; [ -d "$H/.local/share/claude" ] && add rm "$H/.local/share/claude" "Remove Claude Code's program files ($H/.local/share/claude)"
          if [ "$KEEP_TS" = 0 ]; then
            [ -e "$ccfg" ] && add rm "$ccfg" "Remove Claude Code's settings, login and history ($ccfg)"
            [ -z "${CLAUDE_CONFIG_DIR:-}" ] && [ -e "$H/.claude.json" ] && add rm "$H/.claude.json" "Remove Claude Code's account file ($H/.claude.json)"
          fi
        else KEPT+=("Claude Code ($BIN/claude)"); fi ;;
      *) NOTES+=("Claude Code at $(readlink -f "$BIN/claude") was installed some other way; remove it with the same tool you used to install it.") ;;
    esac
  fi
  # Codex (npm, into ~/.local)
  if [ -e "$BIN/codex" ] || [ -L "$BIN/codex" ] || [ -d "$H/.local/lib/node_modules/@openai/codex" ]; then
    case "$(readlink -f "$BIN/codex" 2>/dev/null)" in
      "$H/.local/lib/node_modules/"*|"")
        if want codex "Codex"; then
          removed_codex=1
          add codex "$H/.local" "Remove Codex ($BIN/codex and its npm package)"
          [ "$KEEP_TS" = 0 ] && [ -e "$codexd" ] && add rm "$codexd" "Remove Codex's settings, login and history ($codexd)"
        else KEPT+=("Codex ($BIN/codex)"); fi ;;
      *) NOTES+=("Codex at $(readlink -f "$BIN/codex") was installed some other way; remove it with the same tool you used to install it.") ;;
    esac
  fi
  # GitHub tool (a single file in ~/.local/bin)
  if [ -f "$BIN/gh" ] && [ ! -L "$BIN/gh" ]; then
    if want gh "The GitHub tool (gh)"; then
      add rm "$BIN/gh" "Remove the GitHub tool ($BIN/gh)"
      [ "$KEEP_TS" = 0 ] && [ -e "$ghd" ] && add rm "$ghd" "Remove the GitHub tool's login ($ghd)"
    else KEPT+=("The GitHub tool ($BIN/gh)"); fi
  fi
  # A kept Claude Code still holds the conversations Apiary's agents had; those are Apiary's data.
  if [ "$removed_claude" = 0 ] && [ "$KEEP_DATA" = 0 ] && [ -d "$ccfg/projects" ]; then
    for d in "$ccfg/projects/$mangled" "$ccfg/projects/$mangled"-*; do
      [ -d "$d" ] && add rm "$d" "Remove the agent conversations Apiary left in Claude Code ($d)"
    done
  fi
  [ -d "$codexd/sessions" ] && [ "$removed_codex" = 0 ] && [ "$KEEP_DATA" = 0 ] && NOTES+=("Codex keeps a history of its sessions in $codexd/sessions, including Apiary's. It was left because Codex stays installed.")

  # 3. backups (they hold a copy of your vault, so they get their own question)
  local -a BK=(); local bkdirs="" bkn=0 f
  if [ "$KEEP_DATA" = 0 ] && [ -f "$DATA/state.json" ] && command -v node >/dev/null 2>&1; then
    bkdirs="$(node -e 'try{const s=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).settings||{},b=s.backup||{};for(const d of [b.dir,b.dir2])if(d)console.log(d)}catch{}' "$DATA/state.json" 2>/dev/null)"
  fi
  [ "$KEEP_DATA" = 0 ] && [ -d "$DATA/backups" ] && bkdirs="$DATA/backups"$'\n'"$bkdirs"
  local seen="|"
  while IFS= read -r d; do
    [ -n "$d" ] && [ -d "$d" ] || continue; case "$seen" in *"|$d|"*) continue ;; esac; seen="$seen$d|"
    for f in "$d"/apiary-backup-????????-??????.tgz; do [ -f "$f" ] && BK+=("$f"); done
  done <<<"$bkdirs"
  bkn=${#BK[@]}
  local del_bk=0
  if [ "$bkn" -gt 0 ]; then
    if [ "$INC_BK" = 1 ]; then del_bk=1
    elif ask "Apiary made $bkn backup file(s). They contain a copy of your data and vault. Delete them too?"; then del_bk=1; fi
  fi

  # 4. the data
  local keep_inside=""   # a folder inside the data folder that must survive (backups the person wants to keep)
  if [ "$KEEP_DATA" = 0 ]; then
    if [ -d "$DATA" ]; then
      if ! safe "$DATA"; then echo "Refusing to delete '$DATA': it does not look like a safe data folder." >&2; return 1; fi
      if [ "$bkn" -gt 0 ] && [ "$del_bk" = 0 ] && [ -d "$DATA/backups" ]; then
        for d in "$DATA"/* "$DATA"/.[!.]*; do [ -e "$d" ] || continue; [ "$d" = "$DATA/backups" ] && continue; add rm "$d" "Remove $d"; done
        keep_inside="$DATA/backups"
      elif [ "$DATA" = "$H/.apiary" ]; then add rm "$DATA" "Remove all Apiary data: projects, chats, tasks, memory, settings, vault ($DATA)"
      else
        # a folder somebody chose with APIARY_HOME: remove only what Apiary creates in it
        for d in state.json memory.json infra.json audit.jsonl vault.json known_hosts auth.json token apiary.log installed-by-apiary models_cache.json company.md agents org meetings workspaces repos worktrees icons archive handover images; do
          [ -e "$DATA/$d" ] && add rm "$DATA/$d" "Remove $DATA/$d"
        done
        for d in "$DATA"/backup-before-import-* "$DATA"/.export-* "$DATA"/*.tmp; do [ -e "$d" ] && add rm "$d" "Remove $d"; done
        add rmdir "$DATA" "Remove $DATA if nothing else is in it"
      fi
    fi
    if [ -e "$KEYF" ]; then
      if [ "$bkn" -gt 0 ] && [ "$del_bk" = 0 ]; then KEPT+=("The vault key ($KEYF), kept so your backups stay usable. Delete it yourself when you no longer need them.")
      else add rm "$KEYF" "Remove the vault key ($KEYF)"; add rmdir "$(dirname "$KEYF")" "Remove $(dirname "$KEYF") if empty"; fi
    fi
  else KEPT+=("Your Apiary data ($DATA) and vault key ($KEYF)"); fi
  if [ "$del_bk" = 1 ]; then
    for f in "${BK[@]}"; do
      case "$f" in "$H/.apiary"/*) [ "$DATA" = "$H/.apiary" ] && continue ;; esac   # already inside the data folder being removed
      add rm "$f" "Remove backup $f"
    done
    for d in $(for f in "${BK[@]}"; do dirname "$f"; done | sort -u); do add rmdir "$d" "Remove $d if empty"; done
  elif [ "$bkn" -gt 0 ]; then KEPT+=("$bkn backup file(s) in ${keep_inside:-the backup folder}"); fi

  # 5. leftovers in the temporary folder
  for d in "$TMPD"/apiary-*; do [ -d "$d" ] && [ -O "$d" ] && [ -f "$d/mcp.json" ] && add rm "$d" "Remove temporary agent settings ($d)"; done
  [ -f "$TMPD/apiary.log" ] && [ -O "$TMPD/apiary.log" ] && add rm "$TMPD/apiary.log" "Remove the log file ($TMPD/apiary.log)"

  # 6. the program itself (always last)
  if [ "$KEEP_PROG" = 0 ]; then
    if [ -L "$BIN/apiary" ] && case "$(readlink -f "$BIN/apiary" 2>/dev/null)" in */bin/apiary.js) true ;; *) false ;; esac; then add rm "$BIN/apiary" "Remove the 'apiary' command ($BIN/apiary)"; fi
    if [ -f "$DIR/bin/apiary.js" ] && grep -q '"name"[[:space:]]*:[[:space:]]*"apiary"' "$DIR/package.json" 2>/dev/null; then
      if [ -d "$DIR/.git" ] && [ -n "$(git -C "$DIR" status --porcelain 2>/dev/null)" ] && [ "$FORCE" = 0 ]; then
        if [ "$YES" = 1 ] || [ "$DRY" = 1 ] || ! ask "$DIR has changes that were never committed. Delete it anyway?"; then KEPT+=("The program folder ($DIR): it has uncommitted changes. Use --force to remove it.")
        else add rm "$DIR" "Remove the Apiary program ($DIR)"; fi
      else add rm "$DIR" "Remove the Apiary program ($DIR)"; fi
    elif [ -e "$DIR" ]; then NOTES+=("$DIR does not look like an Apiary folder, so it was left alone.")
    fi
  else KEPT+=("The Apiary program ($DIR)"); fi

  # ---------- show the plan ----------
  echo
  if [ ${#AT[@]} -eq 0 ]; then echo "Nothing of Apiary was found on this computer."; else
    echo "This is what will be removed:"; local i; for ((i = 0; i < ${#AT[@]}; i++)); do echo "  - ${AL[$i]}"; done
  fi
  if [ ${#KEPT[@]} -gt 0 ]; then echo; echo "This will be kept:"; for a in "${KEPT[@]}"; do echo "  - $a"; done; fi
  echo; echo "Never touched: your own repositories and the folders you pointed projects at."
  if [ "$DRY" = 1 ]; then echo; echo "Dry run: nothing was changed."; return 0; fi
  [ ${#AT[@]} -eq 0 ] && return 0
  if [ "$YES" = 0 ]; then
    local r; printf '\nThis cannot be undone. Type REMOVE to continue: ' >/dev/tty; read -r r </dev/tty || r=""
    [ "$r" = "REMOVE" ] || { echo "Cancelled. Nothing was removed."; return 1; }
  fi

  # ---------- do it ----------
  local fails=0 t arg
  for ((i = 0; i < ${#AT[@]}; i++)); do
    t="${AT[$i]}"; arg="${AA[$i]}"
    case "$t" in
      service)
        systemctl --user disable --now apiary >/dev/null 2>&1; rm -f "$arg"
        systemctl --user daemon-reload >/dev/null 2>&1; systemctl --user reset-failed apiary >/dev/null 2>&1 ;;
      linger) loginctl disable-linger "$arg" >/dev/null 2>&1 ;;
      kill)
        running() { local st; st="$(sed -E 's/^[0-9]+ \(.*\) (.).*/\1/' "/proc/$1/stat" 2>/dev/null)"; [ -n "$st" ] && [ "$st" != Z ]; }   # a finished process nobody collected yet does not count
        for pid in $arg; do pkill -TERM -P "$pid" 2>/dev/null; kill -TERM "$pid" 2>/dev/null; done
        for _ in 1 2 3 4 5 6 7 8 9 10; do sleep 0.5; local alive=0; for pid in $arg; do running "$pid" && alive=1; done; [ "$alive" = 0 ] && break; done
        for pid in $arg; do running "$pid" && { pkill -KILL -P "$pid" 2>/dev/null; kill -KILL "$pid" 2>/dev/null; }; done ;;
      codex)
        if command -v npm >/dev/null 2>&1; then npm uninstall -g --prefix "$arg" @openai/codex --no-fund --no-audit >/dev/null 2>&1; fi
        rm -f "$BIN/codex"; rm -rf "$arg/lib/node_modules/@openai/codex" ;;
      rm) safe "$arg" || { echo "  skipped (unsafe path): $arg" >&2; fails=$((fails + 1)); continue; }; rm -rf -- "$arg" || fails=$((fails + 1)) ;;
      rmdir) rmdir "$arg" 2>/dev/null || true ;;
    esac
  done

  echo
  if [ "$fails" -eq 0 ]; then echo "Done. Apiary has been removed."; else echo "Finished, but $fails item(s) could not be removed (see above)."; fi
  if [ ${#NOTES[@]} -gt 0 ]; then echo; for a in "${NOTES[@]}"; do echo "Note: $a"; done; fi
  cat <<'EOF'

Still worth doing yourself (these live outside this computer, so no script can do them):
  - Revoke the keys and tokens you gave Apiary: your GitHub token, a Telegram bot token, Cloudflare, Proxmox,
    Home Assistant and other API tokens. They stop being stored here, but stay valid at the service until you revoke them.
  - If you connected Gmail or Google: remove Apiary's access at https://myaccount.google.com/permissions
  - Git branches that agents created in your repositories (named apiary/...) stay there. In each repository:
      git branch --list 'apiary/*'      then      git branch -D <name>
  - The installers may have added a line to your shell profile (~/.bashrc) for the PATH. Remove it if you like.
EOF
  return 0
}

main "$@"
exit $?
