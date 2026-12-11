# MCP connections

**MCP** (Model Context Protocol) is a standard way for an AI agent to use another service's tools directly, such as reading your Notion pages or changing a DNS record in Cloudflare. The service runs the tools itself, on its own *MCP server*. Apiary only connects your agent to it.

Apiary has three MCP connections, and each uses the service's **own official** MCP server:

| Service | What agents can do | What you need | Guide |
| --- | --- | --- | --- |
| **Cloudflare** | Everything the Cloudflare API allows, limited to what your token permits (DNS, tunnels, firewall rules and so on) | A free or paid Cloudflare account, and an **API token** | [Connect Cloudflare](cloudflare-mcp.md) |
| **Notion** | Search, read, create and edit pages and databases | A Notion **Business or Enterprise** workspace, and a workspace **owner** to create an **MCP token** | [Connect Notion](notion-mcp.md) |
| **Home Assistant** | See the state of your home, and control the devices and automations you allow | Home Assistant **2025.2 or newer**, and a **long-lived access token** | [Connect Home Assistant](home-assistant-mcp.md) |

All the other Library entries, such as Proxmox, UniFi and Linux servers, connect directly with an API key or SSH. They need no MCP setup.

## How it works, in short

1. You create a token on the service's website. It works like a password, and you choose what it is allowed to do.
2. You add the service from **Infrastructure → Library** in Apiary and paste the token. Apiary keeps it encrypted in your **Secrets vault**.
3. When an agent needs the service, it **asks you first**. You approve once, or always, under [Approvals](../using-apiary/approvals.md). For that turn only, the agent gets the service's tools.
4. The token travels to the agent's process in memory for that turn only. It is never written into a file, the chat or the logs.

## Before you start

- **Set up the Secrets vault** under **Settings → Security → Secrets vault**, and make sure it is **unlocked**. Tokens are stored there. See [Secrets vault](../using-apiary/secrets-vault.md).
- **Use a Claude agent.** MCP connections currently work for **Claude Code** agents only. A Codex agent can still use a Cloudflare token for direct API calls, but not Cloudflare's or Notion's MCP tools.

## Good habits

- Give each token **only the access it needs**. For example, DNS for one domain, edit access to one Notion area, or only the Home Assistant entities you expose.
- Set an **expiry date** where the service offers one, and put a reminder in your calendar.
- If a token may have leaked, **delete it on the service's website first**, then remove it from Apiary's vault.
