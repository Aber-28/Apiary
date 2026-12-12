# Roadmap

This page shows what has just landed, what is being worked on, and what is planned next. It was last updated on **12 December 2026**, at version **0.106.0-beta.10**.

Plans can change. Nothing below is a promise of a date. For what each released version contains, see the [changelog](https://github.com/Aber-28/Apiary/blob/main/CHANGELOG.md).

## Recently finished

**Managed execution (Beta 1 and Beta 2).** These are tasks run through PostgreSQL. Each one:

- has a recorded attempt,
- can require an exact file with a known checksum,
- can hand work to another agent only with your approval,
- can run once at a set time or on a daily or weekly schedule,
- keeps queued work through a restart and records interrupted attempts for review before retrying.

On Lighthouse, the Codex artifact checks accepted a matching digest and rejected a mismatch. Controlled delegation and one-time execution were verified, including a queued run that dispatched after reboot. The [managed beta build](development/beta-1-release.md) passed the release checks on GitHub.

**Safer upgrades.** A pinned offline upgrade checks a backup before it changes anything. A populated older install was upgraded with no record lost, and a preview can be removed cleanly with `scripts/preview-uninstall.sh`.

**A new look (0.106.0-beta.3):**

- the bee logo,
- bigger, easier-to-read text,
- the daily pages always at the top of the menu,
- everything you set up once in one Settings area,
- a Server chip instead of a row of numbers,
- line icons and gentle motion,
- a bottom tab bar on phones,
- fonts that ship with Apiary.

**Honest messages.** For example, an approval nobody answers is now reported as "nobody answered", not as a connection error. A stored connection test also shows how old it is.

**Getting work finished (December 2026).** "Done" needs evidence, a What's stuck page with `apiary why-blocked`, and a specialist that tries to fix stuck work before you are asked.

## Now (December 2026)

The PostgreSQL-managed beta is merged and ready for the single-owner pilot. The pilot will check live AI workflows and event delivery from a UniFi gateway. The scheduled Lighthouse recurrence is a separate acceptance check.

## Next

**Interface**
- A text-size choice (small, normal, large) next to the spacing choice.
- A command palette: Ctrl+K also jumps to pages and actions, not just search results, with a list of keyboard shortcuts in the Help menu.
- Tasks as a list as well as a board, with filters by project, person and status.
- A tidier project header, with the stage, owner and actions in one row.
- Empty pages that say what to do next, with a button that does it.
- Install Apiary on a phone's home screen as an app.

**Getting work finished**
- More work moves onto managed execution, so "done" always means checked, not just reported.
- When a task is retried, it keeps its own copy of the files and continues from it.

**Running it**
- A documented recovery procedure for an external PostgreSQL server.
- Clear upgrade notes in the app, showing what will change before you press Update.

## Later

- Spending limits that pause work when an AI's usage reaches a level you set, not just a warning.
- Checks that test agent instructions before they are changed (evals).
- More ready-made connections in the Library.

## Not planned

These keep Apiary small and simple:

- Multi-user companies with budgets and org charts.
- Cloud sandboxes.
- A plugin or skills marketplace.

Apiary stays a single, self-hosted app for one person and their own machines.

## Suggesting something

Open an issue on [GitHub](https://github.com/Aber-28/Apiary/issues) and describe what you were trying to do. Real examples help most.
