# Architecture

Apiary is deliberately small: **Node.js ≥ 20, no dependencies, no build step**.

```text
public/            vanilla JS single-page app (index.html, app.js, style.css)
src/server.js      HTTP + Server-Sent Events, security checks, static files
src/engine.js      agents, chat, delegation loop, git worktrees
src/engine/*.js    parts of the engine kept in their own files: support.js (troubleshooting and tickets),
                   secrets.js (secret requests and leases), meetings.js (team meetings)
src/tickets.js     support tickets, comments and kept references
src/troubleshoot.js  safe repair list and device checks for Troubleshoot
src/telegram.js    Telegram alerts, buttons and two-way chat
src/models.js      which model and which AI suit a role (Best AI for each role)
src/brief.js, report.js  morning brief and weekly report
src/memory.js      memory, kept apart per room (general chat, project, task)
src/safefile.js    reads data files; a damaged file is kept aside and the last good copy is used
src/providers.js   claude/codex CLI runners, API runners, mock
src/connections.js connection settings and tests
src/github.js      gh CLI and REST access
src/git.js         worktree, commit, merge, push helpers
src/service.js     systemd user service (auto-start at login)
src/store.js       JSON state file (mode 0600)
bin/apiary.js      the apiary command
test/run.mjs       runs every test file in its own process; test/*.test.mjs hold one area each (telegram, status, troubleshoot, match, ...)
test/e2e.mjs       end-to-end tests with a mock AI
test/browser.smoke.mjs  real-browser check of the map, tickets and dashboard (CI)
```

## Providers

A provider turns "run this prompt for this agent" into either a **CLI subprocess** (`claude -p --output-format stream-json`, `codex exec --json`) or a **streaming API call**. Each streams text, activity and log lines through callbacks. A `mock` provider makes tests deterministic.

## Delegation

Agents delegate by writing fenced `apiary-spawn` JSON blocks. The engine parses them, creates children, runs them in parallel, merges their branches, and returns the reports as the parent's next message. This is provider-agnostic because it needs only text.

## Approvals

`engine._ask()` records a request, emits an `approval` event and returns a promise that `decide()` resolves. `stop()` cancels open requests. Requests gate sub-agent creation and merges. See [Approvals and review](../using-apiary/approvals.md).

## Agent-to-agent messages

`apiary-send` blocks are routed by `_peerJob()`: the target is resolved by name inside the same project, a `waitingOn` graph rejects waits that would form a cycle, and a per-project counter enforces the message limit. The recipient handles the message as a normal turn in its own queue.

## Git model

One worktree and branch per agent; children branch from their parent; auto-commit after every turn; conflicts abort and are reported; branches survive deletion. See [Branches, worktrees and pull requests](../github/workflow.md).

## State

Everything is in one JSON file written atomically, debounced by 300 ms. In-flight work interrupted by a restart is marked idle.

## How agents report status

Agents end a piece of work with an `apiary-status` block, for example
`{"state":"needs-you","reason":"Reboot the NAS now?","choices":["Yes","Wait"]}`. The state is one of done, working,
blocked or needs-you. Apiary uses it to close or block the task, to resolve a support ticket, and to show answer
buttons in the chat. When an agent leaves the block out, Apiary falls back to reading the start of its reply
("Blocked:", "RESOLVED:" and similar).

## Engine parts

`src/engine/*.js` each export a class whose methods are added to the Engine (`useMethods` at the end of engine.js), so
they use `this` exactly as before. A part imports what it needs itself; `test/structure.test.mjs` fails if a part uses a
name from engine.js without importing it.
