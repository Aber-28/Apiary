# Developer Preview 7 — approved for controlled personal testing

Approved commit: `81b90d541c4ef020b09b2c1d33697b953460356b` on Gpt-branch. This is a developer preview, not production approval.

## Install or upgrade

Take a recoverable offline VM snapshot, including Docker storage, and separately back up any external PostgreSQL database. Do not use the legacy DP6 file-only backup, transfer or factory-reset functions. Stop any foreground Apiary process with Ctrl+C. For systemd installations the guided installer requests permission to stop the existing service. Run as the normal Ubuntu user, not root.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/81b90d541c4ef020b09b2c1d33697b953460356b/install-preview.sh | APIARY_PREVIEW_COMMIT=81b90d541c4ef020b09b2c1d33697b953460356b bash'
```

The existing guided installation, private LAN/FQDN access, HTTPS reverse-proxy requirements, systemd startup and confirmed full reset script are retained. The installer preserves existing preview data and credentials. Do not use the reset script for a routine upgrade. An actual reboot, real provider credentials and an operator's reverse proxy still need personal testing.

## Changes since DP6

- Cross-browser queue synchronization, atomic queued rescheduling with stale-edit protection, and interrupted schedule notifications.
- Preview-mode safeguards against incomplete legacy backup, import and factory reset.
- Offline local PostgreSQL backup, independent isolated recovery verification, fresh-VM restoration staging, and explicitly confirmed quarantine/release of restored queued or leased schedules.
- Recovery hold prevents supported installer/server startup during staging. Activation records a receipt and leaves both server and database stopped.

## Verified CI

All three workflows at the exact approved commit passed:
- [Application CI](https://github.com/Aber-28/Apiary/actions/runs/47904894621) — Node 20/22 and browser.
- [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47904894680) — PostgreSQL 16/17.
- [Installed-preview CI](https://github.com/Aber-28/Apiary/actions/runs/47904894559) — all six jobs, including clean Ubuntu, both systemd database modes, populated upgrade and both installed-browser database modes.

[Docker recovery job](https://github.com/Aber-28/Apiary/actions/runs/47904894559/job/146926812320) logs confirm 12 Python unit tests, offline backup creation, isolated database restore, fresh-VM staging, cancellation retaining the hold and release leaving both database and server stopped. [External mode job](https://github.com/Aber-28/Apiary/actions/runs/47904894559/job/146926812363) confirms guided credential entry, FQDN and trusted proxy authentication. A later [dedicated recovery-unit job](https://github.com/Aber-28/Apiary/actions/runs/47905314041/job/146928181766) separately verified full Python source compilation and the 12 tests; runtime code was unchanged.

## Recovery limitations

Recovery tools support the installer-managed local system Docker PostgreSQL 16 database only. Backups are not encrypted; they can contain credentials and vault keys. Use protected storage and trusted backups. External PostgreSQL, rootless Docker, external workspaces, host/proxy configuration and provider CLI sign-ins need separate recovery. Fresh-VM restore requires the original absolute home path and regular files/directories; symlinked workspaces require manual handling. Keep the original VM isolated or stopped during recovery. Restored running attempts require explicit reconciliation; existing integration timers can act after normal startup and must be reviewed before activation. Activation is not a full live VM boot test.

See [recovery implementation notes](developer-preview-6.md) for tool commands and scope. The previous pending-validation statements in those historical notes are superseded by the exact-commit CI evidence above.

## Next milestone

Follow [the real-provider acceptance plan](next-milestones.md). Do not claim real Claude/Codex execution has passed based on mock-agent CI. Recurring autonomous tasks remain unimplemented.
