# Phase 0 package 4b — agent permission enforcement
Baseline 0bf9c71f0a274b29ed737aaee17373d844a4df5f. Static observations, no runtime reproduction.
- High: providers.js:100–110,160–173 and engine.js:1308,1357: Claude safe uses acceptEdits and optional approval bridge; Codex uses workspace-write, not the bridge. Full mode bypasses provider permissions. Establish provider-independent authorization; do not imply equivalent safe modes.
- High: providers.js:44–51 copies parent environment except APIARY_TOKEN; granting any APIARY_SECRET_ variable disables Codex default secret exclusions. Actual exposure depends on environment and CLI version. Allowlist environment and test with synthetic credentials.
- High: engine/secrets.js:51–79 grants unassigned secrets to general root persona by default and supports legacy name-based grants. Replace implicit access with immutable principal IDs and explicit scoped grants; migrate legacy grants conservatively.
- High: engine.js:1357–1365 passes same lease environment to fallback runner; no explicit reauthorization at call site. Recheck provider, destination, operation and expiry before every retry/fallback.
- High: engine.js:1263–1271 checks only deny before trust-level automatic approval; policy.js match returns null for ask. Explicit ask can be overridden by trust level. Make deny > ask > allow > default precedence explicit and test.
- Medium: audit.js:14–18 swallows append failures; :39–47 rewrites retention file. Use durable structured audit events with principal, tenant, run and action IDs; fail closed for privileged operations if audit unavailable.
- Medium: providers.js:53–75 sends SIGTERM only to immediate child; descendant cleanup not established. Use isolated process groups or containers and bounded termination.
## Acceptance
Same permission matrix across providers and fallback; deny and explicit ask always honored; scoped secret leases revoked on completion/cancellation; no unrelated credentials visible; no cross-tenant workspace or resource access; durable audit for privileged actions; descendant cleanup verified. Keep local/external PostgreSQL and one-command install. 
## Remaining verification
Paperclip authorization comparison, exhaustive route and workspace isolation review, runtime negative tests, provider version-specific sandbox behavior. Do not claim production security until these pass. Package 4 static findings documented; remaining verification carried into roadmap. No application changes.
