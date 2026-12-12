import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';

const { engine, call, done } = await setup('apiary-alternate-model');
const { providers } = await import('../src/providers.js');
const agent = await engine.createLead({ name: 'Security reviewer', provider: 'mock' });
Object.assign(agent, { provider: 'claude', department: 'security', model: 'claude-opus-fixture' });
const catalog = { claude: [{ id: 'claude-opus-fixture' }], codex: [{ id: 'gpt-6.2' }] };
engine.connections.known = (id) => catalog[id] || [];
engine.resolveMethod = (id) => catalog[id] ? 'cli' : null;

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

console.log('alternate model checks passed');
done();
