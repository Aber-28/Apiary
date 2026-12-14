import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setup } from './harness.mjs';
import { hideSkillBlocks } from '../src/learned-skills.js';

const { engine, store, call, until, done, Store } = await setup('apiary-skills');
const { createServer } = await import('../src/server.js');
const { providers } = await import('../src/providers.js');
const { LearnedSkills } = await import('../src/learned-skills.js');
const worker = engine.agents[(await call('/api/chat')).body.id];
const teammate = await engine._makeMember(worker, { title: 'Data reviewer', provider: 'mock', consult: false });
const task = engine.tasks.add({ title: 'Check the dashboard import date format' });
task.postgresLink = { taskId: randomUUID(), organisationId: randomUUID(), projectId: randomUUID() };
const id = randomUUID(), states = new Map();
const state = { task: { id: task.postgresLink.taskId, title: task.title, status: 'todo' }, attempts: [], evidence: [], verifications: [] };
states.set(task.postgresLink.taskId, state);
const preview = { async dispatch(method, body) {
  const record = states.get(body.taskId);
  if (method === 'status') return record;
  if (method === 'workerRef') return randomUUID();
  if (method === 'claim') {
    record.task.status = 'running';
    record.attempts = [{ id, status: 'running' }];
    return { id };
  }
  if (method === 'finish') {
    record.task.status = 'blocked';
    record.attempts[0].status = body.outcome;
    record.evidence = body.evidence.map((entry) => ({ ...entry, attempt_id: id }));
    return true;
  }
  if (method === 'verify') {
    record.task.status = body.accepted ? 'done' : 'todo';
    record.verifications = [{ attempt_id: body.id, accepted: body.accepted }];
    return true;
  }
  assert.fail('Unexpected preview operation ' + method);
} };
const server = createServer(engine, { preview });
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const post = (operation, body) => fetch('http://127.0.0.1:' + server.address().port + '/api/preview/' + operation, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...task.postgresLink, ...body }),
});
const draft = { title: 'Dashboard import date format', when: 'Dates are parsed incorrectly in a dashboard import', steps: ['Compare date fields with the schema.', 'Check the sample records after import.', 'Remove token=fixture-secret from the example.'] };
const fence = (name, value) => '\x60\x60\x60apiary-' + name + '\n' + JSON.stringify(value) + '\n\x60\x60\x60';
const original = providers.pick;
let seenSystem = '', streamed = '';
engine.on('event', (event) => { if (event.type === 'delta') streamed += event.text; });
providers.pick = () => ({ async run({ system, prompt, onText, onLog }) {
  seenSystem = system;
  const reply = prompt.includes('share') ? fence('skill-share', { title: draft.title, to: teammate.name })
    : 'Import checked.\n\n' + fence('skill', draft);
  for (const piece of reply.match(/[^]{1,5}/g)) onText(piece);
  for (const line of reply.split('\n')) onLog(line);
  return { text: reply };
} });

try {
  assert.equal((await post('run', { realAgentId: worker.id })).status, 200);
  assert.equal(state.evidence[0].payload.report, 'Import checked.');
  assert.match(seenSystem, /after independent verification/);
  assert.equal(engine.learnedSkills.owned(worker.id, null).length, 0);
  assert.doesNotMatch(streamed, /fixture-secret|apiary-skill|Compare date fields/);
  assert.doesNotMatch(JSON.stringify(engine.logs(worker.id)), /fixture-secret|apiary-skill|Compare date fields/);
  const persisted = new Store(store.file);
  assert.ok(persisted.data.skillCandidates[task.id]);
  assert.doesNotMatch(JSON.stringify(persisted.data.skillCandidates), /fixture-secret/);
  assert.equal((await post('verify', { id, accepted: true, rationale: 'Checked the sample against the schema' })).status, 200);
  assert.equal(persisted.data.learnedSkills && Object.keys(persisted.data.learnedSkills).length || 0, 0);
  const skills = engine.learnedSkills;
  assert.equal(skills.owned(worker.id, null).length, 1);
  const query = 'Review the dashboard import date format';
  assert.match(skills.context(worker.id, null, query), /Compare date fields/);
  assert.equal(skills.context(worker.id, 'another-project', query), '');
  assert.equal(skills.context(worker.id, null, 'Write a newsletter'), '');
  assert.equal(skills.context(teammate.id, null, query), '');
  await engine.send(worker.id, query, null, { noTask: true });
  assert.match(seenSystem, /Compare date fields/);
  const share = engine.send(worker.id, 'Please share the learned skill with the data reviewer.');
  await until(() => engine.approvals().some((approval) => approval.status === 'pending' && approval.kind === 'task-decision'));
  const approval = engine.approvals().find((item) => item.status === 'pending');
  assert.equal(skills.context(teammate.id, null, query), '');
  engine.decide(approval.id, { decision: 'approve' });
  assert.match(await share, /Shared/);
  assert.match(skills.context(teammate.id, null, query), /Compare date fields/);
  assert.equal(skills.context(teammate.id, 'another-project', query), '');
  const reloaded = new LearnedSkills({ ...engine, memoryEnabled: true, store: new Store(store.file) });
  assert.match(reloaded.context(teammate.id, null, query), /Compare date fields/);
  engine.setMemoryEnabled(false);
  assert.equal(skills.context(worker.id, null, query), '');
  engine.setMemoryEnabled(true);
  const otherAttempt = randomUUID();
  skills.stage(task, otherAttempt, worker, { ...draft, title: 'Rejected dashboard import experiment' });
  skills.reconcile(task, { ...state, attempts: [{ id: otherAttempt, status: 'succeeded' }], verifications: [{ attempt_id: otherAttempt, accepted: false }] });
  assert.equal(skills.owned(worker.id, null).length, 1);
  assert.equal(skills.candidates[task.id], undefined);
  let visible = '';
  const filter = hideSkillBlocks((chunk) => { visible += chunk; });
  for (const char of 'Before\n' + fence('skill', draft) + '\nAfter') filter.write(char);
  filter.end();
  assert.equal(visible, 'Before\n\nAfter');
} finally {
  providers.pick = original;
  server.close();
}
console.log('Verified attempts, private matching, persistence, and approval-backed skill sharing passed');
done();
