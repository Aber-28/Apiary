# PostgreSQL-managed beta

Apiary `0.106.0-beta.11` is available for a single-owner pilot. Team provider failover and failback switch every agent on the selected source provider. Running work and pending approvals can finish before the agent switches automatically. The **Waiting for you** bar shows the agent’s question in chat. [Changelog](https://github.com/Aber-28/Apiary/blob/main/CHANGELOG.md)

## Clean installation

Run this in an interactive terminal on a clean Ubuntu VM as the user who will run Apiary.

```bash
pin=554c228da1e09a86df3617a134cbd14e56b9e4c9; file=$(mktemp) && curl -fsSL "https://raw.githubusercontent.com/Aber-28/Apiary/$pin/install-preview.sh" -o "$file" && APIARY_PREVIEW_COMMIT="$pin" bash "$file"
```

1. Choose installer-managed Docker or provide an external PostgreSQL database for Apiary.
2. Choose local access, trusted LAN access, or an existing HTTPS reverse proxy. Use the URL the installer prints. The default port is 7790.
3. Choose foreground mode or the systemd user service. Select boot startup if scheduled tasks must run before you log in.
4. Sign in, open **Settings → Connections**, and test the providers you plan to use.

Check the installed commit and, if you chose service mode, its status.

```bash
git -C "$HOME/.local/share/apiary-preview" rev-parse HEAD
systemctl --user is-active apiary-preview.service
```

Expect the full commit from the installer command and `active` for service mode. See [PostgreSQL-managed tasks](../using-apiary/managed-tasks.md) for a first task to run and review.

## Upgrade an existing managed installation

Existing PostgreSQL-managed installations use an offline upgrade. For installer-managed Docker PostgreSQL, follow the steps below.

1. Review active work and scheduled due times. Let active work finish and stop Apiary with its normal service or foreground controls.
2. In a separate checkout at the reviewed release commit, run `bash scripts/preview-upgrade.sh "$pin" /path/to/private-backups`. Set `pin` to the full commit above and create the backup directory outside the installation and data directories first. Run as the installation user.
3. The script validates migration in a rolled-back transaction, creates a coordinated backup, restores it into a disposable database for verification, and then activates the reviewed checkout. Start Apiary with its existing settings after the script succeeds.
4. Check the installed commit, sign in, and confirm your projects, tasks and recurrence rules remain available. Run and independently review one disposable managed task.

For external PostgreSQL, plan an offline database and filesystem backup with your database operator, and verify restoration together before upgrading. If an upgrade hold remains, keep Apiary stopped and preserve the upgrade receipt and backup. Restore the pre-upgrade checkout, files and database together into an isolated VM. Review and quarantine restored schedules before activation. See the [backup and recovery procedure](developer-preview-9.md#upgrade-from-dp8).

## Uninstall a managed installation

Back up any project or task data you need. Run `bash "$HOME/.local/share/apiary-preview/scripts/preview-uninstall.sh"` as the installation user. Review the paths shown before typing `REMOVE`. The script removes the managed service, checkout and data directory, plus the PostgreSQL container and volume if the installer created them. It keeps backups, AI sign-ins, a separate standalone installation and externally managed databases.

See the [operator acceptance checklist](beta-1-acceptance.md) for additional validation.
