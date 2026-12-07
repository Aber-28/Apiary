# Apiary — next milestones

## DP7: approved for controlled personal testing

DP7 is now approved at exact commit `81b90d541c4ef020b09b2c1d33697b953460356b`. See [DP7 release and installer](developer-preview-7.md). All three exact-commit CI workflows passed. Do not install the moving Gpt-branch or merge into main.

As checked on 2026-12-07, rescheduling installed-preview run 47899573070 passed; application run 47899703623 and PostgreSQL run 47899573950 were queued. Newer recovery runs have not supplied full passing job results. Startup failures without jobs are not test failures or passes. Inspect Actions workflow annotations, repository Actions settings, account usage/billing and runner availability; the cause remains unconfirmed. Stop adding unrelated runtime changes until a final candidate is verified.

### CI recovery update (2026-12-07)

GitHub Actions has resumed processing jobs. The exact runtime candidate `81b90d541c4ef020b09b2c1d33697b953460356b` passed [application CI](https://github.com/Aber-28/Apiary/actions/runs/47904894621) and [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47904894680). Its [installed-preview workflow](https://github.com/Aber-28/Apiary/actions/runs/47904894559) has passed clean Ubuntu, both systemd database modes and populated upgrade; Docker and external installed-browser jobs are still in progress at the last check.

The earlier, runtime-identical activation candidate `2754625dca9842714b5fe25102680845cf580987` passed the actual [Docker backup and recovery integration job](https://github.com/Aber-28/Apiary/actions/runs/47905033409/job/146927256288). Logs confirm offline backup, isolated restore, fresh-VM staging, installer/server hold enforcement, cancellation retaining the hold, and explicit release quarantining queued work without starting the server. The later candidate adds recovery tests, CI wiring and documentation, not runtime changes. The full-source [application and dedicated recovery-unit workflow](https://github.com/Aber-28/Apiary/actions/runs/47905314041) also passed, including all 12 Python tests. Subsequent check: all six installed-preview jobs at the exact DP7 pin completed successfully. The release gate is satisfied for controlled personal testing. Earlier pending results in this section are historical.

Release gate for a single exact commit:
- Application Node 20/22 and browser CI.
- PostgreSQL 16/17 integration, including reschedule conflicts and expired-lease reconciliation.
- Installed preview: clean Ubuntu, Docker and external database, FQDN authentication, systemd restart, populated upgrade and confirmed reset.
- Recovery unit tests, real backup, isolated restore, fresh-VM staging, startup hold, cancelled activation and explicit quarantine release. Preserve original data and history. No automatic replay.
- Record exact commit and job links; do not approve based on mock reports or a partial pass.
- Document external PostgreSQL recovery, encryption and external workspace limitations. Do not claim production readiness.

## DP8: approved; real-world acceptance in progress

Use the approved pin on a disposable Ubuntu VM or a backed-up test VM. Do not use the unapproved recovery candidate for real accounts. Keep the existing DNS and HTTPS proxy configuration separate. Check actual provider availability in Connections; CI uses mocks and does not prove a live provider works.

Acceptance sequence:
1. Complete onboarding with a real Claude or Codex account. Confirm a connection test succeeds and a simple agent response is received.
2. Create a test project and two agents. Use a disposable workspace with no production credentials. Create a PostgreSQL-managed task to write a harmless file with known exact bytes. Confirm a matching artifact can be independently accepted and a wrong hash cannot be accepted.
3. Exercise controlled delegation. Confirm the parent remains blocked until the authorized target is independently verified.
4. Schedule a future harmless task, close the browser, restart the service, and verify exactly one execution attempt after the due time. Reboot the disposable VM to test actual boot startup. Review any interrupted work before retrying.
5. Test provider failure, exhausted quota and timeout. Confirm no task is marked done simply because the agent reported success. Record sanitized evidence and actual outcome, not provider tokens or passwords.

The user can inspect an existing systemd installation with these read-only commands:

```bash
systemctl --user status apiary-preview.service --no-pager
systemctl --user is-enabled apiary-preview.service
sudo ss -ltnp | grep ':7790'
git -C "$HOME/.local/share/apiary-preview" rev-parse HEAD
```

Use the configured port if different. These checks do not restart services, modify data or verify end-to-end execution. Service commands only apply if service mode was selected. Do not share logs containing secrets.

## DP9: recurring autonomous tasks — approved for personal testing

Implemented, including recurring UI, scheduler integration, persistent history and recovery quarantine. The following original design remains the acceptance baseline. Start with daily and weekly recurrence in an explicit timezone; each occurrence creates a new managed task and a unique durable execution intent. Never reopen or overwrite a verified historical task. A stable recurrence identity and occurrence timestamp provide an idempotency key. Persist the cursor and intent atomically; use existing task claims, worker authorization and independent verification. Define DST behavior, pause/resume, cancellation, missed-run handling and an explicit no-backlog default. Do not allow recurrence to create overlapping work for the same template by default. Quarantine recurring definitions on restored environments until explicitly reviewed. An operator must be able to see the next due time and the independent history of each run.

Acceptance: crash/restart between creation and dispatch, competing scheduler ticks, missed executions, daylight-saving transitions, worker retirement, pause/resume, quota limits, verification failures and recovery quarantine. Test with deterministic fixtures before real integrations.

## Current release gate (DP9)

Exact frozen candidate: `05876ee6ce2194383fb732f91547e331bb4c0cde`. [Application CI](https://github.com/Aber-28/Apiary/actions/runs/47937173535), [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47937173534), [installed preview](https://github.com/Aber-28/Apiary/actions/runs/47937173560). All 12 exact-commit jobs passed. DP9 is approved for personal testing; see [pinned upgrade instructions](developer-preview-9.md#upgrade-from-dp8). Earlier pending statuses are historical. The direct DP8-to-DP9 upgrade job at test-only commit `00afb42fc977c5f52ec1bded7633e6f9f2eaf45f` also passed ([job log](https://github.com/Aber-28/Apiary/actions/runs/47937984497/job/147043638434)); it confirms preserved login, dependencies, queued execution, failure evidence, retry fencing and creation of a paused recurrence from previously verified work. DP4 upgrade and Node/PostgreSQL CI also passed at that test commit. The operator's real Codex quickCheck succeeded; real managed deliverables, Claude, actual VM reboot and operator acceptance remain outstanding. Do not equate fixture tests with live execution. Pause feature development until the release gate is resolved.

## Beta 1 merge-readiness

Follow the [operator acceptance procedure](beta-1-acceptance.md) on the pinned DP9 installation. Runtime remains frozen. A real managed Codex task and artifact check, Claude managed execution, delegation, scheduling with the browser closed and actual reboot still need recorded operator evidence. Existing legacy standalone installations and the managed preview have different data directories and entry points; the README now distinguishes them. A merge alone will not convert the legacy installer. Preserve the approved preview pin and choose the release entry point explicitly before promotion. Do not merge main until acceptance, final CI and explicit operator approval. Further feature work follows Beta 1 acceptance, not before.
