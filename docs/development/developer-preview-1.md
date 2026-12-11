# Apiary Next — Developer Preview 1

## Tested candidate

Application commit: `b85a5964ddd30ef9dd648c866169278410b8c734` on Gpt-branch.

The [developer preview smoke workflow](https://github.com/Aber-28/Apiary/actions/runs/47866922148) passed both Docker and external PostgreSQL jobs. Both logs confirm the installed commit and HTTP/browser/mock-agent execution result. The ordinary application and PostgreSQL suites passed at the preceding application baseline.

## Personal test installation

Use an isolated Ubuntu VM or a dedicated trusted local user. Install Git, curl, Node.js 20+ (22 recommended), npm and working Docker first, or supply an empty dedicated PostgreSQL database through APIARY_PREVIEW_DATABASE_URL. Do not use a production database. The default local Docker database uses port 55432 on loopback; the preview uses port 7790 on loopback.

The reproducible bootstrap at 2f7981015e625588b5bc3264bf7764399c1f8e09 adds commit pinning; its pinned mode is a separate CI check from the application candidate above.

```bash
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/2f7981015e625588b5bc3264bf7764399c1f8e09/install-preview.sh | APIARY_PREVIEW_COMMIT=b85a5964ddd30ef9dd648c866169278410b8c734 bash
```

Leave the terminal running. Open http://127.0.0.1:7790/ to configure a real provider and agent, then follow the PostgreSQL preview link. If installed on another machine, use an SSH local port forward from the client (ssh -L 7790:127.0.0.1:7790 USER@SERVER). Stop the application with Ctrl-C; restart with the same pinned command. The Docker volume persists. Normal Apiary state is separate from preview state.

Create a harmless sample task, select the configured agent, run it, inspect the report and independently check the output before entering review notes and accepting it. Rejecting a result permits another attempt within the configured limit.

## Limits

This is a manual, single-owner execution sandbox, not a production release. The standard task board remains on legacy JSON persistence; existing tasks are not migrated. Live Claude/Codex authentication and operation have not been tested by CI; the smoke workflow uses a mock provider. Human review is required; report text alone is not proof of correctness. Keep the instance on loopback and use trusted agents only: the preview API is not a security boundary against local processes or the same OS user, and the database bootstrap uses privileged credentials. Use only disposable tasks, data and workspaces. No unattended retry scheduler, full task-list persistence UI, agent authorization or production backup/restore guarantees are claimed. No merge into main.
