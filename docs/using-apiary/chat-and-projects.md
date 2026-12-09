# The main chat and projects

Apiary opens on **Chat**: a general assistant for questions, thinking out loud and quick tasks. It is not part of any project, it never needs a folder, and it remembers your earlier conversations (see [Memory](memory.md)).

![A project chat: the lead, its team on the right, and a question waiting for you](../images/chat.png)

When something becomes real work with its own goals and files, such as a website, an app or a report series, start a **project** (the **New project** button). Each project is a separate space with:

* its own **lead**, and optionally a ready-made [team](teams-and-hiring.md);
* its own **Organisation** chart of the people on it;
* its own **Files** tab for documents and data;
* its own chat, terminal and, for repositories, branches and pull requests.

Nothing from one project leaks into another: the chat, team and files belong to the project, and project notes in memory are shared only inside it.

## Files: documents and data

Open a project and choose the **Files** tab. A project that Apiary created for you starts with `documents` and `data` folders. You can:

* browse folders and open text files;
* edit and save a file, create a **New document**, delete a file, or download any file;

Agents work in the same folder, so what you save is immediately visible to them, and what they write appears here. For a git repository project this is the lead's checkout, and agents commit their work on their own branches as usual.

Files up to 2 MB can be saved from the browser. The `.git` folder is managed by Apiary and cannot be opened, and nothing outside the project folder can be reached (links that point outside are refused).

## Who is responsible

Every project shows a **Responsible** agent, in the project's header and on its card in the Projects list. It starts as your CEO, and the CEO leads every project: he does the work himself or hands it to the specialists he created. Existing projects keep whoever was responsible. Change it from the drop-down to any teammate or another project's lead.

The responsible agent is the one who answers for it: it can give the lead work or ask how it is going, and the lead can report back to it. Tasks work the same way, with **Responsible** on every card (see [Tasks](tasks.md)).

## Attaching pictures and screenshots

You can show your agents what you mean instead of describing it.

- **In a chat:** click the paperclip next to the message box, or paste a screenshot straight into the box (Ctrl+V / Cmd+V), or drag a picture onto the chat. Small previews appear above the box; click the × on one to remove it. Then press Send.
- **On a task:** the New task form and the Edit task dialog both have a paperclip. The pictures stay with the task, show on its card and page, and go to the agent when the task starts.

What happens next: the agent looks at the picture and acts on it, for example "the button overlaps the total, fix it". With Claude Code and Codex the AI opens the picture itself; with a web (API key) connection the picture is sent along with your message.

Good to know:
- PNG, JPEG, GIF and WebP only, up to 6 pictures per message and 8 MB each. Big screenshots are shrunk in your browser first.
- Pictures are stored privately in Apiary's own folder (not inside your projects). By default each one is deleted 30 days after it was attached. Change this under **Settings → Security → Access and safety → Pictures and screenshots**: 30, 90, 180 or 365 days, or never delete.
- Anything visible in a picture goes to the AI you chose, so avoid screenshots that show passwords or keys.

## Code you can copy

When an agent gives you a command to paste into SSH or a terminal, it appears in a dark code box with a **Copy** button, one command per line. Short names and file paths inside a sentence show as `inline code`.

## A chat is not a task

A plain question or conversation with your CEO stays in the chat and opens no task. A task is opened only when the message is work: the CEO marks it as a job, or hands it to someone. The chat then says "Opened T-0012 for this", and your follow-ups stay in that task. The same goes for Telegram. If your CEO treats real work as a chat, ask it to make it a task.

## The team talks like a group chat

When your CEO or a lead hands work to someone, the chat reads like a group conversation in plain words. The lead says who it is for (for example "@Neo: check the tests"), Neo answers "Got it, I'll take T-0012…", and when the work is finished Neo says "Done with T-0012. Handing it back to the CEO.", followed by Neo's real report. If someone gets stuck they say so, with the reason. These short lines are written by Apiary itself, so they cost no tokens and are not added to search.

## Questions for you

When an agent is waiting for your answer, a "Waiting for you" bar with large buttons sits above the message box, outside the scrolling conversation. See [Approvals](approvals.md).

## Long chats

Chats stay fast however long they get. Above 1,500 messages, older ones move to an archive file. The chat shows the newest messages, and **Show earlier messages** loads older ones, including from the archive. The general chat, each project and each standalone task or ticket are separate rooms: what is said in one does not appear in another (see [Memory](memory.md)).

