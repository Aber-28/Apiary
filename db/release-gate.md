# Exact-commit release validation

Current target: Developer Preview 9, daily/weekly recurrence, durable occurrence execution, recovery quarantine and onboarding result refresh.

Runtime/test baseline: `a2211663054d9668ecc4c690a7438b621099e187`.

This marker is intentionally under db/ so a change triggers application, PostgreSQL and installed-preview CI together. It changes no runtime behavior. The exact commit containing this marker is the candidate installation pin. All three workflows must finish successfully before approval for personal testing.

The previous approved DP8 pin remains `b166426a3190a5d4177333cecbf51a8e314d3062`. Do not install moving Gpt-branch or merge into main. DP9 adds a forward-only migration; use a coordinated backup before upgrade.

Live Codex quickCheck succeeded on the user's Ubuntu VM. The original onboarding refresh symptom has a targeted browser fix and regression tests; confirm on the real VM. Real managed deliverables, Claude, actual VM reboot and operator acceptance remain outstanding. Fixture results are not live-account tests. The guided installer and full uninstaller remain part of the validation gate.
