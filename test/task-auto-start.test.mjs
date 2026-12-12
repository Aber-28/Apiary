import assert from 'node:assert/strict';
import path from 'node:path';
import { setup, check } from './harness.mjs';

const { engine, store, call, until, tmp, Engine, Store, done } = await setup('apiary-auto-start');
const agent = await engine.createLead({ name: 'Auto-start fixtures', provider: 'mock' });
const create = async (data) => {
  const res = await call('/api/tasks', 'POST', { project: agent.id, assignee: agent.id, ...data });
  assert.equal(res.status, 201);
  return engine.tasks.get(res.body.id);
};

await check('an opted-in task waits for prerequisites, worker availability and approvals', async () => {
  const prerequisite = await create({ title: 'Prerequisite' });
  const manual = await create({ title: 'Manual task' });
  const backburner = await create({ title: 'Idea', status: 'backburner', autoStart: true });
  const first = await create({ title: 'Opted-in first' });
  const second = await create({ title: 'Opted-in second' });
  const runs = [];
  let release;
  const occupied = new Promise((resolve) => { release = resolve; });
  engine._exec = async (worker, prompt) => {
    if (prompt === 'Existing work') { await occupied; return 'Existing work is done.'; }
    const code = /Task code: (T-\d+)/.exec(prompt)?.[1];
    runs.push(code);
    if (code === first.code) {
      const approval = await engine._ask(worker, { kind: 'merge', title: 'Fixture approval' }, { manual: true });
      assert.equal(approval.decision, 'deny');
    }
    return 'Fixture complete.';
  };
  await call(`/api/tasks/${first.id}`, 'PUT', { blockedBy: [prerequisite.id], autoStart: true });
  engine.startReadyTasks();
  assert.equal(first.status, 'todo');
  const existing = engine.send(agent.id, 'Existing work', null, { noTask: true });
  await call(`/api/tasks/${prerequisite.id}`, 'PUT', { status: 'done' });
  await call(`/api/tasks/${second.id}`, 'PUT', { autoStart: true });
  engine.startReadyTasks();
  assert.deepEqual(runs, []);
  release();
  await existing;
  // The server's scheduler wakes without a task-page request.
  await until(() => engine.approvals().some((a) => a.title === 'Fixture approval' && a.status === 'pending'));
  const approval = engine.approvals().find((a) => a.title === 'Fixture approval');
  engine.startReadyTasks();
  assert.equal(second.status, 'todo');
  assert.deepEqual(runs, [first.code]);
  assert.equal((await call(`/api/tasks/${first.id}/start`, 'POST', {})).status, 409);
  await call(`/api/approvals/${approval.id}/decide`, 'POST', { decision: 'deny' });
  await until(() => second.status === 'done');
  assert.deepEqual(runs, [first.code, second.code]);
  assert.equal(first.status, 'done');
  assert.equal(first.autoStart, undefined);
  assert.equal(manual.status, 'todo');
  assert.equal(backburner.status, 'backburner');
});

await check('an interrupted automatic start is held for review after restart', async () => {
  const t = await create({ title: 'Interrupted automatic start', autoStart: true });
  let allowReply;
  const interrupted = new Promise((resolve) => { allowReply = resolve; });
  engine._exec = () => interrupted;
  engine.startReadyTasks();
  assert.equal(t.status, 'inprogress');
  const restarted = new Engine(new Store(path.join(tmp, 'state.json')));
  const saved = restarted.tasks.get(t.id);
  assert.equal(saved.status, 'blocked');
  assert.match(saved.reason, /No active run/);
  assert.equal(saved.autoStart, undefined);
  assert.equal(saved.resumes, undefined);
  allowReply('Fixture complete.');
  await engine.chains.get(agent.id);
});

console.log('automatic task start checks passed');
done();
