# Memory

Every agent remembers. Before each turn Apiary adds a short **MEMORY** section to the agent's instructions, built from:

* **Notes**: things you or an agent asked to always remember;
* **Tonight / earlier today**, **yesterday**, **earlier this week**, **earlier this month** and **further back** (up to a year and more): what the agent did and was asked, newest first;
* **Related history**: anything older that matches what you are asking now, found by keyword.

This applies to **every** agent: the main chat, project leads, team members and helpers. Specialists keep their own history across projects (the Networking specialist remembers its past jobs in a new project), and a project's notes are shared by everyone working on it.

## How it is recorded

After an agent finishes a task, Apiary stores a short record: who asked, what, and the answer. Agents can also save a lasting fact themselves with a block in their reply:

````
```apiary-remember
{"text":"The VPN port is 51820","scope":"project"}
```
````

`scope` is `agent` (only that agent), `project` (the whole team on this project) or `global` (everyone, in every project).

## Nothing is forgotten

Records older than 90 days are folded into one **summary per agent and month**, so the file stays small while a year-old conversation can still be found. Nothing is deleted unless you choose **Forget** on it.

## Managing it

Open **Agents → Memory** to search, filter by agent, add a note for every agent, forget items, or turn memory off. Memory is stored on your machine in `~/.apiary/memory.json` (readable only by you). Nothing is sent anywhere except as part of what an agent is already told, and memory is background context: your current message and the agent's standing instructions come first.

## Separate rooms

The general chat is a conference room. Each project is its own room, and so is each standalone task (one you create on the board without a project). What happened in a room stays in that room: an agent working in one project does not recall that project's history in the general chat, in another project or in a task, even though it is the same agent.

An agent's own notes (things you told it to always remember) follow it everywhere. Notes saved for a project stay in that project.

When an agent is asked about something that was worked on in another room, it is told only **who** worked on it and in which room. It can ask that agent directly, without needing your approval. It does not see the other room's chat or memory.

The chat follows the same rule. When an agent works on a standalone task or a support ticket, the conversation is kept with that task (on its page) or in the ticket, not in the agent's own chat. The CEO's general chat only shows what you said to it there.
## Learned skills

When a PostgreSQL-managed task is independently verified, its agent can keep a short reusable procedure privately. Apiary recalls relevant procedures for that agent in the same project or organization scope. The Memory setting controls learning and recall. Tool approvals still apply.

To share a skill, tell its agent in the same project chat which procedure and teammate you mean, then approve the request. Sharing applies to that version of the procedure.
