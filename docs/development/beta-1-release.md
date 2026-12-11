# Apiary Beta 1 candidate

Version `0.106.0-beta.2` is a review candidate for single-owner installations on `Gpt-branch`. The approved DP9 pin is `05876ee6ce2194383fb732f91547e331bb4c0cde`. The operator reported 24 DP9 acceptance checks passed. Those results are the baseline for this candidate's additional acceptance checks. [Draft PR #5](https://github.com/Aber-28/Apiary/pull/5)

## What changed in beta.2

The browser acceptance run of `0.106.0-beta.1` (`d1264b6`) found these, fixed here:

- A valid controlled-delegation proposal was recorded as a failed attempt whenever the agent also asked the human to approve it. It is now kept, and the agent is told Apiary asks the human.
- The New task form could not place a task in a project. It now has a Project field limited to that project's own agents.
- Through Cloudflare, managed runs longer than 100 seconds showed a 504 in the browser. The page now starts them in the background and follows them.
- Page modules other than `map.js` were not version-stamped, so a caching proxy served old copies after an upgrade.
- Sub-agents were labelled "(project lead)" in worker lists.

Not changed: hires proposed by a project that is led by the CEO join the CEO's team, as designed, so they cannot be managed workers for that project. Use a project sub-agent for managed project work. Operators running behind Cloudflare should bypass its cache for the Apiary host.

## What changed in beta.1

- A managed worker stops when its PostgreSQL lease cannot be confirmed. Apiary blocks stale reports and delegation proposals with the same database fence that guards completion. It keeps concurrent workers running.
- The scheduler reconciles expired claims after restart. A failed or interrupted turn requires explicit retry review. For a failed, interrupted or cancelled recurring occurrence, the operator can review its effects and close the occurrence without verification. Its history stays available and future calendar slots become eligible.
- File-based installations apply the exact commit shown during update review and wait for active work before updating. Managed PostgreSQL installations use a pinned offline upgrade with a verified backup and migration checks.
- A damaged or unreadable account file blocks web access until repaired. HTTPS preview browser requests must match the configured origin. Process-group cancellation covers ordinary CLI descendants. A deliberately detached process or an already-issued external request may survive, so inspect workspaces and remote effects before retrying.

## Clean installation for review

Use only a full candidate SHA supplied by the release reviewer. The SHA must be available on `Gpt-branch`. Run on a disposable Ubuntu VM under the intended installation account, with a terminal for the existing installer prompts.

```bash
pin='<approved full candidate SHA>'; file=$(mktemp) && curl -fsSL "https://raw.githubusercontent.com/Aber-28/Apiary/$pin/install-preview.sh" -o "$file" && APIARY_PREVIEW_COMMIT="$pin" bash "$file"
```

Record the installed commit with `git -C ~/.local/share/apiary-preview rev-parse HEAD`. Check sign-in and the PostgreSQL health endpoint before using real providers.

## Upgrade a DP9 installation on installer-managed Docker

1. Review active work and scheduled due times. Let active work finish and stop Apiary with its normal service or foreground controls. Use the same user and dedicated database as the installation.
2. From a separate checkout of the reviewed candidate, run `bash scripts/preview-upgrade.sh "$pin" /path/to/private-backups`. The destination must already exist and be outside the installation and data directories. The command takes the installation lock, validates the migration in a rolled-back transaction, creates a coordinated backup and restores it into a disposable database for verification. It then activates the pinned checkout and checks the migrated database.
3. Start Apiary with the existing service or foreground settings. Sign in, verify the installed commit and look for the existing projects, agents, task records and recurrence rules. Run one disposable managed task and independently review it. The upgrade retains the data directory and saved service, vault and access settings.

If an upgrade hold remains, keep Apiary stopped. Preserve the upgrade receipt and verified backup. A database commit whose response was lost may still have succeeded. Recover the pre-upgrade checkout, data and database as a coordinated set into a fresh isolated VM. Review and quarantine restored scheduled work before activation. Do not start the old app against a newer schema. External PostgreSQL requires an operator-coordinated offline database and filesystem backup and a tested recovery procedure. [Backup and recovery instructions](developer-preview-9.md#upgrade-from-dp8)

## Remove a developer preview

To start again from a clean machine, run `bash scripts/preview-uninstall.sh` from a checkout as the user who installed the preview. It stops and removes the user service, the checkout (`~/.local/share/apiary-preview`), the data folder (`~/.apiary-preview`) and, when the installer created it, the `apiary-preview-db` Docker container and volume. It asks you to type REMOVE first (`--yes` skips the question). AI sign-ins, backups, a normal Apiary installation and an external database are kept.

## Acceptance on the candidate

- Repeat HTTPS reverse-proxy sign-in and live provider execution on the intended Ubuntu setup. Verify both providers where they will be used. Confirm that expired work stops, its attempted result cannot complete the task, and a concurrent task continues.
- Run a genuine failure or interruption in a disposable recurring task. Inspect external effects, close the occurrence, and confirm the next scheduled calendar slot can run once.
- Validate a populated DP9 upgrade, authentication and service restart on a disposable copy of the intended setup. Keep the approved DP9 installation available for recovery.
- Verify the user service and recurrence through an actual test VM reboot. Record the exact SHA and actual results before approving any publication. [Operator checklist](beta-1-acceptance.md)
