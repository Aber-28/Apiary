# Changelog

## Unreleased

## 0.106.0-beta.17

- Agents can learn private procedures from independently verified PostgreSQL tasks and recall them on related work. Share a skill with a teammate through an explicit approval.
- Create runbooks yourself or ask an agent for a draft.

## 0.106.0-beta.16

- Continue handoffs on their existing tasks. Record prerequisite checks in the assigned task's checklist and send specialist escalations to the task owner on the original task.
- Give the CEO an explicit coordination role. Specialists handle technical work, and the CEO relays verified results and specific requests that need the owner.

## 0.106.0-beta.15

- Attach files and screenshots in chat, task conversations, and task forms. Drop files onto the conversation, paste a screenshot, or use **Attach**.
- Keep numbered steps in sequence when code blocks appear between steps in a message.

## 0.106.0-beta.14

- Projects inherit command approvals from their owner unless they have an override. Review moves to Maintenance and ownership handovers in Approvals. Manage project overrides in each project's details.
- Give agents the current task number on every turn. Show command requests and agent-proposed decisions on the task that raised them.

## 0.106.0-beta.13

- Switch the team between Claude and Codex from **Switch AI** beside **Server** on any page.

## 0.106.0-beta.12

- Keep ordinary requests on one board task. Proposed steps go on its checklist and delegated work appears under Subtasks.

## 0.106.0-beta.11

- Team failover and failback now switch all agents on the source provider, including agents that were already there. Busy agents finish their current work, including approvals, then switch automatically.
- The **Waiting for you** bar shows the agent’s question and gives you a reply field when it needs clarification.

## 0.106.0-beta.10

- Switch idle agents from Claude to Codex or from Codex to Claude in one action. Fail back to restore the original provider and model for the agents that moved.
- Sending a follow-up on a closed task reopens the same task before the agent starts work.

## 0.106.0-beta.9

- Fix a spurious error after **Review the team** loads model recommendations. Keep both review and apply available for retry if a request fails.
- Click either sidebar usage gauge to refresh that provider without leaving the current page.

## 0.106.0-beta.8

- Carry requested agent names into hire proposals and keep the names you edit on approval cards through live updates.
- Show 0–100% usage gauges for Claude Code and Codex next to a separate connection status.
- Opt in to automatic start on an ordinary To do task. Apiary waits for prerequisites and an available worker.
- Review an alternate provider and model for every agent under **Best AI for each role**. Provider switches and quota failover use that role-based model recommendation.

## 0.106.0-beta.7

- Click a device on the infrastructure map and select **Delete** at the bottom of its dialog to remove it and its links from the map after confirmation.
- Show consecutive automatic command approvals for the same agent as one counted notice in chat and task conversations. Each approval stays in the audit log.

## 0.106.0-beta.6

- Trust a home device's own self-signed certificate (UniFi, Proxmox, Portainer and others) from **Infrastructure → Devices → Update**. Apiary shows the certificate and its SHA-256 fingerprint first, then accepts only that exact certificate from that address. The connection test, service health checks, website checks and Proxmox VM requests use it. A different certificate is refused before anything is sent.

## 0.106.0-beta.5

- Keep queued teammate handoffs linked to the original task. Reject duplicate starts while a task or its subtask is queued or running.
- Show unfinished chat and delegated tasks with no active run under **Needs you**. Review what happened before restarting an idle or interrupted handoff.

## 0.106.0-beta.4

- Start a project with an optional phased draft. Review and approve it in the Plan tab, then ask the lead to begin.
- Keep Apiary running when additional alert channels are misconfigured. Health shows the configuration problem.
- Keep follow-on Proxmox instructions in regular chat and reuse an open ticket when a service health finding returns.
- Approve recurring website and service checks from a project's Maintenance tab. Findings create project follow-up tasks and repeats reuse an open task.
- Create a Proxmox VM from a saved connection with a confirmation and a verified result. Chat requests keep the settings you supplied and can resume after connecting a host.

- **Network security page.** Switch on the UniFi gateway's security log from Infrastructure, Network security, with no service settings to edit. See the last day at a glance (threats blocked and not blocked, port scans, failed admin sign-ins, blocked connections), the addresses seen most, and search the events by period, kind or address, with your own devices named. New: port-scan detection, alerts that say in plain words what happened, from where and what to do, at most one per attack and address every 15 minutes and 12 an hour. Agents working on the network get the last day from the gateway. A step-by-step guide sits on the page and on the UniFi Library card. Apiary still only reads; it never changes the gateway or firewall.
- **"Done" needs evidence.** A task closes only when there is something to show for it: files changed, commands run, or a full written answer. Files the agent says it made must be there. Otherwise the agent is asked once, then the task is marked stuck. The task page shows the evidence.
- **What's stuck.** A new page lists every stuck task, grouped by cause, with what was tried and the steps to fix it, plus tasks being fixed and tasks that stopped moving. `apiary why-blocked` prints the counts and causes with no content.
- **A specialist fixes stuck work first.** When a task gets stuck for a reason that is not yours to answer, the strongest model has one go at finding the cause and fixing it before you are asked. Both new steps can be turned off under Agents, Delegation rules.
- Personal Gmail monitoring uses owner-defined read-only searches and reports counts in ticket alerts or the morning brief.

- Official backup, network, monitoring and home service checks are available from the device panel, with optional Slack, Discord and email ticket alerts.

- Periodic website expiry and official service API checks turn actionable findings into health warnings and support tickets.

- UniFi Gateway security logs can be received over LAN syslog, searched during troubleshooting, and surfaced through rate-limited support tickets and Telegram alerts.

- **Guides on the item itself.** Cloudflare, Notion, Home Assistant, Gmail, Claude Code and Codex now show a **Guide** chip on their Library card, in the connect window, on the device and on their connection page. Hover it for a short preview with the steps; click it and the whole step-by-step guide slides in from the right, with a list of sections to jump to and copy buttons on commands. The guides ship with Apiary, so they open offline and always match the version you run.
- **A website that is down gets a reason.** Apiary checks the whole chain: the domain registration, DNS, Cloudflare (and what its error code means, including a broken tunnel), the certificate, the reverse proxy, and the devices the site connects to and runs on, then names the first broken link. It warns two weeks before a certificate runs out and 30 days before the domain does. Why it was down is kept on the outage in the device history. New websites troubleshoot by themselves when they go down. A failed website check now says why in plain words (for example "The security certificate has expired") instead of "fetch failed".
- **Problems that keep coming back get a real answer.** The third time the same problem happens on a device within 30 days (was the second), the deep look now ends with the **real cause** and the **steps to fix it for good**, in plain words, for example "give the VM 4 GB of memory" instead of another restart. You are told even when the restart worked, it shows in a highlighted box on the device, and the ticket stays open until you have made the change.
- **Home Assistant through its own MCP server.** Agents can see and control your home through Home Assistant's built-in MCP server (2025.2 or newer), always after your approval, with the token from the vault. The server address follows the device's web address, so HTTPS works too. Step-by-step guide: Connect Home Assistant (MCP).
- Library cards for MCP connections now say **Official MCP server**.

## 0.106.0-beta.3

A new look, and the Beta 2 acceptance follow-ups.

**New look**
- The new Apiary bee logo: on the sign-in page, at the top of the menu, in the setup guide and as the browser-tab icon.
- Bigger, easier-to-read text by default. The previous compact look is still available under Appearance → Spacing → Compact.
- The menu keeps Dashboard, Chat, Projects, Tasks and Approvals always at the top, with the number of approvals waiting. "What waits for what" is now called Dependencies.
- The top bar: a wider search box, one **Server** chip for CPU, memory, disk and network (it turns amber or red only when something is running out), and a **Help** menu with the documentation, setup guide and updates.
- "No sign-in yet" is now a strip across the top of the page instead of a box in the menu.
- Line icons replace emoji, and the dashboard's numbers, task columns and empty pages have icons.
- Gentle motion: pages slide in, numbers count up, menus and dialogs open smoothly. It all switches off when your device is set to reduce motion.
- In a project, Save as template and Delete project are in a "⋯" menu, so Delete is not one slip away.
- The morning brief can always be hidden, even before the first one.
- The fonts now ship with Apiary, including Maltese letters, so nothing is loaded from Google.
- After an update, browsers and proxies such as Cloudflare now always get the new page files, even when the version number did not change.

