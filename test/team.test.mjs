// A standing team: agents are reused, kept, and retired on purpose.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const t = await setup('apiary-team');
const { engine, call } = t;
const lead = await engine.general(); lead.approvals = false;
const auditText = () => readFileSync(engine.audit.file, 'utf8');

await check('a broad "allow anything" rule no longer lets an agent create, hire or retire agents', async () => {
  const r = engine.policy.add({ kind: 'any', action: 'allow', agent: lead.id });
  for (const kind of ['spawn', 'hire', 'retire']) assert.equal(engine.policy.match({ kind, title: 'x', agent: lead.id }), null, `${kind} still asks you`);
  assert.equal(engine.policy.match({ kind: 'plan', title: 'x', agent: lead.id })?.id, r.id, 'other requests are still covered');
  const own = engine.policy.add({ kind: 'spawn', action: 'allow', agent: lead.id });
  assert.equal(engine.policy.match({ kind: 'spawn', title: 'x', agent: lead.id })?.id, own.id, 'a rule written for creating agents still works');
  engine.policy.remove(own.id); engine.policy.remove(r.id);
});

await check('creating an agent is written to the audit log', async () => {
  const kid = await engine._makeChild(lead, { name: 'Audit kid', role: 'Checks things', provider: 'mock' });
  assert.match(auditText(), /created Audit kid \(sub-agent\)/);
  assert.ok(engine.agents[kid.id]);
});

const idleAll = async (ids) => { await t.until(() => ids.every((i) => engine.agents[i].status === 'idle'), 15000); };
const kids = (p) => Object.values(engine.agents).filter((a) => a.parentId === p.id);

await check('a second task reuses an agent of the same project instead of creating a new one', async () => {
  const p1 = await engine.createLead({ name: 'Reuse one', provider: 'mock', approvals: false });
  await engine.send(p1.id, 'please delegate this'); await idleAll([p1.id]);
  const first = kids(p1).map((a) => a.id).sort(); assert.equal(first.length, 2, 'the first task creates two helpers');
  await engine.send(p1.id, 'please delegate this too'); await idleAll([p1.id, ...first]);
  assert.deepEqual(kids(p1).map((a) => a.id).sort(), first, 'no new agent was created');
  assert.match(auditText(), /reused Researcher instead of creating a new agent/);
  assert.ok(engine.messages(first[0]).length >= 4, 'the agent still has what it did before');
});

await check('agents the CEO created are reused from any chat, and join the standing team on their first reuse', async () => {
  await engine.send(lead.id, 'please delegate this'); await idleAll([lead.id]);
  const before = kids(lead).length, mine = kids(lead).filter((a) => !a.member && ['Researcher', 'Writer'].includes(a.name)); assert.equal(mine.length, 2); assert.ok(mine.every((a) => !a.adopted));
  await engine.send(lead.id, 'please delegate this too'); await idleAll([lead.id, ...mine.map((a) => a.id)]);
  assert.equal(kids(lead).length, before, 'no new agents were created');
  const r = engine.agents[mine.find((a) => a.name === 'Researcher').id];
  assert.ok(r.member && r.adopted && r.memKey, 'promoted on first reuse');
  assert.match(auditText(), /Researcher joined the standing team/);
  assert.ok(engine.tasks.list.some((x) => x.assignee?.id === r.id), 'the hand-over is a task assigned to the reused agent');
});

await check('a spawn that looks like a duplicate is held back, unless it says why', async () => {
  const w = engine.agents[kids(lead).find((a) => a.name === 'Writer').id]; assert.equal(w.status, 'idle');
  const held = engine._reuseFor(lead, { name: 'Doc writer', role: 'Writes clearly', task: 'x' });
  assert.ok(held.hold && /Writer/.test(held.hold) && /why_new/.test(held.hold), 'held back with the candidates named');
  assert.deepEqual(engine._reuseFor(lead, { name: 'Doc writer', role: 'Writes clearly', task: 'x', whyNew: 'It needs a different model' }), {}, 'a reason lets it through');
  assert.equal(engine._reuseFor(lead, { name: 'Accountant', role: 'Does the books', task: 'x' }).hold, undefined, 'something different is allowed');
  assert.equal(engine._reuseFor(lead, { agent: 'Writer', name: 'Writer', task: 'x' }).agent?.id, w.id, 'a live agent can be asked for by name');
});

console.log('team checks passed');
await t.done();
