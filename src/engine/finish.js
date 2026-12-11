// Getting work really finished: one part of the Engine, kept in its own file so it is easier to read and change.
// 1. "Done" needs evidence: a task closes only when there is something to show for it (files, commands, a real answer).
// 2. A plain-English report of everything that is stuck, grouped by cause, with what to do.
// 3. Fix it first: when a task gets stuck, a specialist (the strongest model) has one go at it before it is put to you.
// These are Engine methods (they use `this` the same way); engine.js adds them to the Engine with useMethods().
import { assessEvidence, evidenceLine } from '../evidence.js';
import { suggestModel } from '../models.js';
import { NO_ACTIVE_TASK_RUN } from './unblock.js';

const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
// Causes that only the person can deal with: a specialist cannot fix these, so they go straight to you.
const PERSON_ONLY = /waiting for your answer|was restarted|is signed out|vault is locked|update was waiting|work was stopped|no AI is signed in|ran out of credits|needs something only you can give|Nobody is assigned/i;

export class FinishMethods {
  get checkEvidence() { return this.store.data.settings.checkEvidence !== false; }
  setCheckEvidence(v) { this.store.data.settings.checkEvidence = !!v; this.store.save(); return this.checkEvidence; }
  get fixFirst() { return this.store.data.settings.fixFirst !== false; }
  setFixFirst(v) { this.store.data.settings.fixFirst = !!v; this.store.save(); return this.fixFirst; }

  // Commands an agent runs during its turn, from the terminal log ("$ command").
  _noteCommand(agent, cmd) { const l = this.workCmds.get(agent.id) || []; if (l.length < 200) l.push(cmd); this.workCmds.set(agent.id, l); }

  // Called just before a task would be closed as done. Returns true when it may close.
  // Without evidence the agent is asked once to show it or finish; after that the task is blocked with the reason.
  _evidenceGate(w, agent, t, text) {
    if (!this.checkEvidence || agent.provider === 'mock' && !process.env.APIARY_FINISH_MOCK) return true;
    const since = t.workStartedAt || w.startedAt || t.createdAt || Date.now();
    const ev = assessEvidence({ text, cwd: agent.cwd, since, commands: [...(t.workCommands || []), ...(this.workCmds.get(agent.id) || [])] });
    t.evidence = { ...ev, checkedAt: Date.now(), by: agent.name };
    const line = evidenceLine(ev);
    if (ev.ok) { t.log.push({ at: Date.now(), text: line }); return true; }
    if (!t.evidenceAsked) {
      t.evidenceAsked = true; t.workStartedAt = since; t.workCommands = (this.workCmds.get(agent.id) || []).slice(-50);
      t.log.push({ at: Date.now(), text: `${line}. Asked ${agent.name} to show what was done before closing.` }); this.store.save();
      const ask = ev.kind === 'missing'
        ? `Before ${t.code} can be closed: you said you made ${ev.missing.join(', ')}, but ${ev.missing.length === 1 ? 'that file is' : 'those files are'} not in your workspace. Make ${ev.missing.length === 1 ? 'it' : 'them'} now, or say where ${ev.missing.length === 1 ? 'it is' : 'they are'}. If the work is really done another way, say exactly what you did and how to check it.`
        : `Before ${t.code} can be closed, show what was done. Your reply was short and nothing changed in your workspace. Either finish the work now, or reply with what you did and how the person can check it (the files you changed, the commands you ran and their result, or the full answer). If you could not do it, say so and why.`;
      const finishTaskRun = this._beginTaskRun(t.id);
      setTimeout(() => {
        try { this.send(agent.id, ask, null, { taskId: t.id, evidenceRetry: true }).catch(() => {}); }
        catch { /* a refused turn is handled by the idle-task check */ }
        finally { finishTaskRun(); }
      }, 50).unref?.();
      return false;
    }
    delete t.evidenceAsked;
    this.tasks.update(t.id, { status: 'blocked', reason: `Finished without evidence: ${clip(line, 140)}` }, 'Apiary');
    return false;
  }

