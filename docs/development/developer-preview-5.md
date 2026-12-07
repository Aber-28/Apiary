# Developer Preview 5 — release candidate, not approved

Implementation candidate: `86d6c58383516b7da598c6792aef6c86a271771f` on Gpt-branch. Do not install the moving branch or treat pending CI as a pass. Developer Preview 4 remains the approved personal-test release.

## What changed

- Managed agents may propose one existing PostgreSQL-managed task in the same project for another existing authorised teammate. A proposal is recorded as attempt evidence; it does not dispatch work. The operator approves from the task detail or preview controls. Approval is replay-safe and creates a durable execution intent. The source cannot be accepted until the approved target has been dispatched and independently verified by the intended worker. A dependency path from the target back to the source is rejected. No agent can create an unrestricted task graph, hire an agent, or approve its own delegation through this workflow.
- Migration 005 adds an optional pre-execution artifact contract: worker identity, approved absolute workspace, safe relative file path, and expected SHA-256 digest. The contract is locked before the first execution or scheduled intent. The service reads the actual file with the existing bounded Linux descriptor verifier and records independent evidence. A failed hash cannot be overridden by a human acceptance or an agent report. Without a contract, existing independent human review remains required. This certifies a file snapshot, not semantic correctness, code quality, deployment success or protection from a malicious same-user process.
- One-time scheduled execution is now connected to the normal guarded worker path. The schedule lease and task claim are consumed atomically before an agent runs. A manual claim cannot bypass an active schedule. Due intents persist through restart; ambiguous expired leases are interrupted, never silently replayed. A queued intent can be cancelled. A dispatched intent records dispatch, not successful completion. The scheduler skips unavailable intents and processes other due work; permanently unauthorised workers are interrupted. The preview server must be running; missed due times run when it is back and prerequisites permit. Scheduled executions are processed serially by the preview scheduler; recurring schedules are not enabled.

## How to use

1. Create project tasks and existing team members; activate prerequisites and tasks into PostgreSQL. Run a managed task. If its report proposes delegation, use **Approve proposed delegation** in the task detail. Review the target's independent result before accepting the source.
2. Open **Artifact contracts and scheduled execution** in a managed task's detail and reopen the saved task. Select the worker, enter a known SHA-256 digest and relative path, then lock the contract. Run the task. Exact matching artifacts can be accepted automatically, unless other independent delegation checks remain.
3. In the same controls choose a future local date/time and schedule the selected worker. Use schedule history to inspect or cancel queued work. Reconcile interrupted attempts and inspect external side effects before explicitly retrying. Rejecting a source after approving delegation does not automatically cancel an already-approved target.

## Validation

The first DP5 scheduler integration passed application CI and the Docker, external PostgreSQL, and clean Ubuntu preview smoke jobs at `edd236d`. The expanded database regression suite passed both PostgreSQL 16/17 at `9a97600` ([run](https://github.com/Aber-28/Apiary/actions/runs/47891082356)), covering immutable contracts, failed-hash rejection, approval replay and atomic scheduled claim fencing. Later fairness changes add further regression coverage; do not assume earlier CI certifies them.

Before promoting the candidate, require all application, PostgreSQL 16/17 and installed-preview browser/restart/clean Ubuntu CI at the exact candidate SHA to pass, inspect the new DP5 fixture output, fix any failures, and perform live provider testing plus a populated upgrade on a disposable VM. Browser fixture execution, live providers, upgrades and latest candidate CI are not declared passed here.

The guided installer (`install-preview.sh`) and full disposable VM reset (`reset-test-vm.sh`) are unchanged from DP4. Keep using the exact DP4 pinned commands in [Developer Preview 4](developer-preview-4.md) until DP5 is approved. No changes to main.
