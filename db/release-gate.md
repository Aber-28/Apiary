# Exact-commit release validation

Current target: Beta 1 draft review, not promotion. Approved DP9 installation pin: `05876ee6ce2194383fb732f91547e331bb4c0cde` (12/12 jobs passed).

The expanded test-only candidate `00afb42fc977c5f52ec1bded7633e6f9f2eaf45f` passed 13/13 jobs including the direct DP8-to-DP9 upgrade. The dedicated full and scoped uninstaller run 47938724916 passed both jobs. Later changes are CI configuration and documentation only.

This marker changes no runtime behavior. The exact commit containing this marker must pass application (4), PostgreSQL (2), installed preview (7) and disposable reset (2) jobs: 15 total. The three preview-specific workflows now run on relevant pushes to main as well as Gpt-branch, so an eventual approved merge does not bypass integration coverage.

[Draft PR #5](https://github.com/Aber-28/Apiary/pull/5) remains draft; no automatic merge. The DP9 runtime stays frozen. Do not install moving Gpt-branch. Migration 006 is forward-only and requires coordinated backup before upgrade. DP9 remains the approved personal-test installer, not a production release.

Live Codex quickCheck succeeded on DP8. Real DP9 onboarding, actual managed Codex/Claude deliverables, independent verification, delegation, unattended scheduled and recurring tasks, actual VM reboot, intended network access, and operator acceptance remain outstanding. Fixture results are not live-account tests. Follow docs/development/beta-1-acceptance.md. Do not mark the draft ready or merge without explicit operator approval.
