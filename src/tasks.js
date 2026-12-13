// The task board: to do, back burner, in progress, blocked and done.
//   backburner an unfinished idea; more detail comes later
//   todo       finished and ready: work on it can start
import { randomUUID } from 'node:crypto';

export const STATUSES = ['backburner', 'todo', 'inprogress', 'blocked', 'done'];
export const STATUS_LABELS = { backburner: 'Back burner', todo: 'To do', inprogress: 'In progress', blocked: 'Blocked', done: 'Done' };
const err = (status, message) => Object.assign(new Error(message), { status });
const clean = (s, n) => String(s ?? '').trim().slice(0, n);

export class Tasks {
  constructor(store) { this.store = store; this.onBlocked = null; }
  get all() { return (this.store.data.tasks ||= {}); }
  get list() { return Object.values(this.all).sort((a, b) => b.updatedAt - a.updatedAt); }
  get(id) { const t = this.all[id]; if (!t) throw err(404, 'No such task'); return t; }

  assertLegacy(id) {
    const t=this.get(id);
    if(t.postgresLink) throw err(409,'This task is managed by PostgreSQL. Open its PostgreSQL execution and review page.');
    if(this.hasManagedDescendant(t))throw err(409,'This parent has managed subtasks. Activate the parent in PostgreSQL before executing or editing it.');
    return t;
  }
  hasManagedDescendant(t) {
    const pending=this.children(t),seen=new Set([t.id]);
    while(pending.length){const child=pending.pop();if(seen.has(child.id))continue;seen.add(child.id);if(child.postgresLink)return true;pending.push(...this.children(child));}
    return false;
  }
  // Internal projection only. Never invoke legacy completion or unblock callbacks.
  projectPostgres(id,state) {
    const t=this.get(id);
    if(!t.postgresLink||state?.task?.id!==t.postgresLink.taskId) throw err(409,'PostgreSQL task identity mismatch');
    const pg=state.task.status;
    const status={todo:'todo',running:'inprogress',blocked:'blocked',done:'done',failed:'blocked'}[pg];
    if(!status)throw err(503,'Unknown PostgreSQL task status');
    if(pg==='done'&&!state.verifications?.some(v=>v.accepted&&v.attempt_id===state.attempts?.[0]?.id))throw err(503,'Verified completion missing');
    const waiting=(state.dependencies||[]).filter(d=>d.status!=='done').length;
    if(t.postgresStatus===pg&&t.status===status&&t.postgresWaiting===waiting)return t;
    t.postgresWaiting=waiting;
    const now=Date.now();
    t.postgresStatus=pg;t.status=status;t.updatedAt=now;
    t.log.push({at:now,text:'PostgreSQL execution status: '+pg});t.log=t.log.slice(-40);
    delete t.plain;
    if(pg==='done'){t.doneAt=now;t.closedBy='Independent reviewer';t.closure='Verified in PostgreSQL.';}
    else {delete t.doneAt;delete t.closedBy;delete t.closure;}
    this.store.flush();
    return t;
  }

  // Every task gets a code that is never reused, even after a task is deleted: T-0001, T-0002, ...
  _nextCode() { const n = (this.store.data.taskSeq = (this.store.data.taskSeq || 0) + 1); return { num: n, code: `T-${String(n).padStart(4, '0')}` }; }
  // Tasks made before codes existed get one, oldest first.
  backfill() {
    const all = Object.values(this.all);
    let seq = Math.max(this.store.data.taskSeq || 0, ...all.map((t) => t.num || 0));
    for (const t of all.filter((x) => !x.code).sort((a, b) => a.createdAt - b.createdAt)) { t.num = ++seq; t.code = `T-${String(seq).padStart(4, '0')}`; }
    this.store.data.taskSeq = seq;
  }
  byCode(code) { return Object.values(this.all).find((t) => t.code === String(code).trim().toUpperCase()); }
  children(t) { return Object.values(this.all).filter((x) => x.parent === t.id).sort((a, b) => (a.createdAt - b.createdAt) || (a.num - b.num)); }   // oldest first, so the order never depends on how ids happen to sort
  // "Closed by Agent X. Refer to T-0004." Names the closer and points to the related task.
  _closure(t, by) {
    const par = t.parent && this.all[t.parent], kids = this.children(t);
    const refer = par ? par.code : kids.length ? kids.map((k) => k.code).join(', ') : '';
    return `Closed by ${by}.${refer ? ` Refer to ${refer}.` : ''}`;
  }

