import assert from 'node:assert/strict';
import path from 'node:path';
import { boardTasks, taskState } from '../public/state.js';
import { setup, check } from './harness.mjs';

const { engine, store, call, until, tmp, Engine, Store, done } = await setup('apiary-task-handoff');
const lead = await engine.createLead({ name: 'Handoff test', provider: 'mock', approvals: false });
const worker = await engine._makeMember(lead, { title: 'Specialist', provider: 'mock', consult: false });
const assignee = { id: lead.id, name: lead.name };
const block = (name, data) => '\n\n```apiary-' + name + '\n' + JSON.stringify(data) + '\n```';
const working = block('status', { state: 'working', job: true });

await check('an ordinary request keeps proposed work and its plan in one task', async () => {
  const before = new Set(engine.tasks.list.map((t) => t.id));
  const steps = Array.from({ length: 12 }, (_, i) => `Check item ${i + 1}`);
  const planned = block('plan', { goal: 'Inspect the device', phases: [{ title: 'Checks', steps }] });
  const originalExec = engine._exec;
  engine._exec = async (_agent, prompt) => {
    if (prompt === 'Create a task list for inspecting the device.') {
      return 'I will inspect it.' + planned + block('task', [{ title: 'Check the manual' }, { title: steps[0], status: 'blocked', notes: 'Waiting for the test window' }]);
    }
    return 'Inspection complete.' + block('task', { title: ' check  ITEM 1 ', status: 'done' });
  };
  try {
    await engine.send(lead.id, 'Create a task list for inspecting the device.');
    const newTasks = engine.tasks.list.filter((t) => !before.has(t.id));
    assert.equal(newTasks.length, 1);
    const [task] = newTasks;
    assert.equal(lead.plan, undefined);
    assert.equal(task.checklist.length, 13);
    assert.equal(task.checklist.find((step) => step.title === steps[0]).status, 'done');
    assert.equal(task.checklist.find((step) => step.title === steps[0]).notes, 'Waiting for the test window');
    assert.equal(task.checklist.find((step) => step.title === steps[1]).status, 'todo');
    const { body } = await call(`/api/tasks/${task.id}`);
    assert.deepEqual(body.checklist, task.checklist);
  } finally { engine._exec = originalExec; }
});

await check('automatic handoffs are grouped and independently actionable work is visible', () => {
  const parent = { id: 'parent', status: 'inprogress' };
  const handoff = { id: 'handoff', parent: parent.id, source: 'system', status: 'blocked' };
  const planned = { id: 'planned', parent: parent.id, source: 'human', status: 'todo' };
  const managed = { id: 'managed', parent: parent.id, source: 'recurrence', postgresLink: {}, status: 'todo' };
  const legacy = { id: 'legacy', parent: parent.id, status: 'todo' };
  const work = [parent, handoff, planned, managed, legacy];
  assert.deepEqual(boardTasks(work), [parent, planned, managed, legacy]);
  assert.deepEqual(boardTasks(work.slice(1)), [handoff, planned, managed, legacy]);
  parent.status = 'done';
  assert.deepEqual(boardTasks(work), work);
});

await check('a follow-up reopens the same closed task before work begins', async () => {
  const task = engine.tasks.add({ title: 'Device follow-up', assignee });
  engine.cancelTask(task.id);
  const before = engine.tasks.list.length;
  const reply = (text) => call(`/api/agents/${lead.id}/messages`, 'POST', { taskId: task.id, text: `About task ${task.code} "${task.title}": ${text}` });
  let release, whenStarted;
  const gate = new Promise((resolve) => { release = resolve; });
  engine._exec = async () => {
    whenStarted = task.status;
    await gate;
    return 'Follow-up verified.' + block('task', { code: task.code, title: task.title, status: 'done' });
  };
  assert.equal((await reply('This task is done.')).status, 202);
  assert.equal(task.status, 'done');
  assert.equal(whenStarted, undefined);
  try {
    assert.equal((await reply('This task was closed, but please verify it again.')).status, 202);
    await until(() => whenStarted !== undefined);
    assert.equal(whenStarted, 'inprogress');
    const { body } = await call(`/api/tasks/${task.id}`);
    assert.equal(taskState(body).key, 'working');
    for (const field of ['doneAt', 'closedBy', 'closure', 'cancelled']) assert.equal(body[field], undefined, field);
    assert.ok(body.log.some((entry) => entry.text.includes('Reopened by a follow-up message')));
    assert.equal(engine.tasks.list.length, before, 'reuses the existing task');
  } finally { release(); }
  await until(() => task.status === 'done' && !engine.busy().total);
  const { body: messages } = await call(`/api/tasks/${task.id}/messages`);
  assert.ok(messages.some((m) => m.role === 'user' && m.text.includes('please verify it again')));
  assert.ok(messages.some((m) => m.role === 'agent' && m.text.includes('Follow-up verified.')));
});

