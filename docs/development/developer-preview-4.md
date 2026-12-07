# Developer Preview 4 — implementation package 1 (not released)

Developer Preview 3 remains the approved personal test release. Do not install an unverified moving branch. Keep the guided installer and full test VM reset script unchanged.

## Project and planned subtask execution

Newly activated tasks in an open project use the existing installation-scoped managed-v2 organisation with a stable project-specific ID. Standalone managed-v2 tasks retain their previous project identity. Existing managed-v1 records remain separate.

Human-created, not-started tasks without image/ticket attachments can be linked from normal task details. Plan children before activating the parent; activate the leaves first. The parent records its children as immutable database prerequisites. An accepted independent verification is required before dependent execution. Project workers are restricted to the corresponding project team; the actual selected agent identity is stored in each new attempt. Parent and child metadata remains in the legacy board projection. A parent with managed descendants cannot be started, edited, completed or deleted through the ordinary legacy task methods. Managed agent turns reject legacy task/plan mutation and implicit delegation; automatic creation/assignment of managed subtasks from agent directives is not implemented. This is explicit human delegation, not unrestricted agent-to-agent orchestration.

The initial project smoke test caught a mismatched project identifier during seed. Commit 2c1171c corrects both ID derivation paths and rejects existing conflicting project identities. Latest end-to-end coverage includes project worker isolation, parent dependency gating, real agent identity, locked parents and the planned-subtask dialog. Full corrected browser CI must pass before release.

## Scheduling foundation

Migration 004 and db/schedules.mjs add durable one-shot execution intents with unique active intent per task, due time, atomic concurrent leasing, token fencing, dependency readiness, acknowledgement, cancellation and explicit interruption after lease expiry. Acknowledgement is not task completion. Expired ambiguous dispatch is never automatically repeated. These are database primitives only: no dispatcher, HTTP scheduling endpoints, UI or recurring schedules are enabled yet. The future dispatcher must obtain a normal task claim before invoking a worker, and must reconcile crash windows between the schedule lease and task execution.

[Scheduling and concurrency integration CI](https://github.com/Aber-28/Apiary/actions/runs/47886097748) passed PostgreSQL 16 and 17, including due-time checks, tenant scope, unique active intent, prerequisite gating, competing clients, stale acknowledgement, expiry and cancellation. [Corrected project candidate database CI](https://github.com/Aber-28/Apiary/actions/runs/47886222655) also passed both versions.

## Verification foundation

New src/artifact-verification.js checks a predeclared SHA-256 digest of an actual file inside a trusted Linux workspace without running shell commands or relying on agent reports. It rejects traversal, symlinks, hardlinks, oversized/nonregular files, changed file identity and mismatched contents. This verifies only the specified artifact snapshot, not general task correctness. A regression test covers these restrictions. The primitive is not yet attached to immutable task verification contracts, evidence storage or automatic completion; human review remains required for managed tasks. A future independent verifier must use preapproved criteria and actual artifacts or test evidence, not merely trust another model's prose.

## Release gates

- Complete latest application, PostgreSQL and browser/installer CI; resolve any failures.
- Integrate deterministic verification contracts and persist independently generated evidence before automated acceptance.
- Connect the persistent scheduling queue to guarded execution, including restart reconciliation and explicit retry decisions.
- Add managed agent-to-agent delegation using durable child task creation and authorisation rather than legacy directives.
- Verify upgrades from populated previous previews; test live providers on a disposable VM.
- Preserve the existing guided installer and full uninstaller; no changes to main.
