# Connect Cloudflare (MCP)

With Cloudflare connected, your agents can work on your Cloudflare account for you: check or change DNS records, look at tunnels, review firewall rules, and so on. They use **Cloudflare's own official MCP server**, which covers the whole Cloudflare API. They can only do what your token allows, and they ask you before every use.

**You need:** a Cloudflare account, about 5 minutes, and an unlocked Secrets vault in Apiary (**Settings → Security → Secrets vault**).

## Step 1: Create the token on Cloudflare

1. Sign in to the [Cloudflare dashboard](https://dash.cloudflare.com/profile/api-tokens) and open **My Profile → API Tokens**.
   - If you see the newer **Settings** view instead, go to **User settings → API credentials → API tokens**.
2. Press **Create token**.
3. Choose a starting point:
   - To let agents **manage DNS for one domain**, pick the template **Edit zone DNS**. This is the most common choice.
   - To let them **only look**, choose **Start from scratch** and give **Read** permissions only.
4. Give the token a name you will recognise, for example **Apiary agents**.
5. Under **Zone Resources**, choose **Include → Specific zone** and pick your domain. Avoid *All zones* unless you need it.
6. Leave **Client IP address filtering** empty. Cloudflare's MCP server does not yet accept tokens that are restricted to an IP address.
7. Optional: under **Token expiration**, pick an end date.
8. Press **Continue to summary**, check it, then press **Create token**.
9. **Copy the token now.** Cloudflare shows it only once. A user token starts with `cfut_`.

Cloudflare's own guide, with pictures: [Create API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/).

> Tip: an **account API token** (**Manage account → Account API tokens**) works too. It is better if the token should keep working when people leave the account. If you use one, also add the permission **Account Resources → Read**, so Cloudflare's MCP server can find your account by itself. Apiary accepts both kinds.

## Step 2: Add it to Apiary

1. In Apiary, open **Infrastructure → Library** and pick **Cloudflare**.
2. Give it a name, for example **Cloudflare**.
3. Paste the token into **API token**. There is no address, username or password to type.
4. Press **Add and test**. Apiary asks Cloudflare whether the token is active, and shows a green tick and your account name when it is.

## Step 3: Use it

Ask an agent (on **Claude Code**) something like:

> *Check the DNS records for example.com and tell me if anything looks wrong. Don't change anything.*

The agent asks to use the **Cloudflare login**. Approve it under **Approvals**, either once or always. That turn then has Cloudflare's tools. Ask it to describe a change before making it, and say "go ahead" when you're happy.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| *Cloudflare did not accept this token* | The token was not copied completely, or it has expired. Create a new one (step 1) and paste it again. |
| *The token is disabled* or *expired* | Roll or create the token again on Cloudflare, then edit the login in **Settings → Security → Secrets vault**. |
| The agent says it **has no permission** | The token does not include that permission or domain. Edit the token on Cloudflare (**API Tokens → Edit**) and add it. Nothing changes in Apiary. |
| The tools don't appear | Check the agent uses **Claude Code**. MCP tools are not available to Codex agents yet. Also check that you approved the login and that the vault is unlocked. |

## Removing access

On Cloudflare, open **API Tokens** and **Delete** the token. This stops it everywhere at once. Then, in Apiary, remove the Cloudflare entry from **Infrastructure → Devices** and its login from the Secrets vault.
