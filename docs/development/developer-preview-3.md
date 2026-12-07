# Apiary Developer Preview 3

Candidate application commit: `b5618fe0d57869fc900eeff9866d3c1176463753` on `Gpt-branch`. No merge into main.

## Verified changes

- Managed execution and independent human review are available directly from the normal task details page.
- Review controls are hidden before the latest attempt is ready for independent review. An accepted report completes a managed task; a rejected report consumes an attempt and permits a retry within the limit.
- Newly managed standalone human tasks share an installation-scoped database organisation. Enable management on each prerequisite before activating the dependent task. The database dependency graph is fixed at activation; prerequisites must be independently verified before dependent execution or completion.
- Explicit reconciliation of expired claims does not execute work. Stale generations cannot renew, write evidence, or complete. Recovery preserves interrupted attempt history and respects retry limits.
- A pooled database client remains checked out until its transaction settles; failed clients are discarded. Concurrent acquisition, immutable dependency graphs and cross-tenant restrictions are exercised by the database integration suite.
- A local in-process agent/task reservation prevents overlapping managed requests. PostgreSQL claim locking remains the authority for task acquisition. Successful managed responses project verified database state before returning.

## Exact-candidate CI evidence

- [PostgreSQL 16/17 integration](https://github.com/Aber-28/Apiary/actions/runs/47884571268): passed on both versions.
- [Developer preview smoke](https://github.com/Aber-28/Apiary/actions/runs/47884571306): passed Docker, external PostgreSQL and minimal Ubuntu 24.04 jobs. Both browser jobs explicitly log that five concurrent HTTP requests produced exactly one execution. The logs also confirm pinned startup and restart reconciliation. The external job exercises hidden credential prompts and authentication.
- [Standard application CI](https://github.com/Aber-28/Apiary/actions/runs/47884571304): passed Node.js 20, Node.js 22 and standard browser regression jobs. All release checks are green.

The guided installer is byte-identical to Developer Preview 2's installer; the reset script is byte-identical to the tested full reset release.

## Approved personal-test installation or upgrade

Run as your normal Ubuntu user with sudo access. Stop the currently running preview (Ctrl+C in its installation terminal) before upgrading. No uninstall is required. Existing data, the database volume, and saved web credentials remain in place; an older managed task keeps its existing database record.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/b5618fe0d57869fc900eeff9866d3c1176463753/install-preview.sh | APIARY_PREVIEW_COMMIT=b5618fe0d57869fc900eeff9866d3c1176463753 bash'
```

Open the URL printed by the installer. AI-provider authorization remains a user action in browser onboarding. For remote use, follow the printed SSH tunnel instructions.

## Reset disposable test VM only

The existing full reset release remains the recommended uninstaller:

```bash
curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/145ecab3e481f141163550f1bedd3c7063dda577/reset-test-vm.sh | bash
```

Full mode destroys all local Docker/PostgreSQL workloads, including unrelated ones, and requires explicit confirmation. [Reset CI](https://github.com/Aber-28/Apiary/actions/runs/47880810666) passed. This is not an Ubuntu factory reinstall.

## Limits

Personal preview only. Live Claude/Codex execution and the user's actual VM are not verified by CI; the end-to-end execution tests use the mock provider. Clean Ubuntu bootstrap uses external PostgreSQL, so installing a previously absent Docker daemon on a clean VM remains a real-machine test. Existing managed-v1 tasks cannot serve as new shared-namespace prerequisites; there is no automatic conversion of their records. Fresh managed-v2 dependency and restart workflows are tested, but an in-place upgrade of a populated DP2 installation is not separately exercised by this CI. Project/subtask membership, attachments, agent delegation, editable dependency graphs and production credential isolation remain outside this release. Recovery does not undo external side effects; independently inspect the interrupted work before retrying. Do not use production or sensitive infrastructure.
