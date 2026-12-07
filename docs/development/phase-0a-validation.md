# Phase 0A validation ledger
Architecture approved by owner. Work only on Gpt-branch.
## Verified
Baseline 3ab41f7283aba8609fcc9f1d29241277fd3ea9e1: CI run 47859760589 passed Node 20/22 and Chromium.
Commit 5c4340332254d3ce8d8db9d9f76c9fa2c9ef396b: CI run 47860240649 passed all 21 test files on both Node versions and browser. Job logs 146772062099 and 146772062191 explicitly show phase0-baseline.test.mjs passed. Reproduced at Tasks.update layer: parent closed despite unfinished child and dependency, without evidence contract. Not proof every engine path behaves identically.
## Pending
Commit 174e011dc3f92e0b17170d4117419c03201f860e adds isolated persistence characterization: missing primary ignores backup, stale writer overwrites newer state, backup stale after flush. CI pending at writing. Characterization tests intentionally assert existing defects; replace with desired behavior tests during repairs.
## Implementation entry gates
1. Confirm persistence characterization CI; add tests for explicit ask vs default and retry/restart paths, using synthetic data only.
2. Inventory privileged API routes, worker and connector boundaries; threat model actors, assets, trust boundaries, abuse cases and mitigations. No live credentials in CI.
3. Phase 1A containment first: environment allowlist, explicit policy precedence, scoped grants, bounded requests, audit visibility. Each change needs regression and negative tests.
4. Phase 1B spike: PostgreSQL local/external connection, migration ledger and transaction tests; do not switch production persistence until migration/restore rehearsal passes. Keep existing installer and data untouched.
5. Real Claude/Codex smoke tests require isolated authenticated runtime, not available through current GitHub connector. Mock tests cannot substitute.
No application behavior changed. No main merge. CI evidence: https://github.com/Aber-28/Apiary/actions/runs/47860240649
