// Fixes for defects found in the Beta 1 browser acceptance run (2026-12-08).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const t = await setup('apiary-beta1-defects');
const { engine } = t;
await engine.general();

await check('D-1: a new top-level task can be placed in a project and given to one of its own agents', async () => {
  const p = await engine.createLead({ name: 'D1 project', provider: 'mock', approvals: false });
  const kid = await engine._makeChild(p, { name: 'D1 worker', role: 'Does test work', provider: 'mock' });
  const a = engine.createTask({ title: 'in project, lead', project: p.id, assignee: p.id, status: 'backburner' });
  assert.equal(a.project, p.id); assert.equal(a.assignee.id, p.id);
  const b = engine.createTask({ title: 'in project, worker', project: p.id, assignee: kid.id, status: 'backburner' });
  assert.equal(b.project, p.id); assert.equal(b.assignee.id, kid.id);
  await engine.remove(p.id);
});

await check('D-1: a project task cannot be given to an agent outside that project, or put in a closed project', async () => {
  const p = await engine.createLead({ name: 'D1 guard', provider: 'mock', approvals: false });
  const other = await engine.createLead({ name: 'D1 other', provider: 'mock', approvals: false });
  assert.throws(() => engine.createTask({ title: 'wrong worker', project: p.id, assignee: other.id }), /active worker in that project/);
  const ceo = await engine.general();
  assert.throws(() => engine.createTask({ title: 'not a project', project: ceo.id }), /open project/);
  assert.throws(() => engine.createTask({ title: 'missing project', project: 'nope1234' }), /open project/);
  await engine.remove(p.id); await engine.remove(other.id);
});

await check('D-1: the New task form offers a project and sends it', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /'aria-label': 'Project' }, h\('option', \{ value: '' \}, 'No project'\)/);
  assert.match(src, /\.\.\.\(proj\.value \? \{ project: proj\.value \} : \{\}\)/);
});

await check('D-5: a delegation proposal is not discarded when the agent also asks the human', () => {
  const src = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.match(src, /opts\.status\?\.state==='needs-you'&&!proposing/);
  assert.match(src, /Apiary asks them for you, so do not ask them yourself/);
});

await check('D-4: a sub-agent is not labelled as the project lead', async () => {
  const p = await engine.createLead({ name: 'D4 project', provider: 'mock', approvals: false });
  const kid = await engine._makeChild(p, { name: 'D4 worker', role: 'Does test work', provider: 'mock' });
  assert.equal(engine._agentLabel(p), 'D4 project (project lead)');
  assert.equal(engine._agentLabel(kid), 'D4 worker (sub-agent)');
  await engine.remove(p.id);
});

await check('D-6: every module app.js imports is stamped with the version and a fingerprint, so an interface change without a version bump still reaches the browser', async () => {
  const body = await fetch(t.base + '/app.js').then((r) => r.text());
  const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
  const stamp = body.match(/from '\.\/state\.js\?v=([^']+)'/)?.[1] || '';
  assert.ok(stamp.startsWith(`${version}-`) && /-[0-9a-f]{10}$/.test(stamp), 'the stamp is the version plus a fingerprint of the files');
  for (const m of ['state.js', 'managed-task.js', 'map.js', 'needs.js', 'depgraph.js']) assert.ok(body.includes(`from './${m}?v=${stamp}'`), m);
  assert.ok(!/from '\.\/[\w-]+\.js'/.test(body));
  const preview = await fetch(t.base + '/preview.html').then((r) => r.text());
  assert.ok(preview.includes(`src="/preview.js?v=${stamp}"`));
  const home = await fetch(t.base + '/login').then((r) => r.text());
  assert.ok(home.includes(`href="/style.css?v=${stamp}"`), 'the sign-in page uses the same stamp');
});

await check('D-7: managed runs from the page start in the background and are followed through status', () => {
  const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  const panel = readFileSync(new URL('../public/managed-task.js', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../public/preview.js', import.meta.url), 'utf8');
  assert.match(server, /if\(body\.background!==true\)return await runPreview/);
  assert.match(server, /send\(202,\{result:state,started:true\}\)/);
  assert.match(panel, /background:true\}\);state=await followRun\(\)/);
  assert.match(page, /background:true\}\);let state=await status\(\)/);
});

await check('D-8: an unanswered command approval is denied in time with an honest message and does not stay pending', async () => {
  const agent = await engine.createLead({ name: 'D8 project', provider: 'mock', approvals: false });
  const pendingCmd = () => Object.values(engine.store.data.approvals).filter((r) => r.kind === 'command' && r.agentId === agent.id);
  process.env.APIARY_APPROVAL_WAIT_MS = '150';
  try {
    const run = engine.beginApprovalBridge(agent, new AbortController().signal);
    const out = await engine.requestCommandApproval(run.token, { tool_name: 'Bash', input: { command: 'touch /tmp/d8-never' } });
    assert.equal(out.behavior, 'deny');
    assert.match(out.message, /Nobody answered within 1 minute, so this command was not run/);
    assert.equal(pendingCmd().at(-1).status, 'cancelled', 'the timed-out request is withdrawn');
    engine.endApprovalBridge(run);
  } finally { delete process.env.APIARY_APPROVAL_WAIT_MS; }
  // A request still open when the run ends is withdrawn too.
  const run2 = engine.beginApprovalBridge(agent, new AbortController().signal);
  const command = 'touch /tmp/d8-ended';
  const p = engine.requestCommandApproval(run2.token, { tool_name: 'Bash', input: { command } });
  const findRequest = () => pendingCmd().find((approval) => approval.detail === command);
  await t.until(findRequest);
  const request = findRequest();
  assert.equal(request.status, 'pending');
  engine.endApprovalBridge(run2);
  assert.equal((await p).behavior, 'deny');
  assert.equal(request.status, 'cancelled', 'no request is left pending after the run ends');
  assert.equal(pendingCmd().filter((r) => r.status === 'pending').length, 0);
  await engine.remove(agent.id);
});

await check('D-8: the bridge no longer blames an unreachable queue for a missing answer', () => {
  const src = readFileSync(new URL('../src/approval-bridge.js', import.meta.url), 'utf8');
  assert.match(src, /No answer came back from Apiary\\'s approval queue in time, so this command was not run\./);
});

await check('D-9: a stored connection result says how old it is and offers a fresh check', () => {
  const src = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(src, /W\.tests\[id\]=\{ok:true,stored:true,detail:`Last connection test passed\$\{c\.readiness\.at\?` \$\{ago\(c\.readiness\.at\)\}`:''\}`\}/);
  assert.match(src, /t\.stored \? h\('button', \{ class: 'btn', onclick: \(\) => test\(\) \}, 'Check again'\)/);
});

await check('Review notes: the panel says Accept needs notes, and hides the hint once they are written', () => {
  const src = readFileSync(new URL('../public/managed-task.js', import.meta.url), 'utf8');
  assert.match(src, /'Write what you checked to enable Accept or Reject\.'/);
  assert.equal((src.match(/notesHint\.hidden=!!rationale\.value\.trim\(\)/g) || []).length, 2);
});

console.log('beta1 defect checks passed'); t.done();
