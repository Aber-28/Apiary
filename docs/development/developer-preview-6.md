# Developer Preview 6 — first implementation candidate (not approved)

Candidate: `76371d95bbd1ba5e24cb239b143ddec5c6e2dc22` on Gpt-branch. The approved personal-test installer remains the exact pinned [Developer Preview 5](developer-preview-5.md). No installer, service launcher, reset script or migration changes in this package.

## Routine task operation

Managed task status now includes the recent persisted schedule history and the current delegation's target and verification state from the same repeatable-read database snapshot. The normal task detail offers a local date/time selector and selected-worker scheduling, queue cancellation, schedule history, and a visible scheduled state. Manual execution is hidden while a queued or leased schedule is active; PostgreSQL continues to enforce this independently. Tasks with unfinished prerequisites may be scheduled but cannot dispatch until their prerequisites are verified.

The task detail displays whether delegation awaits approval, has been dispatched, is awaiting verification or is verified. Accept is disabled while delegated work is unresolved or the required artifact evidence is missing/failed. Database verification remains authoritative. Schedule dispatch is not successful completion.

## Scheduled throughput

The scheduler can execute up to three scheduled jobs concurrently. Its slot limit applies to scheduled work; manual execution is not subject to that global limit. The existing per-agent and per-task guards, atomic schedule consumption, lease fencing and explicit interrupted-attempt recovery remain in place. Busy workers are skipped rather than blocking unrelated due jobs; shared-workspace changes should be coordinated using task prerequisites. This is still one-time scheduling, not recurring scheduling.

## Validation and release gate

Added installed browser tests for inline scheduling/cancellation, persistence across reload, manual-run exclusion and delegation status. Added a slow deterministic mock fixture that asserts overlap of distinct scheduled workers, no overlap for the same worker, one attempt per intent and successful dispatch acknowledgment. Earlier application/browser and PostgreSQL regression results do not establish that the final candidate passed. Check [CI activity](https://github.com/Aber-28/Apiary/actions) at the exact candidate before approval. Keep the DP5 pinned installation until the latest full browser/installer and application checks pass, and preserve the full reset script. Live providers and actual VM reboot remain separate validation items.
