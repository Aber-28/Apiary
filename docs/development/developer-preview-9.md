# Developer Preview 9 — recurring autonomous tasks (in development)

DP8 is the approved personal-test release at `b166426a3190a5d4177333cecbf51a8e314d3062`. The branch is not approved for installation at its moving HEAD.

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
