# Exact-commit release validation

The PostgreSQL-managed beta was promoted in [PR #5](https://github.com/Aber-28/Apiary/pull/5). The approved installer pin is `e7b72bde69eae37b5ba73b38c61072551a1cad84`. The app, CodeQL, PostgreSQL, installed preview and disposable reset workflows passed for that candidate and the resulting main commit. The installed-preview workflow covers populated DP9 offline backup, verified restore, upgrade and restart.

Use the Beta 1 [release instructions](../docs/development/beta-1-release.md) and [operator acceptance checklist](../docs/development/beta-1-acceptance.md). The earlier exact DP9 validation [passed the expanded suite](https://github.com/Aber-28/Apiary/actions/runs/47937984497) and [both uninstaller jobs](https://github.com/Aber-28/Apiary/actions/runs/47938724916). Those historical results apply to DP9. Candidate validation and operator approval are required before promotion.
