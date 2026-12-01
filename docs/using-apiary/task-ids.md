# Task IDs and handovers

Every piece of work in Apiary has a task with its own **ID**, such as **T-0042**. IDs are unique and counted up: an ID is never reused, even if a task is deleted. Tasks from before this feature were numbered oldest first.

## How work becomes a task

- When you ask an agent for something in a chat, a task is opened for that agent and shows on the Tasks page (labelled *chat*).
- Tasks you create, tickets and the goal of a new project are tasks too.
- When the agent finishes, it closes its own task.

## Handing work over

If the agent that received a task is not the right one, it hands the work to the proper agent (or a sub-agent). Apiary then:

1. opens a **subtask** with its own ID, linked to the first task ("Subtask of T-0042"), assigned to the proper agent;
2. keeps the first task open, showing **Waiting for T-0043** until the subtask is closed;
3. lets the proper agent do the work and **close the subtask**, which records **"Closed by Router Rex. Refer to T-0042."**;
4. gives the result, with the subtask ID, back to the first agent, which continues, or finishes and closes its own task ("Closed by Captain Atlas. Refer to T-0043.").

If the proper agent cannot finish, the subtask is marked Blocked (it is not closed) and the first agent is told.

Every task that is closed, by an agent, by Apiary on an agent's behalf or by you, records who closed it and which task to refer to. It shows in green on the task card and in the task's history. Quick pre-checks that teammates give before a job starts are opinions, not tasks.

Task IDs are searchable in [global search](global-search.md), and opening, handing over and closing a task are recorded in the [Audit log](audit-log.md).

## IDs show as status chips

Wherever an ID is quoted (chat, task messages, reports) it becomes a small chip: the ID with an icon beside it. Hover to see the name and the status; click to open it. A secret shows its name only, never its value.

| Chip | Meaning |
| --- | --- |
| Green ✓ | Done (or approved, resolved) |
| Red ⛔ | Blocked (or an approval you blocked) |
| Orange ⏳ | In progress |
| Purple ✋ | Waiting (for a subtask, or for your approval) |
| Grey ○ | To do |
| Grey 💤 | Back burner |
| Grey ⊘, struck through | Cancelled or expired |
| Grey 🔑 | A secret |

Every kind of item has its own prefix: **T-** tasks, **TK-** support tickets, **AP-** approvals, **SC-** secrets. Chips update by themselves, so an ID quoted last week turns green when the task is finished. An ID that does not exist stays plain text.

## One task stays one task

Starting a task, asking the agent to carry on, and sending a message from the task page all continue the same task, with the same code. A new chat request still opens a new task. A teammate's reply stays with the task the question came from. Giving the same job to the same person again, for example after a failure, reuses its task, but a job given again after the task was finished is new work.

A task is only closed when the agent says it is done or you close it. If the agent's reply says the work is stuck, the task becomes Blocked with the reason. A task with unfinished subtasks stays open.
