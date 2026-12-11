# When a task gets blocked

A blocked task always tells you, in plain words, three things: **what happened**, **what Apiary already tried**, and **what you can do**, as numbered steps. Open the task (or the Needs you list) to see them.

## Recovery for ordinary tasks

For managed work, use the [PostgreSQL execution panel](managed-tasks.md#run-and-verify-a-task) to review failures and retries.

1. **Handles interrupted work after a restart.** In-progress chat and delegated tasks go to **Needs you** so you can check what happened before restarting them. Other ordinary tasks can resume up to twice. If they still cannot finish, they also go to **Needs you**.
2. **Objections are not stop signs.** When a teammate's pre-check says BLOCK for a reason that is not about safety, the work goes ahead and the concern is passed to the worker and noted on the task. Real safety reasons (deleting data, secrets, production systems, security) still stop and ask you.
3. **Finished work is kept.** If a reviewer is still not happy after two rounds, the task is marked done with the concerns written on it, rather than thrown away as failed.
4. **Uses the reported state and checks for active work.** A helper can report whether it is done, working, blocked or needs you. If an unfinished chat or delegated task has no queued or running work, it goes to **Needs you** with a reason. The evidence check below can hold a reported completion open.
5. **Tries a different way.** After the usual retries, a helper that failed for an unclear reason is asked to find another approach, using the most capable model. Turn this off or up under **Agents → Templates → Delegation rules** (*Try a different way*, 0 to 3, default 1).
6. **Hands it to the other AI.** See [Retries and recovery](recovery.md).
7. **Lets a specialist fix it first.** When a task gets stuck for a reason that is not yours to answer, the strongest model has one go at it before it is put to you. It looks for the real cause (the files, the history, the error), fixes what is safe to fix and finishes the task, or comes back with exactly what it needs from you. It never deletes data or changes secrets to make something pass. Reasons only you can deal with (an approval, a password or sign-in, the vault, a decision) skip this step and come straight to you. Turn it off under **Agents → Templates → Delegation rules** (*Let a specialist fix stuck work before asking me*).

Only then does it **ask you**.

## "Done" needs evidence

Before Apiary closes a task, it looks for something to show for it:

- **files changed** in the workspace while the agent worked,
- **commands it ran** that change something (looking around with `ls` or `cat` does not count), or
- **a full written answer**, for research and questions (about 40 words or more).

Files the agent says it made or changed must really be there. If there is nothing to show, or a named file is missing, the agent is asked once to finish or to say what it did and how to check it. If there is still nothing, the task is marked stuck with the reason *Finished without evidence*, and the specialist step above gets a go.

The task page shows what was found in an **Evidence** box: the files, the commands (open the list to read them) and when it was checked. If the agent says the tests passed, the box says so, and that Apiary did not run them itself.

Turn this off under **Agents → Templates → Delegation rules** (*Check "done" against evidence*). Tasks run through managed execution (PostgreSQL) have their own, stricter check and are not affected.

## What's stuck

Open **What's stuck** in the menu (the red number is how many tasks are stuck). It lists, in one place:

- every stuck task, with what happened, what was already tried and the numbered steps to fix it,
- tasks a specialist is fixing right now,
- tasks that have not moved for 6 hours while nobody is working on them,
- how many approvals are waiting for you.

They are grouped by cause, so ten tasks stuck because an AI is signed out show up as one problem with one fix.

From a terminal, `apiary why-blocked` prints the same counts and causes, with no task titles or content, so you can share it when reporting a problem.

## What the help says

Apiary knows about 15 common causes (usage limit, signed out, locked vault, no disk space, no permission, no internet, overloaded AI, model gone, combine conflict, waiting for you, and more) and gives exact steps for each, without error codes. For a cause it does not know, it asks the AI once, at the moment the task is blocked, to explain it in plain words and suggest steps. If it is not sure, it says so.
