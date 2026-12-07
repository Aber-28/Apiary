# Developer Preview 2 — managed board tasks and guided installation

## Verified baseline

The [managed-task smoke suite](https://github.com/Aber-28/Apiary/actions/runs/47869990301) passed both database modes. The [restart suite at f4d133a](https://github.com/Aber-28/Apiary/actions/runs/47870968933) additionally installed the exact commit, verified normal board completion, corrupted the cached JSON status offline, rejected startup with no database, restarted and reconciled to PostgreSQL, and rejected legacy start/cancel/status/chat bypasses. Both Docker and external PostgreSQL logs explicitly report restart success. This is mock-provider CI, not a live Claude/Codex login or execution test.

## Release gate

Deliver one copy-and-paste command on a supported Ubuntu test VM, with no separate prerequisite checklist. Run as the normal user; request sudo only for missing system packages/Docker. Bootstrap curl if absent, download the exact tested installer commit, and pin the checkout to the same Gpt-branch commit. Use shell pipefail. Never silently fall back to main or downgrade existing data.

The installer must detect and offer missing packages; provision a local PostgreSQL 16 Docker database or prompt for a dedicated external connection URL; preserve existing configuration; prompt for a new web username and hidden password on an interactive terminal; retain existing login and provider credentials; validate the database; launch loopback HTTP and display browser/onboarding/SSH tunnel instructions. No automatic deletion of normal Apiary or preview data. The ordinary systemd service and automatic update mechanism must not be changed by the preview.

The unattended installer/restart CI has passed; the [new PTY-based guided prompt workflow](https://github.com/Aber-28/Apiary/actions/runs/47871411821) is the next release gate. It tests actual terminal input, hidden URL/password, private credential files, login protection, authenticated health and service isolation. CI runners already have prerequisites: exercise the missing-package and sudo paths on a clean disposable Ubuntu VM before calling those paths verified. Do not publish a new recommended install command until the relevant exact-commit CI is green.

## Usage and limits

Keep the installation terminal open. Configure AI accounts through the existing browser onboarding (provider-specific sign-in or authorization remains a user action). Open a standalone not-started human task without attachments, project/subtask membership or prerequisites, and choose Manage in PostgreSQL. Once activated, ordinary start/edit/cancel/finish paths are disabled. The PostgreSQL execution page handles actual agent invocation and human review. PostgreSQL is authoritative for the linked task's execution status; JSON retains task metadata and a projected status. Failed attempts require an explicit retry. Existing simulation copies do not grant completion authority.

This is single-owner personal testing, not production isolation. Other tasks are still legacy; dependencies, projects, attachments and agent delegation need further integration. No production-grade credential isolation or backup/restore guarantees. Do not attach sensitive infrastructure or use a production database. Live provider sign-in and execution still need real-machine testing. No merge into main.
