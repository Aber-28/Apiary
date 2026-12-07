# Developer Preview 5 — approved personal-test candidate

Approved for controlled personal testing: `ea2091f71bda42f3f89e224ee2e2546ac40b87b6` on Gpt-branch. Install this exact commit, not the moving branch. This is a developer preview, not production approval.

## What changed

- Managed agents may propose one existing PostgreSQL-managed task in the same project for another existing authorised teammate. A proposal is recorded as attempt evidence; it does not dispatch work. The operator approves from the task detail or preview controls. Approval is replay-safe and creates a durable execution intent. The source cannot be accepted until the approved target has been dispatched and independently verified by the intended worker. A dependency path from the target back to the source is rejected. No agent can create an unrestricted task graph, hire an agent, or approve its own delegation through this workflow.
- Migration 005 adds an optional pre-execution artifact contract: worker identity, approved absolute workspace, safe relative file path, and expected SHA-256 digest. The contract is locked before the first execution or scheduled intent. The service reads the actual file with the existing bounded Linux descriptor verifier and records independent evidence. A failed hash cannot be overridden by a human acceptance or an agent report. Without a contract, existing independent human review remains required. This certifies a file snapshot, not semantic correctness, code quality, deployment success or protection from a malicious same-user process.
- One-time scheduled execution is now connected to the normal guarded worker path. The schedule lease and task claim are consumed atomically before an agent runs. A manual claim cannot bypass an active schedule. Due intents persist through restart; ambiguous expired leases are interrupted, never silently replayed. A queued intent can be cancelled. A dispatched intent records dispatch, not successful completion. The scheduler skips unavailable intents and processes other due work; permanently unauthorised workers are interrupted. The preview server must be running; missed due times run when it is back and prerequisites permit. Scheduled executions are processed serially by the preview scheduler; recurring schedules are not enabled.

## How to use

1. Create project tasks and existing team members; activate prerequisites and tasks into PostgreSQL. Run a managed task. If its report proposes delegation, use **Approve proposed delegation** in the task detail. Review the target's independent result before accepting the source.
2. Open **Artifact contracts and scheduled execution** in a managed task's detail and reopen the saved task. Select the worker, enter a known SHA-256 digest and relative path, then lock the contract. Run the task. Exact matching artifacts can be accepted automatically, unless other independent delegation checks remain.
3. In the same controls choose a future local date/time and schedule the selected worker. Use schedule history to inspect or cancel queued work. Reconcile interrupted attempts and inspect external side effects before explicitly retrying. Rejecting a source after approving delegation does not automatically cancel an already-approved target.

## Validation

- [Application CI at the pinned candidate](https://github.com/Aber-28/Apiary/actions/runs/47896531074): passed.
- [Installed preview CI at the pinned candidate](https://github.com/Aber-28/Apiary/actions/runs/47896531086): passed Docker, external PostgreSQL, minimal Ubuntu, actual systemd service and populated DP4 upgrade jobs.
- [PostgreSQL 16/17 CI](https://github.com/Aber-28/Apiary/actions/runs/47895601771): passed at 6392c916; no database runtime code or migration changes between that commit and the pinned candidate.
- [Earlier full DP5 implementation CI](https://github.com/Aber-28/Apiary/actions/runs/47891633755) confirmed actual matching/mismatching artifact bytes, controlled delegation and exactly-once scheduled dispatch across restart.
- Additional systemd Docker/external and Apiary-only reset jobs passed at 24bfa191 ([run](https://github.com/Aber-28/Apiary/actions/runs/47896802574)). Only CI/test files changed between that commit and the pinned candidate. The remaining jobs at the test-only successor were still running when the candidate was selected.
- A real systemd restart was tested, including preserved FQDN login and exclusive lock. Local Docker boot enablement and the container restart policy were checked. A full host reboot and live Claude/Codex sessions on a personal VM are not yet verified.

The guided installer has been extended; the full disposable VM reset script is unchanged. No changes to main. Use a recoverable VM snapshot before upgrading.

## Remote-access installer update

The guided installer now asks whether another device will use Apiary, whether an FQDN exists, and (for an FQDN) the exact trusted reverse proxy IPv4 address. It saves the selected configuration for subsequent interactive runs. Local-only access remains the default; unattended setup is local-only. Direct LAN HTTP requires separate confirmation and is restricted to private IPv4 addresses. FQDN mode requires HTTPS at the trusted proxy, the exact hostname, and an active web login; direct LAN access is not enabled in that mode. The installer does not create DNS records, certificates, firewall rules or a reverse proxy. Configure your existing proxy to preserve Host, overwrite X-Forwarded-Proto, and support streaming. Keep the upstream port private. The full reset script removes the preview data directory including these settings. The guided FQDN and authentication checks passed, including rejection of an untrusted proxy or incorrect hostname and HTTPS session cookies.

## Boot-managed service

Choose **Install Apiary as a systemd service** during guided setup. The installer uses a user-level service, not a root application process. It may ask permission to enable system Docker, set the dedicated database container restart policy, and enable account-wide systemd lingering for boot startup. It keeps existing data and web credentials. For local Docker service mode, the database must use the system Docker daemon; rootless Docker service setup is not implemented. External PostgreSQL must be reachable independently. The service retries database startup and restarts on application failure. It does not install or configure DNS, TLS certificates or a reverse proxy.

Service controls:

```bash
systemctl --user status apiary-preview.service
journalctl --user -u apiary-preview.service -f
systemctl --user restart apiary-preview.service
systemctl --user stop apiary-preview.service
```

On an interactive upgrade, the installer asks before stopping a running service. Choosing foreground mode disables the existing service. The reset script removes the service and its files; systemd lingering is intentionally not disabled automatically because it may support unrelated user services.

## Pinned one-command installer / upgrade

If the current preview runs in the foreground, stop it with Ctrl+C. If it runs as a service, the installer offers to stop it. Run as the normal Ubuntu user, not root. Do not uninstall just to upgrade.

```bash
bash -o pipefail -c 'set -e; if ! command -v curl >/dev/null; then sudo apt-get update </dev/null && sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y curl ca-certificates </dev/null; fi; curl -fsSL https://raw.githubusercontent.com/Aber-28/Apiary/ea2091f71bda42f3f89e224ee2e2546ac40b87b6/install-preview.sh | APIARY_PREVIEW_COMMIT=ea2091f71bda42f3f89e224ee2e2546ac40b87b6 bash'
```

For disposable VM reset only, use the existing pinned reset command in [Developer Preview 4](developer-preview-4.md). Full reset destroys local Docker and PostgreSQL workloads and requires explicit confirmation. Do not use it for an ordinary upgrade.
