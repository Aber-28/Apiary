# Exact-commit release validation

Current target: Developer Preview 8, provider execution integrity, retry review and connection health.

Runtime baseline: `9d543a9a1752b1dc28aaee5c50549f582c113018`.

This marker is intentionally under db/ so a change triggers the application, PostgreSQL and installed-preview workflows together. It does not change application behavior or introduce a migration. The commit containing this marker, not a moving branch name, is the candidate installation pin.

All three workflows must finish successfully at that exact commit before promotion for personal testing. In particular, test the real Docker/external-database installation, upgrade and recovery path with the new provider/retry changes. The previous fully verified DP7 pin remains usable during validation.

Live Claude/Codex credentials, actual Ubuntu VM reboot, real reverse proxy and real external deliverables require separate operator acceptance. A green fixture test is not a live-account test. Main remains unchanged until DP9 and the agreed acceptance criteria.