await check('a queued follow-up cannot restart a task cancelled before the turn', async () => {
  const task = engine.tasks.add({ title: 'Queued follow-up', assignee });
  engine.cancelTask(task.id);
  let release, turns = 0;
  const gate = new Promise((resolve) => { release = resolve; });
  engine._exec = async () => { turns++; await gate; return 'Existing work complete.'; };
  const occupied = engine.send(lead.id, 'Existing work', null, { noTask: true });
  try {
    assert.equal((await call(`/api/agents/${lead.id}/messages`, 'POST', { taskId: task.id, text: 'Check the fixture again.' })).status, 202);
    assert.equal(task.status, 'inprogress');
    engine.cancelTask(task.id);
  } finally { release(); }
  await occupied;
  await until(() => !engine.busy().total);
  assert.equal(turns, 1);
  assert.equal(task.status, 'done');
  assert.equal(task.cancelled, true);
});

await check('a claimed handoff with no dispatch needs review and stays on the same task', async () => {
  const task = engine.tasks.add({ title: 'Device follow-up', source: 'chat', status: 'inprogress', assignee });
  let turns = 0;
  engine._exec = async () => { turns++; return 'Already handed off. Still waiting.' + working; };
  await engine.send(lead.id, 'Any progress?', null, { taskId: task.id });
  const { body } = await call(`/api/tasks/${task.id}`);
  assert.equal(taskState(body).key, 'needs');
  assert.match(body.help.why, /No active run/);
  assert.equal((await call('/api/work')).body.length, 0);
  assert.equal(turns, 1);
  assert.equal(task.fixTried, undefined);
  assert.equal(engine.tasks.children(task).length, 0);
});

await check('a handoff queues behind existing work, stays linked, then returns one reply', async () => {
  const task = engine.tasks.add({ title: 'Check the fixture', source: 'chat', status: 'inprogress', assignee });
  let allowExisting, allowWorker, workerRuns = 0;
  const existing = new Promise((resolve) => { allowExisting = resolve; });
  const handoff = new Promise((resolve) => { allowWorker = resolve; });
  engine._exec = async (agent, prompt) => {
    if (agent.id === worker.id) {
      if (prompt === 'Existing work') { await existing; return 'Existing work finished.'; }
      workerRuns++;
      await handoff;
      return 'Fixture verified.';
    }
    if (prompt.includes('Reply from')) {
      return 'Fixture verified.' + block('task', { code: task.code, title: task.title, status: 'done' });
    }
    if (prompt === 'Check the fixture') {
      return 'Sending to specialist.' + block('send', { to: worker.id, text: 'Read the fixture' });
    }
    return 'Waiting for the specialist.' + working;
  };
  const occupied = engine.send(worker.id, 'Existing work', null, { noTask: true });
  await engine.send(lead.id, 'Check the fixture', null, { taskId: task.id });
  assert.equal(task.status, 'inprogress');
  assert.equal(workerRuns, 0);
  assert.equal((await call(`/api/tasks/${task.id}/start`, 'POST', {})).status, 409);
  allowExisting();
  await occupied;
  await until(() => workerRuns === 1);
  const [child] = engine.tasks.children(task);
  assert.equal(child.assignee.id, worker.id);
  allowWorker();
  await until(() => task.status === 'done' && !engine.busy().total);
  assert.equal(child.status, 'done');
  assert.equal(workerRuns, 1);
});

await check('an unfinished assigned child is flagged and an identical assignment cannot replay it', async () => {
  const task = engine.tasks.add({ title: 'Review the fixture', source: 'chat', status: 'inprogress', assignee });
  const assignment = 'Handing off.' + block('assign', { to: worker.id, task: 'Review fixture' });
  let workerRuns = 0;
  engine._exec = async (agent, prompt) => {
    if (agent.id === worker.id) { workerRuns++; return 'So far, still checking.' + working; }
    return /^Reports from|^Nothing was run/.test(prompt) ? 'Waiting on the assigned task.' + working : assignment;
  };
  await engine.send(lead.id, 'Review it', null, { taskId: task.id });
  const [child] = engine.tasks.children(task);
  assert.equal(child.status, 'blocked');
  assert.equal(task.status, 'blocked');
  await engine.send(lead.id, 'How is it going?', null, { taskId: task.id });
  assert.equal(workerRuns, 1);
  assert.equal(task.status, 'blocked');
});

