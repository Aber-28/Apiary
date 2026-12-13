import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';

const { engine, call, until, done, Store, store } = await setup('apiary-alternate-model');
const assertMembers = (actual, expected) => assert.deepEqual([...actual].sort(), [...expected].sort());
const { providers } = await import('../src/providers.js');
const agent = await engine.createLead({ name: 'Security reviewer', provider: 'mock' });
Object.assign(agent, { provider: 'claude', department: 'security', model: 'claude-opus-fixture' });
const catalog = { claude: [{ id: 'claude-opus-fixture' }], codex: [{ id: 'gpt-6.2' }] };
engine.connections.known = (id) => catalog[id] || [];
const originalResolve = engine.resolveMethod.bind(engine);
engine.resolveMethod = (id) => catalog[id] ? 'cli' : originalResolve(id);

await check('a matched agent still has an alternate recommendation and shares it with provider switches', async () => {
  const res = await call('/api/model-match');
  const advice = res.body.agents.find((row) => row.id === agent.id);
  assert.equal(advice.changes, false);
  assert.deepEqual(advice.alternate, { provider: 'codex', model: 'gpt-6.2', connected: true });
  const failedPrimary = { run: async () => { throw Error('429 usage limit reached'); } };
  const originalPick = providers.pick;
  providers.pick = (run) => ({
    run: async () => {
      assert.equal(run.provider, advice.alternate.provider);
      assert.equal(run.model, advice.alternate.model);
      return { text: 'Alternate completed the fixture.' };
    },
  });
  try {
    const result = await engine._runRecovering(agent, new AbortController(), { prompt: 'Check the fixture', system: '', runner: failedPrimary });
    assert.equal(result.switchedProvider, 'codex');
    assert.equal(agent.provider, 'claude');
    assert.equal(agent.model, 'claude-opus-fixture');
  } finally { providers.pick = originalPick; }
  const switched = await call(`/api/agents/${agent.id}/provider`, 'PUT', { provider: 'codex' });
  assert.equal(switched.body.model, advice.alternate.model);
});

