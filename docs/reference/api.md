# HTTP API

The web interface uses a small JSON API. It is the same API the `apiary` command uses. All write requests must send `Content-Type: application/json`. If a token is set, send it as the `x-apiary-token` header.

| Method and path | Purpose |
| --- | --- |
| `GET /api/state` | Agents, connected AIs, limits, saved agents, version |
| `GET /api/events` | Live updates (Server-Sent Events, including `approval` events) |
| `POST /api/agents` | Create a project. Body: `provider`, `goal`, `name`, `access`, `source`, `base`, `approvals` |
| `GET /api/agents/:id/messages` | Chat history |
| `POST /api/agents/:id/messages` | Send a message. Body: `text`. With `@Name` tags, the tagged agents get it and `tagged` lists them |
| `GET /api/tasks/agents` | Agents a task can be given to (the CEO first) |
| `POST /api/tasks/:id/start` | Send the task to its agent now |
| `GET /api/agents/:id/mentionables` | Who can be tagged from this chat |
| `GET /api/agents/:id/logs` | Terminal log lines |
| `POST /api/agents/:id/stop` | Stop an agent and its team |
| `GET /api/agents/:id/resume` | Command to resume the session in a terminal |
| `POST /api/agents/:id/takeover` | Stop and return the resume command |
| `POST /api/agents/:id/pr` | Push and open a pull request. Body: `title`, `body` |
| `DELETE /api/agents/:id` | Delete an agent and its team |
| `GET /api/agents/:id/diff` | Changes on the agent's branch (for review) |
| `GET /api/approvals` | Pending and recent approval requests |
| `POST /api/approvals/:id/decide` | Answer a request. Body: `decision` (`approve`/`deny`), `note`, `only` (indexes of sub-agents to create) |
| `GET /api/connections` | Connection status (never includes secrets) |
| `PUT /api/connections/:id` | Change method, key/token, model |
| `POST /api/connections/:id/test` | Run a real connection test |
| `GET /api/github/repos?q=` | Your repositories |
| `GET /api/github/branches?repo=owner/name` | Branches of a repository |
| `GET/POST /api/defs`, `PUT/DELETE /api/defs/:id` | Saved agents |
| `GET/PUT /api/settings` | Delegation limits, default for approvals, `defaultProvider`, `onboardingDone` |
| `GET /api/connections/:id/models` | Models to offer as the default (from your account when a key is saved, else suggestions) |
| `GET /api/service`, `POST /api/service` | Status of the auto-start service; body `enabled`, `startNow` |
| `GET /api/chat` | The main chat agent (created on first use) |
| `GET /api/projects/:id/org` | Organisation chart of a project (lead, departments, who reports to whom) |
| `GET /api/agents/:id/files?path=` | List a folder of the project |
| `GET/PUT/DELETE /api/agents/:id/file?path=` | Read (`raw=1` to download), save (body `content`) or delete a project file |
| `GET/POST /api/teams`, `PUT/DELETE /api/teams/:id` | Teams (a lead plus members); `POST /api/agents` accepts `team` |
| `GET/POST /api/memory`, `DELETE /api/memory/:id` | Search (`q`, `agent`, `kind`) and add notes, forget items |
| `GET /api/memory/preview/:agentId?q=` | The MEMORY text an agent would be given |
| `PUT /api/settings` | also accepts `memory` and `reviewWork` (true/false) |



