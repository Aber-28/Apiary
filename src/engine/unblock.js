// Getting stuck work moving again: one part of the Engine, kept in its own file so it is easier to read and change.
// These are Engine methods (they use `this` the same way); engine.js adds them to the Engine with useMethods().
const MAX_RESUMES = 2;

export class UnblockMethods {
  // Work that was "in progress" when Apiary stopped is not really running any more. Pick it up again (twice at most),
  // and if that cannot be done say so in plain words, so a restart never leaves a task looking busy forever.
  _resumeStranded() {
    const stranded = this.tasks.list.filter((t) => !t.postgresLink && t.status === 'inprogress' && !this.tasks.children(t).some((k) => k.status !== 'done'));
    const go = [];
    for (const t of stranded) {
      const who = t.assignee && this.agents[t.assignee.id];
      if (!who || who.retired) { this.tasks.update(t.id, { status: 'blocked', reason: 'Apiary restarted and the helper who had this task is no longer here. Give it to someone and press Start.' }, 'Apiary'); continue; }
      if (!this.available.length) { this.tasks.update(t.id, { status: 'blocked', reason: 'Apiary restarted and no AI is signed in yet, so this could not carry on. Sign in under Settings, then press Start.' }, 'Apiary'); continue; }
      const n = (t.resumes || 0) + 1;
      if (n > MAX_RESUMES) { this.tasks.update(t.id, { status: 'blocked', reason: `Apiary restarted ${MAX_RESUMES} times while this was being worked on, so it stopped trying. Open the task, read what was done so far, and press Start when you are ready.` }, 'Apiary'); continue; }
      t.resumes = n; t.log.push({ at: Date.now(), text: `Apiary restarted, carrying on (attempt ${n} of ${MAX_RESUMES}).` });
      go.push([t, who]);
    }
    if (stranded.length) this.store.save();
    // a moment later, so the AI connections are ready first
    for (const [t, who] of go) setTimeout(() => {
      try {
        if (this.tasks.get(t.id).status !== 'inprogress') return;
        const prompt = `Apiary restarted while you were working on this task, so your last run was cut off.\n\nTask from the board: ${t.title}\n\nTask code: ${t.code}\n\n${t.notes || ''}\n\nLook at what is already done (files, notes, the task log) and carry on from there. Do not redo finished work. Keep ${t.code} up to date with an apiary-task block that includes "code":"${t.code}".`;
        this.send(who.id, prompt, null, { taskId: t.id }).catch(() => {});
      } catch { /* the task was removed in the meantime */ }
    }, 3000).unref?.();
    return go.length;
  }
}
