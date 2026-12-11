# The setup wizard

The first time you open Apiary it walks you through setup. You can return to it later under **Settings → General → Setup guide** or from the **Help** menu (the **?** at the top).

## Step 1: Connect your AI

Apiary first **checks what you already have**. If Claude Code or Codex is installed or an API key is saved, it makes a tiny real test request to confirm you are actually signed in. Each service then shows one of:

* **Connected**: nothing to do.
* **Not connected**: with the reason and what to do next.

For anything not connected, choose how to connect it:

* **Terminal**: install the command if needed (`npm install -g @anthropic-ai/claude-code` or `@openai/codex`), sign in once in a terminal (`claude` / `codex login`), then press **I have signed in. Check again**.
* **Web · API key**: paste your key and press **Save and check**. Web agents can chat but cannot edit files.

You need at least one AI connected to continue.

## Step 2: Default models

For every connected AI, pick the model it should use by default:

* With an **API key**, the list comes straight from your account.
* With a **terminal login**, Apiary offers suggestions. Leave it on **Default (let it choose)** to use whatever the command is set to, or choose **Other…** and type any model name your plan allows.

If both AIs are connected, you also choose **which one leads new projects** by default. Individual projects and saved agents can still override the model.

## Steps 3–5: Team, CEO and meetings

Choose names and a starting workforce in **Your team**. You can start with the CEO alone or review a starter workforce. Answer the CEO’s questions about your goals, then review the setup before creating the team. Set a meeting schedule or leave meetings off. See [Your CEO and the setup interview](../using-apiary/ceo-and-setup-interview.md).

## Step 6: GitHub (optional)

Press **Sign in with GitHub** and type the code it shows on github.com (no terminal needed), or use a personal access token, or skip it. See [Connect GitHub](../github/connect.md).

## Steps 7–8: Vault and sign-in

Create a [secrets vault](../using-apiary/secrets-vault.md) if you need to save credentials, and keep its passphrase somewhere safe. The standalone wizard can create a local [sign-in](../using-apiary/sign-in.md). The managed installer creates this account before you open the app.

## Step 9: Run automatically?

For the PostgreSQL-managed beta, choose service startup in the installer. The options below apply to standalone installations.

Choose whether Apiary should **start by itself when you log in**:

* **Yes**: Apiary installs a systemd *user* service (no root needed). Tick **Switch to the background service now** to hand over right away; Apiary restarts and the page reloads on its own. Otherwise it starts at your next login.
* **No**: you start it yourself with `apiary`.

If this machine has no systemd user session (for example inside a container), Apiary says so and you can continue without it.

## Step 10: All set

A summary of what is connected, the default models, and whether Apiary starts automatically. Press **Open Apiary** to start your first project.

## Changing things later

| What | Where |
| --- | --- |
| Connections, keys, models | **Connections** (each service has its own page) |
| Run automatically at login | **Settings → System → Startup**, or `apiary service install` / `uninstall` |
| Default AI for new projects | **Setup guide** (step 2) |
| Run the wizard again | **Settings → General → Setup guide**, or **Help → Setup guide** |
