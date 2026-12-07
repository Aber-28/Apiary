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

Commit `b5360d91d086e1a024de13b5c0e2cd2aceb2bd9e` includes live queue/contract/delegation change events, refreshes the normal task panel across browser sessions, and disables actions when a status refresh fails. An installed-browser regression tests scheduling from one session and observing/cancelling it from another. These changes are not part of the approved pin until their separate CI has passed.