  // ---------- 2. what is stuck ----------
  // Every blocked task, every task still waiting on an approval, and work that has not moved for a long time, grouped by cause.
  stuckReport({ now = Date.now(), quietHours = 6 } = {}) {
    const items = [];
    for (const t of this.tasks.list) {
      if (t.status === 'blocked') {
        const help = this.stuckHelp(t);
        items.push({ id: t.id, code: t.code, title: t.title, project: t.project ? this.agents[t.project]?.name || '' : '', assignee: t.assignee?.name || '', state: t.fixing ? 'fixing' : 'blocked', since: t.updatedAt, why: help.why, steps: help.steps, tried: help.tried, known: help.known, fixTried: !!t.fixTried, cause: this._causeOf(help.why) });
      } else if (t.status === 'inprogress' && t.fixing) {
        items.push({ id: t.id, code: t.code, title: t.title, project: t.project ? this.agents[t.project]?.name || '' : '', assignee: t.assignee?.name || '', state: 'fixing', since: t.updatedAt, why: `It got stuck (${clip(t.reason, 140) || 'no reason given'}), and a specialist is trying to fix it before it is put to you.`, steps: [], tried: [], known: true, fixTried: true, cause: 'Being fixed by a specialist' });
      } else if (t.status === 'inprogress' && !t.postgresLink && now - (t.updatedAt || 0) > quietHours * 3600e3) {
        const who = t.assignee && this.agents[t.assignee.id];
        if (who && who.status === 'working') continue;   // still running, just slow
        items.push({ id: t.id, code: t.code, title: t.title, project: t.project ? this.agents[t.project]?.name || '' : '', assignee: t.assignee?.name || '', state: 'quiet', since: t.updatedAt, why: `Nothing has happened on this for ${Math.round((now - t.updatedAt) / 3600e3)} hours, and ${t.assignee?.name || 'nobody'} is not working on it.`, steps: ['Open the task and read the last message.', 'Press "Ask the agent to carry on", or move it back to To do if it can wait.'], tried: [], known: true, cause: 'Not moving' });
      }
    }
    const groups = {};
    for (const it of items) (groups[it.cause] ||= []).push(it);
    const order = Object.entries(groups).sort((a, b) => b[1].length - a[1].length).map(([cause, list]) => ({ cause, count: list.length, items: list.sort((a, b) => a.since - b.since) }));
    const approvals = Object.values(this.store.data.approvals).filter((r) => r.status === 'pending').length;
    return { at: now, total: items.length, blocked: items.filter((i) => i.state === 'blocked').length, fixing: items.filter((i) => i.state === 'fixing').length, quiet: items.filter((i) => i.state === 'quiet').length, approvals, groups: order };
  }
  // A short name for the kind of problem, so the report can group like with like.
  _causeOf(why) {
    const W = String(why || '');
    const C = [
      [/waiting for your answer/i, 'Waiting for your answer'], [/signed out|no AI is signed in/i, 'An AI is signed out'], [/credits|limit/i, 'AI usage limit'],
      [/vault/i, 'Secrets vault locked'], [/disk space/i, 'Disk full'], [/not allowed to change/i, 'No permission'], [/internet|could not reach/i, 'Network or service down'],
      [/overloaded/i, 'AI overloaded'], [/combined|conflict/i, 'Changes clash'], [/model/i, 'Model not available'], [/stopped responding|timed? ?out/i, 'Stopped responding'],
      [/restarted/i, 'Apiary restarted'], [/without evidence|not there|nothing to show for it/i, 'Finished without evidence'], [/needs something only you/i, 'Needs something from you'],
      [/waiting for T-\d+/i, 'Waiting for other tasks'], [/Nobody is assigned/i, 'Nobody assigned'],
    ];
    for (const [re, name] of C) if (re.test(W)) return name;
    return 'Other';
  }
  // The same report as plain text with counts and causes only, no task titles or content (for `apiary why-blocked`).
  stuckSummary() {
    const r = this.stuckReport();
    const lines = [`Stuck right now: ${r.total} (${r.blocked} blocked, ${r.fixing} being fixed, ${r.quiet} not moving). Approvals waiting: ${r.approvals}.`];
    for (const g of r.groups) lines.push(`  ${String(g.count).padStart(3)}  ${g.cause}`);
    const fixed = this.tasks.list.filter((t) => t.fixTried && t.status === 'done').length, tried = this.tasks.list.filter((t) => t.fixTried).length;
    if (tried) lines.push(`Fixed by a specialist before asking you: ${fixed} of ${tried}.`);
    return lines.join('\n');
  }

  // ---------- 3. fix it first ----------
  // A task just got stuck. Unless only the person can deal with it, the strongest model has one go at fixing it.
  _fixBlocked(t) {
    if (!this.fixFirst || t.postgresLink || t.reason === NO_ACTIVE_TASK_RUN || t.fixTried || process.env.APIARY_NO_FIX) return false;
    const who = t.assignee && this.agents[t.assignee.id];
    if (!who || who.retired || !this.available.length || (who.provider === 'mock' && !process.env.APIARY_FINISH_MOCK)) return false;   // the pretend AI cannot fix anything
    const help = this.stuckHelp(t);
    if (PERSON_ONLY.test(help.why) || this.tasks.children(t).some((k) => k.status !== 'done')) return false;
    t.fixTried = true; t.fixing = true;
    const strong = who.provider === 'mock' ? '' : suggestModel({ provider: who.provider, complexity: 'heavy', models: this._modelList(who.provider) }).model || '';
    if (strong) this.oneTurnModel.set(who.id, strong);
    t.log.push({ at: Date.now(), text: `Got stuck (${clip(help.why, 120)}). A specialist${strong ? ` (${strong})` : ''} is trying to fix it before it is put to you.` });
    this.store.save();
    const prompt = `${t.code} got stuck, and before the person is asked, you are the troubleshooting specialist for it.\n\nTask: ${t.title}\n\n${clip(t.notes, 1500)}\n\nWhy it is stuck: ${help.why}\n${t.reason ? `What was reported: ${clip(t.reason, 400)}\n` : ''}${help.tried?.length ? `Already tried: ${help.tried.join('; ')}\n` : ''}\nFirst find out why it really stopped: look at the files, the task history and anything the error points to. Then:\n- if you can fix it safely, fix it and finish the task, and say what was wrong and what you did;\n- if it needs a different approach, take it;\n- if it truly needs the person (a password, a decision, money, something outside this computer), do not guess: reply with what is needed, in plain words and numbered steps.\nNever delete data, change secrets or touch anything outside this task to make it pass.`;
    setTimeout(() => {
      this.send(who.id, prompt, null, { taskId: t.id, evidenceRetry: true }).catch(() => {}).finally(() => { const x = this.tasks.all[t.id]; if (x) { delete x.fixing; this.store.save(); } });
    }, 50).unref?.();
    return true;
  }
}
