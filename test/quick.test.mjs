// "cancel" stops instead of creating a task, "change all agents to Codex" is done directly, and tasks can really be cancelled.
import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';
const { engine, call, until, done } = await setup('apiary-quick');
const ceoId = async () => (await call('/api/agents', 'POST', { provider: 'mock', approvals: false, goal: 'hello' })).body.id;

await check('"cancel" with nothing running says so and opens no task', async () => {
  const id = await ceoId(); await until(() => engine.agents[id].status === 'idle');
  const before = engine.tasks.list.length;
  await call(`/api/agents/${id}/messages`, 'POST', { text: 'cancel' });
  await until(() => engine.messages(id).some((m) => /nothing to cancel/.test(m.text || '')));
  assert.equal(engine.tasks.list.length, before, 'no task called "cancel"');
});
await check('"cancel" stops running work and cancels its task', async () => {
  const id = await ceoId(); await until(() => engine.agents[id].status === 'idle');
  const t = engine.tasks.add({ title: 'Long job', status: 'inprogress', assignee: { id, name: engine.agents[id].name } }); engine.curTask.set(id, t.id);
  await call(`/api/agents/${id}/messages`, 'POST', { text: 'Stop.' });
  await until(() => engine.tasks.all[t.id].status === 'done');
  assert.equal(engine.tasks.all[t.id].closure, 'Cancelled by you'); assert.ok(!engine.tasks.list.some((x) => /^stop/i.test(x.title)));
});
await check('a task can be cancelled from its page, with its parts', async () => {
  const id = await ceoId(); await until(() => engine.agents[id].status === 'idle');
  const p = engine.tasks.add({ title: 'Parent', status: 'inprogress', assignee: { id, name: 'x' } }), k = engine.tasks.add({ title: 'Part', status: 'todo', parent: p.id });
  const r = await call(`/api/tasks/${p.id}/cancel`, 'POST', {});
  assert.equal(r.status, 200); assert.equal(engine.tasks.all[p.id].status, 'done'); assert.equal(engine.tasks.all[k.id].status, 'done'); assert.equal(engine.tasks.all[k.id].closure, 'Cancelled by you');
  assert.equal((await call('/api/tasks/nope/cancel', 'POST', {})).status, 404);
});
await check('"change all agents to Codex" is done directly, without asking any agent', async () => {
  const a = await ceoId(), b = await ceoId(); await until(() => engine.agents[a].status === 'idle' && engine.agents[b].status === 'idle');
  const real = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(engine), 'available'); Object.defineProperty(engine, 'available', { configurable: true, get: () => [{ id: 'mock' }, { id: 'claude' }, { id: 'codex' }] }); engine.agents[a].provider = 'claude'; engine.agents[b].provider = 'claude';
  const before = engine.messages(b).length;
  await call(`/api/agents/${a}/messages`, 'POST', { text: 'Change all agents to use Codex instead of Claude' });
  await until(() => engine.agents[a].provider === 'codex');
  assert.equal(engine.agents[b].provider, 'codex'); assert.equal(engine.messages(b).length, before, 'the other agent was not asked anything');
  assert.match(engine.messages(a).at(-1).text, /Nobody else was asked/);
  delete engine.available;
});
console.log('quick checks passed'); done();
