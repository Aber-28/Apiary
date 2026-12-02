# The standing team

Agents are permanent members of your team, like employees, not helpers made for one job.

## Reuse comes first

Before the CEO creates anyone, it is shown the team: who is free, their role and what they did before. If someone fits, it gives them the work and no new agent is made. The agent keeps its messages, logs and memory, and is shown its earlier jobs.

A new agent is the last choice. The CEO has to say in one line why nobody fits (`why_new`). If a free agent looks like a good match for what it asked for, Apiary holds the request back and names the candidates instead.

An agent the CEO created joins the standing team the first time it is reused. After that it can be given work from any project. Helpers created inside a project stay with that project and are reused there.

Each reused job starts a fresh conversation, so an old task does not leak into a new one and you spend fewer tokens. What the agent learned lives in its memory and its list of past jobs.

## Retiring

Open an agent and press **Retire**. A retired agent gets no work, is not offered to the CEO and cannot be messaged. Nothing is deleted: its messages, logs, tasks and audit trail stay, and **Restore** brings it back. An agent that is working cannot be retired. The CEO can ask to retire an agent; you are always asked.

## Approvals and rules

- Creating, hiring or retiring an agent asks you, unless the project is set to "Don't ask" or you have a rule written for that kind of request. A rule that says "allow anything from <agent>" does not cover them.
- Giving work to an agent that already exists needs no approval.
- The audit log records every creation, reuse, joining the team, retirement and restore.
