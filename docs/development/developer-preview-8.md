# Developer Preview 8 — approved for controlled personal testing

DP8 is approved for controlled personal testing at exact commit `b166426a3190a5d4177333cecbf51a8e314d3062` on Gpt-branch. Live provider and actual VM acceptance remain outstanding. Historical pending statuses below are superseded by the final release validation.

## First provider integrity candidate

Candidate `b266fbebf6571fb0d7cc581e7351f7cf1702b6fd` changes the real Claude and Codex CLI adapters and text API adapters:

- A non-zero CLI exit cannot be accepted simply because assistant text was streamed earlier. Claude requires a final result without an error; Codex requires a completed turn and rejects a failed turn.
- The Anthropic SSE adapter requires a message stop with normal stop reason; the OpenAI Chat Completions adapter requires a normal stop finish reason and the DONE marker. Truncated or error streams fail even when they already emitted text.
- An empty connection-test response is not a successful connection test.
- PostgreSQL-managed execution does not automatically retry, switch provider, change model or escalate into an invisible new provider turn after a failure. The original managed attempt fails and an explicit subsequent retry is recorded separately. Ordinary legacy chat recovery remains unchanged.
- Partial streamed text may still appear in the terminal/chat; it is not proof of completion. Review side effects before retrying.

## Tests

`test/provider-integrity.mjs` drives the actual adapter code with local executable fixtures and a local SSE HTTP server. No real credentials or external requests are needed. Application CI on Node 20/22 runs this suite. The installed-preview smoke also tests one recorded failed managed attempt, refusal to verify it, and an explicit retry as a distinct attempt. These are protocol fixtures, not a live Claude/Codex login or account test.

At the first check, the new application run 47908650860 was in progress; the exact candidate's [application](https://github.com/Aber-28/Apiary/actions/runs/47908852328), [PostgreSQL](https://github.com/Aber-28/Apiary/actions/runs/47908852269) and [installed-preview](https://github.com/Aber-28/Apiary/actions/runs/47908852306) runs were queued. No new release approval until all pass.

## Remaining work

Check actual provider CLI login, model availability, and one harmless verified deliverable on the user's disposable Ubuntu VM. Test real quota/authentication/network errors when safely possible. Improve failure reasons in the managed task UI and explicit retry confirmation. Verify actual reboot, and preserve the guided installer, uninstaller and DP7 recovery tools. Recurrence remains a separate milestone. Real provider credentials and the user's VM are not accessible to this development session.

## Durable failure review and retry fencing

The initial candidate's application and PostgreSQL CI passed. Both installed-preview browser jobs correctly received HTTP 409 when attempting to accept a failed task without an execution report, but the test mistakenly expected HTTP 200. Commit `4d81e8288f9ad059c2fbc50bd809d44454fd2681` corrects that expectation; its Docker installed-preview job has passed, external mode was still running when checked.

Candidate `43b555f073c35a03dd51b1389c8b05d798996d88` records a bounded failure category as evidence on a managed attempt and displays contextual guidance. Raw provider exception text is not copied into this evidence (the existing agent log still needs appropriate handling). The normal task and diagnostic interfaces request confirmation before retrying. Manual managed run and schedule requests must submit the IDs of the currently failed/interrupted attempt and/or latest interrupted schedule; PostgreSQL checks those IDs while holding the task lock. Requests without required review or with obsolete IDs do not acquire a claim or create a schedule. This is a review acknowledgement, not independent proof that external effects are safe. Existing trusted scheduled dispatch and separately approved delegation continue to use their existing authorization paths; this is not a general-purpose sandbox or a new identity/authorization system. No migration is required.

The new installed-browser regression checks missing/stale review, cancellation, explicit retry, and persistent failure evidence. At the last check, the intermediate UI candidate's PostgreSQL 16/17 jobs had passed; its installed-preview and provider tests were still in progress. The latest transaction-fence candidate is not yet CI-approved. DP7 remains the approved pin. Live provider and actual VM testing remain outstanding.

## Connection readiness and passive provider health

The complete exact-commit retry-fence candidate `43b555f073c35a03dd51b1389c8b05d798996d88` passed [application CI](https://github.com/Aber-28/Apiary/actions/runs/47923685844), [PostgreSQL CI](https://github.com/Aber-28/Apiary/actions/runs/47923685760) and [installed-preview CI](https://github.com/Aber-28/Apiary/actions/runs/47923685926). The earlier failure-reporting UI candidate also passed all three workflows. This verifies the manual retry review fence and failure reporting with fixtures, not a live provider account.

Candidate `cf6a0c70f7ccc389f9d7fe1f17a2357812cb8219` separates installed/configured status from an explicit successful connection test. It retains a timestamp and bounded result category in local state, discards checks after connection settings change, prevents concurrent explicit tests for the same provider, and refuses a test result if the settings changed during the request. The status becomes outdated after 24 hours. Test responses do not reproduce arbitrary provider reply/error text. Both Node jobs in [application CI](https://github.com/Aber-28/Apiary/actions/runs/47924214246) passed, including adapter and readiness regression tests; its browser job was still in progress at the last check.

Candidate `9d543a9a1752b1dc28aaee5c50549f582c113018` also surfaces recent failed explicit tests on Health, avoids duplicate newer task-authentication warnings, and makes sidebar indicators consistent with the Connections page. The health evaluation itself does not send AI prompts. It does not assert current availability, prevent all attempts when a test is stale, or prove that every agent-specific model works. Explicit tests can consume quota; they are operator-initiated outside the existing onboarding flow. The new health tests are committed but not yet verified by CI. DP7 remains the approved release until the next exact runtime candidate is checked. Real-provider credentials and the actual Ubuntu VM remain outside the session's access.

## Final release approval

Exact installation pin: `b166426a3190a5d4177333cecbf51a8e314d3062`.

All three workflows passed at this exact commit: [application CI](https://github.com/Aber-28/Apiary/actions/runs/47925758954), [PostgreSQL 16/17](https://github.com/Aber-28/Apiary/actions/runs/47925759214) and [all six installed-preview jobs](https://github.com/Aber-28/Apiary/actions/runs/47925758959).

Before upgrading, take a coordinated stopped VM/database backup. For existing external PostgreSQL, back up that database separately. Stop foreground Apiary first; the guided installer requests permission to stop an existing managed service. Use your normal Ubuntu account, not root. The full uninstaller is not required for an upgrade.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/b166426a3190a5d4177333cecbf51a8e314d3062/install-preview.sh | APIARY_PREVIEW_COMMIT=b166426a3190a5d4177333cecbf51a8e314d3062 bash'
```

This supersedes DP7 as the approved personal-test pin. No live provider account or actual VM reboot is claimed verified. DP9 remains development-only until its own tests pass. No merge into main before the agreed acceptance criteria.
