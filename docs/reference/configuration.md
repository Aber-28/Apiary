# Configuration

Configure Apiary in the interface or with environment variables. The defaults below are for standalone installations. The [PostgreSQL-managed installer](../development/beta-1-release.md#clean-installation) uses port 7790 by default and stores its application data separately in `~/.apiary-preview`.

## Environment variables

| Variable | Default | Meaning |
| --- | --- | --- |
| `APIARY_PORT` | `7777` | Port to listen on |
| `APIARY_HOST` | `127.0.0.1` | Address to listen on. Anything other than local **requires** `APIARY_TOKEN` |
| `APIARY_TOKEN` | none | Secret needed to use the app. `apiary start --lan` creates one for you (`~/.apiary/token`) |
| `APIARY_ALLOWED_HOSTS` | none | Extra host names accepted (comma separated) |
| `APIARY_HOME` | `~/.apiary` | Where Apiary stores everything |
| `APIARY_MAX_DEPTH` / `_AGENTS` / `_ROUNDS` / `_PEER_MESSAGES` | 2 / 12 / 4 / 30 | Default [delegation limits](../using-apiary/rules.md) |
| `APIARY_MOCK` | off | `1` enables a fake test AI (for development) |

## Files

| Path | Contents |
| --- | --- |
| `~/.apiary/memory.json` | Agent memory: notes and task history (mode 0600) |
| `~/.apiary/state.json` | Projects, chats, logs, saved agents and settings (mode 0600) |
| `~/.apiary/workspaces/` | Folders for projects without a repository |
| `~/.apiary/repos/` | Repositories cloned from GitHub |
| `~/.apiary/worktrees/` | One checkout per agent |

## Backup

Use [standalone export and import](../using-apiary/export-import.md) or the [managed backup procedure](../development/beta-1-release.md#upgrade-an-existing-managed-installation), depending on the installation.


## Agent, organisation and vault files

- `~/.apiary/agents/<scope>/<role>.md`: agent profiles
- `~/.apiary/org/company.md`: what the interview learned about your setup
- `~/.apiary/meetings/<scope>/<date>.md`: meeting minutes
- `~/.apiary/vault.json`: encrypted secrets (safe to back up; useless without the passphrase)

Set `APIARY_NO_UPDATE_CHECK=1` to disable the automatic update check.
