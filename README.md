<h1 align="center">Apiary</h1>
<p align="center"><b>A team of AI coding agents, run from one simple chat.</b><br>
Claude Code and Codex, a lead agent that hires specialists, and you approving the important steps.</p>

<p align="center"><img src="docs/images/demo.gif" alt="A short tour of Apiary" width="800"></p>

> **Use at your own risk.** Agents can run commands and change files. You are responsible for how you use Apiary; the author is not liable for any damage, data loss or costs. See [Licence](#licence).

## Keeps going when an AI runs out

Claude and Codex each have a usage limit, and neither can read the other's conversation. Apiary bridges that gap: agents keep one short **handover note** per task, and if one AI hits its limit the other reads the note and **continues the same job** instead of starting over. It works both ways, costs a few lines per turn, and can be switched off. [How it works and its limits](docs/using-apiary/continuity.md)

## What it is

Apiary is a web app that runs on your own Linux computer or server. You describe what you want in a chat. A lead agent (the "CEO") makes a plan, brings in specialists (a network engineer, a security reviewer, a researcher…), and they do the work in separate branches while you stay in charge: nothing important happens until you approve it.

It uses the **Claude Code** and **Codex** logins you already have. There is nothing to host in the cloud, no account with us, and no dependencies to install beyond Node.js.

## Install

### Managed execution developer preview (DP9)

For PostgreSQL-backed tasks, independent verification, controlled delegation, durable scheduling and recurring work, use the [approved DP9 guided installer](docs/development/developer-preview-9.md#upgrade-from-dp8). The pinned installer uses a separate preview data directory and defaults to port 7790. It can configure LAN access or an existing HTTPS reverse proxy and a systemd user service. It requires local Docker PostgreSQL or an external PostgreSQL instance; the guide handles prerequisites. DP9 is approved for controlled personal testing, not production deployment.

Do not use the legacy installer below to upgrade a managed preview. Back up the VM and PostgreSQL before upgrading. The preview's forward-only migrations require data restoration to downgrade. Managed execution deliberately stops on provider failure and requires explicit review before retrying; the legacy chat handover described elsewhere on this page is not an automatic retry guarantee for managed tasks. The preview's local-database offline recovery and its limitations are documented in the [DP7 recovery guide](docs/development/developer-preview-7.md).

### Legacy standalone installation

Linux with Node.js 20+ and git (the installer can fetch them on Debian/Ubuntu):

```bash
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/main/install.sh | bash
```

Then open <http://127.0.0.1:7777>. A short setup wizard finds your AI logins and helps you sign in. The installer explains each step and only installs Apiary. [Read it first](install.sh) if you like.

## What you get

| | |
|---|---|
| **Chat-first projects** | Every project is its own space with files, a team and an organisation chart. |
| **Plans you approve** | Review the plan, the hires and the merges before anything runs. |
| **Agents that cooperate** | They message each other, hand work over, and check with the right specialist first. |
| **Reviewer agents** | A second agent reviews finished work and sends it back until it passes. |
| **Parallel work** | Several agents work at once; merges are queued and conflicts fix themselves. |
| **Model suggestions** | Suggests a stronger model (or the other AI) when an agent struggles, and a cheaper one when the work is easy. Optional automatic mode with a clear warning. |
| **Recovery** | Failed jobs retry, switch between Claude and Codex with a handover note so work continues, and explain themselves in plain words. |
| **GitHub repository map** | See which repository and branch you are on, who is working where, and what is open on GitHub. Click the map or use buttons to merge, pull, push and branch, with live output. |
| **Support tickets that learn** | Press Troubleshoot on a device that is down: a ticket opens, every step is logged in it, and a solved one is kept so the same fix is tried first next time, saving tokens. |
| **Best AI for each role** | One click shows the best AI (Claude or Codex) and model for every agent, and you choose what to apply. |
| **Two-way Telegram** | Alerts and approvals, plus talking to your CEO and answering tickets from your phone. |
| **Separate rooms** | The general chat, each project and each task keep their own chat and memory. |
| **Infrastructure map** | Connect your servers, test the links and see how everything fits together. |
| **Secrets vault** | Logins live in an encrypted vault and are redacted from chat, logs and exports. |
| **Memory** | Agents remember last night, last week and last year. |
| **A calm, modern look** | Bigger text, the daily pages always at the top of the menu, everything you set up once in one Settings area, line icons and gentle motion (off when your device asks for less). |
| **Works on your phone** | A bar at the bottom with Home, Chat, Tasks and Approvals; Settings becomes a row of tabs. |
| **Eleven themes** | Dark, Light, Matrix, Glass, Nord, Tokyo Night, Dracula and more, in Comfortable or Compact spacing. |

<p align="center">
<img src="docs/images/dashboard.png" alt="The dashboard" width="49%"> <img src="docs/images/chat.png" alt="A project chat with a team of agents" width="49%"><br>
<img src="docs/images/approvals.png" alt="Approving a plan" width="49%"> <img src="docs/images/tasks.png" alt="The tasks board" width="49%"><br>
<img src="docs/images/map.png" alt="Infrastructure map" width="49%"> <img src="docs/images/settings.png" alt="The Settings area" width="49%">
</p>
<p align="center"><img src="docs/images/mobile.png" alt="Apiary on a phone" width="80%"></p>

All screenshots use made-up projects and example addresses. They are made with `scripts/docs-screenshots.mjs`, so they can be redone after any change.

## Roadmap

What just landed, what is being worked on and what comes next: see the [roadmap](docs/roadmap.md).

## Safe by default

- Listens only on your own computer. It will not open to the network without an access token.
- Agents ask before creating sub-agents, merging, or running commands that change things.
- New projects use **Safe** access; **Full access** is a per-project choice.
- Work happens in separate git branches, and nothing is pushed until you open a pull request.
- Passwords and keys go in an AES-256-GCM vault, never into chat.

Run `bash scripts/security-check.sh` for a self-test with a report you can share. More in [SECURITY.md](SECURITY.md) and the [security checklist](docs/reference/security-checklist.md).

Agents can run commands as your user. Try Apiary on a machine or virtual machine you are happy to experiment on first, and never expose it directly to the internet.

## Support

Apiary is free to use. If it saves you time, a coffee helps keep it going. Nothing is locked behind it.

<a href="https://www.buymeacoffee.com/aber28" target="_blank"><img src="https://cdn.buymeacoffee.com/buttons/v2/default-yellow.png" alt="Buy Me a Coffee" style="height: 60px !important;width: 217px !important;" ></a>

## Documentation

Full guides (install, using Apiary, reference, security) are in [`docs/`](docs/README.md) and online at <https://aber-28.gitbook.io/aber-28-docs/>.

## Licence

**Free to use, source visible, not open source.** You can use Apiary for yourself or your team and read the code. Running it inside your own company or team is fine; offering it to outside people as a service is not. You may not copy it, sell it or build a competing product from it.

> **Use at your own risk.** Apiary lets AI agents run commands and change files. You are responsible for how you use it and for what the agents do. The author is not liable for any damage, data loss or costs. Back up what matters and review what agents ask to do. See [LICENSE](LICENSE) for the exact terms.

## Development

```bash
npm test                    # run the tests
APIARY_MOCK=1 npm start     # try it with a pretend AI
```
