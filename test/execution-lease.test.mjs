import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { setup } from './harness.mjs';
import { watchExecutionLease } from '../src/execution-lease.js';

const { engine, call, until, done } = await setup('apiary-execution-lease');
const { createServer } = await import('../src/server.js');
const { providers } = await import('../src/providers.js');
const worker = (await call('/api/chat')).body;
const unrelated = (await call('/api/agents', 'POST', { name: 'Unrelated', provider: 'mock', project: true })).body;
assert.ok(unrelated.id);

const originalPick = providers.pick;
const state = new Map(), writes = [], starts = [];
const preview = {
  async dispatch(method, body) {
    const task = state.get(body.taskId);
    if (method === 'status') return { task: { title: task.title, status: 'todo' } };
    if (method === 'claim') return { id: randomUUID(), generation: 1 };
    if (method === 'renew') {
      task.renewed++;
      if (task.mode === 'error') throw Error('database connection dropped');
      if (task.mode === 'hang') return new Promise(() => {});
      return task.mode !== 'reject';
    }
    if (method === 'finish') {
      writes.push(body);
      return task.mode !== 'fenced';
    }
    throw Error('Unexpected database method ' + method);
  },
};

const server = createServer(engine, { preview, executionLeaseMs: 1200 });
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const base = 'http://127.0.0.1:' + server.address().port;
function execute(mode) {
  const taskId = randomUUID(), title = 'Lease fixture ' + mode;
  state.set(taskId, { title, mode, renewed: 0 });
  return { taskId, title, response: fetch(base + '/api/preview/run', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ taskId, organisationId: randomUUID(), realAgentId: worker.id }),
    signal: AbortSignal.timeout(6000),
  }) };
}

try {
  providers.pick = () => ({ async run({ agent, prompt, signal, onText }) {
    starts.push({ agent, prompt, signal });
    if (agent.id === unrelated.id) {
      await delay(500, undefined, { signal });
      return { text: 'unrelated finished' };
    }
    if (prompt.includes('reject') || prompt.includes('error') || prompt.includes('hang') || prompt.includes('shutdown')) {
      // Ignore cancellation while returning a late result. The engine must
      // discard it even if the provider thinks the turn succeeded.
      if (!signal.aborted) await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
      onText('late streamed content');
      return { text: 'late result\nAPIARY_DELEGATE {"taskId":"stale","agentId":"stale"}', sessionId: 'stale-session' };
    }
    return { text: 'current report' };
  } });

  for (const mode of ['reject', 'error', 'hang']) {
    const run = execute(mode);
    await until(() => starts.some(start => start.prompt === run.title));
    const replacement = mode === 'reject' ? engine.send(unrelated.id, 'concurrent work', null, { noQuick: true, noTask: true }) : null;
    const response = await run.response;
    assert.equal(response.status, 409);
    assert.match((await response.json()).error, /lease could not be confirmed/i);
    assert.equal(state.get(run.taskId).renewed, 1, 'no renewals overlap or continue after cancellation');
    assert.equal(writes.length, 0, 'lost attempts submit neither evidence nor completion');
    assert.equal(engine.agents[worker.id].sessionId ?? null, null);
    assert.ok(!engine.messages(worker.id).some(m => m.text?.includes('late result')));
    if (replacement) assert.equal(await replacement, 'unrelated finished');
  }

  const healthy = execute('healthy');
  assert.equal((await healthy.response).status, 200);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].taskId, healthy.taskId);
  assert.deepEqual(writes[0].evidence.map(e => e.kind), ['agent-report']);

  const fenced = execute('fenced');
  assert.equal((await fenced.response).status, 409, 'the final database fence still decides ownership');
  assert.equal(writes.length, 2, 'a fenced result does not trigger a second finish');

  const shutdown = execute('shutdown');
  await until(() => starts.some(start => start.prompt === shutdown.title));
  await server.stopManagedExecutions();
  assert.equal((await shutdown.response).status, 409);
  assert.equal(writes.length, 2, 'shutdown leaves the interrupted attempt for reconciliation');
  assert.equal((await execute('healthy').response).status, 503, 'shutdown refuses new managed work');
} finally {
  providers.pick = originalPick;
  server.close();
}

const expired = watchExecutionLease({ startedAt: performance.now() - 1500, leaseMs: 1200, renew: () => assert.fail('expired lease renewed') });
assert.throws(expired.check, { name: 'AbortError' });

const controller = new AbortController();
const otherApproval = engine._ask(engine.agents[worker.id], { kind: 'command', title: 'Unrelated approval' });
const leaseApproval = engine._ask(engine.agents[worker.id], { kind: 'command', title: 'Lease approval' }, { signal: controller.signal });
controller.abort();
await assert.rejects(leaseApproval, { name: 'AbortError' });
const approvals = Object.values(engine.store.data.approvals);
assert.equal(approvals.find(record => record.title === 'Lease approval').status, 'cancelled');
const other = approvals.find(record => record.title === 'Unrelated approval');
assert.equal(other.status, 'pending');
engine.decide(other.id, { decision: 'deny' });
await otherApproval;
console.log('Lease rejection, error and timeout cancel only their attempt; stale output and completion are fenced');
done();