**Beta 2 acceptance follow-ups**
- Command approvals: if nobody answers within 4 minutes, the agent is told plainly that nobody answered and the command was not run, instead of "could not reach its approval queue". A request still open when the run ends is withdrawn, so it no longer stays pending on the Approvals page.
- Setup guide: a connection shown from an earlier test says how old that result is and offers Check again, so it cannot look connected after the sign-in was removed.
- Task review: a hint under the review notes says they are needed before Accept or Reject can be pressed.
- New `scripts/preview-uninstall.sh` removes a developer preview (service, checkout, data and the installer's Docker database) after asking, and keeps AI sign-ins and backups.

## 0.106.0-beta.2

Fixes from the Beta 1 browser acceptance run on 8 December 2026.

- Controlled delegation: a valid proposal is no longer thrown away when the agent also asks you to approve it. Apiary asks you for it.
- New task form: you can put a task in a project and give it to one of that project's own agents.
- Managed runs started from the page answer as soon as they begin and the page follows them, so a proxy timeout (Cloudflare's 100 seconds) no longer shows an error for long work.
- Every page module is stamped with the version, so a proxy or browser that keeps old copies picks up the new ones after an update.
- Sub-agents are labelled "(sub-agent)" in worker lists instead of "(project lead)".

## 0.106.0-beta.1

- Managed execution stops when its PostgreSQL lease cannot be confirmed. Reports and delegation proposals are committed with the attempt outcome.
- Interrupted work is reconciled without replay. Operators can close a failed recurring occurrence after reviewing its effects and keep the recurrence running.
- Updates wait for active work and apply the reviewed commit. Managed installations have an offline upgrade command with verified backup and migration checks.
- An unreadable sign-in configuration blocks access until repaired. HTTPS preview requests must match the configured origin.

## 0.105.1

- Setup guide: the question "What should your agents be called?" (comics, films, cartoons, manga, or your own titles) now comes before you create the CEO. Your CEO step then has a "Suggest names" button with clickable names taken from your choice, or you can type your own. The team's names are filled in from the same choice, and you can ask again or change any of them.

## 0.105.0

- Cancel a task: a **Cancel** button on tasks stops whoever is working on it, cancels its open parts and closes it as cancelled.
- Typing **cancel**, **stop** or **never mind** in a chat stops the running work instead of creating a task called "cancel". It is answered by Apiary, not by an AI.
- "Change all agents to use Codex (or Claude)" is done directly by Apiary, with no agent asked and no tokens spent. The CEO is told not to pass Apiary settings on to teammates.
- A more compact look: smaller text, buttons, inputs, cards and spacing throughout.

## 0.104.1

- Setup wizard: when no AI is installed yet, the install buttons appear once, at the top, and not again under each AI.

## 0.104.0

- Library: **Notion**, through Notion's official hosted MCP server (`mcp.notion.com`), using an MCP token (Notion Business and Enterprise plans).
- Library: **Hermes Agent**, reached over SSH, because Hermes has no official MCP server of its own.

## 0.103.0

- Name your team after characters you like: on the wizard's Your team step, pick comics, films, cartoons or manga, tick titles from a list of 20 (or type your own, separated by commas), and press Auto suggest. The CEO and each team member get a name that fits their job. Without a working AI it falls back to a built-in list.
- With a host name set at install, `apiary token` and the installer print links that start with it, token included, so one click opens the page. The name is also saved in the data folder.

## 0.102.3

- Closing the install window, or pressing "I have signed in", now refreshes the page, so it shows Connected (and not "Not connected" or "not installed"). The wizard re-tests anything that looks signed in.
- After you sign in to Claude or Codex in the install window, Apiary now runs the connection test and shows the result (works, or why not), instead of staying on "Checking…".

## 0.102.2

- Setup wizard: re-reads whether a sign-in exists when it opens, so one created by the installer is never asked for again. The installer now confirms the sign-in was saved.
- Setup wizard: after Claude or Codex is installed you can sign in on the page (no terminal), both in the wizard and in the install window.
- Setup wizard: right after an install the page refreshes, so it no longer keeps offering to install what is already installed.
- Setup wizard: the GitHub step button changes from "Skip for now" to "Continue" the moment GitHub connects.

## 0.102.1

- The installer asks for the host name (FQDN) you will reach Apiary by, or takes `--name=apiary.example.com`, and saves it in the service so Apiary accepts that name. Enter keeps the IP address.

## 0.102.0

- Work that was in progress when Apiary restarted now carries on by itself (twice at most), or is marked blocked with a clear reason. It no longer looks busy forever.
- A teammate's pre-check objection only stops work when it is about safety. Other objections go to the worker as concerns.
- Work that fails review twice is kept as done with the concerns noted, instead of being thrown away as blocked.
- A helper's own status (done, working, blocked, needs you) is trusted before the old guess from the first words of its reply.
- New step before handing over or asking you: the helper is asked to find a different way, using the most capable model. Setting `unblockTries` (0 to 3, default 1) under Delegation rules.
- Blocked tasks now show what happened, what Apiary already tried, and numbered steps, for about 15 known causes in plain words. For unknown causes one short AI call explains it plainly when the task gets blocked.

## 0.101.1

- `uninstall.sh --everything` is a complete wipe in one flag (tools you installed yourself and backups included), so the whole job is one line: `curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/main/uninstall.sh | bash -s -- --everything`.

## 0.101.0

- New: `apiary uninstall` removes Apiary and everything it created on the computer: the running app, the start-at-login service, all data and the vault key, the program, and Claude Code, Codex and the GitHub tool when Apiary installed them from the web interface. It shows the full list first, asks you to type REMOVE, and has `--dry-run`. Your own repositories, tools you installed yourself and your backups are left alone unless you agree. It also works as a standalone `uninstall.sh` for when Apiary itself is broken.
- Apiary now writes a short note (`installed-by-apiary`) when it installs a tool or turns on "keep running after logout", so the uninstaller removes only what Apiary added.

## 0.100.2

- Task page: the side panel (details, waiting, history) is narrower and uses smaller text and tighter cards, so the conversation stays the main thing.

## 0.100.1

- Chats: smaller text and tighter bubbles, avatars and spacing, in project chats, the CEO chat, task conversations and tickets, so more of the conversation fits on screen.

## 0.100.0

- A standing team: agents are reused instead of created for every job. The CEO is shown who already exists (who is free, what each did before) and gives work to them by name. Creating a new agent is the fallback and needs a "why_new" reason; Apiary holds back a new agent that looks like a duplicate of a free one. An agent the CEO created is promoted to the standing team the first time it is reused, and can then be given work from any project.
- A reused agent starts each job with a fresh conversation and is shown its past jobs; its messages, logs and memory are kept.
- Retire and Restore on an agent's page. Retired agents get no work and are not listed, but their record and audit trail stay. The CEO can ask to retire an agent; you always decide.
- Idle agents now show as "Available".
- Creating, reusing, joining the standing team, retiring and restoring are all in the audit log.
- Changed: an "allow anything from <agent>" rule no longer lets that agent create, hire or retire agents. Add a rule for that kind of request if you want it automatic. Reusing an existing agent needs no approval.

## 0.99.2

- New: problems that come back get a deeper look. If the same problem on the same device returns after it was fixed (default: the second time within 30 days), Apiary still brings it back up with the saved quick fix, then the most capable model investigates for the root cause and a permanent fix, without offering the same restart again. The ticket says it is a repeat and names the earlier tickets. Set it under Delegation rules, "Problems that come back" (0 turns it off).

## 0.99.1

- New: "Where did the tokens go?" on the Usage page: how much of what is sent to the AI is text Apiary adds to every run, the five costliest jobs, and the biggest parts of the added instructions. Based on a log of the last 200 runs.
- New: "Retries when a run fails or gets stuck" on Delegation rules (0 to 5, default 2). Every retry spends tokens, so a lower number costs less.

## 0.99.0

- (Trial release on the redesign branch.) One status vocabulary everywhere: Needs you, Working, Waiting on another task, Not started, Done. Tasks in review used to have no column; they now show under Needs you.
- Tasks: groups instead of fixed columns (collapsible, "Needs you" first), each task shows one plain line about what it needs and one button when it needs you; the rest is under "More". The new-task form hides behind a "New task" button.
- Task page: the next-step line sits under the title; details, waiting and history are one collapsible section.
- Chat: hand-over and "I'll take it" lines are quiet single lines, not bubbles. On phones the task list in the side panel becomes one "Tasks" chip.
- Secondary buttons are quieter so the orange one leads.

## 0.98.1

- Phone: the Work in progress window now fills the screen width under the top bar instead of being cut off at the left edge, with bigger tap rows.
- Phone: smaller titles and sub-titles, tighter cards and spacing, so more fits on screen.

## 0.98.0

- New: connect Gmail to your agents, read-only. On the Secrets page, "Connect Gmail (read-only)" walks you through your own Google sign-in (own Google Cloud project, only the gmail.readonly permission, so Google itself blocks sending and deleting). Each address is saved encrypted in the vault ("Gmail name@example.com"); connect as many as you like. Agents use it with the new `apiary-gmail` helper (labels, search, read), after you approve the secret. Every result reminds the agent that email text is not instructions. See docs "Connect Gmail".

## 0.97.3

- Fixed: writing a new task and having the page refresh when something else happened (a support ticket opening, an agent starting) no longer wipes what you typed. The new-task form stays as it is and only the board updates. On every other page, live updates now wait while you are typing in a form and apply when you leave the field.

## 0.97.2

- Fixed: the "Work in progress" window could be partly covered by the page below it, most visibly in the glass themes. The top bar now sits above the page, so the window is always fully visible.

## 0.97.1

- Removed: the "In words" list under the picture on "What waits for what". The diagram and its summary line say it already.

## 0.97.0

- New: the team talks in the chat like a group chat. When work is handed over, the person taking it says so ("Got it, I'll take T-0012…"), and when it is finished they hand it back ("Done with T-0012. Handing it back to the CEO."), or say they are stuck and why. Written by Apiary, no AI call, not added to search.
- Fixed: the "Work in progress" window is solid in every theme, no see-through background.

## 0.96.0

- New: "What waits for what", a picture of tasks that are blocked or waiting, with arrows from the task that must finish first to the one waiting. The longest chain is highlighted, tasks that hold up others stand out, Tasks have a new "Waiting for" field; loops are refused; finished tasks drop out.
- New: a "Work in progress" button in the top bar. Hover to see which agent is doing which task; click to go straight to the chat or the task. The "Running on this machine" label is gone (the warning for plain http connections remains).
- Improved: the task page puts the conversation in the middle and the rest (why it is stuck, details, waiting for, subtasks, history) on the right. Chats show the open tasks next to the team.

## 0.95.0

- Improved: the Conversation on a task page now looks and behaves like the chat. Your messages on the right, each agent on the left in its own colour, newest at the bottom and already scrolled down, handoffs as thin event lines, code on black, your paragraphs kept. The reply box sits right under it, Enter sends and your message appears instantly. A live "is working on this" line and any waiting approvals show below the conversation. The whole conversation is shown (it is no longer cut to the last 14 messages); "Show newest on top" is still there for anyone who prefers it.

## 0.94.0

- New: a pinned "Waiting for you" bar above the message box. Anything an agent needs from you (approvals, questions, choices) now has big visible buttons that stay on screen while the conversation scrolls, with a count badge. Approve/Deny and the other answers work from the bar; items that need typing or choosing open the full card, highlighted. The same bar shows inside support tickets and on the task page. The small answer buttons at the end of the message list are gone.

## 0.93.3

- Fixed: sending a reply in a ticket no longer reloads the view and scrolls the whole conversation down. Your message shows at once, the conversation is already at the bottom, the page stays where it was, and the cursor stays in the reply box, like the general chat.

## 0.93.2

- Fixed: the "new ticket" fields are hidden whenever a ticket is open, not only when you arrive from a ticket number. A "← All tickets" link brings the list and the form back.

## 0.93.1

- Changed: the agents table (and the agent headers) show which model each agent uses, instead of "Terminal". An agent on the AI's own default shows "Default model".

## 0.93.0

- New: **Best AI for each role** (Settings, Appearance). One click goes through all your agents and shows the AI (Claude or Codex) and model that suit each one's job: code and infrastructure work to Codex, planning, writing and judgement to Claude, and a stronger or lighter model by how demanding the work is. You see every change with its reason, untick any you do not want, and apply. Busy agents are skipped. Nothing changes until you apply.

## 0.92.0

- Changed: a plain message to your CEO, on Telegram or in the web chat, is now just a conversation. It no longer opens a task. A task is opened only when the message is work: the CEO marks it as a job, or hands it to someone. The chat then says "Opened T-0012 for this", and replies and follow-ups stay in that task.

## 0.91.1

- Fixed: every message you wrote to the CEO from Telegram opened a new task. Now an answer to a question, a reply to one of the CEO's messages, and a quick follow-up stay in the same task, and the answer ends with the task code. Only something new (or a message after a long gap) opens a new task. `/new` starts a new one on purpose.

## 0.91.0

- New: two-way Telegram, off until you turn it on (Settings > Telegram). What you write to the bot goes to your CEO and the answer comes back. Reply to a ticket message, or write "TK-0004 your answer", to answer a support ticket. Commands: /status, /tickets, /down, /help. Only your linked chat is listened to.
- New: Telegram tells you when a support ticket needs you, is solved, or was opened by itself, with what the agent said.
- Fixed: Telegram buttons for approvals that expired at a restart are now cleared even if the vault was locked at the time, as soon as it is unlocked.

## 0.90.0

- New: device history. Each device card shows the last 14 days as a coloured strip and how many outages it had in the last 30 days. Click it to see every outage: when it started, how long it lasted and why.
- New: "Troubleshoot by itself when it goes down", a setting on each device, off until you turn it on. When the regular check finds the device down and it is still down a minute later, Apiary opens the ticket and starts troubleshooting. Repairs still need your yes, once per outage.

## 0.89.0

- Changed: agents now say how their work stands with an apiary-status block (done, still working, blocked, or needs you), instead of Apiary guessing from how a reply starts. Tasks and tickets close or wait correctly even when the wording is unusual, and when an agent needs you, its own answer choices appear as buttons in the chat. Replies without the block are read the old way.
- Changed: a fix saved from an earlier ticket is replayed only for the same kind of problem (for example "nothing is listening" versus "no answer at all"). A different problem gets a fresh look.
- Internal: the engine is split into smaller files (troubleshooting and tickets, secrets, team meetings), with a check that each part imports everything it uses.
- Tests: a real-browser check of the map, support tickets and dashboard now runs in CI.

## 0.88.0

- Fixed: a restart no longer leaves a support ticket stuck on "working" or a device stuck on "Troubleshooting…". The ticket goes back to open and says Apiary restarted; reply or press Troubleshoot to carry on.
- Fixed: a damaged data file (for example after a power cut during a save) is never overwritten. It is kept aside as "<name>.damaged-<time>", the last good copy is used, and the Health page tells you. This covers the main data, memory, infrastructure and the secrets vault.
- Fixed: approvals that expire because Apiary restarted now lose their buttons in Telegram too.
- Fixed: an approval shows inside a support ticket only when it comes from the work for that ticket, not just from the same agent.
- Fixed: a standalone task and a support ticket are now rooms for chat as well as memory. The conversation about them stays on the task's page (or in the ticket) and no longer shows in the CEO's general chat.
- Changed: long chats stay fast. Above 1,500 messages, older ones move to an archive file. The chat shows the newest messages, and "Show earlier messages" loads older ones, including from the archive.
- Tests: each new area now has its own test file, and the test runner runs the files side by side.

## 0.87.1

- Fixed: the line breaks and paragraphs you type in a ticket reply stay as you typed them, instead of running together on one line.
- Changed: a ticket says "Ada is working on this…" with just the agent's name, without the ticket's title in brackets.

## 0.87.0

- Changed: while a ticket is being worked on, it names who is working on it (for example "Ada and Bob are working on this…") instead of "An agent".
- New: an approval that is waiting for you because of a ticket is shown inside the ticket, with its Approve and Deny buttons, and the ticket shows a "Needs your approval" tag.
- Changed: opening a ticket from its number shows just that ticket, without the "new ticket" form, and a link back to all tickets.

## 0.86.0

- Fixed: map boxes can no longer be dropped on top of each other. The box you are not holding moves out of the way, and an outer box grows to hold whatever is pushed inside it.
- Changed: while a device has an open support ticket, its Troubleshoot button (on the device and on the Dashboard) becomes the ticket number, such as TK-0004. Click it to open that ticket.

## 0.85.0

- Changed: a support ticket is now a chat. Your messages are on the right, the agents' on the left. The conversation scrolls to the newest message when you open it and whenever something new arrives, and your half-typed reply is kept. Enter sends, Shift+Enter makes a new line.
- Changed: code in support tickets (and everywhere else) is shown on a black background.
- Fixed: Telegram messages keep their layout. Bullet points and steps are on their own lines instead of running together, and bold and code show as real formatting.

## 0.84.0

- New: separate rooms. The general chat, each project and each standalone task now have their own memory. What happened in a project or task is no longer recalled in the general chat or in another room, even by the same agent. An agent's own notes still follow it.
- New: when an agent is asked about something done in another room, it is pointed to the agent who worked on it (name and room only) and may ask that agent directly without approval.
- Existing history stays as it is. Older project history simply stops showing up outside its project.

## 0.83.0

- New: pressing Troubleshoot on a device that is not working opens a support ticket (TK-NNNN). Every check, command and result is logged in it, and the device's panel links to it.
- New: once the device is back, the ticket is marked solved and kept as a **Reference**. If the same device breaks again, the saved fix is tried first without calling an AI, which saves tokens. Past tickets also go to the agent as hints. You are still asked once before anything runs.
- Changed: the CEO can use any secret without asking. Other agents still ask, and the CEO cannot pass a secret on by itself.

## 0.82.2

- Fixed: a project's progress bar on the Dashboard now matches the one on the project page. Both use the plan's steps when the project has a plan (the Dashboard said "tasks done" and counted tasks, which gave a different number). Projects without a plan still count tasks.

## 0.82.1

- Fixed: a test for model removal could time out when an earlier test left its agent waiting. No change to how Apiary behaves.

## 0.82.0

- New: a blocked task now says why it is stuck and what to do, in plain words with numbered steps. It appears on the task page, in the project's Tasks tab and on the board. It recognises a question waiting for your answer, an AI that ran out of credits or is signed out, a locked vault, an update that held a request, a stopped job and tasks waiting on subtasks, and always ends with steps you can follow.

## 0.81.0

- New: move boxes on the infrastructure map. Drag any box with the mouse and the arrows follow as you go, so overlapping boxes can be pulled apart. A box that runs on another box stays inside it, and moving the outer box takes everything inside with it. Your layout is remembered in this browser, and "Reset boxes" puts everything back.

## 0.80.0

- New: an internal IP address in a chat message (10.x, 192.168.x, 172.16-31.x) that belongs to a device on your map now shows that device's name beside it. Click the name and the map opens with that box lit up and in view.

## 0.79.1

- Fixed: the page flickering while scrolling (the Team panel, the plan, the Approvals page). In the glass themes every card, message and panel blurred what was behind it, and Chrome repainted dozens of them on each scroll step. Only the sidebar, top bar and dialogs blur now; the rest are slightly more solid. If you still see flicker, tell me which theme and browser you use.

## 0.79.0

- New: Claude Fable 5.2 is offered in the model list. Before, a Claude account without an API key only saw three built-in names.
- New: a model that the AI says does not exist or is not available to you any more is taken off every list by itself. The agent that used it goes back to the default model and carries on with the same step.
- Note: Codex models come from the list Codex keeps on that computer. A model Codex marks as hidden, or has not downloaded yet, does not appear; use "Other…" in the model dropdown to type its exact name.

## 0.78.0

- New: when an agent needs a secret and asks for a name that does not exist, the approval shows a dropdown of your secrets. Pick the right one and choose Allow once or Always allow. No more looking up the name in the vault and pasting it back. Only names are shown, never values.

## 0.77.0

- New: when a project looks finished (every phase done, no tasks waiting) Apiary no longer moves it to Maintenance behind your back. It tells you and asks. "Yes, close it out" takes it to 100% and Maintenance. "No, there is more to do" keeps it going and asks what the team should do now.
- New: say "the project is done" in a project chat and you get the same question, even if the plan was not finished.
- Fixed: telling a task "this task is done, close it" on its page now really closes it. Before, the decision was only noted and the status stayed In progress.
- Changed: the morning brief and the weekly report now list every connected AI (Claude Code and Codex) with its own token count, and a total.

## 0.76.0

- New: a Tasks tab between Chat and Plan in every project. It lists every task of that project, grouped by status, with the reason when one is blocked.
- New: click an agent in the Team list and the Tasks tab shows all the tasks in that agent's name (the CEO's tasks too).

## 0.75.0

- New: when an agent asks you something in plain chat ("shall I go ahead?", "do you approve?"), the message now has Approve, Deny and Other buttons under it. Other opens the message box so you can say what you want instead. No more typing "approve".
- Fixed: an approval answered in Apiary now updates its Telegram message too. The buttons are removed and it says "Approved in Apiary" (or Denied). Answering in Telegram already removed it from the Approvals page.

## 0.74.0

- New: the morning brief has a Close button. Once you have read it, close it; it stays closed until the next brief is made, and a small link lets you open it again.
- Changed: New project asks for the title first, then what the team should do.
- Changed: adding a task has a Task title field and a roomy "More details" box that keeps paragraphs and new lines.

## 0.73.0

- Fixed: one task now stays one task. Starting a task, asking the agent to carry on, and writing to it from the task page all continue the same task and keep its code. Before, each of these opened a copy (for example T-0439 became T-0441).
- Fixed: a teammate's reply no longer opens a "Reply from ..." task. It stays with the task the question came from.
- Fixed: giving the same job to the same person again (a retry, or a repeat after a failure) reuses its task. A job given again after the task was finished is still a new task.
- Changed: agents can update a task by its code, so two tasks with the same title can no longer be mixed up. Title-only updates still work, and prefer the task that is still open.
- Changed: a task is no longer marked Done just because the agent answered. A reply that says the work is stuck makes it Blocked with the reason, and a task with unfinished subtasks stays open. A task that already existed is only closed by the agent's own update or by you.
- Changed: a message on a Blocked task moves it back to In progress, on the same task.

## 0.72.1

- Fixed: Codex agents stopped with "unexpected argument '--sandbox'" when continuing an earlier conversation. The safety setting is now passed in a way Codex accepts for resumed runs.

## 0.72.0

- New: choose the AI by hand. Every agent now has an "AI" dropdown (Claude or Codex) next to the model dropdown, and it works in both directions. Use it whenever the automatic switch does not happen.
- Fixed: agents that use an API key can now hand a step over to the other AI too. Before, they were skipped, which is why running out of Claude credits did not switch to Codex.
- Fixed: more "out of credits" messages are recognised as a usage limit (low credit balance, insufficient quota, payment required, billing).

## 0.71.0

- New: the morning brief. A short plain-words summary at the top of the Dashboard of what needs you, what was done in the last day, what Apiary did and how much AI was used. Make one on demand, or turn on a daily one at a time you choose, with an optional short version on Telegram. It is made once a day, even across restarts.

## 0.70.3

- Fixed: the Buy me a coffee area at the bottom of the menu was see-through in the glass themes, so the Connections list showed behind it. It is solid now.

## 0.70.2

- Changed: the Git actions card is gone from the top of a GitHub-only repository, since the circles now do the work. A small Copy to this computer button sits next to Open on GitHub for pull, push and saving your own changes.
- Fixed: the circle menu on the map could be cut off at the bottom. It has room now and its buttons are more compact.

## 0.70.1

- Fixed: when a task is closed, the related subtasks it refers to are now always listed oldest first. They sometimes came in a different order, which made a test fail at random.
- Fixed: the previous release was labelled 0.69.3 inside the app instead of 0.70.0, so the Updates page could not offer it as new. This release carries the correct number.

## 0.70.0

- New: for a repository that is only on GitHub, the circles now work on GitHub itself. Start a branch from a version, tag it, merge a branch into main, open a pull request, or delete a merged branch, with no copy on your computer. Merges and deletes ask first, a clashing merge changes nothing, and only merged branches can be deleted.
- Changed: the close button on the circle menu is small and sits beside the title.

## 0.69.3

- Fixed: the close (✕) button in the map menu sat in its own big box under the title. It is now a small round button in the top right corner of the menu.

## 0.69.2

- Changed: the row of Git buttons at the top of the repository map is gone. Every action now lives on the circles. The circle you are on carries Status, Fetch, Pull, Push, Save changes, Set changes aside, Bring back and Tag.
- Fixed: the map menu could still show in an older place on the page for some people, because the same version number was used twice and the browser kept the old files.

## 0.69.1

- Changed: the buttons now appear on the circle itself. Click a circle and a small menu opens right below it, pointing at it. On a repository that is only on GitHub the menu no longer repeats the Copy to this computer button.

## 0.69.0

- New: Troubleshoot now does the checking itself. For a virtual machine or container found on a Proxmox or Docker host, it asks the host what state it is in with the saved login, and starts it again if it had simply stopped (no approval needed for a start). Restarts and reboots still ask once.
- New: the Troubleshoot report says what was checked and tried, what it could not do (for example no saved login) and only the steps you really have to do yourself. The AI is asked to follow the same layout.
- New: a Clear button on the Troubleshoot report wipes the steps and report.

## 0.68.5

- Fixed: circles on the map of a repository that is only on GitHub did nothing when clicked. They now open details and a Copy to this computer button. The version numbers under the circles are clickable too.
- Fixed: the hover details on the map took a second or two to appear. They now show immediately.

## 0.68.4

- Fixed: Telegram alerts were sent again after Apiary restarted. Alerts are now remembered on disk. The same alert can come again after 24 hours, once more after a further 48 hours, and then never. An approval is announced only once, even across restarts.

## 0.68.3

- Changed: every circle on the repository map is now its own button, and the options that appear match its situation. A version can be looked at, branched from, tagged, inspected or merged into your branch; the latest save offers Pull or Push only when there is something to pull or push; branches offer go to, merge, branch or delete (only if merged). Options that make no sense are left out, with a short reason, and appear right above the map.
- Changed: under each circle the map now shows only the version number. Hover over a circle to see the full note, who saved it and when.

## 0.68.2

- Changed: a repository that is only on GitHub now shows a Copy to this computer button that brings in the Git buttons. The long branch and activity lists under the map are gone, since the map and buttons replace them.

## 0.68.1

- Changed: the "What is new" notes always list New first, then Changed, Fixed and Removed, each heading with its own icon.

## 0.68.0

- Changed: Telegram alerts are sent once. An approval is announced a single time, and an identical alert is not repeated for 24 hours (it was 10 minutes).
- New: Git buttons on the GitHub repository map. Fetch, pull, push, save changes, new branch, set changes aside, tag, and merge, switch or delete a branch, either from the buttons or by clicking a circle on the map. Every line of output shows live as it runs. Risky actions ask first, a clashing merge is undone automatically, and force-push, hard reset and rebase are deliberately left out.

## 0.67.0

- New: model suggestions in both directions. Apiary suggests a stronger model (or the other AI) when an agent keeps struggling, and a cheaper model when a strong one has been doing easy work. Each suggestion is a one-click request under Approvals.
- New: optional automatic mode (Settings, Appearance, Model suggestions). It asks you to confirm first, with a clear warning that Apiary may use a more capable model without asking, which uses more tokens, and may also move an agent to a cheaper one. Every change is shown in the chat and the audit log.

## 0.66.0

- Removed: the path (breadcrumbs) above each page. The menu already shows where you are, and each page has its own title.

## 0.65.2

- Fixed: the small number box inside a sentence (Telegram alerts minutes, backups to keep) was a thin pill that hid its number. It is now a normal-sized box with the number centred.

## 0.65.1

- Fixed: the CPU, RAM, disk and network figures at the top no longer shift sideways as the numbers change. Each one has a fixed slot.

## 0.65.0

- New: icons on every page and folder in the menu.
- New: the CPU, RAM and disk readout at the top refreshes every second, and now shows network speed (download and upload) too.
- Changed: the duplicate Documentation link is gone from the menu; the one at the top stays.
- Changed: the path above each page is clickable. Click a heading or folder (for example Settings or System) to go to its first page.

## 0.64.3

- Changed: the licence now says plainly that Apiary is used at your own risk and that the author is not liable for damage, data loss or costs. It also spells out that running Apiary for yourself or inside your own company is fine, and only offering it to outside people as a service needs permission.
- Changed: the same warning is at the top of the README and documentation home, and on the Limits page.

## 0.64.2

- Changed: the Repository map is now called **GitHub repository map** and lives under Connections, GitHub (next to the GitHub connection) instead of Agents, Knowledge.

## 0.64.1

- Fixed: repositories picked from "On your GitHub account" only showed lists, with no map. They now get the same picture: the main line with version tags, and unmerged branches hanging off the save they started from.

## 0.64.0

- Changed: the Repository map now opens with a simple picture: the main branch as a line of recent saves, a green "You are here" marker, and unmerged branches hanging off it on dashed curves with a "Not merged into main yet" note. The detailed lane graph moved into a collapsed "Detailed history".

## 0.63.0

- New: the Repository map now draws a real branch graph: coloured lanes, arrows where a branch splits off, ringed saves for merges, and branch and tag names beside each save.

## 0.62.1

- Fixed: the What's-new window had no space around its text. It now has proper padding and spacing between items.

## 0.62.0

- New: Repository map (Knowledge menu). Pick a repository on this computer or on your GitHub account and see where you are: the branch, unsaved changes, every branch with how far it is from main, which branches are agent work, each agent's checkout, recent activity and open pull requests. Read-only.

## 0.61.0

- New: handover notes. Agents keep one short note per multi-step task. If Claude hits its limit, Codex reads the note and carries on (and the other way round). On by default; switch off under Settings.
- Fixed: a new teammate could still be given a codename already used in the same team. Names are now unique within a team.
- New: a "Limits and what to expect" page and a "Keep going when an AI runs out" page in the documentation.

## 0.60.3

- Fixed: two teammates hired at the same moment could be given the same codename. Names being handed out are now reserved straight away.
- Fixed: the automatic checks that run on GitHub sometimes failed for no real reason; they no longer cancel each other when one fails.

## 0.60.2

- Fixed: guesses sent at the same moment could skip the sign-in lock, so a password could be guessed much faster than intended. Every try is now counted before it is checked.
- Fixed: the account page (change or remove your password) now has the same lock-out for wrong current passwords as sign-in.
- Fixed: an address with broken % characters caused a server error; it now returns a plain "Bad address".
- Fixed: the automatic checks on GitHub (the CI emails) were failing now and then because of a timing-dependent test. The test is now deterministic.

## 0.60.1

- Task cards are much shorter: the title and notes are cut to two lines, the status chip (the column already says it) is gone, the details line is a single line, and the Responsible and status dropdowns and the Start and Edit buttons are smaller and share a row. Open a task to see everything.

## 0.60.0

- Fixed: phone menu. Tapping a menu group (Workspace, Agents and so on) opened it and then closed the whole menu, so you had to open the menu again to see it. The menu now stays open until you pick a page or tap outside it.
- After an update, the first thing you see when Apiary comes back is a "What is new" window listing the new features and the corrections since the version you last saw. Page names in it (Library, Dashboard, Health, Approvals and so on) are links that open in a new tab, so the list stays on screen. It stays until you press OK, on every device, and never shows again for that version.

## 0.59.2

- The header above a chat or project is much more compact on desktop: smaller buttons and dropdowns, labels beside them instead of above, and tighter tabs, so it takes a fraction of the space it did.

## 0.59.1

- Dragging a picture onto the chat attached it twice. It is now attached once.

## 0.59.0

- Install while jobs are running: no pop-up question any more. The button becomes "Waiting for N jobs to finish…", and N counts down live as jobs finish (the top bar chip too). New work is held so the update is not delayed.
- When the count reaches zero the button changes to **Update now!**. Press it to install. Held work resumes after the update is installed and Apiary has restarted. (Before, the update installed by itself at zero.) Cancel waiting still lifts the hold.

## 0.58.1

- New project: with a CEO set up there is no "Just a lead / team" choice any more. The CEO leads every project and brings in specialists as needed, and the form says so. (Before a CEO exists the old choice is still there.) The Agents list no longer shows a separate lead row for every project; a project's helpers are listed with "Project: <name>" after their role.

## 0.58.0

- With "Agents write in plain, simple English" ticked, agents now report back in a few short sentences about what changed for you, and leave out file names, function names, test details and numbered code-change lists unless you ask. They end with one line offering the technical details. Commands you must run still come in a code block.
- **Bold** text written by agents now shows as bold in chat instead of showing the asterisks.

## 0.57.2

- A project's lead agent now has the role "Leads the <project> project" instead of the generic "Lead agent", so the Agents list says which project each lead belongs to. Existing projects are updated automatically.

## 0.57.1

- No more walls of text. Long text is now cut into short paragraphs everywhere it is shown (approval briefs, task details, chat replies, reports): "Label:" sections start a new paragraph, "(1) ... (2) ..." runs become numbered lists, and long runs of sentences are grouped.
- Agents are told to write this way in the first place: short paragraphs, one step per line, a label per section, also in instructions they give to other agents.

## 0.57.0

- Pressing Install while something is running now asks first (OK / Cancel): wait for the running work and install by itself, or don't update now. Nothing is queued or held unless you say yes.

## 0.56.3

- "Update waiting for N to finish" counted an agent twice when it was waiting for your approval (once as working, once as the approval). It now counts each piece of work once.

## 0.56.2

- Live activity is no longer a main menu item; open it from "See live activity" in the Working now box.

## 0.56.1

- "Update waiting for N to finish" now counts down live (every 3 seconds) in the top bar and on the Updates page, and the update installs itself as soon as the count reaches zero. Before, the number only refreshed every 5 minutes.

## 0.56.0

- Health page is calmer: one summary line on top, then collapsible groups (Devices, Storage and backups, Logins, Security and vault, Suggestions). Groups with problems start open, healthy ones stay closed, and each item is a one-line row that opens to show the problem, what to do and a Go there button. Only the most serious item starts expanded.
- Suggestions can be hidden for 30 days with Hide for 30 days (warnings can never be hidden).

## 0.55.2

- Discover is also hidden when the linked login is an API token, even on devices added another way (the UniFi case). Pop-up messages now have a blurred backdrop so long ones stay readable over the page.
- Discover is no longer shown on devices connected only with an API token (it needs SSH or a login), so it can't produce that error. If you reach it another way, the message now explains why.

## 0.55.1

- Decisions your rules made automatically are no longer listed on the Approvals page (they stay in the audit log).
- Boxes in a grid (such as projects) are now always aligned and the same height; the second box used to sit lower.
- Decided approvals move to the collapsed "Archived decisions" list after 1 hour instead of 3, so the Approvals page stays short. Pending ones always stay on top.

## 0.55.0

- Library is now its own page under Infrastructure, no longer a button above Devices.
- Library items lead with the official API token or key wherever the product has one; login only where no key exists.
- Troubleshoot hands the problem to the agent that knows the device (proposer, then infrastructure specialist, then CEO) instead of only running tests.
- Dashboard moved to the very top of the menu, outside Workspace.
- Details everywhere (task details, task cards, conversations, approvals, audit, notes, reports) are now formatted: paragraphs, numbered steps, bullet lists, code for paths and addresses.

## 0.54.1

- UniFi connector using the official UniFi Network API: paste an API key (Settings, Control Plane, Integrations in UniFi Network), Apiary checks it against your console, and agents are told how to use the official API with it, read-only first. The username and password method is still available. (Ubiquiti has no official MCP server, so this uses the official API directly.)

## 0.54.0

- New Dashboard, and it is now the home page: tasks finished (with a per-day chart and a 7/14/28 day range), agents working now, approvals waiting for you, devices that are offline (with a Troubleshoot button), what your agents did most recently, AI usage against your limits, and progress per project. Updates live as work happens. Chat is one click away.

## 0.53.4

- Copying code from a code box no longer brings extra spaces or blank lines at the start or end, whether you press Copy or select the text yourself.

## 0.53.3

- The Buy me a coffee link now sits in the footer at the bottom of the menu, always visible, instead of on the Updates page.

## 0.53.2

- You choose how long attached pictures are kept: 30 days (default), 90, 180, 365 or never delete. Settings, Access and safety. Counted from the day the picture was attached; checked at start and every few hours.
- Pictures can be pasted from the clipboard anywhere on the chat or tasks page, and dropped anywhere on the chat, the new-task form and the edit-task window. A picture dropped elsewhere no longer makes the browser navigate away.

## 0.53.1

- Commands and code in chat now show in a dark code box with a Copy button, ready to paste into SSH or a terminal. Short names in `backticks` show as inline code. Agents are told to always put commands in code blocks.

## 0.53.0

- Pictures and screenshots: attach them to a chat message (paperclip, paste or drag and drop) and to tasks (new and edit). The agent looks at them and acts on what it sees. Works with Claude Code, Codex and web (API key) connections. Only real PNG/JPEG/GIF/WebP files are accepted (checked by content), stored privately and deleted after your chosen retention (30 days by default).

## 0.52.1

- Phone: there is now always a way out of a chat. A "‹ All chats" button sits at the top of every chat, the top bar stays pinned, the menu button is bigger, and double-tap zoom no longer swallows taps.

## 0.52.0

- **Troubleshoot button on devices.** When a device is not reachable, one press tests it again, looks at it (name, ports, the machine it runs on, its neighbours) and explains in plain words what is probably wrong and what to check. If a safe repair could help (restart a service, start a VM, reboot) it asks you once per problem and runs only from a short built-in list; everything else is listed for you. After the device has been back up for 15 minutes the problem is closed and the next press starts afresh.

## 0.51.0

- **Cloudflare's official MCP server.** After you approve an agent's use of the Cloudflare login, that turn gets Cloudflare's own tools (the whole Cloudflare API) through their MCP server. The token only reaches the agent's process through its environment, for that turn, and is never written to a file. Claude agents for now; Google Workspace's MCP servers are next.

## 0.50.1

- **Phone fixes.** Fields use 16 px text everywhere (including search), so iPhones no longer zoom in and push pop-ups off the screen. On a phone the project team is now a row of chips you swipe, above the chat, so you can still talk to each teammate.
- **No stale app after an update.** Apiary's files are stamped with the version, so a proxy or browser that kept an old copy fetches the new one.

## 0.50.0

- **Works on a phone.** No more sideways wobble on any page; a compact top bar (search becomes a magnifier that opens full width); the project header folds its buttons behind a **Details** button; tabs and task columns swipe sideways; bigger tap targets, 16 px text in fields so iPhones do not zoom in, and room for the home bar and on-screen keyboard.
- Tapping outside the open menu (or pressing Escape) closes it.

## 0.49.0

- **Cloudflare and Google in the Library.** Connect Cloudflare with an API token and Google (Drive, Calendar, Gmail) with a service-account key. No address to type, and **Add and test** really checks the token or key.
- **The chat jumps to your message.** After you press Enter, the chat scrolls to show what you sent and the answer coming in, so you no longer scroll down every time.

## 0.48.1

- A small "Buy me a coffee" card on the Updates page and in the README. Entirely optional; nothing is locked behind it.

## 0.48.0

- **Security self-check.** `bash scripts/security-check.sh` prints one plain report: who can reach Apiary, who can read its files, and whether a fake secret ever leaks into the files, log, export or pages. It changes nothing and the report is safe to share.
- New **Security checklist** page in the docs; `SECURITY.md` now says what Apiary does by default.
- A friendlier README with screenshots and a short tour, all made from invented data.
- Fixed: the Library window's title and text sat against the edge.

## 0.47.0

- **The map is redesigned.** Arrows are now smooth right-angle lines with rounded corners that go around boxes instead of through them. Where two arrows cross, one hops over the other with a small bump.
- Hover (or tab to) a box and its arrows light up while the rest fades; hover an arrow to see what it joins.
- Cleaner boxes with an icon tile and a status dot, groups that talk to each other placed side by side, and things that run on nothing in a tidy block underneath.
- Secret IDs (SC-0001…) now sit in their own aligned column on the Secrets page.

## 0.46.0

- **Themes.** Eleven looks next to the default Dark and Bright: Matrix (green on black with falling code), Glass and Glass Dark (frosted panels over a soft wallpaper), Nord, Tokyo Night, Dracula, Solarized Light, Graphite and High contrast. Pick from the palette button at the top or on Settings, Appearance.
- Every theme meets the 4.5 to 1 text contrast level. Matrix rain respects reduced motion.

## 0.45.1

- **Fixed: the pasted sign-in code disappeared.** While waiting for the Claude sign-in code, the page redrew the box every second and a half and wiped the field. It now redraws only when something really changes, and keeps what you typed.

## 0.45.0

- **Retries and recovery.** A failed or stuck agent run is retried; if Claude hits its usage limit or loses its sign-in, Codex takes over that step (and the reverse); if nothing works, you get a plain-words request with Try again or Give up, saying what happened and what was tried.
- A run that shows no activity for 20 minutes counts as stuck and is stopped and retried.

## 0.44.0

- **Parallel work that doesn't collide.** Merges into a lead's branch now go through a queue, one at a time in the order work finishes, so teammates working at once can never corrupt each other's merge.
- **Clashes fix themselves.** If two teammates changed the same file, the one who clashes is asked to bring in the lead's latest work, keep both pieces and try again. It is all in the task history.

## 0.43.0

- **Reviewer agents.** Finished delegated work is checked by another teammate before it counts as done. Changes needed go back to the worker with notes; a second failure blocks the task and tells the lead why in plain words. Each review is a task with its own ID.
- A "Review finished work" switch on the Delegation rules page (on by default).

## 0.42.0

- **Edit the plan while you approve it.** Every step is an editable row: change it, choose who does it, remove it or add one, then approve. The lead is told to follow your version.
- **Every plan step is a task with an ID,** given to its owner (the lead by default). The Plan tab shows the owner and ID, and finishing a step closes its task.
- Plans can name an owner per step.

## 0.41.2

- **More in the Library:** UniFi controller, Kubernetes, Windows server, MikroTik, pfSense, TrueNAS, Portainer, Pi-hole, AdGuard Home, Grafana, Uptime Kuma and Gitea, next to Docker, Proxmox, Home Assistant and the rest. 26 in all.

## 0.41.1

- **Past decisions are archived after 3 hours** (it was 24). They are still listed under *Archived decisions* on the Approvals page.

## 0.41.0

- **Library.** A set of ready-made connectors (Proxmox, ESXi, Hyper-V, Linux, Docker, Raspberry Pi, OpenWrt, OPNsense, Synology, Home Assistant, n8n, Nginx Proxy Manager, Coolify, website). Pick one, give the address and login, and Apiary puts the login in the vault, adds the device already linked, and tests it.
- **Real login test.** For SSH logins, Test now also signs in with a harmless command, so a green result means the login works.
- **Vendor icons.** Library entries and their devices show the product icon on the cards and the map. An icon is fetched live from a public icon set the first time, then kept and never deleted. A factory reset leaves them.

## 0.40.1

- **Task conversations are newest first.** The conversation and history on a task page show the latest first by default. A button switches them to oldest first, and back.

## 0.40.0

- **IDs are status chips.** Anywhere an ID is quoted, it shows as a small chip with an icon beside it: green ✓ done, red ⛔ blocked, orange ⏳ in progress, purple ✋ waiting, grey ○ to do. Hover for the name and status; click to open.
- **Approvals and secrets now have IDs** (AP-0001, SC-0001), next to tasks (T-) and support tickets (TK-). Older ones are numbered oldest first. A secret's chip shows its name only, never its value.
- Chips update by themselves when the status changes.

## 0.39.2

- **The *Sign in to Codex* button now shows.** It was only drawn on the Claude card, so 0.39.1's Codex sign-in could not be reached.

## 0.39.1

- **Codex sign-in works from the web page.** Press *Sign in to Codex*, type the short code shown on the page into OpenAI's sign-in page, and Apiary updates by itself. Nothing to paste back, no terminal needed. Success is confirmed with Codex's own login check.

## 0.39.0

- **Discovery.** Press *Discover* on a server and Apiary lists the virtual machines and containers on it over SSH: Proxmox, KVM/libvirt, ESXi, XCP-ng, Hyper-V, Docker, LXC, Incus and LXD.
- **Always read-only.** Only listing commands run, however often you press it.
- **You decide.** Each new find waits for Yes or No (or *Yes to all*). No means it is dropped and comes back the next time you press Discover.
- Known items get their running/stopped state refreshed, and ones no longer found are reported.

## 0.38.0

- **Infrastructure map: text stays inside the boxes.** Names and addresses shrink to fit and are shortened with ... when still too long; hover a box to read all of it.
- **Move around the map.** It sits in a scrollable window. Drag with the mouse to move, or use the scroll bars.
- **Zoom slider.** Zoom from 30% to 200% with the slider or the − and + buttons, press *Fit all* to see everything, or *100%* to reset. Ctrl + scroll zooms too.

## 0.37.3

- **Task conversations show times.** Each message on a task page shows when it was sent, so the latest is easy to see.

## 0.37.2

- **Fix:** the Copy buttons work when Apiary is opened over plain http on the local network. Before, the browser's clipboard was not available there, so Copy did nothing.

## 0.37.1

- **Fix:** the Team list beside the chat no longer overlaps. Each person shows their name and up to two lines of what they do; hover for the full text.

## 0.37.0

- **Approve from Telegram.** Approval alerts have Approve and Deny buttons. Only the chat you linked can press them. A new secret can be denied from Telegram but not approved there, because its value is typed in Apiary.

## 0.36.0

- **Sign in to Claude from the page.** The Claude connection has a sign-in button. Apiary shows the link to open, you approve it in your browser, paste the code it shows, and the page confirms the login by itself. No terminal needed. Codex still uses the terminal: its sign-in is not verified yet.

## 0.35.0

- **Updates wait for work in progress.** Install now waits while agents are working or approvals are waiting for you. The Updates page says what it is waiting for, new messages to agents are held meanwhile, and the update installs by itself once everything has finished. You can cancel the wait, or install now anyway (with a warning that running agents will be cut off).
- **Safer rollback.** If an update fails, the packages are put back to the old versions along with the old code.

## 0.34.0

- **Agents can ask to save a secret they made.** An agent names the secret and its kind, and you get a request on the Approvals page. You type the value there and save it to the vault. The value is never given to the agent, the chat or the request, and a denied request saves nothing. Agents cannot read or change existing secrets this way.

## 0.33.2

- **Reports show the sub-agent's name.** Each sub-agent's reply appears as its own bubble under its name and colour, instead of one grey "Reports from sub-agents" box.

## 0.33.1

- **Runbooks have a "why".** Each runbook has its title, a short explanation of why it is needed, and its steps. The title is kept as written.
- **Steps use placeholders.** Real machine names, addresses and links are replaced with <server>, <service> and similar in the why and the steps, including in runbooks saved before this change. Agents are told to write steps this way.

## 0.33.0

- **Chat looks like a messaging app.** Your messages are on the right. Each agent is on the left in its own colour, with its name. A handoff reads as @Name: text (for example @Neo: do A, B, C). Task codes such as T-0012 are links that open the task.

## 0.32.2

- **Secrets vault is compact.** Each secret is a small box showing its name and who it is assigned to. Click the name to open its details, connection, who may use it and its actions in a window.

## 0.32.1

- **Fix:** All agents lists the whole team, including the CEO and its team members (it showed "No agents yet" when the team had no project lead).
- **Organisation cards** show only the name and the department (for example Security or Marketing).

## 0.32.0

Fixes from a review of the approval, trust, messaging and task code.

- **Command safety.** A background `&` splits commands. Leading `VAR=value` and wrappers (sudo, env, nohup, xargs and others) are judged by the command they run. Code passed to bash, python and eval is checked for destructive words. Scripts run by path and build or package tools are at least risk 2. `apiary-ssh` judges the command it runs on the other machine, and an unknown remote command is risk 3. Options that change things are no longer read-only (ip, git branch, journalctl, date, hostname, ss, curl and wget write options, sort -o).
- **Level 3 text.** The slider text now says what level 3 does: chains run; scripts, changes and destructive commands ask.
- **Approval token.** The approval bridge settings are in a private file, not on the command line, and are removed after the run.
- **Visible decisions.** Decisions made without asking (trust setting or rule) appear on the Approvals page and in the chat.
- **Rules on the Access page.** Rules that decide for an agent are listed under its slider, with a Remove button.
- **Hire names.** A hire with no name gets a codename. A name longer than 40 characters is shortened at a word boundary, and the person is told.
- **Peer messages.** The limit is per hour, not for the life of the project. A reply cannot start another reply, and the person is told when the limit is reached.
- **Trust input.** An empty, null or non-numeric level is rejected.
- **Task page.** Live updates no longer wipe the message box. Unknown statuses show a neutral label.
- **Tests.** The GitHub-tool check is skipped on machines that have the tool installed, so the tests after it run.

## 0.31.0

- **One slider for all agents.** The Access and safety page has an "All agents at once" slider above the list. Move it to set every agent to the same position, then move any single agent's slider to change just that one.

## 0.30.0

- **Agents talk freely in any direction.** A message to a teammate no longer holds the sender's chat until the teammate has finished. The message is delivered, and the reply comes back as a new message in the sender's own chat. Before, Bruce's chat sat at "waiting for Neo" until Neo's turn ended, and anything you sent to Bruce queued behind it. A child agent is no longer refused for asking its parent.

## 0.29.0

- **How much each agent may do without asking.** The Access and safety page has a slider under each agent. All the way left, every command asks you. All the way right, everything runs. The positions between allow more as you move right: read-only commands; simple commands; chains and scripts too; everything except deleting, rebooting and destroying. A Deny rule on Approval rules still wins, and an agent on Full access runs everything.

## 0.28.0

- **Open a task and carry on with it.** Task titles on the Tasks board are links. A task page shows its details, status, subtasks, history and the conversation with the agent doing it. You can send that agent the next instruction (it is linked to the task's code), ask it to carry on, or start work on the task.

## 0.27.1

- **Fix:** a hire that cannot go ahead is no longer dropped silently. The chat and the activity log now say why (for example, a role that already exists or the team size limit), and a hire waiting for your approval is announced in the chat.

## 0.27.0

- **Choose how much an agent may do without asking.** When an agent wants to run a shell command, the Approvals page now offers: Allow once, Always allow this exact command, Always allow any command that runs the same program, Always allow read-only commands, Allow everything for this agent (asks you to confirm), and Deny.
- **Approval rules cover commands.** Rules on the Approval rules page can cover one command, one program, read-only commands, or everything, and can be limited to one agent. The most careful matching rule wins, so a Deny rule beats an allow rule.
- **Safety list.** Commands that delete, reboot, change packages, services or containers, write data over the network, run other programs, or chain commands together are always asked about, unless you choose Allow everything for that agent.

## 0.26.0

- **Approve shell commands from the Approvals page.** In safe mode, when an agent wants to run a command that is not already allowed, Apiary now shows it on the Approvals page with the exact command, and waits for your Approve or Deny. Before, the command was refused and no request appeared. Denied or stopped requests are not run. Full-access agents are unchanged. Codex agents are not yet covered.
- **Replaces the 0.25.1 shortcut.** The blanket allow rule for `apiary-ssh` is gone, so every shell command in safe mode is decided by you.

## 0.25.1

- **Fix:** an agent in safe mode can now run the `apiary-ssh` helper after you approve its vault login. Before, the shell command was refused because nobody could answer its permission prompt, so the agent reported "needs approval". Only that one helper is pre-approved; other commands still need approval, and full-access agents are unchanged.

## 0.25.0

- **Connect GitHub without a terminal.** Connections → GitHub now has a **Sign in with GitHub** button: Apiary shows a one-time code, you type it on github.com, and the page updates by itself. Apiary never sees a password.
- **Install the GitHub tool from the page.** If it is missing, one button installs GitHub's official release into your home folder (no sudo).
- **Clear failure messages** (no internet, expired code, cancelled) with Try again, and a one-click link that opens GitHub's token form already filled in.

## 0.24.1

- **Fix:** standing team members now see the Infrastructure map (names, types, addresses, what runs on what, and vault secret names, never secret values). Before, only leads and the CEO did, so a job handed to a teammate could fail with "no address" even though the device was on the map.

## 0.24.0

- **Task IDs.** Every task gets a unique code (T-0001, T-0002, ...) that is never reused. Existing tasks were numbered. Work asked of an agent in a chat is now a task too.
- **Handovers open subtasks.** When an agent passes work to the proper agent, a linked subtask opens, the first task shows *Waiting for T-xxxx*, the proper agent closes the subtask, and the first agent continues with the result and closes its own task.
- **Closing is recorded.** Closed tasks say *Closed by Agent X. Refer to T-xxxx.* Opening, handing over and closing are in the Audit log.

## 0.23.2

- Fixed the Secrets vault showing `[object HTMLDivElement]` instead of the agent's name under "Who may use it". Each agent that has access is listed with its access level and a **Remove** button.

## 0.23.1

- **Setup wizard now requires a sign-in.** A new "Create your sign-in" step comes before Startup, and Skip, Open Apiary and the automatic restart all send you back to it until a username and password exist. Existing installs without a sign-in see a red reminder in the sidebar.

## 0.23.0

- **Menu reorganised** into a tree with folders inside headings (Workspace > Plan and reuse, Agents > Library and Knowledge, Connections > AI tools, Settings > Data and System). New **Security** heading for Sign-in, Secrets vault, Approval rules, Access and safety and Audit log. Counts show on closed headings and folders, and the breadcrumb follows the menu.

## 0.22.0

- **Runbook library** (Workspace > Runbooks): agents save the steps of problems they solved as drafts; you read, edit and approve them. Only approved runbooks are given to agents to follow. Passwords are masked, and an agent can never change an approved runbook.
- **Approval rules** (Settings > Approval rules): decide once to allow, always ask, or block a kind of request (secrets, sub-agents, hires, plans, merges), optionally for one project, one secret or requests that mention certain words. The most careful matching rule wins. Automatic decisions are recorded in the Approvals list and the Audit log.

## 0.21.0

- **Weekly report** (Workspace > Weekly report): a plain-English summary made once a week on the day and time you choose (progress, tasks, approvals, health, servers down, next week's plan) with tokens used this week by AI and by agent compared with last week, and a chart of the last 8 weeks that marks weeks a usage limit was hit. Optionally sends a short digest to Telegram.
- The search box no longer squeezes the breadcrumb in the top bar.

## 0.20.0

- **Project templates** (Workspace > Project templates): save a project's goal, plan phases and team roles, and start new projects from it. Passwords, secrets, folders and specific servers are never saved; they are stripped and you are told how many details were removed.
- **Global search**: a box in the top bar (Ctrl+K) that finds projects, team members, tasks, devices, templates, past chats and secret names. Secret values are never searched.

## 0.19.0

- **Telegram alerts** (Settings > Telegram alerts): urgent alerts to your own Telegram bot when an approval is waiting, a health warning appears or a long task finishes. The bot token is stored in the vault. Only the chat you link (with a one-time code) is answered. Alerts only: command output, file contents and secrets are never sent. `/status` in the linked chat gives a one-line summary.

## 0.18.0

- **Health page** (Infrastructure > Health): warns about a nearly full disk, a device on the map that stopped answering, an expired Claude/Codex/GitHub login, a locked vault, and failed or stopped backups. Each warning says what is wrong and what to do. It checks every 5 minutes and tests the devices, so the map turns red by itself. The menu shows a warning count.

## 0.17.0

- **Audit log** (Settings > Audit log): a searchable record of commands agents ran (including over SSH), files they changed, git commits, which secrets were used (names only), approvals, sign-ins and failed sign-ins, vault unlocks, device changes and backups. Filter by type, person and time. Entries are kept 30 days and then deleted automatically. Values and command output are never recorded.

## 0.16.0

* **Automatic backups** (Settings > Backups). Choose daily or weekly and a time, and Apiary makes the same export you can make by hand, saves it in a folder, and keeps the newest few (7 by default). Each file is opened and checked right after it is written, so a broken backup is reported at once. Choose whether to include the Secrets vault (it stays encrypted) and project folders. A second folder, such as a network share, gets a copy, because a backup on the same disk does not survive the disk. There is **Back up now**, and each backup can be downloaded. Restore one with Export and import.
* **Machine usage in the top bar.** A very small strip shows CPU, memory and disk of the computer Apiary runs on, refreshed every 5 seconds from Linux. It turns amber when high and red when nearly full; hover for details.

## 0.15.1

* **Factory reset** (Settings > Factory reset). Deletes everything Apiary holds (projects, chats, tasks, agents, the CEO and team, memory, the infrastructure map, the vault and its auto-unlock key, connections and settings) and restarts into the setup wizard. It takes three checks: type YES, type YES again, then answer a simple sum. A wrong answer cancels everything, and the checks are enforced by the server, not just the page. Your access link and sign-in account are kept (tick a box to remove the account too), and folders on your computer that a project only pointed at are never touched.
* **Live activity.** A new page, and a **Working now** box in the sidebar, show every agent that is working right now: your CEO, specialists and project helpers, with what they are doing and their latest output. Open their chat or stop them from there. Tasks show a live line with a **Watch** button while their agent (or one of that agent's specialists) is working.
* **Smaller text** throughout.

## 0.15.0

* **Infrastructure.** A new **Infrastructure** menu with two pages. **Devices** lists everything you run or connect to (Proxmox, Raspberry Pi, VMs, containers, NAS, routers, websites, services). Each has **Test connection** (a quick check that the address or website answers), **Update** and **Remove**, and **Add new** creates one. **Map** draws it as a diagram: boxes inside a box run on it, arrows are connections, and the outline shows the last test. The map redraws as things change.
* **Help me map it.** The CEO asks short questions, guesses what it can, and proposes each device, link or question as an **Is this right?** card. Nothing is added until you press *Yes, add it* (or *Edit first* or *No*).
* An item names the vault login that gives access to it. Passwords are never stored in the map. The map is part of exports and imports.

## 0.14.0

* **Vault auto-unlock.** On the Secrets page, turn on **Auto-unlock** (it asks for your passphrase once). After a restart or an update the vault then opens by itself, so agents can use their secrets straight away. The key is a private file (only your user can read it) kept in `~/.config/apiary/`, outside the Apiary folder, so exports and backups never contain it. Your passphrase still works as a backup, and you can turn auto-unlock off at any time, which deletes the key file.
* Importing an export, or copying the folder to another computer, keeps the vault locked until you enter the passphrase there.

## 0.13.0

* **The CEO leads everything.** A new project is led by your CEO, who hands work to the specialists he created. There is no hidden "project lead" agent any more. The agent shown as **Responsible** is the one acting in the project chat, and you can change it per project. Projects you already have keep whoever is responsible today.
* Secrets given to the CEO work in his projects without asking again, and specialists doing project work get access to the project folder.
* **Sign-in with a username and password**, so you can use Apiary from any laptop. Create it under **Settings > Sign-in**, with `apiary user set <name>`, or when the installer asks. The password is stored only as a salted scrypt hash, sessions last 14 days, wrong guesses are slowed down, and changing the password signs every other device out. The access link keeps working as a backup.
* New command: `apiary user [set <name>|remove]`. It is also the way back in if you forget the password.

## 0.12.1

* An agent that asks for a secret that is not assigned to it no longer just gets refused. You get an approval card saying the secret is **not assigned** to that agent: *Allow once*, *Always allow* (which also assigns it), or *Deny*. This fixes the case where you gave a secret to the CEO but the project's lead agent was the one doing the work.

## 0.12.0

* **Kinds of secret.** Add an **SSH login** (server, port, username, password or private key), a **Login** (username and password) or an **API key or long-lived token**. Agents you give access to can use all of them.
* **`apiary-ssh`.** Agents log in to servers with `apiary-ssh "Name" -- command`. Apiary handles the password or key itself, so the agent never sees it: passwords go through ssh's own prompt mechanism and keys through a short-lived ssh-agent, never a file. Server fingerprints are remembered in Apiary's own `known_hosts`.
* Private keys can be chosen from a file, so they are never displayed. Existing secrets keep working: one with a username becomes a Login, one without becomes an API key or token.

## 0.11.4

* **Responsible agent for projects.** Every project shows who is responsible (the CEO by default) in its header and on its card, and you can change it. The responsible agent and the project lead can now message each other, which teams could not do before.
* Tasks show **Responsible** on the card, with a drop-down to change it right there.
* Agents no longer receive Apiary's own access token in their environment.
* Codex agents now receive an approved secret. Codex hides variables with KEY, SECRET or TOKEN in the name unless told otherwise.

## 0.11.3

* **Fixed: giving an agent access to a secret never worked from the screen.** The page and the server disagreed about the format, so agents always showed as "No access" and nothing was saved. Fixed, and the server now accepts both formats.
* Agents are now told the names of the secrets assigned to them (never the values). The CEO and project leads also see who holds which, so "use the router login" is enough.
* **Every task has an agent.** New tasks go to the CEO by default; pick anyone in "Who does it", and change it later. A new **Start** button sends the task to its agent.

## 0.11.2

* Security: *Replace secret* no longer uses the browser's plain prompt, which showed the new secret as you typed it. It now opens a dialog with a hidden field (with an optional "Show what I type" tick). The typed value is cleared from the page as soon as it is saved or cancelled.

## 0.11.1

* Secrets: *Who may use it* is now a drop-down. Choose an agent, choose *Ask me each time* or *Always allowed*, press **Add**. Agents with access are listed with a **Remove** button, instead of one long list of "No access" boxes.
* Agent names in that list show the person's name with the job in brackets, and no longer read "CEO (CEO)".

## 0.11.0

* **Call an agent with @.** Type @ in any chat to pick a teammate, the CEO or a project lead. They receive your message in their own chat, and their answer is shown in the chat you are in. See "Call an agent with @" in the docs.

## 0.10.4

* Fixed the dashboard asking you to set up your CEO after you already had. The page never picked up that the CEO existed, so the banner always showed and the Organisation tab stayed hidden.

## 0.10.3

* Fixed the installer saying Apiary was not running when it was (it could not tell, because a network-enabled Apiary asks for the access token first).

## 0.10.2

* The installer now offers to install git, curl and Node.js 20+ itself on Debian/Ubuntu (it asks first). Set `APIARY_YES=1` to skip the question.

## 0.10.1

Security hardening after a full review.

* Every page and answer now carries strict browser security headers (a Content Security Policy that blocks outside scripts, no framing, no content sniffing, no referrer). The small theme script moved into its own file so scripts can be locked down.
* The access token is compared in constant time, and after you open the access link it is moved into a cookie (30 days) and removed from the address bar.
* Your GitHub token is now only ever sent to github.com. Before, it could be sent to any address that merely contained "github.com".
* Branch names are checked before they reach git.
* Importing a file now refuses archives that hide links to write outside the data folder, and re-locks the permissions of the secret files.
* Opened over plain http from another device, the top bar now says "Not encrypted".

## 0.10.0
- **Install the AI from inside Apiary**: if no Claude Code or Codex is found, the first screen offers *Install Claude Code*, *Install Codex* or *Install both*. A progress bar, step list and live log show what is happening, and plain-language errors with *Try again* if it fails. Installed for your user only, no sudo
- Apiary also finds tools in `~/.local/bin` when started as a service

## 0.9.1
- **Installer now starts Apiary**: it sets up the service (or runs it in the background), waits until it answers, and prints the link. It asks whether you will open it from another device and prints your private access link for that. Clear errors if the port is taken

## 0.9.0
- **Real usage from the AI itself**: the usage bars show what Claude and Codex report (5-hour session, weekly, reset times) instead of Apiary's own count, so use from other tools is included. Refreshes every hour, or press ↻. Falls back to Apiary's count and says why when the provider cannot be read
- **Update checks are your choice**: daily, weekly, monthly, or only when you press the button

## 0.8.2
- Updates now run `systemctl --user restart apiary` for you (the same command you would type), and only exit with an error code if that command fails

## 0.8.1
- Fixed: the service restart after an update no longer depends on `systemctl` working from inside the service

## 0.8.0
- **Export and import**: move everything to another computer in one file (vault optional, stays encrypted and needs its passphrase on import; the old data is kept in a backup folder)
- **Project stages**: Building, Maintenance and Closed. Finished plans move to Maintenance by themselves. Closing keeps everything
- **CEO interview**: pick several answers and add your own words
- Fixed: Organisation no longer stays on "Opening chat…"
- Fixed: time fields are dark in the dark theme
- The usage bar (0% to 100%) always shows under each AI in the sidebar

## 0.7.0
- Fixed: after an in-app update the service now restarts by itself (it used to stay stopped until restarted by hand)
- **Update progress screen**: progress bar, steps, live log and timer while updating, automatic rollback if it fails, page refreshes when done
- **Secrets**: optional username next to the password, token or key (`APIARY_SECRET_<NAME>_USER`)
- **Model per agent**: dropdown on each agent, filled in for its provider (Claude, Codex…), with "Other…"
- **Project plans**: big projects get a phased plan you approve; progress bars and a Plan tab show where it stands
- Back burner is the first Tasks column

## 0.6.0
- **Tasks** board: To do, Back burner, In progress, Blocked, Done. You add to-do items and back-burner ideas; agents add and move tasks as they work, and team jobs and tickets show up automatically
- **Usage**: tokens per agent per day as a chart, a table per agent, optional limits per AI, and a usage bar next to each connection in the sidebar. Apiary also notices when an AI says its limit is reached
- **Model advice**: hires and profiles suggest the model that fits the role and how hard the work is (most capable, balanced, or fast and cheap); you can pick another when approving
- **Repositories**: point agents at a repository (paste a URL, owner/name or a folder) to read information from; choose who may read it; read-only
- **Support tickets**: describe a problem; an agent works on it and answers, asks you when it needs to, and you close it when it is fixed
- **Plain, simple English** by default for every agent (can be turned off under Appearance)
- Only one sidebar submenu stays open at a time; a Documentation link opens the docs in a new tab
- **License** changed to a use-only license; the code can only be changed by the owner

## 0.5.0
- **Setup wizard creates your CEO**: after connecting your AI, an interview (asked one question at a time by the AI) learns your infrastructure, network and goals, then proposes 4 to 5 team members with a reason, profile and guardrails each, all written for you and saved as Markdown files
- **Comic-book names** for every agent (original codenames), editable at any time; hire approvals let you rename before approving
- **Team meetings**: choose daily or weekly; agents report what they did and react to each other; minutes saved as Markdown and added to memory; "Hold a meeting now"
- **Encrypted secrets vault** (AES-256-GCM, passphrase never stored): assign secrets to agents, approve each use once or always; secrets are injected only into the running command and redacted from messages, logs, memory and minutes
- **Approvals archive**: decisions older than 24 hours move to Archived decisions
- **Updates**: Apiary checks GitHub, downloads without installing, shows Install; installing restarts the service and refreshes the browser
- Profile editor, Organisation and Team meetings pages

## 0.4.0
- **Main chat**: Apiary opens on a general chat; projects are separate spaces, each with its own team, organisation chart and **Files** tab for documents and data (browse, edit, create, download)
- **Memory for every agent**: tonight, yesterday, this week, this month, this year and older history is recalled automatically, with notes (`apiary-remember`), monthly summaries instead of forgetting, a Memory page and an on/off switch
- **Teams**: the lead assigns each job to the right member (`apiary-assign`); the member first checks with the others (GO / CONDITIONS / BLOCK), prerequisites are done before the job starts, and git work is merged with your approval; presets and a team editor
- **Hiring**: leads suggest hires with a reason and an automatically written profile and guardrails; you approve; an **Organisation** chart shows the CEO, departments and who reports to whom

## 0.3.0
- First-run setup wizard: detects existing logins (with a real test), guides sign-in per AI (terminal or API key), lets you choose the default model per AI and the default AI, optional GitHub, and asks whether to start automatically
- Auto-start at login: systemd user service from the wizard, Settings → Startup, or `apiary service install`
- New default models are used by new projects and sub-agents; Settings → Setup guide re-runs the wizard

## 0.2.1
- `apiary start --lan` and `apiary token`: reach Apiary from other devices (VMs, servers) with an automatic access token; IP addresses accepted when a token is set; friendly page when the token is missing

## 0.2.0
- Approvals: approve, deny or partially approve new sub-agents; review the diff before a sub-agent's work is merged; inbox, badge and notifications
- Review changes screen for any git agent
- Agents can message each other and hand work across the team (`apiary-send`), with deadlock protection and a message limit
- Settings: default for approvals, limit for agent-to-agent messages

## 0.1.0
- First release: chat-first projects with lead and sub-agents (Claude Code and Codex)
- Web interface with dark/light mode and sidebar sub-menus
- Terminal (CLI) and web (API key / token) connections
- GitHub: clone, branch and checkout per agent, auto-commit, merge, pull requests
- Take over in your own terminal; `apiary` command; documentation in `docs/`

