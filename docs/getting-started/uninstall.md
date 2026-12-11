# Uninstall Apiary completely

For PostgreSQL-managed installations, use the [managed uninstaller](../development/beta-1-release.md#uninstall-a-managed-installation). This page covers the standalone installer and its data.

One command removes Apiary and everything it created on this computer. It shows you the full list first and asks before it deletes anything.

```bash
apiary uninstall
```

If Apiary is already broken or the `apiary` command is gone, run the script directly:

```bash
bash ~/.local/share/apiary/uninstall.sh
# or, with nothing installed at all:
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/main/uninstall.sh | bash
```

To look without changing anything, add `--dry-run`:

```bash
apiary uninstall --dry-run
```

## What it removes

| What | Where |
|---|---|
| Apiary itself, if it is running | stopped first |
| The start-at-login service | `~/.config/systemd/user/apiary.service` |
| "Keep running after logout" | turned off, but only if Apiary was the one that turned it on |
| All your data: projects, chats, tasks, memory, settings, the secrets vault | `~/.apiary` |
| The vault key | `~/.config/apiary/vault.key` |
| Claude Code, if Apiary installed it from the web interface | `~/.local/bin/claude`, `~/.local/share/claude`, and its settings, login and history in `~/.claude` and `~/.claude.json` |
| Codex, if Apiary installed it | `~/.local/bin/codex`, its npm package under `~/.local`, and its login and history in `~/.codex` |
| The GitHub tool (`gh`), if Apiary installed it | `~/.local/bin/gh` and its login in `~/.config/gh` |
| Small leftovers | agent settings and the log in the temporary folder |
| The `apiary` command and the program | `~/.local/bin/apiary` and `~/.local/share/apiary` |

## What it never touches

- **Your own repositories** and any folder you pointed a project at.
- **Claude Code, Codex or `gh` that you installed yourself**, unless you say so. Apiary writes a short note (`~/.apiary/installed-by-apiary`) when *it* installs one of them. Without that note the uninstaller asks you first, and in a non-interactive run it leaves the tool alone. Tools installed through Apiary **before this version** have no note, so you will be asked about them.
- **Your backups**, unless you agree. They contain a copy of your data and vault, so the uninstaller asks about them separately. If you keep them, it also keeps the vault key so they stay usable, and tells you where it is.
- **Anything installed another way** (for example Claude Code from apt or Homebrew). It tells you so instead of removing it.

If you keep Claude Code, the uninstaller still removes the conversations Apiary's agents had inside it, but leaves your own.

## Options

| Option | What it does |
|---|---|
| `--dry-run` | Show what would be removed, change nothing. |
| `--yes` | Do not ask. Needed when there is no keyboard (a script, for example). |
| `--tools=auto` | The default: remove only the tools Apiary installed, and ask about the others. |
| `--tools=all` | Remove Claude Code, Codex and `gh` even if you installed them yourself. |
| `--tools=none` | Leave all three alone. |
| `--keep-tool-settings` | When removing a tool, keep its settings, login and history. |
| `--keep-data` | Keep your Apiary data and vault key. Removes the program, the service and the tools only. |
| `--keep-program` | Keep the program. Removes the data, the service and the tools only. |
| `--include-backups` | Also delete Apiary's backup files (with `--yes`; otherwise it asks). |
| `--everything` | A complete wipe: `--tools=all` and `--include-backups` together. |
| `--force` | Remove the program folder even if it has uncommitted changes. |

A complete wipe, in one line. It shows the list and asks you to type `REMOVE`; nothing stays on the computer afterwards, not even this script:

```bash
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/main/uninstall.sh | bash -s -- --everything
```

Add `--yes` to skip the question (for a script or a machine you cannot type on).

## Safety

- It asks you to type `REMOVE` before it deletes anything, and cancels on any other answer.
- It refuses to delete your home folder, the root folder or any folder too close to it, even if `APIARY_HOME` points there.
- If `APIARY_HOME` points to a folder of your own, it removes only the files Apiary creates in it and leaves the rest.
- If the program folder has changes that were never committed (a copy you have been editing), it keeps the folder unless you use `--force`.

## What only you can do

These live outside this computer, so no script can do them:

- **Revoke the keys and tokens you gave Apiary.** Deleting the vault removes them from this computer, but they stay valid at the service (GitHub, Telegram, Cloudflare, Proxmox, Home Assistant and so on) until you revoke them there.
- **Gmail or Google:** remove Apiary's access at [myaccount.google.com/permissions](https://myaccount.google.com/permissions).
- **Git branches that agents created** in your repositories are named `apiary/...`. In each repository: `git branch --list 'apiary/*'`, then `git branch -D <name>`.
- The Claude Code and Codex installers may have added a line to your shell profile (`~/.bashrc`). Remove it if you like.

See also [Factory reset](../using-apiary/factory-reset.md), which empties Apiary's data but keeps Apiary installed.
