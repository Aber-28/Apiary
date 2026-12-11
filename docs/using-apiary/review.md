# Review of finished work

This page describes review for ordinary delegated tasks. For PostgreSQL-managed tasks, use the [independent review panel](managed-tasks.md#run-and-verify-a-task).

When a teammate finishes a delegated task, Apiary can ask **another teammate to check it** before the work counts as done.

## How it works

1. The worker finishes and reports back.
2. A reviewer (a different agent, preferably another role) gets its own task with an ID, linked to the original. It answers **PASS** or **CHANGES NEEDED** with notes.
3. On *changes needed*, the notes go back to the worker, who fixes the work. The reviewer checks once more.
4. If the reviewer still has concerns after two rounds, the lead receives the work and a **Done with concerns** report. Ask for another pass if the concerns need to be resolved.

The review rounds are written into the task history, so you can see who asked for what.

## Turning it off

Open **Agents → Templates → Delegation rules**. **Teammates review finished work** is on by default. **Check “done” against evidence** is a separate setting that checks for files, command results or a written answer before an ordinary task closes.