  add({ title, notes = '', status = 'todo', labels = [], assignee = null, project = null, source = 'human', ref = null, parent = null, images = [], autoStart = false }) {
    title = clean(title, 140); if (!title) throw err(400, 'Give the task a title');
    if (!STATUSES.includes(status)) throw err(400, 'Unknown status');
    const now = Date.now();
    const par = parent ? this.all[parent] : null;
    if(par?.postgresLink)throw err(409,'Cannot add a legacy subtask to a PostgreSQL task');
    const t = { id: randomUUID().slice(0, 8), ...this._nextCode(), parent: par ? par.id : null, title, notes: clean(notes, 4000), images, status, labels: this._labels(labels), assignee, project, source, ref, createdAt: now, updatedAt: now, log: [{ at: now, text: `Created as ${STATUS_LABELS[status]}` }], ...(status === 'todo' && autoStart === true ? { autoStart: true } : {}) };
    while (Object.values(this.all).some((x) => x.id === t.id)) t.id = randomUUID().slice(0, 8);
    this.all[t.id] = t;
    if (par) { par.log.push({ at: now, text: `Opened ${t.code} for ${assignee?.name || 'a teammate'}: ${clean(title, 80)}` }); par.updatedAt = now; }
    this.store.save();
    return t;
  }
  // Trusted recurrence bridge: stage the complete protected local record in
  // one synchronous flush before the database publishes a runnable intent.
  stageRecurrence(template,occurrence) {
    const id='rec-'+occurrence.id,existing=this.all[id];
    if(existing){
      if(existing.recurrenceOccurrence?.id!==occurrence.id||existing.recurrenceOccurrence?.recurrenceId!==occurrence.recurrence_id||existing.postgresLink?.taskId!==occurrence.id||existing.postgresLink?.organisationId!==template.postgresLink.organisationId||existing.postgresLink?.projectId!==template.postgresLink.projectId)
        throw err(409,'Recurring task identity conflict');
      this.store.flush();
      return existing;
    }
    const now=Date.now();
    const t={id,...this._nextCode(),parent:null,title:template.title,notes:template.notes||'',images:[],status:'todo',labels:[...(template.labels||[])],assignee:null,project:template.project||null,source:'recurrence',ref:template.id,createdAt:now,updatedAt:now,log:[{at:now,text:'Reserved recurring occurrence; awaiting database publication'}],
      postgresLink:{...template.postgresLink,taskId:occurrence.id},postgresStatus:'pending',postgresNamespace:template.postgresNamespace,postgresProjectKey:template.postgresProjectKey||null,postgresProjectName:template.postgresProjectName,postgresPrerequisites:[],postgresSnapshot:template.postgresSnapshot,
      recurrenceOccurrence:{id:occurrence.id,recurrenceId:occurrence.recurrence_id,templateId:template.id,dueAt:new Date(occurrence.due_at).toISOString()}};
    this.all[id]=t;
    this.store.flush();
    return t;
  }
  discardCancelledRecurrence(t) {
    // Only the trusted dispatcher calls this after PostgreSQL confirms an
    // unpublished reservation was cancelled; never delete a linked task.
    if(t?.postgresStatus==='pending'&&t.recurrenceOccurrence&&this.all[t.id]===t){delete this.all[t.id];this.store.flush();return true;}
    return false;
  }
  _labels(l) { return [...new Set((Array.isArray(l) ? l : String(l || '').split(',')).map((x) => clean(x, 24).toLowerCase()).filter(Boolean))].slice(0, 8); }

  recordChecklist(id, changes) {
    const task = this.assertLegacy(id);
    const key = (title) => title.toLowerCase().replace(/\s+/g, ' ');
    const steps = new Map((task.checklist || []).map((step) => [key(step.title), step]));
    for (const change of changes) {
      const title = clean(change.title, 140);
      if (!title) continue;
      const prior = steps.get(key(title));
      steps.set(key(title), {
        title: prior?.title || title,
        status: STATUSES.includes(change.status) ? change.status : prior?.status || 'todo',
        notes: clean(change.notes, 4000) || prior?.notes || '',
      });
    }
    task.checklist = [...steps.values()];
    task.updatedAt = Date.now();
    this.store.save();
    return task;
  }

