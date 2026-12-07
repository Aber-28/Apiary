# Phase 0 — security boundary audit (package 4a)
Baseline fec1630a06e92331eab4716fbefce834392b74c6. Static inspection only; no runtime exploit or test reproduced. Existing execution, Paperclip and persistence documents present.
## Findings
- High: src/server.js:114–120 accepts shared access token OR signed session; :184–187 logout clears only session cookie, with no server-side revocation. src/auth.js cookie()/validCookie() use signed expiry (14 days), no session registry. A copied session may remain usable after logout; token access may remain in browser. Test both authentication modes, revocation and password changes.
- High: src/server.js:114–120 applies a global authentication gate, not a per-resource principal check; :219 returns all agents. This is a single-owner boundary, not evidence of tenant isolation. Do not market multi-tenant isolation until scoped checks across all routes, workers, files and integrations are verified.
- High: src/exec.js run() merges process.env into every spawned child; exposure depends on actual parent environment and callers. Use minimal explicit environment allowlists and per-run scoped credentials.
- High: src/command-rules.js readOnlyTokens(), riskOf(), parseCommand() classify shell text heuristically; not an OS sandbox or confidentiality boundary. src/policy.js match() prioritizes deny then ask then allow, but enforcement at every adapter remains to be verified. Use structured capabilities, isolated execution and deny-by-default for untrusted agents.
- Medium: src/auth.js _fail()/login() use process-local Map, cleared at >5000 keys and on restart. Bound inputs and persist rate limits; test concurrent and restart cases.
- Medium: src/vault.js redactPairs() only replaces literal values >=4 characters; transformed or short secrets are not covered. Prevent secrets entering logs/prompts in first place; use brokered operations and test redaction with synthetic values.
- Medium: src/server.js readBody() rejects oversized bodies but continues accumulating chunks; enforce streaming byte limits and terminate input safely.
- Medium: src/server.js secure() trusts forwarded protocol without explicit proxy trust in this function; token cookie uses socket encryption only. Define trusted proxy configuration and consistent secure cookie behavior.
## Preserve
scrypt password hashing, AES-GCM vault encryption, constant-time token comparison, strict same-site cookies, host/origin checks, explicit approval precedence. These do not replace isolation.
## Acceptance criteria
Revoked sessions and tokens rejected; logout clears both browser credentials; bounded request memory and durable throttling; cross-organization reads/writes denied for all resource types; worker cannot read unrelated environment or files; approval cannot be bypassed via alternate adapter; no plaintext synthetic secrets in logs; local and external PostgreSQL use scoped roles and TLS where applicable; one-command installation retains safe defaults.
## Remaining package 4b
Trace engine/provider/approval bridge, vault grants, audit trail and workspace/tenant ownership end to end; inspect Paperclip authorization source; run isolated negative tests when runtime available. Decide single-owner default versus explicit multi-user mode. No application changes.
