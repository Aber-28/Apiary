# Your CEO and the setup interview

At the end of the setup wizard Apiary creates your **CEO**, the agent you talk to in the main chat.

1. Name your CEO. A comic-book style name is suggested; type any name you like.
2. Answer a few questions. The AI asks them one at a time (infrastructure, network, goals, tools). Choose a suggestion or type your own answer. Never type passwords here.
3. Review the proposed team (usually 4 or 5 people). Each has a title, a reason, a name you can change, and an automatically written profile with guardrails. Untick anyone you do not want.
4. Apiary writes everything as Markdown files in `~/.apiary/agents/` and `~/.apiary/org/company.md`.

Skipped it? The Chat page shows **Set up my CEO** until you do it. Edit any profile later with **Edit profile** on the agent.

## Names

Every agent has a name (default: an original comic-book style codename) and a title (for example Network Engineer). Rename anyone in Edit profile or while approving a hire.

## Markdown files

Profiles are plain Markdown. The file is the source of truth: edit it in Apiary or in any editor and the agent uses the new text next turn.

## Answering the questions
Each question offers suggested answers. You can **pick several**, and you can **write your own words** in the box below them (for example to add detail). Press **Send answer** to send them together.

## The CEO leads every project

The CEO coordinates new projects and tasks by default. The CEO assigns technical work to specialists, tracks their progress, and reports what they verified. If a specialist needs you to approve an action, grant access, or run a command they cannot run, the CEO relays that specific request on the task. You can choose someone else as **Responsible** for a project at any time.

## Naming your team after characters

On the Your team step you can name everyone after stories you like. Pick comics, films, cartoons or manga, tick titles from the list of 20 (or type your own, separated by commas), and press **Auto suggest names**. The CEO and each team member get a character whose name fits their job. You can change any name afterwards. If the AI cannot be asked, Apiary uses a built-in list of names for the kinds you picked.


## Names come first

Before the CEO is created, the setup guide asks what your agents should be called. Pick comics, films, cartoons or manga, tick titles or type your own separated by commas, or skip to keep the default names. On the CEO step, press **Suggest names** to get clickable ideas based on your choice, or type any name. The team step then fills in a fitting name for every job from the same choice; **Suggest the names again** asks for a new set.