  update(id, patch = {}, who = 'you') {
    const t = this.assertLegacy(id), now = Date.now();
    if (patch.title !== undefined) { const v = clean(patch.title, 140); if (!v) throw err(400, 'Give the task a title'); t.title = v; }
    if (patch.notes !== undefined) t.notes = clean(patch.notes, 4000);
    if (patch.images !== undefined) t.images = patch.images;
    if (patch.labels !== undefined) t.labels = this._labels(patch.labels);
    if (patch.assignee !== undefined) t.assignee = patch.assignee;
    if (patch.blockedBy !== undefined) this._setBlockedBy(t, patch.blockedBy, who, now);
    if (patch.status !== undefined && patch.status !== t.status) {
      if (!STATUSES.includes(patch.status)) throw err(400, 'Unknown status');
      t.log.push({ at: now, text: `${who} moved it from ${STATUS_LABELS[t.status]} to ${STATUS_LABELS[patch.status]}${patch.reason ? ': ' + clean(patch.reason, 200) : ''}` });
      t.status = patch.status;
      if (t.status !== 'inprogress') delete t.autoStartedAt;
      if (t.status === 'done') {
        const by = who === 'Apiary' || who === 'you' ? (who === 'you' ? 'You' : t.assignee?.name || 'Apiary') : who;
        t.doneAt = now; t.closedBy = by; t.closure = this._closure(t, by); t.log.push({ at: now, text: t.closure });
        const par = t.parent && this.all[t.parent];
        if (par) { par.log.push({ at: now, text: `${t.code} was closed by ${by}. Continuing with ${par.code}.` }); par.updatedAt = now; }
      } else { delete t.doneAt; delete t.closedBy; delete t.closure; delete t.cancelled; }
      if (t.status === 'blocked') { delete t.plain; t.reason = patch.reason ? clean(patch.reason, 200) : ''; patch._nowBlocked = true; } else delete t.plain;   // the reason is kept, so later notes in the history do not hide it
    }
    if (t.status !== 'todo' || patch.autoStart === false) delete t.autoStart;
    else if (patch.autoStart === true) t.autoStart = true;
    t.log = t.log.slice(-40); t.updatedAt = now; this.store.save();
    if (patch._nowBlocked) { try { this.onBlocked?.(t); } catch { /* helping is best effort */ } }
    return t;
  }
  remove(id) { this.assertLegacy(id); delete this.all[id]; for (const x of Object.values(this.all)) if (x.blockedBy?.includes(id)) x.blockedBy = x.blockedBy.filter((i) => i !== id); this.store.save(); }
  // ----- dependencies: "T-0007 cannot continue until T-0004 is done" -----
  // Who a task waits for: the tasks it is blocked by, plus its own unfinished subtasks (a task cannot finish before its parts).
  waitsFor(t) { return [...new Set([...(t.blockedBy || []).filter((i) => this.all[i]), ...this.children(t).map((k) => k.id)])]; }
  _reaches(from, target, seen = new Set()) {   // does `from` (directly or through others) wait for `target`?
    if (from === target) return true; if (seen.has(from)) return false; seen.add(from);
    const f = this.all[from]; return !!f && this.waitsFor(f).some((n) => this._reaches(n, target, seen));
  }
  _setBlockedBy(t, ids, who, now) {
    const want = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((i) => i !== t.id);
    for (const i of want) {
      const b = this.all[i]; if (!b) throw err(400, 'One of the tasks it should wait for does not exist');
      if (this._reaches(i, t.id)) throw err(400, `${b.code} already waits for ${t.code} (directly or through other tasks), so ${t.code} cannot wait for ${b.code}: they would wait for each other forever`);
    }
    const had = new Set(t.blockedBy || []);
    const added = want.filter((i) => !had.has(i)), removed = [...had].filter((i) => !want.includes(i));
    t.blockedBy = want;
    for (const i of added) t.log.push({ at: now, text: `${who} set it to wait for ${this.all[i].code}` });
    for (const i of removed) t.log.push({ at: now, text: `${who} no longer makes it wait for ${this.all[i]?.code || 'a removed task'}` });
  }
  // The picture: every unfinished task that waits for something or is stuck, with the tasks it waits for. Finished tasks drop out of the picture.
  graph(extra = () => ({})) {
    const all = Object.values(this.all), open = (x) => x.status !== 'done';
    const edges = [];
    for (const t of all) {
      for (const b of (t.blockedBy || []).filter((i) => this.all[i])) edges.push({ from: b, to: t.id, kind: 'waits' });
      if (t.parent && this.all[t.parent]) edges.push({ from: t.id, to: t.parent, kind: 'subtask' });
    }
    const live = edges.filter((e) => open(this.all[e.from]) && open(this.all[e.to]));   // an arrow only matters while the first task is unfinished and the second still waits
    const ids = new Set(live.flatMap((e) => [e.from, e.to]));
    for (const t of all) if (t.status === 'blocked') ids.add(t.id);
    const nodes = [...ids].map((i) => this.all[i]).filter(Boolean).map((t) => ({ id: t.id, code: t.code, title: t.title, status: t.status, assignee: t.assignee?.name || '', project: t.project || null, ...extra(t) }));
    const shown = new Set(nodes.map((n) => n.id));
    return { nodes, edges: live.filter((e) => shown.has(e.from) && shown.has(e.to)) };
  }
  // Used by the engine when work starts, finishes or gets stuck.
  byRef(ref) { return this.list.find((t) => t.ref === ref); }
  view(t, agents = {}) { const par = t.parent && this.all[t.parent], kids = this.children(t); const brief = (x) => ({ id: x.id, code: x.code, title: x.title, status: x.status, assignee: x.assignee?.name || '' }); return { ...t, postgresDescendants:this.hasManagedDescendant(t), dependsOn: (t.blockedBy || []).map((i) => this.all[i]).filter(Boolean).map(brief), blocks: Object.values(this.all).filter((x) => (x.blockedBy || []).includes(t.id)).map(brief), parentCode: par?.code || '', subtasks: kids.map((k) => ({ id: k.id, code: k.code, title: k.title, status: k.status, assignee: k.assignee?.name || '' })), waitingFor: kids.filter((k) => k.status !== 'done').map((k) => k.code) }; }
  counts() { const c = Object.fromEntries(STATUSES.map((s) => [s, 0])); for (const t of Object.values(this.all)) c[t.status]++; return c; }
}
