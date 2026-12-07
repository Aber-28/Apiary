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

await check('managed execution rejects implicit legacy delegation without creating tasks or agents', async () => {
  const p = await engine.createLead({ name: 'Managed guard', provider: 'mock', approvals: false });
  const taskIds=engine.tasks.list.map(t=>t.id).sort(), agentIds=Object.keys(engine.agents).sort();
  await assert.rejects(engine.send(p.id,'please delegate this',null,{noTask:true,noQuick:true,managedExecution:true}),/cannot dispatch legacy work/);
  assert.deepEqual(engine.tasks.list.map(t=>t.id).sort(),taskIds);
  assert.deepEqual(Object.keys(engine.agents).sort(),agentIds);
  await engine.remove(p.id);
});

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

await check('a finished task leaves the agent available, with its history and past work kept', async () => {
  const r = Object.values(engine.agents).find((a) => a.name === 'Researcher' && a.adopted);
  assert.equal(r.status, 'idle', 'available again after the task');
  const n = engine.messages(r.id).length, mine = engine.tasks.list.filter((x) => x.assignee?.id === r.id);
  assert.ok(mine.length >= 1 && mine.every((x) => ['done', 'blocked'].includes(x.status)), 'its finished work is on the board');
  await engine.send(r.id, 'a third job: summarise the notes', lead); await t.until(() => engine.agents[r.id].status === 'idle');
  assert.ok(engine.messages(r.id).length > n, 'messages from earlier jobs are still there and the new one is added');
  assert.ok(/YOUR PAST WORK/.test(engine._system(r)), 'it is shown its earlier jobs');
  engine._freshJob(r); assert.equal(r.sessionId, null, 'each reused job starts a fresh session'); assert.deepEqual(r.history, []);
});

await check('a retired agent is never assigned, keeps its record, and can be restored', async () => {
  const w = Object.values(engine.agents).find((a) => a.name === 'Writer' && a.parentId === lead.id), msgs = engine.messages(w.id).length;
  const r = await call(`/api/agents/${w.id}/retire`, 'POST', { reason: 'Not needed any more' }); assert.equal(r.status, 200);
  assert.ok(w.retired && /Not needed/.test(w.retired.reason)); assert.equal(engine.messages(w.id).length, msgs + 1, 'nothing was deleted; one note was added');
  assert.ok(!engine._reusable(lead).some((a) => a.id === w.id), 'not offered for reuse');
  assert.equal(engine._reuseFor(lead, { agent: 'Writer', name: 'Writer', task: 'x' }).agent, undefined, 'not found by name');
  const notes = []; assert.equal(await engine._assignJob(lead, { to: w.name, task: 'x' }, notes), null); assert.match(notes[0], /No team member called "Writer"/);
  assert.throws(() => engine.send(w.id, 'hello'), /retired/);
  assert.match(auditText(), /retired Writer/);
  assert.equal((await call('/api/state')).body.agents.find((a) => a.id === w.id).retired.reason, 'Not needed any more');
  assert.equal((await call(`/api/agents/${lead.id}/retire`, 'POST', {})).status, 400, 'the CEO cannot be retired');
  assert.equal((await call('/api/agents/nope/retire', 'POST', {})).status, 404);
  assert.equal((await call(`/api/agents/${w.id}/unretire`, 'POST', {})).status, 200); assert.ok(!w.retired);
  assert.ok(engine._reusable(lead).some((a) => a.id === w.id), 'back in routing'); assert.match(auditText(), /restored Writer/);
});

await check('retiring needs you each time, even with an allow-anything rule', async () => {
  const w = Object.values(engine.agents).find((a) => a.name === 'Writer' && a.parentId === lead.id);
  const rule = engine.policy.add({ kind: 'any', action: 'allow', agent: lead.id }); const notes = [];
  const run = engine._retireAsk(lead, [{ agent: 'Writer', reason: 'Quiet' }], notes);
  await t.until(() => Object.values(engine.store.data.approvals).some((a) => a.kind === 'retire' && a.status === 'pending'));
  const ap = Object.values(engine.store.data.approvals).find((a) => a.kind === 'retire' && a.status === 'pending');
  assert.equal((await call(`/api/approvals/${ap.id}/decide`, 'POST', { decision: 'deny' })).status, 200); await run;
  assert.ok(!w.retired, 'declined: still active'); assert.match(notes.join(' '), /did not approve/);
  const run2 = engine._retireAsk(lead, [{ agent: 'Writer', reason: 'Quiet' }], []);
  await t.until(() => Object.values(engine.store.data.approvals).some((a) => a.kind === 'retire' && a.status === 'pending'));
  const ap2 = Object.values(engine.store.data.approvals).find((a) => a.kind === 'retire' && a.status === 'pending');
  await call(`/api/approvals/${ap2.id}/decide`, 'POST', { decision: 'approve' }); await run2; assert.ok(w.retired, 'approved: retired');
  engine.policy.remove(rule.id); engine.unretire(w.id);
});

await check('a working agent cannot be retired', async () => {
  const w = Object.values(engine.agents).find((a) => a.name === 'Writer' && a.parentId === lead.id); w.status = 'working';
  assert.equal((await call(`/api/agents/${w.id}/retire`, 'POST', {})).status, 409); w.status = 'idle';
});

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(/'Retire'/.test(app) && /'Restore'/.test(app) && /retired: \['', 'Retired'\]/.test(app) && /idle: \['ok', 'Available'\]/.test(app), 'the UI shows Available and Retired, with Retire and Restore buttons');

await check('the CEO is shown the team before it creates anyone', async () => {
  const r = Object.values(engine.agents).find((a) => a.name === 'Researcher' && a.parentId === lead.id);
  const sys = engine._system(lead);
  assert.ok(/REUSE BEFORE YOU CREATE/.test(sys) && /why_new/.test(sys) && /apiary-retire/.test(sys));
  assert.ok(sys.includes('Researcher') && /✔ Researcher/.test(sys), 'the roster is listed with who is free');
  assert.ok(/Did: T-\d+/.test(sys), 'with what each one did before');
  engine.retire(r.id, { by: 'You' }); assert.ok(!/- ✔ Researcher/.test(engine._system(lead)) && !engine._system(lead).includes('- …busy Researcher'), 'a retired agent is not listed'); engine.unretire(r.id);
});

console.log('team checks passed');
await t.done();
