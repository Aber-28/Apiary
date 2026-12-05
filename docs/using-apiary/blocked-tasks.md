# When a task gets blocked

A blocked task always tells you, in plain words, three things: **what happened**, **what Apiary already tried**, and **what you can do**, as numbered steps. Open the task (or the Needs you list) to see them.

## Apiary tries hard before it stops

1. **Picks up after a restart.** If Apiary was restarted while a task was in progress, it carries on by itself (twice at most). If that does not work, the task is marked blocked and says so, instead of looking busy forever.
2. **Objections are not stop signs.** When a teammate's pre-check says BLOCK for a reason that is not about safety, the work goes ahead and the concern is passed to the worker and noted on the task. Real safety reasons (deleting data, secrets, production systems, security) still stop and ask you.
3. **Finished work is kept.** If a reviewer is still not happy after two rounds, the task is marked done with the concerns written on it, rather than thrown away as failed.
4. **Believes the helper.** Each helper says whether it is done, working, blocked or needs you. Apiary trusts that, and only guesses from the first words of a reply when the helper did not say.
5. **Tries a different way.** After the usual retries, a helper that failed for an unclear reason is asked to find another approach, using the most capable model. Turn this off or up under **Agents → Delegation rules** (*Try a different way*, 0 to 3, default 1).
6. **Hands it to the other AI**, and only then **asks you**. See [Retries and recovery](recovery.md).

## What the help says

Apiary knows about 15 common causes (usage limit, signed out, locked vault, no disk space, no permission, no internet, overloaded AI, model gone, combine conflict, waiting for you, and more) and gives exact steps for each, without error codes. For a cause it does not know, it asks the AI once, at the moment the task is blocked, to explain it in plain words and suggest steps. If it is not sure, it says so.
