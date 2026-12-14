# Tasks

![The Tasks board](../images/tasks.png)

The **Tasks** page is a board with five columns:

| Column | Meaning |
|---|---|
| Needs you | Waiting for a decision, an answer or a review |
| Working | Someone is working on it |
| Waiting on another task | A prerequisite is unfinished |
| Not started | A ready task or an idea on the back burner |
| Done | Finished |

Use **New task** to add work. Choose **Back burner** for an idea or **To do (ready to start)** for work that is ready. Set the project, agent and labels as needed. Open a task by its title. For cards in **Needs you**, **Open and answer** takes you to the action that needs your attention.

An ordinary request stays on one board task. Open it to see proposed steps under **Checklist** and delegated work under **Subtasks**. You can ask to create separate board tasks when you need to track them independently.

On the PostgreSQL-managed beta, see [PostgreSQL-managed tasks](managed-tasks.md) for running, scheduling and independently reviewing a task. The chat and task controls described below apply to ordinary tasks.

## Every task has an agent

A task always has someone to do it. When you add one, **Who does it** starts as your CEO, who can hand it to a specialist. Choose anyone else from the list, or change it later with **Edit**. Clearing it puts it back on the CEO.

Press **Start** on a card to send the task to its agent now. It moves to *In progress*, and you follow it in that agent's chat.

For an ordinary **To do** task, tick **Start automatically when ready** when creating or editing it. The option starts off. Apiary waits for its prerequisites and for its assigned agent to be free. Any required approvals still apply. The option clears when the task leaves **To do**. PostgreSQL-managed tasks use the scheduling controls in their execution panel.

## Tasks inside a project, and for each agent

Every project has a **Tasks** tab between Chat and Plan. It lists the project's tasks grouped by status, and for a blocked task it shows why. Select an agent in the Team list and the same tab shows the tasks in that agent's name.

## Closing a task or a project by saying so

For an ordinary task, ask its agent to close it. Apiary's evidence check can require files, command results, or a written answer before the task counts as done. For a project, say “the project is done” and review the closeout prompt. Confirming puts it at 100% and in Maintenance.

## When a task is stuck

A blocked task shows **Why it is stuck** and **What to do**, with numbered steps. For example, if the AI ran out of credits it tells you to switch the AI in the chat header, and if the agent is waiting for an answer it points you to Approvals.

If a chat task or handoff shows **No active run**, open its conversation and check what was completed, including any external changes. Open any unfinished subtasks from the **Subtasks** list and review those first. When you know what still needs doing, use **Start work on this task** on the task that needs to resume.

## The conversation on a task

The Conversation on a task page reads like the chat: your messages on the right, each agent's on the left in its own colour, newest at the bottom, already scrolled down when you open it. Handoffs and other events show as thin grey lines between the messages, code appears on a black background, and your own paragraphs are kept as you typed them.

Type your reply in the box directly under the conversation. Enter sends it, Shift+Enter adds a line, and your message appears at once. While the agent works you see "Name is working on this…", and anything waiting for your approval appears below the conversation with buttons. The whole conversation is shown, never cut short (the History list below stays newest first). If you prefer the newest message on top, use "Show newest on top".

On a finished task, **Reopen and send** moves the task back to **Working** before the agent picks up your follow-up. The task keeps its code and conversation history.

Use **Attach** to add files to your reply. You can also drop them onto the conversation or paste a screenshot. [Attaching files and screenshots](chat-and-projects.md#attaching-files-and-screenshots)

## Dependencies (what waits for what)

Apiary keeps a specialist's handoff linked to its main task. Follow-ups can continue the same handoff, and automatic prerequisite checks appear in the assigned task's **Checklist**. A specialist's request for help goes back to the task owner on the existing task.

Open **Workspace → Dependencies** to see, on one screen, which tasks are held up and by what. Each task is a box (colour shows ready, working, waiting, blocked). An arrow goes from the task that must finish first to the task waiting for it. A task that holds up several others has a thick orange outline and says "holding up 3", and the longest chain of waiting is drawn in orange because it decides when everything is finished. Hover a task to light up everything connected to it; click it to open it. "Only blocked or waiting" hides the rest.

To make a task wait for another, open it and use **Waiting for** in the Details. Apiary refuses a choice that would make two tasks wait for each other forever and says which tasks are involved. A task also waits for its own unfinished subtasks, shown as a dashed arrow. Finished tasks leave the picture.

## Work in progress

The **Work in progress** button at the top of every page shows how many agents are working. Hover over it (or click it) to see who is doing what; click an agent to open their chat, or the task to open that task.

## The task page layout

On a task, the Conversation takes the middle of the page. On the right: why it is stuck and what to do, the details, the status, what it waits for, subtasks and history. On a narrow screen the conversation comes first and the rest follows below it. Chats with a team or tasks show the same kind of panel on the right: the team and the open tasks, with a link to the picture.

## Cancelling a task

Press **Cancel** on a task (on the Tasks page or the task's own page). Whoever is working on it is stopped, its open parts are cancelled too, and the task is closed as "Cancelled by you". In a chat, typing just **cancel** (or *stop*, *never mind*) does the same for the work that agent is doing. It never creates a task called "cancel", and it costs nothing because no AI is asked.

## Simple changes are done directly

Some plain requests are done by Apiary itself, instantly, without waking any agent: for example "change all agents to use Codex instead of Claude". Apiary switches every agent's AI and tells you what it changed. This works even when one AI has run out of credits. The CEO is also told not to hand Apiary's own settings to teammates.