await check('either direction switches all idle agents on its current source provider', async () => {
  const addAgent = async (name, model, status = 'idle') => {
    const a = await engine.createLead({ name, provider: 'mock' });
    Object.assign(a, { provider: 'claude', model, status, sessionId: 'claude-session' });
    return a;
  };
  const lead = await addAgent('Security lead', 'custom-claude');
  lead.department = 'security';
  const helper = await addAgent('Team helper', '');
  const busy = await addAgent('Busy agent', 'busy-claude', 'working');
  const reserved = await addAgent('Managed worker', 'scheduled-claude');
  const retired = await addAgent('Retired agent', 'retired-claude');
  retired.retired = true;
  const endpoint = '/api/provider-failover';
  const apply = (body) => call(endpoint, 'POST', body);
  const resolveMethod = engine.resolveMethod;
  engine.resolveMethod = (id) => id === 'codex' ? null : resolveMethod(id);
  assert.equal((await apply({ to: 'codex' })).status, 400, 'destination must be connected');
  assert.equal(lead.provider, 'claude');
  engine.resolveMethod = resolveMethod;
  assert.equal((await apply({ to: 'mock' })).status, 400);
  assert.equal((await call(endpoint)).body.active, null);

  // Managed tasks reserve a worker before its visible status becomes Working.
  engine.managedWorkerReservations.add(reserved.id);
  const switched = (await apply({ to: 'codex' })).body;
  assertMembers(switched.changed, ['Security lead', 'Team helper']);
  assertMembers(switched.skipped, ['Busy agent', 'Managed worker']);
  assert.equal(lead.provider, 'codex');
  assert.equal(lead.model, 'gpt-6.2');
  assert.equal(lead.sessionId, null);
  assert.equal(busy.sessionId, 'claude-session');
  assert.equal(reserved.provider, 'claude');
  const restoredStore = new Store(store.file);
  assert.equal(restoredStore.data.agents[lead.id].provider, 'codex');
  assert.equal(restoredStore.data.providerFailover.previous[lead.id], 'custom-claude');
  assert.equal(restoredStore.data.providerFailover.id, switched.active.id);
  assert.equal(restoredStore.data.providerFailover.pending.to, 'codex');
  assertMembers(restoredStore.data.providerFailover.pending.ids, [busy.id, reserved.id]);
  assertMembers((await call(endpoint)).body.active.agents.map((a) => a.name), [agent.name, 'Security lead', 'Team helper']);
  assert.equal((await apply({ to: 'codex' })).status, 409);

  const restore = switched.active.id;
  assert.equal((await apply({ to: 'claude', continuation: restore })).status, 409, 'an active switch can only be continued in its original direction');
  engine.managedWorkerReservations.delete(reserved.id);
  await until(() => reserved.provider === 'codex');
  const continued = (await call(endpoint)).body;
  assert.deepEqual(continued.pending, { to: 'codex', names: ['Busy agent'] });
  assert.equal(continued.active.id, restore);

  const newAgent = await engine.createLead({ name: 'New Codex agent', provider: 'mock' });
  Object.assign(newAgent, { provider: 'codex', department: 'security' });
  helper.status = 'waiting';
  agent.status = 'working';
  const partial = (await apply({ restore })).body;
  assertMembers(partial.changed, ['Security lead', 'Managed worker', 'New Codex agent']);
  assertMembers(partial.skipped, [agent.name, 'Team helper']);
  assert.equal(partial.active.id, restore);
  assert.equal(lead.provider, 'claude');
  assert.equal(lead.model, 'custom-claude');
  assert.equal(reserved.model, 'scheduled-claude');
  assert.equal(helper.provider, 'codex');
  assert.equal(newAgent.provider, 'claude');
  assert.equal(newAgent.model, 'claude-opus-fixture');

  helper.status = 'idle';
  agent.status = 'idle';
  await until(() => helper.provider === 'claude' && agent.provider === 'claude');
  const returned = (await call(endpoint)).body;
  assert.equal(returned.active, null);
  assert.equal(helper.provider, 'claude');
  assert.equal(helper.model, '', 'the original default model selection is restored');
  assert.equal(agent.provider, 'claude', 'failback includes agents that were already on the backup');
  assert.equal((await apply({ restore })).status, 409, 'an old request cannot start a new switch');
  busy.status = 'idle';
  assert.deepEqual(engine.applyPendingProviderFailover(), [], 'the reversed direction cancels the queued move');
  assert.equal(busy.provider, 'claude');

  // An in-progress switch saved by Beta 10 has the same structure. Its recorded
  // models are useful, even though its recorded IDs no longer limit failback.
  Object.assign(agent, { provider: 'codex', model: 'gpt-6.2' });
  engine.store.data.providerFailover = {
    id: 'existing-switch', from: 'codex', to: 'claude', previous: { [lead.id]: 'custom-codex' },
  };
  const toggled = (await apply({ restore: 'existing-switch' })).body;
  assertMembers(toggled.changed, ['Security lead', 'Team helper', 'Busy agent', 'Managed worker', 'New Codex agent']);
  assert.equal(lead.model, 'custom-codex');
  assert.equal(agent.provider, 'codex');
  assert.equal(retired.provider, 'claude');
});

await check('a running task keeps its approval and switches automatically when its turn ends', async () => {
  const worker = await engine.createLead({ name: 'Approval specialist', provider: 'mock' });
  worker.provider = 'codex';
  const task = engine.tasks.add({ title: 'Validate the fixture', assignee: { id: worker.id, name: worker.name } });
  const originalExec = engine._exec;
  const turns = [];
  engine._exec = async (a, prompt) => {
    turns.push([prompt, a.provider, engine.curTask.get(a.id)]);
    if (prompt === 'Wait for approval') {
      const approval = await engine._ask(a, { kind: 'command', title: 'Approve fixture step' }, { manual: true });
      assert.equal(approval.decision, 'approve');
      assert.equal(a.provider, 'codex', 'the original turn resumes on its existing provider');
    }
    return 'Fixture complete.';
  };
  const endpoint = '/api/provider-failover';
  try {
    const run = engine.send(worker.id, 'Wait for approval', null, { taskId: task.id });
    const pendingApproval = () => engine.approvals().find((a) => a.title === 'Approve fixture step' && a.status === 'pending');
    await until(pendingApproval);
    const id = pendingApproval().id;
    const moved = (await call(endpoint, 'POST', { to: 'claude' })).body;
    assert.deepEqual(moved.pending, { to: 'claude', names: [worker.name] });
    assert.equal(worker.provider, 'codex');
    assert.equal(pendingApproval().id, id);
    assert.equal((await call(`/api/approvals/${id}/decide`, 'POST', { decision: 'approve' })).status, 200);
    await run;
    await until(() => worker.provider === 'claude');
    assert.equal((await call(endpoint)).body.pending, null);
    await engine.send(worker.id, 'Next task comment', null, { taskId: task.id });
    assert.deepEqual(turns, [['Wait for approval', 'codex', task.id], ['Next task comment', 'claude', task.id]]);
  } finally { engine._exec = originalExec; }
});

console.log('alternate model checks passed');
done();
