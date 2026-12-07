# Developer Preview 9 — approved for controlled personal testing

DP9 is approved for controlled personal testing at exact commit `05876ee6ce2194383fb732f91547e331bb4c0cde` on Gpt-branch. The historical development notes below retain their original chronology; all pending automated release gates are superseded by the final approval section. Do not install the moving branch HEAD or merge into main yet.

## Recurrence foundation

The first candidate `19f56d4b3ef0e453794eb58ec9055ad82787bfb9` adds deterministic daily and weekly wall-clock scheduling with an explicit timezone and ISO weekday. The DST policy is to skip a nonexistent spring-forward time and execute a repeated autumn time only once (the first instant). The missed-run grace window defaults to five minutes; only the latest occurrence inside that window can be reserved. Older occurrences are skipped, not replayed.

Migration 006 introduces tenant-scoped recurring definitions and an occurrence ledger. A rule references a completed task as its immutable template, and an authorized worker. It is created paused; explicitly enabling starts at the next future occurrence. Each reservation has its own identity and a unique (organisation, rule, due time) constraint. Reservation and cursor advancement commit together under a row lock. An unresolved reservation or linked occurrence not independently completed prevents overlapping occurrences. A cursor records the latest skipped time. Reservations alone cannot execute anything.

This is an internal foundation only: there is no user-facing recurrence API or UI and no recurrence dispatcher yet. No real recurring job has run. The existing one-shot scheduler and installer remain intact. Migration 006 is forward-only: installing an unapproved DP9 candidate into an existing DP8 database would prevent straightforward downgrade because older binaries reject unknown applied migrations. Do not install DP9 over the approved baseline; use disposable test data until the release is approved.

## Tests and next work

Node calendar tests cover daily/weekly times, Malta DST gaps and folds, an offset timezone, no backlog and input validation. PostgreSQL integration tests exercise explicit enable/disable, tenant isolation, concurrent reservation and overlap suppression. New tests are committed; exact-candidate CI is not yet confirmed.

Next: connect reservation reconciliation to stable local task identity and PostgreSQL-managed task creation; publish the execution intent atomically without reopening the verified template. Ensure disabled or retired workers cannot dispatch, no duplicate execution after process interruption, safe pause semantics, and explicit handling of unresolved/failed runs. Restore must quarantine recurring definitions and reserved occurrences before normal startup. Add recurrence controls, history, next-due display and end-to-end browser tests. Retain the guided installer and full uninstaller.

Before Beta 1 or a main merge, verify the exact DP9 candidate, real Claude and Codex accounts, actual VM boot/restart, populated upgrades and recovery. No main changes without a separate merge decision.

## Scheduler and operator controls

The PostgreSQL foundation and calendar tests passed. Candidate `04ed49900b5ed8cafddf754e65e74226248954d1` integrates reservation reconciliation, protected local staging and atomic task/intent publication. The verified standalone template task remains unchanged; every occurrence receives an independent task identity. The normal task panel now supports one immutable daily or weekly rule per eligible template, initially paused, with an explicit worker, timezone, next due time and occurrence history. Artifact-contract templates and templates with prerequisites/subtasks are excluded initially. Unfinished occurrences prevent overlap; operators must review them before the next run can proceed. Pausing cancels unpublished reservations and prevents new ones, but already published tasks remain on the board and must be cancelled separately if queued. A recurring intent over five minutes overdue is interrupted by the scheduler rather than automatically dispatched. These are implementation choices for the first preview, not production guarantees.

The earlier installed Docker workflow failed during recovery activation because the generated SQL had invalid dollar quoting. The recovery hold remained active; commit `1d94dbaf3cca0d21b44464376e1a578fdb520701` corrects the SQL. The latest candidate includes installed-browser recurrence tests using the disposable database clock/cursor, including creation, enable, actual dispatch, distinct occurrence identity, review and pause/resume. Those tests and the corrected full recovery workflow have not yet passed. Additional restart and recovery tests with populated recurring definitions remain necessary. DP8 is still the approved pin; do not merge or upgrade to moving Gpt-branch.

## Live Codex acceptance and onboarding correction

The operator's Ubuntu VM running approved DP8 successfully executed Codex v0.174.0 with GPT-6.2 Sol, then ran Apiary's actual quickCheck adapter in a transient systemd service with the correct CLI path. The real provider replied OK in 3.682 seconds. The transient service without ~/.local/bin in PATH failed with ENOENT; the installed preview service already includes this directory. The operator confirmed that the onboarding connection check showed Connected after refreshing the browser. This is evidence of real Codex adapter execution, not a fully verified managed deliverable or Claude account.

