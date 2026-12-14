import assert from 'node:assert/strict';
import { setup } from './harness.mjs';
import { taskState } from '../public/state.js';

const { engine, call, until, done } = await setup('apiary-task-approvals');
const agent = await engine.createLead({ name: 'Report reviewer', provider: 'mock' });
const earlier = engine.createTask({ title: 'Earlier report', assignee: agent.id, project: agent.id });
const task = engine.createTask({ title: `Resume ${earlier.code} and read the report`, assignee: agent.id, project: agent.id });
Object.assign(agent, { provider: 'codex', method: 'cli' });
agent.sessionId = 'previous-session';
engine.store.data.settings.limits = { maxRounds: 0 };
const prompts = [];
engine._runRecovering = async (_agent, _controller, { prompt, approval, system }) => {
  prompts.push(prompt);
  if (prompts.length === 1) return {
    text: '```apiary-approval\n{"title":"Review this report","detail":"Review the latest report and record its result."}\n```',
  };
  assert.ok(system.includes(`CURRENT TASK: ${task.code}`));
  assert.equal(approval, undefined);
  return { text: 'I reviewed the report.' };
};
const work = engine.send(agent.id, 'Please continue here.', null, { taskId: task.id, noQuick: true });
const pending = () => engine.approvals().find((a) => a.kind === 'task-decision' && a.status === 'pending');
await until(pending);
const approval = pending();
assert.equal(approval.taskId, task.id);
assert.equal(approval.taskCode, task.code);
assert.ok(prompts[0].startsWith(`Current task in Apiary: ${task.code}.`));
assert.notEqual(taskState(earlier, { approvals: [approval] }).key, 'needs');
assert.equal(taskState(task, { approvals: [approval] }).key, 'needs');
assert.equal((await call(`/api/approvals/${approval.id}/decide`, 'POST', { decision: 'approve' })).status, 200);
assert.equal(await work, 'I reviewed the report.');
assert.ok(prompts[1].startsWith(`Current task in Apiary: ${task.code}.`));
assert.match(prompts[1], /the user approved "Review this report"/);

engine._runRecovering = async () => {
  const bridge = engine.beginApprovalBridge(agent);
  try {
    const response = await engine.requestCommandApproval(bridge.token, { tool_name: 'Bash', input: { command: 'echo review' } });
    assert.equal(response.behavior, 'deny');
    return { text: 'The command was denied.' };
  } finally { engine.endApprovalBridge(bridge); }
};
const commandWork = engine.send(agent.id, 'Check this report.', null, { taskId: earlier.id, noQuick: true });
const commandPending = () => engine.approvals().find((a) => a.kind === 'command' && a.status === 'pending');
await until(commandPending);
assert.equal(commandPending().taskId, earlier.id);
assert.notEqual(taskState(task, { approvals: [commandPending()] }).key, 'needs');
engine.decide(commandPending().id, { decision: 'deny' });
await commandWork;
assert.equal(engine.approvals().some((a) => a.taskId === earlier.id && a.status === 'pending'), false);
console.log('Task identity and scoped approval checks passed.');
done();
