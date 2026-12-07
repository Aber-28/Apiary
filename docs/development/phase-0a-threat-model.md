# Phase 0A threat model and recovery ledger
Baseline e3fccc822bdc8b76def3c13a98b50ba56ae37b09; containment changes through f4848f320fab68c45ce5f850ed63896a990c9652.
Actors: owner, browser session holder, agent/provider, malicious external content, compromised connector, local process, future foreign tenant. Assets: credentials, task evidence, workspaces, database, audit, host and external systems.
Trust boundaries: browser/API, API/worker, worker/provider, worker/filesystem, connector/external service, persistence/backup. Browser and agent principals must be separate.
| Threat | Control and required test |
|---|---|
| Stolen session replay | Durable revocation; restart and HTTP logout tests; token rotation remains separate |
| Agent credential theft | Environment allowlist, explicit grants, filesystem isolation; synthetic secret and real CLI tests |
| Approval bypass | Explicit ask/deny precedence; test actual bridge and all providers |
| Cross-tenant access | Scoped resource lookup, composite FK/RLS, negative API/SSE/files/jobs tests |
| Prompt injection | Treat email, memory, tool output as data; capability broker; adversarial fixtures |
| Duplicate external effects | Durable claim/fencing, reconciliation and idempotency; crash injection |
| Data loss | Transactional DB, migration and restore drill |
| Resource exhaustion | Request bounds, rate limits, worker quotas and cancellation |
| Audit tampering | Durable append events and privileged fail-closed behavior |
Recovery evidence: CI 47860871962 passed persistence characterization; existing reliability.test.mjs tests damaged JSON recovery, ticket and infrastructure interruption and fresh Engine startup. This does not establish durable task claims, process-kill recovery, or exactly-once effects. Those remain mandatory Phase 2 gates.
CI 47861129767 passed policy tests; 47861336330 passed environment change existing suite. 47861386958 failed new credential test due to circular import; corrected via Engine entrypoint f4848f3, awaiting CI. Session revocation rotates signing secret for all password sessions; raw shared access token remains valid until separately rotated. HTTP integration tests, active SSE revocation, proxy trust, throttling and worker isolation remain open. No production deployment or main merge.
