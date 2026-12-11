---
description: A simple, chat-first way to run teams of Claude Code and Codex agents on your Linux machine.
---

# Apiary

Apiary is a local web app for Linux. You tell one **lead agent** what you want done. The lead can create **sub-agents** (using Claude, Codex, or both), hand out work in parallel, and report back to you in a single chat.

Apiary runs on your machine and can reuse your existing Claude Code or Codex terminal login. Set up a local Apiary sign-in for access from another device.

> **Use at your own risk.** Agents can run commands and change files. You are responsible for how you use Apiary and for what the agents do. The author is not liable for any damage, data loss or costs. See [Licence and limits](reference/limits.md).

## What you get

* **Chat first.** One conversation per project. Sub-agents appear as a team tree beside it.
* **Claude and Codex together.** A lead on Claude can ask a Codex sub-agent for a second opinion.
* **Terminal or web connections.** Reuse your existing CLI logins, or paste an API key in the browser.
* **You stay in control.** Agents ask before creating sub-agents or merging work, and you can review the changes first.
* **Provider handover.** Chat work can switch between Claude and Codex using a short handover note when both providers are connected. Managed tasks require review before retrying failed attempts. [How handover works](using-apiary/continuity.md)
* **Managed tasks.** The PostgreSQL beta supports independent review, artifact checks, delegation approval, and scheduling. [PostgreSQL-managed tasks](using-apiary/managed-tasks.md)
* **A real team.** Agents can message each other and hand work across the team.
* **GitHub built in.** Work on a repository from GitHub; every agent gets its own branch; open a pull request when you are happy.
* **Support tickets that learn.** A device goes down, you press Troubleshoot, and every step is logged in a ticket. Solved tickets are kept so the same fix is tried first next time.
* **Best AI for each role.** One click shows the best AI and model for every agent, and you choose what to apply.
* **Talk from your phone.** Two-way Telegram: approvals, your CEO and ticket replies.
* **Safe by default.** Listens only on your own computer. Your own working copy is never touched.
* **Take over any time.** Stop an agent and continue its session in your own terminal.
* **A calm, modern look.** Bigger text, the daily pages always at the top of the menu, everything you set up once in one Settings area, eleven themes, and gentle motion that switches off if your device asks.
* **Works on your phone.** A bar at the bottom with Home, Chat, Tasks and Approvals.

![A short tour of Apiary](images/demo.gif)

## Where to start

1. [Install Apiary on Linux](getting-started/install.md)
2. Follow the [setup wizard](getting-started/setup-wizard.md) to connect Claude, Codex and GitHub, or do it [by hand](getting-started/first-run.md)
3. [Start your first project](using-apiary/projects.md)
4. Learn how [approvals](using-apiary/approvals.md) and [agent collaboration](using-apiary/collaboration.md) work
5. Find your way around [the menu and Settings](using-apiary/menu.md)

See the [roadmap](roadmap.md) for what is coming next.
