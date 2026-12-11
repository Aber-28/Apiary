# Phase 0 audit — task execution and recovery (initial findings)

Status: initial static source audit, 2026-12-07. Baseline main commit bf100e5122584ce07947df83368f7f6bf326b45b, package version 0.105.1. No application changes or tests executed in this audit. The latest onboarding changes were merged without waiting for CI at the owner's request; baseline verification is outstanding.

## Priority requirement
Agents must actively pursue authorised tasks to a verified outcome, not give up after the first unsuccessful approach. They should diagnose, vary strategy, use suitable tools, delegate or escalate intelligently, preserve progress, and resume when dependencies clear. Genuine permissions, approval, safety, budget and capability constraints remain binding. A task ending unsuccessfully must not be confused with a provider process ending successfully.

## Confirmed code findings
| Severity | Location (baseline) | Finding |
|---|---|---|
| High | src/engine.js:1345–1423 | _runRecovering handles thrown provider errors; it returns normally on a successful provider response, irrespective of whether the work actually succeeded. Alternate provider is explicitly excluded for error kind "other"; default alternative-strategy retry is one. |
| High | src/engine.js:1963–2084 | _converseRun exits when no actionable blocks are emitted (including working/blocked replies), or the round cap is reached. No outcome-based continuation in this loop. A final-round delegation request may not execute. |
| High | src/engine.js:1937–1950, 1781–1791 | _closeWork does not automatically close existing board tasks (w.own false); startTask discards rejected send promises. Failed board runs can remain in progress unless another path updates status. |
| High | src/engine.js:2373–2377 | _assignJob treats working as success, and falls back to accepting text unless it begins with a recognised failure phrase. A delegated task can be closed before it is finished. |
| High | src/engine.js:2420–2427, 2442–2466 | Unclear review verdicts are accepted; unavailable/skipped reviews are treated as nonfailed; unresolved change requests can produce DONE WITH CONCERNS and close the task. Preserve artifacts but separate review outcome from completion. |
| High | src/engine.js:1749–1759; src/tasks.js:44–65 | Agent-written task updates can directly set done without a central evidence/dependency gate in Tasks.update. Assess all paths and authorised manual overrides. |
| Medium | src/engine/unblock.js:3–31 | Restart recovery attempts twice, uses timers and relies on agent updates; no durable attempt lease in this method. Preserve the useful restart logic while strengthening it. |
| Medium | src/store.js:13–30 | Debounced single JSON-file state uses atomic rename and owner permissions but lacks transactional task/run state; crashes can lose pending writes. |

## Existing strengths to preserve
Provider retry and model escalation, alternate-provider handoff notes, abort signals, task/subtask graph and cycle checks, approvals and command policy, runbooks, Git worktrees, existing mock tests, restart recovery and status reporting. Do not rewrite these indiscriminately.

## Proposed incremental implementation
1. Baseline regression checks; reproduce normal AI reply reporting failure, working response without delegation, incomplete subtasks, failed board run and ambiguous review. Record observed baseline outcomes.
2. Introduce a shared task outcome evaluator: completed (verified), needs continuation, blocked by a dependency, needs user/approval, retry scheduled, terminal failure, cancelled. Keep compatibility with the current board status labels initially. Missing/ambiguous status must not imply success; verify actual evidence appropriate to task (artifact, test, command result or explicit deliverable).
3. Add a bounded task-level recovery supervisor separate from provider-level retries. Diagnose cause, preserve attempt history, choose an alternate approach, delegate/reassign or escalate model/provider only when capabilities and permissions allow. Use backoff, no-progress detection, duplicate-side-effect protection and cost/time limits. Explicit denials and stop requests must be respected. Ask the user only when a real blocker requires them.
4. Add durable run records and resume scheduling in persistence phase: task ownership/leases, idempotency, checkpoint, next eligible time and dependency events. Avoid infinite retries and concurrent duplicate execution.
5. Separate review result from delivery, require evidence for completion, and surface partial progress and remaining concerns. Track completion rate, verified success, recoveries, time/cost per task and human escalations.

## Preliminary architecture observations
Single-file JSON persistence and an in-memory orchestration loop are a poor long-term foundation for reliable multi-organisation execution. Existing Node.js/vanilla JS/SSE and CLI/API provider adapters can be evolved. src/server.js:109–120 enforces token or account checks when configured; startup requires protection for non-loopback. src/memory.js currently supports agent/project/global notes; organisation isolation and permission enforcement remain audit targets. Database selection, migration, security threat assessment and full feature inventory remain open.

## Paperclip comparison (documentation, not runtime verification)
Paperclip documents atomic issue checkout, separate run-liveness outcomes and continuation wakeups, budget-aware recovery, and persisted session context. Evaluate the same patterns without cloning its implementation:
- https://github.com/paperclipai/paperclip/blob/master/docs/guides/agent-developer/heartbeat-protocol.md
- https://github.com/paperclipai/paperclip/blob/master/docs/guides/agent-developer/task-workflow.md
- https://github.com/paperclipai/paperclip/blob/master/docs/agents-runtime.md

## Acceptance scenarios
- First tool/strategy fails but a safe alternative succeeds; one task ID throughout.
- A normal provider reply reports incomplete work: supervisor continues within policy, or records a genuine blocker.
- An agent reports working without delegation: continuation is queued or explicit waiting reason recorded.
- Failed/ambiguous review cannot silently mark work verified.
- Provider limit: safe alternative provider or scheduled retry when eligible.
- Human approval required or denied, missing credentials, cancellation or exhausted budget: do not bypass or endlessly retry.
- Restart mid-task: resume from checkpoint without repeating non-idempotent operations.
- Unfinished children/dependencies prevent automatic completion; completion includes appropriate evidence.
- Failed board task transitions to an accurate state instead of appearing active indefinitely.

## Scope and remaining work
This is the first audit milestone, not the complete technical audit. No tests run and no live user machine inspected. Findings are static and require reproduction; exact retry and budget defaults and database choice are intentionally not final. Complete security, storage, migration, memory, integration, deployment and UI audit before committing to the long-term architecture.
