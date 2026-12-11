# Connect Notion (MCP)

With Notion connected, your agents can search, read, create and update pages and databases in your Notion workspace. For example, they can write up a meeting, keep a task list up to date, or file a report. They use **Notion's own official MCP server**, and they ask you before every use.

**You need:**

- A Notion workspace on the **Business** or **Enterprise** plan. Notion only offers MCP tokens on these plans.
- A **workspace owner** to create the token. If that isn't you, send them this page.
- An unlocked Secrets vault in Apiary (**Settings → Security → Secrets vault**).
- About 5 minutes.

> **On the Free or Plus plan?** Notion's MCP server then only allows a browser sign-in. An agent running on its own cannot complete that, so this connection won't work for now. The [Notion MCP getting-started page](https://developers.notion.com/guides/mcp/get-started-with-mcp) explains the options.

## Step 1: Create the MCP token in Notion

1. Sign in to Notion as a **workspace owner**.
2. Open Notion's **Developer portal**. You can reach it from Notion's [MCP getting-started guide](https://developers.notion.com/guides/mcp/get-started-with-mcp).
3. Press **New MCP token**.
4. Give it a name you will recognise, for example **Apiary agents**, and choose the workspace.
5. Choose what it may do. Pick the **smallest access that works**, for example read-only, or only certain pages, if Notion offers that choice.
6. Create the token and **copy it now**. Keep it somewhere safe until you have pasted it into Apiary.

Notion's own instructions are on [Get started with Notion MCP](https://developers.notion.com/guides/mcp/get-started-with-mcp). The portal's screens can change, so follow Notion's wording if it differs from the steps above.

## Step 2: Add it to Apiary

1. In Apiary, open **Infrastructure → Library** and pick **Notion**.
2. Give it a name, for example **Notion**.
3. Paste the token into **MCP token (official Notion MCP)**.
4. Press **Add and test**.

**Add and test** checks that Notion's MCP server can be reached. It doesn't check the token itself. The token is first used when an agent asks for it, and a mistake shows up then (see the table below).

## Step 3: Use it

Ask an agent (on **Claude Code**) something like:

> *Search Notion for our network notes and summarise what is out of date. Don't change anything yet.*

The agent asks to use the **Notion login**. Approve it under **Approvals**, either once or always. That turn then has Notion's tools.

Notion's MCP server can also **suggest edits** that you accept or reject inside Notion. That's a safe way to let an agent propose changes to important pages. Ask for it, for example: *"Suggest the changes as suggested edits in Notion."*

## If something goes wrong

| What you see | What to do |
| --- | --- |
| The agent says Notion **refused** the token, or **unauthorised** | The token was not copied completely, or it was revoked. Create a new one (step 1), then edit the login in **Settings → Security → Secrets vault**. |
| The agent **can't find a page** | The token can't see that page. Widen its access in Notion's Developer portal, or share the page with it. |
| *New MCP token* is missing | Only **workspace owners** on **Business** or **Enterprise** can create one. Ask the owner, or check the plan. |
| The tools don't appear | Check the agent uses **Claude Code**. MCP tools are not available to Codex agents yet. Also check that you approved the login and that the vault is unlocked. |

## Removing access

In Notion's Developer portal, **delete (revoke)** the MCP token. This stops it everywhere at once. Then, in Apiary, remove the Notion entry from **Infrastructure → Devices** and its login from the Secrets vault.
