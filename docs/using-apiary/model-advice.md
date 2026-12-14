# Choosing the right model

## Pick a model on any agent
Open an agent and use the **Model** dropdown in its header. The list is filled in for the AI that agent uses: models from the provider's API for Claude, and for Codex the models found on your computer plus a few common ones. Choose **Other…** to type any model name. Changing the model starts that agent with a fresh conversation.


Hard work deserves the most capable model. Routine work does not need it, and a faster model saves usage.

- When an agent suggests a hire it says how hard the work is. Apiary suggests a model (most capable, balanced, or fast and cheap) with a reason. Pick another on the approval card if you like.
- Open **Edit profile** on any agent to see the advice for its role and switch with one click.

Rough guide: security, legal and money work gets the most capable model; research, routine operations and summaries get the fast one; everything else gets the balanced one.


## Suggestions while agents work

Apiary watches how each agent is doing, and nudges in **both directions**:

* **Needs a stronger model.** If an agent has trouble with several recent jobs (its work is sent back by a reviewer, you deny its proposals, or its runs fail), Apiary suggests the next more capable model. If it is already on the most capable one, it suggests trying **the other AI** (Claude or Codex) instead, picking up from the [handover note](continuity.md).
* **Could use a cheaper model.** If an agent has done 10 jobs in a row smoothly on a very capable model that its kind of work does not need, Apiary suggests a cheaper one to save usage. If the work gets harder later, it will suggest going back up.

Each suggestion is a normal request under **Approvals**, with one click to accept. Nothing changes unless you approve. At most one suggestion per agent per day, and if you say no, that agent is left alone for a week. After any change the agent's record starts fresh, so it is judged on the new model.

### Automatic mode (off by default)

Under **Settings → General → Agent behaviour → Model suggestions** you can let Apiary make these changes **without asking**. When you turn it on you are shown a clear warning and must confirm:

* Apiary may use a **more capable model without asking**, which uses **more tokens**.
* It may also move an agent to a **cheaper** model when the work is easy, so there is **no guarantee an agent keeps using the same model**.

Every automatic change is written in the agent's chat (including that it can use more or fewer tokens) and recorded in the Audit log. You can turn it off at any time.

## Best AI for each role (one click for the whole team)

Under **Settings → General → Agent behaviour → Best AI for each role**, press **Review the team**. Apiary looks at every agent's job and shows what it would change:

* **Which AI.** Hands-on code and infrastructure work (engineering, data, networking) goes to **Codex**. Planning, writing, research, legal, finance, security, leading and everything else goes to **Claude**. If only one of them is connected, agents stay on that one and only the model is chosen.
* **Which model.** The most capable model for high-stakes work, a balanced one for everyday work, a fast and cheap one for routine work (see above).
* **Alternate AI.** Every agent has a model recommendation for the other provider, including agents whose current model already matches. Apiary uses that role-based choice when you switch providers or when a run falls back to the other connected AI.

Every change is listed with the reason and a tick box. Untick any agent you want to leave alone, then press **Apply selected**. Nothing changes before that. Agents that are busy at that moment are skipped, so their work is not cut off. A changed agent starts a fresh conversation with its AI (what it remembers is kept), the change is written in its chat and in the Audit log, and a stronger model can use more tokens. This is a starting point based on the job, not a promise that one AI is always better: you can change any agent by hand afterwards.

## Switch the team to a backup provider

Open **Switch AI** beside **Server** in the top bar from any page. On phones, tap the button with two arrows. Choose **Claude → Codex** or **Codex → Claude**, then click **Fail over**. The backup provider must be connected. Each idle agent on the source provider moves immediately. Agents who are working or waiting for approval finish their current work on their existing provider, then switch automatically.

Click **Fail back** in the same panel to switch all agents on the backup provider to the other provider, including agents that were already using the backup. Apiary restores a saved model where it has one and otherwise picks a model suited to the agent's role. The panel lists agents waiting to switch. Choosing the other direction cancels any queued switches from the previous direction.

For a single agent, open **Agents → All agents**, choose the agent, and use **AI** in its chat header. On mobile, tap **Details** to reveal the dropdown.

## The list of models

The list comes from the AI itself where it can: your API key's list for Claude and OpenAI, or the list Codex keeps on that computer. Without those, Apiary offers built-in names (including Claude Fable 5.2). If an AI tells Apiary that a model does not exist or is not allowed any more, that model is removed from the lists automatically and the agent uses the default model instead. If a model you can use is missing, choose **Other…** in the model dropdown and type its exact name.
