# Claude Code

## Terminal

On the provider page under **Settings → Connections**, choose **Terminal**. If the CLI is installed, **Sign in to Claude Code** opens the browser sign-in flow. You can also sign in from a terminal on the Apiary machine.

```bash
npm install -g @anthropic-ai/claude-code
claude          # sign in once
```

Apiary runs `claude -p --output-format stream-json` for each turn and resumes the same session between turns (`--resume`). **Safe** access uses `--permission-mode acceptEdits`; **Full access** uses `bypassPermissions`.

Optional model: set a model name under **Settings → Connections → Claude Code** or per saved agent.

## Web (API key)

Paste an Anthropic API key under **Settings → Connections → Claude Code → Web · API key**. The default model is `claude-sonnet-5-5`; you can change it. Web agents are text-only.

## Test it

Press **Test connection** to send a small request. The page shows the result and when the last explicit test ran.
