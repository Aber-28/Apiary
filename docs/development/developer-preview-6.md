# Developer Preview 6 — approved for controlled personal testing

Approved personal-test commit: `76371d95bbd1ba5e24cb239b143ddec5c6e2dc22` on Gpt-branch. Install this exact commit, not the moving branch. No installer, service launcher, reset script or migration changes in this package.

## Routine task operation

Managed task status now includes the recent persisted schedule history and the current delegation's target and verification state from the same repeatable-read database snapshot. The normal task detail offers a local date/time selector and selected-worker scheduling, queue cancellation, schedule history, and a visible scheduled state. Manual execution is hidden while a queued or leased schedule is active; PostgreSQL continues to enforce this independently. Tasks with unfinished prerequisites may be scheduled but cannot dispatch until their prerequisites are verified.

The task detail displays whether delegation awaits approval, has been dispatched, is awaiting verification or is verified. Accept is disabled while delegated work is unresolved or the required artifact evidence is missing/failed. Database verification remains authoritative. Schedule dispatch is not successful completion.

## Scheduled throughput

The scheduler can execute up to three scheduled jobs concurrently. Its slot limit applies to scheduled work; manual execution is not subject to that global limit. The existing per-agent and per-task guards, atomic schedule consumption, lease fencing and explicit interrupted-attempt recovery remain in place. Busy workers are skipped rather than blocking unrelated due jobs; shared-workspace changes should be coordinated using task prerequisites. This is still one-time scheduling, not recurring scheduling.

## Validation