## Setup, accounts and system operations

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/interview` | Next interview question, or the proposed team when done |
| POST | `/api/org` | Create the CEO and team from the interview |
| GET/PUT | `/api/agents/:id/profile` | Read or edit an agent's Markdown profile and name |
| GET | `/api/meetings`, `/api/meetings/:scope/:date` | List and read minutes |
| POST | `/api/meetings/run` | Hold a meeting now |
| GET | `/api/vault` | Vault status, secret names and eligible agents (never values) |
| POST | `/api/vault/init`, `/unlock`, `/lock`, `/secrets` | Create, unlock, lock, add |
| PUT/DELETE | `/api/vault/secrets/:id` | Edit (value, optional username, note), assign, delete |
| GET | `/api/update` | Update status |
| POST | `/api/update/check`, `/api/update/install` | Check (downloads) and install (install answers 202 and runs in the background; `GET /api/update` then returns `progress` with `pct`, `steps`, `log`, `failed`) |
| GET | `/api/tools` | Which AI tools are installed, and the progress of a running install |
| POST | `/api/tools/install` | Install `{tools: ["claude", "codex"]}` for the current user (answers 202; watch `GET /api/tools`) |
| GET | `/api/provider-usage` | Usage as reported by Claude and Codex themselves (cached, refreshed hourly) |
| POST | `/api/provider-usage/refresh` | Refresh now (`{id}` for one AI) |
| PUT | `/api/settings` | includes `updateCheck`: `daily`, `weekly`, `monthly` or `manual` |
| PUT | `/api/projects/:id/stage` | Set `{stage: building\|maintenance\|closed, note}`. Requests to enter Maintenance return `202` and an `approval`. |
| PUT | `/api/projects/:id/owner` | Request a handover with `{agent}`. Returns `202` and an `approval` when the owner would change. |
| POST | `/api/agents/:id/trust` | Set `{level}` from 0 to 5 or send `{inherit: true}` for a project lead to inherit from the owner. |
| GET | `/api/export?vault=0\|1&files=0\|1` | Download everything as a .tar.gz (`&info=1` shows what is included) |
| POST | `/api/import` | Upload an export (`content-type: application/gzip`, header `x-apiary-import: 1`, header `x-vault-passphrase` URL-encoded); Apiary then restarts |
| GET/PUT/DELETE | `/api/projects/:id/plan` | Read, edit or clear a project's phased plan |
| POST | `/api/projects/:id/plan/ask` | Ask the lead to draft a plan |


## Tasks, usage, repositories and tickets

| Method | Path | Purpose |
|---|---|---|
| GET/POST | `/api/tasks` | List the board, add a task (to do or back burner) |
| PUT/DELETE | `/api/tasks/:id` | Move, edit, delete |
| GET | `/api/usage?days=` | Tokens per day, per agent and per AI |
| PUT | `/api/usage/limits` | Set limits per AI |
| GET/POST | `/api/repos` | List, add a repository |
| PUT/DELETE | `/api/repos/:id`, POST `/sync` | Edit who may read, remove, update |
| GET/POST | `/api/tickets` | List, open a ticket |
| POST | `/api/tickets/:id/comment`, `/status` | Reply, close or reopen |
| GET | `/api/agents/:id/model-advice` | Suggested model |
| PUT | `/api/agents/:id/model` | Change the model |

## Sign-in

* `POST /api/login` `{username,password}` sets the session cookie. `POST /api/logout` clears it.
* `GET /api/account` shows whether an account exists. `POST /api/account` `{username,password,current}` creates or changes it. `DELETE /api/account` `{current}` removes it.

## Infrastructure

* `GET /api/infra` lists items. `POST /api/infra` adds one. `PUT /api/infra/:id` updates, `DELETE` removes.
* `POST /api/infra/:id/test` checks reachability. `POST /api/infra/:id/confirm` `{ok}` accepts or rejects a suggestion. `POST /api/infra/:id/answer` `{text}` answers a question.
* `POST /api/infra/:id/discover` runs read-only Discovery on a device that has an SSH login. Returns `{host, detected, added, waiting, known, missing, notes, at, nothing}`. Errors: 400 no login or not an SSH login, 404 unknown device, 409 already running, 423 vault locked, 502 could not connect.
* `GET /api/library` lists the connectors. `POST /api/library/:id/add` `{name, address, port, method, username, auth, secret}` makes the vault login and a linked device. `GET /api/library/icon/:id` returns the icon (fetched once, then kept).

## Factory reset

This endpoint applies to standalone installations.

`POST /api/reset` `{action:"start"}` begins; then `{id, answer}` answers each check in order (YES, YES, a sum). `{action:"cancel"}` cancels. `removeAccount:true` on the last answer also removes the sign-in account.

## Backups and machine usage

* `GET /api/backups` shows settings, status and saved backups. `PUT /api/backups` changes settings. `POST /api/backups/run` makes one now. `GET /api/backups/<file>` downloads one.
* `GET /api/system` returns CPU, memory and disk figures for the local machine.

## Audit log

- `GET /api/audit?q=&kind=&actor=&project=&from=&to=&limit=&offset=` returns `{ total, items: [{ t, kind, actor, project, action, detail }], facets, retentionDays }`, newest first. `kind` can be a comma-separated list. Entries older than 30 days are deleted.

## Health

- `GET /api/health` returns `{ at, level, count, items: [{ id, level, title, problem, fix, link }] }`. `level` is `ok`, `info`, `warn` or `err`.
- `POST /api/health/check` tests the devices and runs every check now, and returns the same shape.

## Telegram alerts

- `GET /api/telegram` returns `{ config, status }` (`status`: enabled, linked, hasToken, vaultLocked, lastError, lastOk, linking). The bot token is never returned.
- `PUT /api/telegram` takes any of `token` (saved to the vault), `enabled`, `events` (`approvals`, `health`, `tasks`) and `longTaskMinutes`.
- `POST /api/telegram/link` starts linking and returns a one-time code to send to the bot. `POST /api/telegram/unlink` removes the chat. `POST /api/telegram/test` sends a test alert.

## Project templates and search

- `GET /api/templates` lists templates. `POST /api/templates` with `{ projectId, name, description }` saves a project as a template and returns it with `removed` (how many specific details were stripped).
- `PUT /api/templates/{id}` edits `name`, `description`, `goal`. `DELETE /api/templates/{id}` removes it.
- `POST /api/templates/{id}/start` with `{ name, provider, cwd }` creates a project with the saved team and plan.
- `GET /api/search?q=` searches projects, team, tasks, devices, templates, past chats and secret names (never values).

## Weekly report

- `GET /api/reports` returns `{ config: { enabled, weekday, time, telegram }, list }`. `PUT /api/reports` changes the settings.
- `POST /api/reports/run` makes a report now. `GET /api/reports/{id}` returns `{ summary: [lines], stats, usage: { thisWeek, lastWeek, changePct, byProvider, topAgents, weeks } }`.

## Runbooks and approval rules

- `GET /api/runbooks` returns `{ items, drafts }`. `POST /api/runbooks` creates a trusted runbook (`title`, `problem`, `steps`, `tags`). `PUT /api/runbooks/{id}` edits it or sets `status` to `trusted` or `draft`. `DELETE` removes it.
- `GET /api/policy` returns `{ rules, kinds, actions }`. `POST /api/policy` with `{ action: allow|ask|deny, kind, project, secret, contains }` adds a rule. `DELETE /api/policy/{id}` removes one.

## Task IDs

Tasks returned by `GET /api/tasks` have `code` (for example `T-0042`), `num`, `parent` (id of the task they are a subtask of), `parentCode`, `subtasks` (`code`, `title`, `status`, `assignee`), `waitingFor` (codes of subtasks still open), and, once done, `closedBy` and `closure` (for example `Closed by Router Rex. Refer to T-0042.`).

## GitHub sign-in

`GET /api/github/login` returns the state: `idle`, `starting`, `waiting` (with `code` and `url`), `done`, `failed` (with `message`) or `cancelled`. `POST` starts the browser sign-in (400 if the GitHub tool is missing), `DELETE` cancels it. The tool can be installed with `POST /api/tools/install` and `{"tools":["gh"]}`.

## Newer endpoints

| Method | Path | Purpose |
|---|---|---|
| PUT | `/api/agents/:id/provider` | Switch an agent to `{provider: claude\|codex}` (starts a fresh conversation, keeps memory) |
| GET | `/api/model-match` | Best AI and model per agent for its role: `{agents: [{id, name, from, to, tier, why, changes, busy}]}`. Changes nothing |
| POST | `/api/model-match` | Apply it for `{ids: [...]}`. Returns `{done, skipped}`. Busy agents are skipped |
| GET | `/api/dashboard` | Dashboard data: needs-you items, offline devices (each with its open `ticket`), project progress (`pct`, `basis`) |
| GET/PUT | `/api/brief` | Morning brief settings and the latest brief (`closed` hides it for today) |
| POST | `/api/brief/run` | Make the morning brief now |
| GET | `/api/refs` | Task, project and device references and internal IPs for links in chat: `{refs, ips}` |
| GET | `/api/tickets` | Tickets, each with `live: {workers, approvals}` (who is working, and the approval ids waiting for you) and `reference` once solved |
| POST | `/api/tickets/:id/comment` | Reply `{text, run?}`. Your line breaks are kept |
| POST | `/api/infra/:id/troubleshoot` | Start troubleshooting (opens a support ticket if the device is down). `/troubleshoot/clear` clears the panel |
| GET | `/api/infra/:id/history` | Outages of a device: the last 14 days and the last 30 days |
| GET | `/api/repomap`, `/repomap/local`, `/repomap/github` | The GitHub repository map. `POST /repomap/local/action` and `/repomap/github/action` run an action |
| GET/POST | `/api/whatsnew`, `/api/whatsnew/seen` | What changed since you last looked |

`POST /api/agents/:id/messages` takes `{text, images, taskId}`; with `taskId` it continues that task instead of opening one.

`GET /api/infra` items carry `ticket` (`{id, num}`) while a support ticket for the device is open. `PUT /api/telegram` also takes `twoWay` (answer from Telegram). Approvals answered with `pick` choose one of the offered secrets.

