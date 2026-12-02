// A standing team: agents are reused, kept, and retired on purpose.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const t = await setup('apiary-team');
const { engine, call } = t;
const lead = await engine.general();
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

console.log('team checks passed');
await t.done();
