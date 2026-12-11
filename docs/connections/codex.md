# Codex

## Terminal

On the provider page under **Settings → Connections**, choose **Terminal**. If the CLI is installed, **Sign in to Codex** opens the browser sign-in flow. You can also sign in from a terminal on the Apiary machine.

```bash
npm install -g @openai/codex
codex login
```

Apiary runs `codex exec --json` and resumes sessions between turns. **Safe** access uses the `workspace-write` sandbox; **Full access** uses `danger-full-access`. Codex has no system-prompt flag, so Apiary sends its team instructions with the first message.

## Web (API key)

Paste an OpenAI API key and **enter a model name** (required) under **Settings → Connections → Codex → Web · API key**. Web agents are text-only.

## Test it

Press **Test connection** to send a small request. The page shows the result and when the last explicit test ran.