At the exact approved commit:
- [Application CI](https://github.com/Aber-28/Apiary/actions/runs/47897989800): passed Node.js 20/22 and browser jobs.
- [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47897989458): passed PostgreSQL 16/17.
- [Installed-preview CI](https://github.com/Aber-28/Apiary/actions/runs/47897989736): passed Docker, external PostgreSQL, minimal Ubuntu, actual systemd service with both database modes, service-aware reset and populated DP4 upgrade.
- Installed browser logs confirm normal task scheduling and cancellation, manual-run exclusion, overlapping independent workers, same-worker exclusion, one attempt per intent and persistent execution across restart.

This is developer-preview approval, not production approval. Live Claude/Codex sessions and a physical VM reboot remain separate validation items.

## Install / upgrade

Take a recoverable VM snapshot. If the preview is running in a foreground terminal, stop it with Ctrl+C. For an existing managed systemd service the installer offers to stop it. Run as the normal Ubuntu user, not root.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/76371d95bbd1ba5e24cb239b143ddec5c6e2dc22/install-preview.sh | APIARY_PREVIEW_COMMIT=76371d95bbd1ba5e24cb239b143ddec5c6e2dc22 bash'
```

The [DP5 installation guide](developer-preview-5.md) describes the retained FQDN and systemd choices. Do not run the reset script for a routine upgrade. It remains available for a disposable VM and requires explicit confirmation.

## Subsequent development

- Cross-browser candidate `b5360d91d086e1a024de13b5c0e2cd2aceb2bd9e` passed [application](https://github.com/Aber-28/Apiary/actions/runs/47898628523), [PostgreSQL](https://github.com/Aber-28/Apiary/actions/runs/47898628613) and [installed-preview](https://github.com/Aber-28/Apiary/actions/runs/47898628758) CI. It broadcasts queue/contract/delegation changes and refreshes the normal task panel across browser sessions.
- Rescheduling candidate `df7ff1a1ce3a58c5c1a2aa68b7df34469019bde6` adds atomic edits to a queued intent, retaining its worker and identity. The previous due time prevents competing stale edits. Leased or dispatched work cannot be rescheduled. [Installed-preview CI](https://github.com/Aber-28/Apiary/actions/runs/47899573070) passed all six jobs, including the two-session test. The separate [application](https://github.com/Aber-28/Apiary/actions/runs/47899703623) and [PostgreSQL](https://github.com/Aber-28/Apiary/actions/runs/47899573950) runs remain queued when checked.
- Recovery candidate `898529e3fe27699bc4f0c8c78bcf1dd6e8bf2ebc` reconciles expired scheduler leases even when all scheduled execution slots are occupied, broadcasts the affected task identities, warns before manual retry of interrupted work in the normal task UI, and disables execution controls when status refresh fails. New integration and browser tests cover tenant-scoped expiry, visible interruption after worker retirement, and declining a retry. The warning is an operator UI safeguard, not a new server-side retry authorization requirement. No automatic replay of interrupted schedules is introduced.
- The recovery candidate's [application](https://github.com/Aber-28/Apiary/actions/runs/47899964418) and [installed-preview](https://github.com/Aber-28/Apiary/actions/runs/47899960492) workflows report startup_failure with no jobs. This is not a test result; the cause is unconfirmed.
- Data protection candidate `5819e3dc27d35f5feb22e07fe46cc506890686a5` additionally blocks legacy file-only export, import, backup generation/download and in-app factory reset in preview mode. The normal application is unaffected. Browser pages explain the restriction; automatic legacy backup ticks are skipped. Existing backup files are not deleted. Tests cover both API and UI guards. CI runs had not appeared when checked.
- The pinned DP6 installation remains the approved personal-test release. **Do not use the legacy in-app backup, export/import or factory reset on the approved DP6 pin:** they omit PostgreSQL-managed records. Stop Apiary, take a coordinated VM backup (including local Docker storage), and separately back up any external PostgreSQL database before upgrading. An integrated PostgreSQL-aware backup/restore facility is still outstanding. The confirmed disposable-VM reset script, installer, FQDN and systemd service are unchanged. Recurring schedules, actual host reboot and live provider validation remain outstanding.

## Offline PostgreSQL-aware backup candidate

Candidate `19fc006a92984895cbe786802fc06be95e127aab` adds [scripts/preview-backup.sh](../../scripts/preview-backup.sh). This is **not yet an approved release**. It supports the installer-managed system Docker database only, not rootless Docker or external PostgreSQL. It verifies the local volume, port, stored database URL and container credentials. The normal application/installer must be stopped; the script takes the same exclusive installation lock and leaves Apiary stopped. It does not modify the source database.

Once the candidate has passed CI and been installed, run as the installing Ubuntu user:

```bash
systemctl --user stop apiary-preview.service
mkdir -p "$HOME/apiary-backups"
bash "$HOME/.local/share/apiary-preview/scripts/preview-backup.sh" "$HOME/apiary-backups"
systemctl --user start apiary-preview.service
```

For foreground mode, stop with Ctrl+C instead, then restart using the pinned installer. Keep the dedicated database container running during backup. The output is a new private directory containing a custom-format PostgreSQL dump, an archive of the preview state directory, archive inventories, a commit/time manifest and SHA-256 checksums. The backup includes confidential files and credentials, potentially including vault keys; it is **not encrypted**. Store it on protected/encrypted storage and copy it off the VM. Files outside the preview state directory (external project workspaces, host configuration, proxy, provider CLI sign-ins and unrelated databases) are not included. The installed commit must remain available for recovery.

The script checks archive readability, expected tables and checksums; these checks are not a complete restoration test. The installed Docker CI now tests the active-server lock, rejects recursive destinations, checks private permissions and byte-identical local state, then restores the database dump into a **fresh separate test database** and checks completed tasks, attempts and dispatched schedules. A guided restore to an actual VM is not implemented. Do not overwrite or reset the original database based solely on a successful archive check. Use a stopped VM backup and separate external database backup until this feature is approved.

## Independent recovery check

Candidate `e614aee76b5d1274fa149ecd84a32c2910a2e447` adds [scripts/preview-verify-backup.py](../../scripts/preview-verify-backup.py) and deterministic regression tests. After installing a CI-approved revision containing the utility, run:

```bash
python3 "$HOME/.local/share/apiary-preview/scripts/preview-verify-backup.py" /path/to/backup-directory
```

This command checks the exact checksum manifest, copies the archive files into private temporary storage, validates local archive paths without extracting them, and restores the PostgreSQL dump into a newly created disposable PostgreSQL 16 container. That container uses the existing local postgres:16 image, no network connectivity, no published ports and no host mounts. It is removed with its anonymous volumes on normal completion or handled failure. An abrupt machine shutdown or forced process termination may leave a temporary container labeled `apiary.recovery-check=true`; inspect any such container before removing it. It reports counts for tasks, attempts, evidence, verifications and schedules, validates the application task-to-database identity mapping, rejects a linked completed task without accepted evidence, and reports stale projections and not-yet-created pending links. A stale local projection is not itself proof of a broken database.

Use only backups from a trusted source; the unkeyed hashes detect corruption, not deliberate tampering. The check needs free temporary disk space roughly equal to the backup plus restored database, Python 3.10+, and system Docker access. It does not activate the recovered state, copy external workspaces, install provider credentials or restore a real VM. A guided live restoration is still outstanding.

The Docker installed-preview CI includes both the recovery checker and seven deterministic unit tests covering valid bundles, corrupt dumps, unexpected checksum paths, traversal, missing DB records, unverified completion and stale projections. The tests have been committed but have not yet run successfully: the previous backup smoke run (47900405642) returned startup_failure and GitHub rejected the retry with HTTP 403 (workflow cannot be retried). Do not treat this as successful release validation.

## Fresh-VM restore staging (unverified candidate)

Candidate `a92237b53f6eea25d8a8ec90e9bf16574e49bb0c` adds [scripts/preview-restore.py](../../scripts/preview-restore.py). It is designed to reconstruct the installer-managed local PostgreSQL database and application state on a new Ubuntu VM, using a backup that includes its original absolute home path. Old backup bundles without that field are not eligible. The same Ubuntu home path is required because agent workspace and configuration paths may be absolute. External workspaces, proxy configuration, provider CLI sign-ins, and host configuration are not restored.

The command requires the matching recovery-check Python module alongside it, a trusted backup, Python 3.10+, working system Docker and a locally available postgres:16 image. Run it as the normal Ubuntu user, never root. The command refuses existing Apiary directories, service files, container or volume. It checks hashes and extracts regular files/directories into private staging, rejecting links, special files and reserved hold/lock files. It asks for the literal confirmation RESTORE FRESH VM before creating anything persistent. The database archive is restored using a single transaction into a newly created dedicated database. The recovered task identities and accepted verification evidence are checked against the recovered application state.

After staging, both application and database remain stopped. The local recovery-hold file records the commit, task/verification counts and schedule states. The new installer and server refuse to start while that hold is present. If staging fails, the hold remains incomplete and the operator must inspect the newly created resources; no automatic deletion is performed. Older versions do not enforce this hold, so do not run an old installer against held recovery data.

**Do not activate a staged restoration yet:** the workflow requires a reviewed activation procedure, and this candidate has not passed CI. Keep the source VM offline or isolated when testing a recovered installation, as overdue schedules and restored integrations could act against real systems once startup is enabled.

CI includes a fresh-VM simulation on the disposable local-Docker runner, rejection of an existing installation, comparison of restored state, and tests for both startup guards. Additional extraction tests cover regular files, symlinks and reserved recovery markers. GitHub Actions remains blocked by startup failures and queued jobs; these are committed tests, not passing results. DP6 remains the approved pin, with the limitations described above.

## Recovery activation and local unit validation

The recovery activation candidate `81b90d541c4ef020b09b2c1d33697b953460356b` adds [scripts/preview-activate-recovery.py](../../scripts/preview-activate-recovery.py). It requires a successful staged recovery hold bound to the exact Docker container/volume labels, checks restored records and credentials, and asks the operator to type QUARANTINE AND RELEASE. Cancellation preserves the hold. Confirming marks queued and leased schedules interrupted, preserves dispatched history, and records an activation receipt. Both database and application remain stopped. Running attempts still require explicit reconciliation. Previously approved but undispatched delegated work may require rejecting/retrying its blocked source attempt; the quarantined schedule is not replayed. Other integration timers, provider activity and external paths still require operator review before normal startup. Use only a recovery-capable, approved installer.

Local validation: 12/12 repository unit tests passed using the extracted validate_bundle, verify_records, extract_state and read_hold functions from the exact candidate, with the original test file. Character counts and FNV-1a fingerprints matched the retrieved source snippets (validator 5175/55637807, extraction 1383/b68df217, hold 642/40e249ae, tests 6640/1b49331e). This was a targeted Python unit test run, not full-module or Docker/PostgreSQL integration validation. The local execution environment lacks Docker and PostgreSQL and cannot resolve raw.githubusercontent.com. The dedicated recovery-unit job in commit `64d22e2cff8d77a2047168f1ca963b8b180504d6` now separates full-source syntax checks and the regression suite from browser/container integration.

Release approval remains blocked by unavailable/queued CI jobs. No live VM restore or activation has been performed. Keep the approved DP6 pin and use coordinated offline VM/database backups until the full recovery release gate passes.
