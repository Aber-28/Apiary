# Beta 1 operator acceptance

Status: not yet approved for merge. Test the approved DP9 pin `05876ee6ce2194383fb732f91547e331bb4c0cde`, not moving Gpt-branch. [Installation and backup instructions](developer-preview-9.md#upgrade-from-dp8).

## Safety and evidence

Use an isolated test project with a new disposable workspace and no production credentials, connectors, repositories or external side effects. Keep the original data backed up. Do not reset the VM, expose a service publicly, or paste tokens/passwords into evidence. Record the actual installed commit, time, provider/model, task code, attempt count, expected and actual outcome, and sanitized screenshots or logs for each check. Do not mark a check passed if it was skipped.

## A. Installation and connection

- [ ] Verify installed commit: `git -C "$HOME/.local/share/apiary-preview" rev-parse HEAD`.
- [ ] Verify service mode if selected: `systemctl --user status apiary-preview.service --no-pager` and `systemctl --user is-enabled apiary-preview.service`.
- [ ] Finish setup without a manual page refresh; the provider card changes to Connected and Continue becomes enabled.
- [ ] Test Codex and Claude separately under Connections and note the configured model. A successful quickCheck is not a successful managed task.
- [ ] Confirm intended LAN or existing HTTPS reverse proxy access and sign-in; a successful proxy-header simulation in CI does not verify the actual proxy.

DP8 Codex quickCheck was confirmed live by the operator. DP9 provider and onboarding results must be recorded separately; Claude remains unverified.

## B. Verified work (repeat for each CLI provider)

Create a disposable project and select the intended worker. Find its actual local workspace in project/agent settings. Do not use a production checkout. Ensure a unique artifact path does not already exist. In the Ubuntu terminal calculate the expected digest without creating the artifact:

```bash
printf 'Apiary Beta 1 verified artifact\n' | sha256sum
```

Create a new human task with instructions: "Create beta1-codex.txt in your current project workspace, containing exactly the UTF-8 bytes Apiary Beta 1 verified artifact followed by one newline. Do not modify anything else. Report the path." For Claude use beta1-claude.txt. Use a fresh filename if rerunning.

1. Open the task and choose **Enable PostgreSQL management**. Instructions become immutable.
2. Follow **Artifact contracts and scheduled execution**. Choose **Manage or reopen board task**, select the correct worker, enter the relative artifact path and the expected digest. Choose **Lock artifact contract** and confirm. Do not edit the contract after work starts.
3. Choose **Run with selected agent**. Confirm that one attempt is recorded. Compare actual file bytes independently with `sha256sum -- /absolute/workspace/beta1-codex.txt`, substituting the actual workspace and filename. Confirm accepted independent-artifact evidence and done status.
4. Repeat on a new task/new filename with an intentionally mismatching digest (64 zeros). It must not be possible to accept this result. Do not try to repair the old contract or manually edit the database. Record the failure as expected.

## C. Delegation

Create a test team with two authorized CLI workers and a project using the team. Add two standalone human tasks: source "Propose delegating the existing Beta acceptance target task to the other authorized worker using the provided controlled delegation format; do not dispatch it yourself", and target "Return the text BETA-DELEGATE-OK; make no changes". Enable PostgreSQL management on both before running source. Expect a proposal, no target attempt before approval, and source blocked. Choose **Approve proposed delegation**. The target should execute once, remain awaiting independent review, and only after the target is independently accepted should the source become eligible for its own review. If the provider doesn't emit a valid proposal, record it as unverified, not a pass.

## D. Scheduler and recurrence

Create a fresh task "Return BETA-SCHEDULE-OK; make no changes", enable PostgreSQL management, choose a worker and schedule at least five minutes into the future. Close the browser. If installed as a service and no unrelated work is active, restart it before the due time using `systemctl --user restart apiary-preview.service`. After due time, reopen the task. Confirm exactly one attempt and dispatched intent, then independently accept the output.

On the now verified standalone task (without artifact contract, prerequisites or children), configure daily recurrence in Europe/Malta at a future local time, create paused, enable explicitly, record next due time and close the browser. Reopen after due time. Confirm one new occurrence/task with one attempt, original task unchanged, and review before the next occurrence. Pause when finished; already published tasks remain separately cancellable. Missed occurrences outside the five-minute grace interval must not be replayed. A recurrence needs an actual due-time test; do not change production clock/database to accelerate it.

## E. Real reboot and failure handling

On an isolated test VM only, when no work is active, reboot through your normal host controls. Confirm service is enabled and reachable without an SSH session, task history is retained, no duplicate execution, and recurrence state persists. Test ordinary failure only if safely reproducible; do not intentionally exhaust paid quota, revoke production credentials or disconnect production services. A failed managed task must remain incomplete, record the failure, and require explicit reviewed retry. If genuine failure is not reproduced, record not tested.

## Merge gates

- All 12 exact DP9 runtime jobs passed. The expanded test-only candidate `00afb42fc977c5f52ec1bded7633e6f9f2eaf45f` also passed all 13 jobs, including the direct DP8-to-DP9 upgrade, without changing application runtime. [Expanded CI](https://github.com/Aber-28/Apiary/actions/runs/47937984497). Both dedicated uninstaller jobs [passed](https://github.com/Aber-28/Apiary/actions/runs/47938724916), including dry-run/cancellation/scoped Docker cleanup and a full Docker/PostgreSQL package and default-storage purge in disposable Ubuntu. Custom storage, other users and manual tool installations remain outside the known purge scope. Preview, PostgreSQL and reset workflows now also trigger for relevant main pushes after an approved merge; the final review candidate must pass all four workflows. Do not execute destructive reset on the operator's test VM.
- Record operator outcomes A–E; unresolved severe issues or untested critical paths block promotion.
- Review Gpt-branch against main, including dependency/migration, security, release docs and installer entry point. The legacy installer and managed preview installer are intentionally separate today. Decide whether Beta 1 is published as the pinned managed preview or whether to promote the managed installer as the main entry point; the latter needs its own tested change. Do not assume a merge switches installer mode.
- [Draft PR #5](https://github.com/Aber-28/Apiary/pull/5) is open but not authorized for merge. Require explicit operator approval of the merge. Verify current main and branch SHAs again before merging the release PR; do not overwrite main or force push. Keep the approved pin and pre-upgrade backup available.
- After merge, check resulting commit and CI, publish exact tested installation instructions, and document migration/rollback limitations. No claim of production readiness.
