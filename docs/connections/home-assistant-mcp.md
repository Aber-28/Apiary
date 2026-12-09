# Connect Home Assistant (MCP)

With Home Assistant connected, your agents can see the state of your home and control it. For example, they can check which lights are on, whether a flood sensor tripped, the state of the alarm, or why an automation did not run, and they can switch things or run automations for you. They use **Home Assistant's own MCP server**, built into Home Assistant since version 2025.2, and they ask you before every use.

**You need:**

- Home Assistant **2025.2 or newer**.
- An unlocked Secrets vault in Apiary (**Settings → Security → Secrets vault**).
- About 10 minutes.

## Step 1: Turn on the MCP server in Home Assistant

1. In Home Assistant, go to **Settings → System → AI**.
2. If the **Model Context Protocol** card shows an **Enable** button, press it.
3. Choose what agents may do. You can change this at any time:
   - **Device control** lets agents read and control only the entities you expose to voice assistants. You manage that list on Home Assistant's *exposed entities* page, so you decide exactly which lights, sensors and switches they can reach.
   - **Home Assistant** lets agents manage Home Assistant itself, such as automations and settings. It needs an administrator account.
   - **Read-only** removes every tool that changes something. This is a safe way to start.

Home Assistant's own page explains each choice: [Model Context Protocol](https://www.home-assistant.io/integrations/mcp_server/).

## Step 2: Create a token

1. In Home Assistant, open your **profile** (your name, bottom left) and the **Security** tab.
2. Under **Long-lived access tokens**, press **Create token** and name it, for example **Apiary agents**.
3. **Copy the token now.** Home Assistant shows it only once.

> **Safer option:** create a separate Home Assistant user just for Apiary, and make the token on that user. Agents then act under that name in Home Assistant's logbook. You can also switch that user off at any time without touching your own account. Note that the main MCP address requires an administrator account by default.

## Step 3: Add it to Apiary

1. In Apiary, open **Infrastructure → Library** and pick **Home Assistant**.
2. Give it a name, for example **Biancaneve**.
3. Type its address, for example `192.0.2.40` or `homeassistant.local`. The port is 8123 unless you changed it.
4. Paste the token into **Long-lived access token**.
5. Press **Add and test**. Apiary asks Home Assistant whether it accepts the token.

**If you reach Home Assistant over HTTPS**, for example through Nginx Proxy Manager, open the device under **Infrastructure → Devices** and set **Web address** to that address, for example `https://ha.example.com`. Agents use the same address for the MCP server: the web address plus `/api/mcp`.

## Step 4: Use it

Ask an agent (on **Claude Code**) something like:

> *Which lights are on right now, and did any flood sensor trigger today? Don't change anything.*

The agent asks to use the **Home Assistant login**. Approve it under **Approvals**, either once or always. That turn then has Home Assistant's tools. To let it act, say so: *"Turn off the hall light."*

## If something goes wrong

| What you see | What to do |
| --- | --- |
| **Add and test** says Home Assistant **refused the key** | The token was not copied completely, or it was deleted. Create a new one (step 2), then edit the login in **Settings → Security → Secrets vault**. |
| The agent **can't see a device** | That entity is not exposed to voice assistants. Expose it in Home Assistant, or turn on more tool sets (step 1). |
| The agent **can't change anything** | **Read-only** is on, or the token's user is not an administrator while the main address still requires one. |
| The tools don't appear | Check the agent uses **Claude Code**. MCP tools are not available to Codex agents yet. Also check that you approved the login, that the vault is unlocked, and that the MCP server is enabled in Home Assistant (step 1). If your address is plain `http://`, try your HTTPS address instead (see step 3). |

## Removing access

In Home Assistant, open your profile, then **Security**, and **delete** the long-lived token. If you made a separate user, switch that user off. Then, in Apiary, remove the device from **Infrastructure → Devices** and its login from the Secrets vault.