Commits through `2090c420ac5991a9cdaf5428a22789ca324484a6` bound connection-test subprocess execution and browser requests and include a SIGTERM-ignoring CLI fixture; application CI passed. The visible wizard panel can be replaced while its check is pending; the old async callback then updated detached DOM. Commit `f638cdadd04aaf4e4926119b3895be13e619e461` delivers results to the current panel and reuses a fresh persisted successful test after reload. Failed tests do not automatically repeat after wizard redraw. Browser regression commit `f492018e8825e02ba6e499904e12dc664dfa9977` exercises panel replacement, error display, explicit retry, enabled Continue, and reload without a duplicate AI request. The new browser regression was still running when last checked; the exact cause of the operator's original UI symptom is not independently reproduced on their VM.

All six [installed-preview jobs](https://github.com/Aber-28/Apiary/actions/runs/47929526568) at `04ed49900b5ed8cafddf754e65e74226248954d1` passed. Actual Docker and external database logs confirm recurring UI, scheduler dispatch, independent occurrence review, pause/resume, and Docker recovery activation after the quoting correction. Later commits add persistent recurrence/attempt identity checks after service restart, and explicit before/after recurring-rule and reservation counts in the recovery receipt. The Docker CI fixture reserves one unpublished occurrence after stopping the server, then requires recovery activation to leave zero enabled rules and zero reservations. These additional tests are not yet verified.

DP8 remains approved; no user installation was changed and no merge into main. Freeze additional scope after validating these regressions, then perform exact-commit DP9 release checks and acceptance on the real VM.

## Final release approval

Exact installation pin: `05876ee6ce2194383fb732f91547e331bb4c0cde`.

All 12 jobs at this exact commit passed:
- [Application CI](https://github.com/Aber-28/Apiary/actions/runs/47937173535): Node 20/22, browser, recovery-unit.
- [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47937173534): PostgreSQL 16/17.
- [Installed-preview CI](https://github.com/Aber-28/Apiary/actions/runs/47937173560): all six jobs, clean Ubuntu, both systemd database modes, populated upgrade and both installed-browser database modes.

[Browser log](https://github.com/Aber-28/Apiary/actions/runs/47937173535/job/147040808548) confirms live panel redraw, failed check, explicit retry, persisted successful check and simulated device sign-in. [External database log](https://github.com/Aber-28/Apiary/actions/runs/47937173560/job/147040808862) and [Docker log](https://github.com/Aber-28/Apiary/actions/runs/47937173560/job/147040809016) confirm real scheduler dispatch, independent occurrence review, pause/resume and recurrence history surviving server restart without replay. Docker recovery verified the quarantine receipt (one enabled definition and one unpublished reservation before activation; zero of each after), with both service and database remaining stopped. These are CI fixtures, not a live-provider acceptance run.

### Upgrade from DP8

Finish active work, stop Apiary and take a coordinated recoverable VM/database backup. Include local Docker storage or separately back up the external PostgreSQL instance. Migration 006 is forward-only. A downgrade needs restoration of the pre-upgrade data, not just reinstalling the previous commit. Run the existing guided installer as the normal Ubuntu user; retain the existing login, database and access configuration. Do not run the full uninstaller for an upgrade.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/05876ee6ce2194383fb732f91547e331bb4c0cde/install-preview.sh | APIARY_PREVIEW_COMMIT=05876ee6ce2194383fb732f91547e331bb4c0cde bash'
```

Check the pin with `git -C "$HOME/.local/share/apiary-preview" rev-parse HEAD`. For service mode, check `systemctl --user status apiary-preview.service --no-pager`.

### Scope and acceptance remaining

One immutable daily/weekly recurrence per eligible independently verified standalone template, with explicit worker and timezone. No artifact-contract template, prerequisites or subtasks in the first recurrence implementation. Unfinished runs suppress overlapping future occurrences; missed runs are skipped except for the latest within a five-minute grace window. Pausing does not cancel already-published work. Review each occurrence independently. Existing DP7 offline backup/recovery scope is local system Docker PostgreSQL only; external DB, credentials, workspaces and proxy require their own protection.

Real Codex quickCheck was confirmed on DP8 by the operator. DP9 still needs acceptance on that VM, live Claude if intended for the release, actual managed deliverables and delegation, scheduled execution with the browser closed, and a VM reboot. No production readiness claim. No automatic merge into main. See [Beta acceptance plan](next-milestones.md).
