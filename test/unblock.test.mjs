// Getting stuck work moving: restart pick-up, fewer needless stops, "try a different way", and plain-English help.
import assert from 'node:assert/strict';
import path from 'node:path';
import { setup, check } from './harness.mjs';
process.env.APIARY_RETRY_MS = '5'; process.env.APIARY_NO_EXPLAIN = '1';
const { engine, store, call, until, done, tmp, Store, Engine } = await setup('apiary-unblock');
const mkAgent = async (goal) => (await call('/api/agents', 'POST', { provider: 'mock', approvals: false, goal })).body;
const sysText = (id) => engine.messages(id).filter((m) => m.role === 'system').map((m) => m.text).join('\n');

await check('work left "in progress" by a restart is picked up again, at most twice, then explained', async () => {
  const a = await mkAgent('hello'); await until(() => engine.agents[a.id].status === 'idle');
  const mk = (title, extra = {}) => { const t = engine.tasks.add({ title, status: 'inprogress', assignee: { id: a.id, name: a.name } }); Object.assign(t, extra); return t; };
  const t1 = mk('Fresh stranded job'), t2 = mk('Tried twice already', { resumes: 2 }), t3 = engine.tasks.add({ title: 'Nobody home', status: 'inprogress', assignee: { id: 'gone', name: 'Ghost' } });
  const parent = mk('Waiting on a part'), kid = engine.tasks.add({ title: 'The part', status: 'todo', parent: parent.id });
  store.flush();
  const e2 = new Engine(new Store(path.join(tmp, 'state.json')));
  const g = (id) => e2.tasks.all[id];
  assert.equal(g(t1.id).status, 'inprogress'); assert.equal(g(t1.id).resumes, 1); assert.match(g(t1.id).log.at(-1).text, /restarted, carrying on \(attempt 1 of 2\)/);
  assert.equal(g(t2.id).status, 'blocked'); assert.match(g(t2.id).log.at(-1).text, /restarted 2 times/);
  assert.equal(g(t3.id).status, 'blocked'); assert.match(g(t3.id).log.at(-1).text, /no longer here/);
  assert.equal(g(parent.id).status, 'inprogress', 'a task that waits for its parts is left alone');
  assert.equal(g(parent.id).resumes, undefined);
  const h = e2.stuckHelp(g(t2.id)); assert.match(h.why, /restarted/); assert.ok(h.steps.length >= 2);
});

await check('only safety objections stop work; other objections become concerns', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
  assert.match(src, /concerns\.length \? `Some teammates raised concerns/);
  assert.match(src, /objections\.filter\(\(c\) => RISKY_RE\.test/);
});

await check('a reviewer who is still unhappy does not throw the work away', async () => {
  const src = (await import('node:fs')).readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
  assert.match(src, /DONE WITH CONCERNS/); assert.ok(!/return finish\(`FAILED REVIEW/.test(src));
});

await check('what the helper says about its own state beats guessing from its first words', async () => {
  const { looksBlocked } = await import('../src/engine.js');
  assert.equal(looksBlocked('Cannot be happier: the page is done.'), true, 'the old guess is fooled by the first word');
  const src = (await import('node:fs')).readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
  assert.match(src, /const ok = st \? !\(st\.state === 'blocked' \|\| st\.state === 'needs-you'\) : !looksBlocked\(text\)/);
});

await check('after an odd failure the helper is asked for a different way, and the setting is validated', async () => {
  assert.equal((await call('/api/settings', 'PUT', { limits: { unblockTries: 9 } })).status, 400);
  assert.equal((await call('/api/settings', 'PUT', { limits: { unblockTries: -1 } })).status, 400);
  assert.equal((await call('/api/settings', 'PUT', { limits: { unblockTries: 1 } })).body.limits.unblockTries, 1);
  const a = await mkAgent('recover-other hello');
  await until(() => engine.agents[a.id].status === 'idle' && engine.messages(a.id).some((m) => m.role === 'agent' && /You said: recover-other/.test(m.text)), 8000);
  assert.match(sysText(a.id), /trying a different way/);
  // with the step turned off the failure is not retried this way
  await call('/api/settings', 'PUT', { limits: { unblockTries: 0 } });
  const b = await mkAgent('recover-other again');
  await until(() => Object.values(store.data.approvals).some((r) => r.agentId === b.id && r.kind === 'stuck' && r.status === 'pending'), 8000);
  assert.ok(!/trying a different way/.test(sysText(b.id)), 'switched off means it goes straight to you');
  engine.stop(b.id);
  await call('/api/settings', 'PUT', { limits: { unblockTries: 1 } });
});

await check('blocked tasks explain themselves in plain words, with steps, for many causes', async () => {
  const a = await mkAgent('hello'); await until(() => engine.agents[a.id].status === 'idle');
  const help = (reason) => { const t = engine.tasks.add({ title: 'x', status: 'inprogress', assignee: { id: a.id, name: a.name } }); engine.tasks.update(t.id, { status: 'blocked', reason }, 'Apiary'); return engine.stuckHelp(engine.tasks.all[t.id]); };
  for (const [reason, re] of [['ENOSPC: no space left on device', /disk space/], ['EACCES: permission denied, open /x', /not allowed/], ['getaddrinfo ENOTFOUND api.example.com', /internet/], ['Merge conflict in a.txt', /changed in two places/], ['unknown model foo', /model/], ['429 usage limit reached', /credits|limit/], ['Needs you: which account?', /needs something only you/]]) {
    const h = help(reason); assert.match(h.why, re, reason); assert.ok(h.steps.length >= 1 && h.known, reason);
    assert.ok(!/\b(ENOSPC|EACCES|ENOTFOUND)\b/.test(h.why + h.steps.join(' ')), 'no error codes in the plain words');
  }
  const odd = help('zxqv exploded'); assert.equal(odd.known, false); assert.ok(odd.steps.length >= 2);
  // an unknown cause gets the plain explanation that was written when it got stuck
  const t = engine.tasks.add({ title: 'y', status: 'blocked', assignee: { id: a.id, name: a.name }, notes: '' }); t.reason = 'zxqv exploded'; t.plain = { why: 'The helper hit something unusual.', steps: ['Open the task.', 'Tell it to try again.'] };
  assert.equal(engine.stuckHelp(t).why, 'The helper hit something unusual.'); assert.deepEqual(engine.stuckHelp(t).steps, ['Open the task.', 'Tell it to try again.']);
  // moving the task out of Blocked drops the stored explanation
  engine.tasks.update(t.id, { status: 'todo' }, 'you'); assert.equal(t.plain, undefined);
  // what Apiary already tried is listed
  const tt = engine.tasks.add({ title: 'z', status: 'inprogress', assignee: { id: a.id, name: a.name } }); tt.log.push({ at: Date.now(), text: 'Apiary restarted, carrying on (attempt 1 of 2).' });
  engine.tasks.update(tt.id, { status: 'blocked', reason: 'zxqv' }, 'Apiary'); assert.ok(engine.stuckHelp(tt).tried.some((x) => /carrying on/.test(x)));
});

console.log('unblock checks passed');
done();
