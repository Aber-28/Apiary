# Exact-commit release validation

Current target is Beta 1 candidate review on draft PR #5. The approved DP9 installation pin is `05876ee6ce2194383fb732f91547e331bb4c0cde`. The user reported all 24 DP9 acceptance checks passed. The candidate must pass the application, PostgreSQL, installed preview and disposable reset workflows at its exact commit. The installed-preview workflow now includes a populated DP9 offline backup, verified restore, upgrade and restart case.

Use the Beta 1 [release instructions](../docs/development/beta-1-release.md) and [operator acceptance checklist](../docs/development/beta-1-acceptance.md). The earlier exact DP9 validation [passed the expanded suite](https://github.com/Aber-28/Apiary/actions/runs/47937984497) and [both uninstaller jobs](https://github.com/Aber-28/Apiary/actions/runs/47938724916). Those historical results apply to DP9. Candidate validation and operator approval are required before promotion.
