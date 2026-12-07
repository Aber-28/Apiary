# Developer Preview 4 — approved personal-test candidate

Developer Preview 4 is approved for controlled personal testing at the exact candidate below. Do not install an unverified moving branch. The guided installer and full test VM reset script remain unchanged.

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

## Approved candidate and project completion package

Candidate: `76ceca93dffdcdf2d87e5d86cdb8c955281dc594` on Gpt-branch. [Application CI](https://github.com/Aber-28/Apiary/actions/runs/47888091488), [PostgreSQL 16/17](https://github.com/Aber-28/Apiary/actions/runs/47888091543), and [pinned installer, browser and restart CI](https://github.com/Aber-28/Apiary/actions/runs/47888091476) all passed at this exact commit. Both browser jobs explicitly log project-level stage verification and retry-safe planned delegation. The additional project aggregate database regression tests at 23eff5e passed on both PostgreSQL versions ([CI](https://github.com/Aber-28/Apiary/actions/runs/47888282427)). That later commit changes tests only.

Managed projects can move to Maintenance or Closed only when their complete current task membership matches the PostgreSQL project, every task has a successful latest attempt, agent report and accepted independent review, no unresolved dependency or claim remains, and all existing plan steps correspond to verified tasks. A legacy task marked done is not sufficient. The old project completion shortcut is disabled for managed projects. The project stage itself remains in the legacy metadata store; PostgreSQL supplies verified task completion, not a fully database-native project lifecycle. New planned subtasks carry a durable request ID: five concurrent submissions of the same request produce one child, different instructions with a reused ID are rejected, and an exact replay after activation returns the original record. This is human-planned delegation to an authorised project worker. Agent-initiated automatic delegation and graph expansion remain disabled; scheduling and deterministic artifact checks are foundations, not end-user workflows.

## One-command install / upgrade

Stop the current preview with Ctrl+C in its installation terminal. Use a normal user with sudo access. No uninstall is required for an upgrade; populated in-place upgrade remains a separate validation gap, so keep a recoverable VM snapshot. The installer and reset script are byte-identical to their previously verified releases.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/76ceca93dffdcdf2d87e5d86cdb8c955281dc594/install-preview.sh | APIARY_PREVIEW_COMMIT=76ceca93dffdcdf2d87e5d86cdb8c955281dc594 bash'
```

Disposable test VM reset only:

```bash
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/145ecab3e481f141163550f1bedd3c7063dda577/reset-test-vm.sh | bash
```

Full reset destroys local Docker/PostgreSQL workloads and requires explicit confirmation. Live AI providers, clean installation of an absent Docker daemon, populated upgrades, automated artifact verification contracts and autonomous managed delegation are not yet verified. No changes to main.
