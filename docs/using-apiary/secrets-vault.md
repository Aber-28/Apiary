# Secrets vault

Passwords, tokens and keys are never stored in plain text.

- Create the vault under **Settings → Security → Secrets vault** and choose a passphrase. It is never stored; if you forget it the secrets cannot be recovered.
- Add secrets: a name, an optional **username**, the secret itself (password, token or key) and a note. A token or key needs only the secret. A login needs both. You can add or change the username later. Values are encrypted with AES-256-GCM.
- **Choose who may use it.** Under *Who may use it*, pick an agent from the drop-down, choose *Ask me each time* or *Always allowed*, and press **Add**. Agents with access are listed below, where you can change the choice or press **Remove**. An agent that is not listed has no access.
- When an agent needs a secret you get an approval: **Allow once**, **Allow always** or **Deny**.
- The value is handed only to the command that runs, as an environment variable named `APIARY_SECRET_<NAME>` (and `APIARY_SECRET_<NAME>_USER` when you set a username), and is removed from messages, logs, memory and minutes.
- The vault locks when Apiary restarts. Unlock it with your passphrase; agents cannot use secrets while it is locked.

Do not paste secrets into chats: use the vault.

## What agents know about secrets

Each agent is told the **names** of the secrets assigned to it (never the values), so you can just say "use the router login". Your CEO and project leads also see which teammate holds which secret, and hand the job to that person, who asks for the secret themselves.

## How an agent can use a secret when the vault is locked and password protected

It cannot open the vault, and it never gets the passphrase. Only **you** unlock it, in the browser, and Apiary keeps the key in memory only while it runs (it locks again on every restart). When an agent needs a secret:

1. It asks by name. Apiary checks that the vault is unlocked and that the secret is assigned to that agent.
2. Unless you chose *Always allowed*, you approve each use.
3. Apiary hands the value to that one agent for that one task, as an environment variable for its shell commands. It is removed afterwards.
4. Agents never see the value in the conversation: it is hidden in what is shown and saved.

If the vault is locked, agents are told so and nothing is handed out. Apiary's own access token is never passed to agents.

## Kinds of secret

When you add a secret you choose what it is. Agents you give access to can use all three.

| Kind | You enter | What the agent can do with it |
| --- | --- | --- |
| **SSH login** | Server, port, username, and a password **or** a private key | Log in with `apiary-ssh "Name" -- command`. Apiary handles the password or key and never shows it to the agent. |
| **Login** | Username and password | Gets both as environment variables for one task, for websites, databases, routers and so on. |
| **API key or long-lived token** | The key or token | Gets it as an environment variable for one task, for example in an `Authorization` header. |

### SSH logins

* For a **private key**, press **Choose the key file** and pick it (for example `~/.ssh/id_ed25519`). The key is read by your browser and sent to the vault. It is never displayed. You can paste it instead.
* Keys must **not** have a passphrase. Make a dedicated key for Apiary with `ssh-keygen -t ed25519 -N "" -f ~/apiary_key` and add the public half to the server.
* The agent runs, for example, `apiary-ssh "Lab server" -- uptime`. Ssh options go before the `--`, for example `-L 8080:localhost:80`. Leave out the command for a shell.
* Passwords are given to ssh through its own password prompt mechanism, and keys through a short-lived `ssh-agent`. Neither is written to a file or put on a command line.
* The first time you connect to a server, its fingerprint is remembered in Apiary's own `known_hosts` file (`~/.apiary/known_hosts`). If the server's key later changes, ssh refuses to connect and the agent is told, which protects you from impostors.
* Agents with **Safe** access, and Codex's default sandbox, may not be allowed network access. Use **Full access** for projects that need to reach servers.
* The OpenSSH client (`ssh`, `ssh-agent`, `ssh-add`) must be installed. It is on most Linux desktops. Otherwise: `sudo apt install openssh-client`.

## The CEO can use any secret

Your CEO (the general agent) can use any secret in the vault without asking. Other agents still ask, and you give the final yes. The CEO cannot hand a secret on to another agent by itself. Use of the secret is recorded in the audit log.

## When an agent asks for a secret that is not assigned to it

You do not have to assign every secret in advance. If an agent asks for a secret it does not hold (for example you gave "website ssh" to your CEO, but the project's lead agent is the one doing the work), you get an approval card that says the secret is **not assigned** to that agent:

* **Allow once** lets it use the secret this one time and nothing is stored.
* **Always allow** also assigns the secret to that agent for good. You can remove that on the Secrets page.
* **Deny** tells the agent no, and it does not look for the secret anywhere else.

## Auto-unlock

The vault locks every time Apiary restarts, and updates restart it. To avoid unlocking by hand each time, open **Settings → Security → Secrets vault**, enter your passphrase under **Auto-unlock** and turn it on.

* After a restart, Apiary opens the vault by itself using a key file that only your user can read. It lives in `~/.config/apiary/vault.key`, **outside** the Apiary folder, so an export or a backup of `~/.apiary` never includes it.
* Your passphrase still works. If you press **Lock now**, the vault stays locked until the next restart or until you enter the passphrase.
* This protects the vault if someone gets a copy of your backup or export. It does **not** protect against someone who is signed in to this computer as you, because they can read the key file too. Leave it off if that matters more to you than convenience.
* Turn it off from the same card. That deletes the key file.
* On a new computer, or after an import, the vault stays locked until you enter the passphrase.

## When the agent uses the wrong name

If an agent asks for a secret by a name that does not exist, you get an approval with a dropdown of your secrets. Choose the right one, then **Allow once** or **Always allow**. The agent is told the correct name for next time.
