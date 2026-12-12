import assert from 'node:assert/strict';
import path from 'node:path';
import { taskState } from '../public/state.js';
import { setup, check } from './harness.mjs';

const { engine, store, call, until, tmp, Engine, Store, done } = await setup('apiary-task-handoff');
const lead = await engine.createLead({ name: 'Handoff test', provider: 'mock', approvals: false });
const worker = await engine._makeMember(lead, { title: 'Specialist', provider: 'mock', consult: false });
const assignee = { id: lead.id, name: lead.name };
const block = (name, data) => '\n\n```apiary-' + name + '\n' + JSON.stringify(data) + '\n```';
const working = block('status', { state: 'working', job: true });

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
