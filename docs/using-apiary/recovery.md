# Retries and recovery

This page covers chat and ordinary tasks. PostgreSQL-managed tasks record failures and require an operator to review external effects before [retrying](managed-tasks.md#run-and-verify-a-task).

Agents sometimes fail for reasons that have nothing to do with the work: the network drops, a service is busy, a usage limit is reached, a login expires, or a run simply goes quiet. Apiary handles this in a fixed order, so you are only bothered when it really matters.

1. **Try again.** A short hiccup (network error, "overloaded") or a run that has shown no sign of life for 20 minutes is stopped and retried, up to two times, with a short pause.
2. **Try a different way.** If it failed for an unclear reason, the agent is asked to find another approach, using the most capable model (see [When a task gets blocked](blocked-tasks.md)).
3. **Hand it to the other AI.** If Claude has hit its usage limit or lost its sign-in, **Codex takes over that step** (and the other way round), as long as the other one is set up on the Connections page. The agent keeps its own AI afterwards. The switch is written in the chat.
4. **Ask you, in plain words.** If nothing worked you get a request on the Approvals page saying what happened, what Apiary tried, and what usually helps (a limit resets, sign in again). Choose **Try again** or **Give up**. Giving up stops the step and tells the lead why.

The new AI is told to read a short [handover note](continuity.md) first, so it carries on instead of starting over.

Open **What’s stuck** from the sidebar to see the cause, what Apiary tried, and what you can do next. When enabled in **Agents → Templates → Delegation rules**, a specialist can try to fix a problem that does not require your input.

## Settings

`maxRetries` (0 to 5, default 2) sets how often step 1 is repeated. `unblockTries` (0 to 3, default 1) sets how many different-way rounds step 2 gets. The quiet-time limit can be changed with the `APIARY_STUCK_MS` environment variable.
