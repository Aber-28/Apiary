# PostgreSQL-managed tasks

The [PostgreSQL-managed beta](../development/beta-1-release.md) records execution attempts, schedules and verification in PostgreSQL. You can run a task immediately or schedule it. An agent's execution report becomes available for independent review after the attempt finishes.

## Run and verify a task

1. Open **Tasks → New task**. Enter a title and instructions, then choose the project and agent if applicable. Submit the task before starting any work.
2. Open the task and choose **Enable PostgreSQL management** in the **PostgreSQL execution** panel. Confirm activation. Apiary locks the instructions. Activate any linked prerequisites and subtasks first.
3. Choose the **Execution worker** and press **Run with selected agent**. Choose the project lead or an eligible sub-agent from that project. Use **Refresh execution status** if you return to the page later.

![A PostgreSQL-managed task ready to run or schedule](../images/managed-task-ready.png)

4. When you see **Awaiting independent review**, inspect the output or result independently. Enter what you checked in **Independent review notes**, then press **Accept verified result** or **Reject result**. Acceptance moves the task to **Done**.

![The independent review notes and acceptance options](../images/managed-task-review.png)

If a run failed or was interrupted, check the worker, workspace and any external effects before confirming a retry. **Retry with selected agent** creates another attempt. The panel shows the attempt count and the latest outcome.

## Verify an artifact by checksum

1. Before the first attempt or schedule, press **Artifact contracts and scheduled execution** in the task's execution panel.
2. On the page that opens, press **Manage or reopen board task**. Select the intended worker and enter the file path relative to that worker's approved workspace and the expected SHA-256 digest.
3. Use **Lock artifact contract** and confirm. Press **Return to original task**, just above the worker menu, and refresh. Check for **Locked artifact** and **Attempts: 0** before running.
4. After the run, read **Independent artifact check**. Apiary accepts a matching artifact or rejects a mismatch. A successful provider attempt can still produce a rejected artifact.

## Approve a delegation

A managed agent can propose delegation to an authorised project worker for an existing managed task. On the source task, check the target and worker, then press **Approve proposed delegation**. Apiary schedules the target. Open the target and independently verify it when the run finishes. Return to the source, refresh its execution status and review its result after the panel confirms the delegated work was verified.

## Schedule a single run

Choose a worker and a future **Scheduled execution time (local)**, then press **Schedule execution**. Check the displayed worker and time. While the schedule is queued, you can enter a new time and choose **Reschedule queued execution**, or use **Cancel queued execution**. After dispatch, open the task to inspect the attempt and complete independent review.

## Schedule recurring work

From an eligible verified task, go to **Recurring execution**. Choose the worker, **Daily** or **Weekly**, the local time, and an IANA timezone such as `Europe/Malta`. For a weekly schedule, choose the weekday too. Press **Create paused recurrence**, check the settings, then press **Enable recurrence** and confirm the next due time.

Each occurrence gets its own task and needs independent verification. Apiary skips overlapping unfinished runs and does not replay missed ones. If an occurrence fails, inspect the effects before using **Close failed occurrence** to preserve its history and allow future slots. **Pause recurrence** stops future reservations. If an occurrence already has a published task, cancel its queued execution from that task when needed.