await check('a reworded continuation selects the existing handoff and leaves separate jobs alone', async () => {
  const task = engine.tasks.add({ title: 'Inspect the fixture', assignee });
  const first = engine.tasks.add({ title: 'Verify the fixture', parent: task.id, labels: ['handover'], assignee: { id: worker.id, name: worker.name }, status: 'blocked' });
  const separate = engine.tasks.add({ title: 'A separate inspection', labels: ['handover'], assignee: { id: worker.id, name: worker.name } });
  let assigned;
  engine._exec = async (agent) => {
    assigned = engine.curTask.get(agent.id);
    return 'Verified the fixture.';
  };
  engine.curTask.set(lead.id, task.id);
  try {
    const notes = [];
    assert.equal(await engine._assignJob(lead, { to: worker.id, task: 'Review the revised fixture', resume: separate.code }, notes), null);
    assert.match(notes[0], /could not be resumed/);
    const report = await engine._assignJob(lead, { to: worker.id, task: `Continue ${task.code} with the revised fixture` }, []);
    assert.equal(report.code, first.code);
    assert.equal(assigned, first.id);
    assert.equal(first.status, 'done');
    assert.deepEqual(engine.tasks.children(task).map((child) => child.id), [first.id]);
    notes.length = 0;
    assert.equal(await engine._assignJob(lead, { to: worker.id, task: `Resume ${task.code}` }, notes), null);
    assert.match(notes[0], new RegExp(first.code));
    assert.equal(engine.tasks.children(task).length, 1);
  } finally { engine.curTask.delete(lead.id); }
});

await check('a blocked prerequisite stays on its task even when the adviser tries another handoff', async () => {
  const adviser = await engine._makeMember(lead, { title: 'Reviewer', provider: 'mock', consult: true });
  const parent = engine.tasks.add({ title: 'Review a sample', assignee });
  let ran = false;
  engine._exec = async (agent, prompt) => {
    if (agent.id === adviser.id) {
      if (prompt.includes('Pre-check requested by')) return 'VERDICT: CONDITIONS\nREASON: Need the sample\nPREREQUISITE: Verify the sample is available';
      return 'I need help finding the sample.' + block('send', { to: lead.id, text: 'Find the sample' });
    }
    ran = true;
    return 'Completed.';
  };
  engine.curTask.set(lead.id, parent.id);
  try {
    const report = await engine._assignJob(lead, { to: worker.id, task: 'Review the sample' }, []);
    const [child] = engine.tasks.children(parent);
    assert.match(report.text, /could not complete a prerequisite/);
    assert.equal(ran, false);
    assert.equal(child.status, 'blocked');
    assert.equal(child.checklist[0].status, 'blocked');
    assert.match(child.checklist[0].notes, /Verify the sample is available/);
    assert.equal(engine.tasks.children(child).length, 0);
    assert.equal(engine.tasks.children(parent).length, 1);
  } finally {
    engine.curTask.delete(lead.id);
    adviser.consult = false;
  }
});

await check('a specialist reports a blocker to the CEO on the parent task', async () => {
  lead.org = { name: lead.name };
  const parent = engine.tasks.add({ title: 'Coordinate the sample inspection', assignee });
  const child = engine.tasks.add({ title: 'Inspect the sample', parent: parent.id, labels: ['handover'], assignee: { id: worker.id, name: worker.name } });
  const before = engine.tasks.list.length;
  let received;
  engine._exec = async (agent, prompt) => {
    if (agent.id === lead.id) { received = engine.curTask.get(agent.id); return 'The specialist needs access to the sample.'; }
    return prompt.includes('Notes from Apiary') ? 'Waiting for access.' + block('status', { state: 'blocked' })
      : 'The sample requires access.' + block('send', { to: lead.id, text: 'I need access to the sample' });
  };
  await engine.send(worker.id, 'Inspect the sample', null, { taskId: child.id });
  await until(() => received && !engine.busy().total);
  assert.equal(received, parent.id);
  assert.equal(engine.tasks.list.length, before);
  assert.match(engine._system(lead), /Delegate technical diagnosis, commands and changes/);
  assert.doesNotMatch(engine._system(worker), /You are the CEO of this person's organisation/);
  delete lead.org;
});

await check('a saved idle chat task is recovered for review when Apiary starts', () => {
  const task = engine.tasks.add({ title: 'Old handoff', source: 'chat', status: 'inprogress', assignee });
  store.flush();
  const restarted = new Engine(new Store(path.join(tmp, 'state.json')));
  const saved = restarted.tasks.get(task.id);
  assert.equal(saved.status, 'blocked');
  assert.match(saved.reason, /No active run/);
  assert.equal(saved.resumes, undefined);
  assert.equal(restarted.busy().total, 0);
});

console.log('task handoff checks passed');
done();
