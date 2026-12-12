// Getting stuck work moving again: one part of the Engine, kept in its own file so it is easier to read and change.
// These are Engine methods (they use `this` the same way); engine.js adds them to the Engine with useMethods().
const MAX_RESUMES = 2;
export const NO_ACTIVE_TASK_RUN = 'No active run. Review what happened before restarting this task.';

const isChatWork = (t) => t.source === 'chat' || t.labels?.includes('handover');

export class UnblockMethods {
  _beginTaskRun(id) {
    if (!id) return () => {};
    this.taskRuns.set(id, (this.taskRuns.get(id) || 0) + 1);
    return () => {
      const count = this.taskRuns.get(id);
      if (count > 1) this.taskRuns.set(id, count - 1);
      else { this.taskRuns.delete(id); this._reviewIdleTask(id); }
    };
  }

  _hasTaskRun(t) {
    const active = new Set([...this.taskRuns.keys(), ...this.curTask.values()]);
    for (const id of active) {
      for (let task = this.tasks.all[id]; task; task = this.tasks.all[task.parent]) {
        if (task.id === t.id) return true;
      }
    }
    return false;
  }

  _reviewIdleTask(id) {
    for (let t = this.tasks.all[id]; t; t = this.tasks.all[t.parent]) {
      if (t.status !== 'inprogress' || t.postgresLink) continue;
      const children = this.tasks.children(t);
      if (!t.autoStartedAt && !isChatWork(t) && !children.some(isChatWork)) continue;
      if (this._hasTaskRun(t) || this.tasks.hasManagedDescendant(t)) continue;
      if (!t.autoStartedAt && t.blockedBy?.some((key) => this.tasks.all[key] && this.tasks.all[key].status !== 'done')) continue;
      if (!t.autoStartedAt && children.some((child) => child.status === 'todo' || child.status === 'backburner')) continue;
      this.tasks.update(t.id, { status: 'blocked', reason: NO_ACTIVE_TASK_RUN }, 'Apiary');
    }
  }

  // Work that was "in progress" when Apiary stopped is not really running any more. Pick it up again (twice at most),
  // and if that cannot be done say so in plain words, so a restart never leaves a task looking busy forever.
  _resumeStranded() {
    // Chat and delegated jobs can have changed an external service. Review their state before replaying work.
    for (const t of this.tasks.list) if (t.status === 'inprogress') this._reviewIdleTask(t.id);
    const stranded = this.tasks.list.filter((t) => !t.postgresLink && t.status === 'inprogress' && !this.tasks.waitsFor(t).some((id) => this.tasks.all[id]?.status !== 'done'));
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
