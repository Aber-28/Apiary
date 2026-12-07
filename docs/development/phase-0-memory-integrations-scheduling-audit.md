# Phase 0 package 5 — memory, integrations and scheduling
Baseline 275739a02d9a59a40fa771b7de4b3d494d45cf77. Static source observations only.
## Memory
- High: memory.js parseRemember accepts global scope; engine.js:1971–1972 persists agent-authored global notes without an explicit approval at that site. visible() exposes global notes to all. Treat retrieved content as untrusted data; require explicit publication rights and provenance.
- High: engine/meetings.js:19–24 selects episodes by agent and time, not project, and broadcasts generated updates to all meeting participants. Potential cross-project disclosure; scope retrieval to meeting tenant/project.
- Medium: memory.js compact() removes all old raw episodes then stops adding lines at 1600 characters per digest; later episodes can be lost. Retain source records or explicit archival policy and traceable summaries.
- Medium: memory.js save()/flush() debounce 300ms; crash durability not established. PostgreSQL transactional writes; durable source references.
- Medium: engine.js:380 uses memKey or name slug; memory.js visible() allows agent notes across rooms and project entries across members. Use immutable tenant/agent/project IDs, explicit visibility, test collisions and transfers.
## Integrations
- High: connections.js update() stores API keys and GitHub token in settings state, with file permissions rather than vault encryption. Migrate to encrypted credential references; rotate and test export/backup exclusions.
- Medium: connections.js view() treats CLI binary presence or API key presence as ready; test() performs a real request. Separate installed/configured/authenticated/authorized/healthy states. Require capability-specific verification, scoped credentials, expiry and revocation.
- Prior package documented provider-specific approval and fallback risks. Integration adapters must share a common capability broker; inbound email/tool content is untrusted.
## Scheduling
- High: engine/meetings.js tickMeetings() sets last before executing projects; failures logged but occurrence already consumed. Per-project durable occurrence, retry and completion state required.
- Medium: server.js:717–730 uses process-local intervals and several empty catches; no shared durable claim at these call sites. Multi-instance duplication and restart behavior require runtime tests.
- Medium: meeting due uses host-local Date and only most recent due; define explicit timezone, DST and missed-occurrence policy.
- brief.js:60–70 sets day marker before completion; report.js:87–102 uses lastRun marker. Trace notification delivery separately from generation and persist outbox; do not promise exactly-once external delivery without provider idempotency.
- tasks.js update() allows done directly without checking dependencies at that method; earlier execution package covers completion gates.
## Target architecture and acceptance
PostgreSQL memory records with tenant scope, provenance, trust and retention; deterministic scoped retrieval; verified facts separate from claims; global publication permission; deletion and export tests. Encrypted credential broker with per-operation scope and health probes. Durable scheduler with unique (schedule_id, due_at), atomic claim/lease, heartbeat, bounded retry, dead-letter, explicit catch-up policy, transactional outbox and observable failures. Test restart before/after claim, after external effect, duplicate workers, DST, credential expiry, malicious memory and cross-project meeting isolation. Preserve one-command installer, local or external PostgreSQL.
## Limits
No runtime tests, no exhaustive connector/helper review; carry these into implementation gates. No application changes. Next: architecture decision record and sequenced roadmap, including outstanding security comparison and validation.
