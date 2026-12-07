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
