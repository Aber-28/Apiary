import assert from 'node:assert/strict';
import { Policy } from '../src/policy.js';
import { Engine } from '../src/engine.js';
const agent = { id: 'a', name: 'Test', trust: 5 };
const ctx = { kind: 'command', command: 'echo hello', agent: 'a', project: 'a' };
for (const [actions, expected, asked] of [
  [[], 'allow', false], [['allow'], 'allow', false],
  [['allow', 'ask'], 'deny', true], [['allow', 'ask', 'deny'], 'deny', true]
]) {
  const policy = new Policy({ store: { data: { settings: { policy: actions.map(action => ({kind:'any', action})) } } } });
  if (actions.includes('ask') && !actions.includes('deny')) {
    assert.equal(policy.match(ctx), null);
    assert.equal(policy.match(ctx, { includeAsk: true }).action, 'ask');
  }
  let calls = 0;
  const engine = {
    approvalRuns: new Map([['token', {agent}]]), policy,
    rootOf: a => a, _redact: s => s, _recordAuto() {},
    _commandTrust: a => ({ level: a.trust }),
    _approvalScope: a => ({ projectId: a.id }),
    async _ask() { calls++; return {decision:'deny'}; }
  };
  const result = await Engine.prototype.requestCommandApproval.call(engine, 'token', {tool_name:'Bash', input:{command:'echo hello'}});
  assert.equal(result.behavior, expected, actions.join(','));
  assert.equal(calls, Number(asked));
}
console.log('Explicit command policy precedence checks passed');
