# Apiary next generation

## Approved requirements

1. Evolve existing Apiary incrementally, preserving workflows and data.
2. Multiple isolated organisations with dedicated CEOs, departments, permanent agents and multiple projects; authorised cross-project assignments within organisations.
3. Four configurable autonomy levels: manual, supervised, semi-autonomous and autonomous, subject to permissions, budgets and emergency stops.
4. Modular CLI subscription, API and local provider adapters; retain Codex and Claude, add extensibility, failover, handovers and usage monitoring where supported.
5. Manual, approval-based or automatic recruitment policies; reuse agents first, support temporary and permanent workers, onboarding, evaluation and retirement.
6. Persistent global, organisation, project, agent and task memory with explicit sharing, provenance, validation, editing and deletion. No private organisation data in global memory by default. Controlled learning from outcomes and mistakes.
7. Universal integration gateway: MCP client and optional server, REST, SSH/SFTP, webhooks, databases and plugin SDK; central encrypted credentials, scoped permissions, discovery, health checks and diagnostics. Initial targets: Home Assistant, UniFi, Proxmox, GitHub, SSH, HubSpot, WordPress, Google Workspace, Telegram, Docker, Composio and custom MCP.
8. Durable 24/7 execution: scheduled, event-driven, manual, dependency and heartbeat triggers; adaptive wakeups, deduplication, concurrency, retries, priorities, quiet hours, resource monitoring and restart recovery. Avoid unnecessary model calls.
9. Enforced security: organisation isolation, RBAC, per-action authorisation, sandboxing, encrypted vault, MFA, secret redaction, approval expiry, audit integrity, network restrictions, spending limits and emergency controls. Agents cannot elevate privileges or bypass policy. Treat external content as untrusted.
10. Responsive chat-first command centre with organisation charts, agents, projects, tasks, approvals, knowledge, integrations, infrastructure, GitHub, calendar, analytics, security and settings. PWA, themes, real-time updates, search, attachments, voice input, execution logs and Telegram approvals.
11. Self-hosted Linux deployment, native and Docker Compose options, optional remote workers, startup/recovery, health diagnostics, encrypted backups, validated migrations, compatible rollback and stable/development releases. Separate production, staging and development.

## Proposed roadmap

- Phase 0: source and documentation audit, feature inventory, baseline tests and threat assessment.
- Phase 1: durable persistence, organisation boundaries, migrations and policy enforcement.
- Phase 2: workforce hierarchy, lifecycle, recruitment and autonomy.
- Phase 3: provider adapters, durable execution, scheduling and recovery.
- Phase 4: integration gateway and connector SDK.
- Phase 5: scoped knowledge, learning and evaluation.
- Phase 6: command centre and responsive UX.
- Phase 7: installation, upgrades, backup/restore and production validation.

## Baseline and acceptance gates

Apiary 0.105.1 documents Node.js >=20, vanilla JS, SSE, JSON persistence, CLI/API providers, worktrees, approvals, memory and systemd user service. Documentation says interrupted work becomes idle on restart. These are preliminary documentation findings, not a completed source audit. Preserve existing tests and features; add isolation, migration, crash recovery, authorisation and regression tests before release. Database and sandbox choices remain open pending audit. Provider quota visibility and remote-worker compatibility require validation. Never commit credentials or personal infrastructure details. Work on Gpt-branch; do not merge main without owner approval.

## References

- [Existing architecture](architecture.md)
- [Existing security](../reference/security.md)
- [Paperclip](https://github.com/paperclipai/paperclip)
- [Paperclip documentation](https://docs.paperclip.ing/)
