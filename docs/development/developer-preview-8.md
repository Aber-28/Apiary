# Developer Preview 8 — in development

DP7 remains the approved personal-test release at `81b90d541c4ef020b09b2c1d33697b953460356b`. DP8 is not approved. Stay on Gpt-branch.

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
