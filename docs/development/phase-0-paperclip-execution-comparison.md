# Phase 0 — Paperclip execution comparison
Date: 2026-12-07. Static source review; no runtime tests. Apiary baseline bf100e5122584ce07947df83368f7f6bf326b45b; Paperclip reference 64ab8bd64ddb6bf9879ff138557162e00c821c2f. Builds on phase-0-execution-audit.md; does not supersede its open reproduction requirements.

## Source evidence and decisions
1. Atomic ownership: Paperclip server/src/services/issues.ts:12693–12824 checks agent assignability, pause holds and unresolved dependencies, then performs a transactional conditional update with expected status, assignee and execution/checkout run predicates. Stale checkout adoption (7730–7808) locks issue and run rows and checks terminal old owner and live replacement. Apiary src/engine.js:1937–1950, 2373–2377 and src/tasks.js:44–65 lack an equivalent durable ownership/completion boundary per initial audit. Adopt a smaller compare-and-set claim with tenant/task/run identity and monotonically increasing fencing generation; validate generation on every task mutation. Dependency readiness must be rechecked transactionally; the Paperclip excerpt checks readiness before the transaction, so do not assume that excerpt proves race-free dependency enforcement.
2. Run versus task: Paperclip packages/db/src/schema/heartbeat_runs.ts stores provider exit code, result, liveness state/reason, continuation attempt, last useful action, next action, scheduled retry, retry lineage and completion contract references separately. This is evidence of a richer durable representation, not proof that all task completions are verified. Apiary should separate attempt status, task disposition and evidence verdict; provider success alone must never transition task to verified done.
3. Durable wakeups: Paperclip packages/db/src/schema/agent_wakeup_requests.ts records requested/claimed/finished timestamps, status, run link, source and idempotency key. Partial unique indexes cover task retries and several delivery/recovery categories. Apiary should use a transactional outbox with unique tenant + event key, eligible time, claim expiry and bounded retry. Deduplicating wakeups does not guarantee exactly-once external side effects; use provider idempotency keys or reconciliation/manual intervention for uncertain outcomes.
4. Recovery: Paperclip heartbeat_runs schema includes controller boot identity, lease expiry, process identity, output cursor and retry timing. Adopt a minimal durable lease and heartbeat, not the entire native/legacy runtime machinery. On restart, reconcile external execution before retrying; stale workers must be fenced. Keep existing Apiary provider adapters and recovery logic behind the new supervisor.

## Proposed acceptance criteria
- Two concurrent workers claim one task: exactly one valid owner; stale worker cannot finalize after takeover.
- Dependency added concurrently with claim or completion: no execution/finalization contrary to the committed dependency state.
- Provider exits zero with incomplete work: attempt succeeds but task remains nonterminal and a bounded continuation is scheduled.
- Duplicate wake event and crash after committing state but before dispatch: one logical wake; no lost wake.
- Crash after external side effect before acknowledgement: reconcile or block, never blindly repeat a non-idempotent action.
- Cancellation, pause, denial, exhausted budget and missing approval prevent further dispatch.
- Restart with expired lease: reclaim only after reconciliation; preserve attempt lineage and evidence.
- Missing or ambiguous evidence cannot auto-complete a task; authorized manual override is audited separately.

## Scope / open questions
Paperclip source is a reference for patterns, not a dependency or a claim of superior runtime reliability. No Paperclip tests executed; no full service-level completion policy or retry budget audit yet. Exact lease durations, retry budgets and evidence contracts remain to be designed. Existing Apiary static findings still need baseline reproduction. Next package: persistence/migration/backup, including transaction boundaries, schema and migration verification, one-command local PostgreSQL and external PostgreSQL support.

## Source links
- https://github.com/paperclipai/paperclip/blob/64ab8bd64ddb6bf9879ff138557162e00c821c2f/server/src/services/issues.ts#L12693-L12824
- https://github.com/paperclipai/paperclip/blob/64ab8bd64ddb6bf9879ff138557162e00c821c2f/server/src/services/issues.ts#L7730-L7808
- https://github.com/paperclipai/paperclip/blob/64ab8bd64ddb6bf9879ff138557162e00c821c2f/packages/db/src/schema/heartbeat_runs.ts
- https://github.com/paperclipai/paperclip/blob/64ab8bd64ddb6bf9879ff138557162e00c821c2f/packages/db/src/schema/agent_wakeup_requests.ts
