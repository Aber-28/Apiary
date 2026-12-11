# Exact-commit release validation

The PostgreSQL-managed beta was promoted in [PR #5](https://github.com/Aber-28/Apiary/pull/5). The [managed beta release instructions](../docs/development/beta-1-release.md) give the reviewed installer commit. Release checks cover the app, CodeQL, PostgreSQL, installed preview, and disposable VM reset. The installed-preview workflow covers populated DP9 offline backup, verified restore, upgrade and restart.

Use the Beta 1 [release instructions](../docs/development/beta-1-release.md) and [operator acceptance checklist](../docs/development/beta-1-acceptance.md). The earlier exact DP9 validation [passed the expanded suite](https://github.com/Aber-28/Apiary/actions/runs/47937984497) and [both uninstaller jobs](https://github.com/Aber-28/Apiary/actions/runs/47938724916). Those historical results apply to DP9. Candidate validation and operator approval are required before promotion.
