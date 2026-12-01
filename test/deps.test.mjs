// "What waits for what": tasks can wait for other tasks, loops are refused, and the picture shows only what matters.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';
import { layout, sentences } from '../public/depgraph.js';

const { engine, call, done } = await setup('apiary-deps');
const mk = (title, status = 'todo', parent = null) => engine.tasks.add({ title, status, parent });
const put = (t, body) => call('/api/tasks/' + t.id, 'PUT', body);

await check('a task can wait for others, and the page data shows who waits for whom', async () => {
  const a = mk('dns'), b = mk('cert'), c = mk('proxy');
  assert.equal((await put(c, { blockedBy: [a.id, b.id] })).status, 200);
  const view = (await call('/api/tasks/' + c.id)).body;
  assert.deepEqual(view.dependsOn.map((x) => x.code).sort(), [a.code, b.code].sort());
  assert.deepEqual((await call('/api/tasks/' + a.id)).body.blocks.map((x) => x.code), [c.code]);
  const g = (await call('/api/dependencies')).body;
  assert.equal(g.nodes.length, 3); assert.equal(g.edges.length, 2);
  assert.ok(g.edges.every((e) => e.to === c.id && e.kind === 'waits'));
  assert.ok(c.log.some((l) => /set it to wait for/.test(l.text)), 'the task history says it');
});

await check('a loop is refused in plain words, including through subtasks and itself', async () => {
  const a = mk('one'), b = mk('two'), c = mk('three');
  await put(b, { blockedBy: [a.id] }); await put(c, { blockedBy: [b.id] });
  const r = await put(a, { blockedBy: [c.id] });
  assert.equal(r.status, 400); assert.match(r.body.error, /wait for each other forever/);
  const parent = mk('parent'), kid = mk('kid', 'todo', parent.id);
  const r2 = await put(kid, { blockedBy: [parent.id] });
  assert.equal(r2.status, 400, 'a subtask cannot wait for the task it belongs to');
  assert.equal((await put(a, { blockedBy: [a.id] })).status, 200); assert.deepEqual(a.blockedBy, [], 'waiting for itself is ignored');
  assert.equal((await put(a, { blockedBy: ['nope'] })).status, 400);
});

await check('finished work stops holding anything up, subtasks count, and deleting a task frees the ones waiting for it', async () => {
  const a = mk('first'), b = mk('second'); await put(b, { blockedBy: [a.id] });
  assert.ok((await call('/api/dependencies')).body.edges.some((e) => e.from === a.id && e.to === b.id));
  await put(a, { status: 'done' });
  assert.ok(!(await call('/api/dependencies')).body.edges.some((e) => e.from === a.id && e.to === b.id), 'done blocker: nothing waits any more');
  const p = mk('whole'), k = mk('part', 'todo', p.id);
  assert.ok((await call('/api/dependencies')).body.edges.some((e) => e.from === k.id && e.to === p.id && e.kind === 'subtask'));
  const x = mk('x'), y = mk('y'); await put(y, { blockedBy: [x.id] });
  await call('/api/tasks/' + x.id, 'DELETE'); assert.deepEqual(y.blockedBy, []);
});

await check('the layout puts blockers on the left, marks the longest chain, and explains in words', async () => {
  const n = (id, code, status, extra = {}) => ({ id, code, title: 't' + id, status, assignee: 'Neo', ...extra });
  const nodes = [n('a', 'T-1', 'inprogress'), n('b', 'T-2', 'todo'), n('c', 'T-3', 'todo'), n('d', 'T-4', 'blocked')];
  const edges = [{ from: 'a', to: 'c', kind: 'waits' }, { from: 'b', to: 'c', kind: 'waits' }, { from: 'c', to: 'd', kind: 'subtask' }];
  const L = layout(nodes, edges);
  assert.ok(L.pos.get('a').x < L.pos.get('c').x && L.pos.get('c').x < L.pos.get('d').x);
  assert.deepEqual(L.critical, ['a', 'c', 'd']); assert.equal(L.byId.get('a').holdingUp, 2);
  assert.equal(L.byId.get('c').state, 'waiting'); assert.equal(L.byId.get('d').state, 'blocked');
  const s = sentences(nodes, edges);
  assert.match(s[0].text, /T-3 tc cannot continue yet\. It is waiting for T-1 ta \(Neo, In progress\) and T-2 tb/); assert.match(s[1].text, /its subtask T-3/);
  const overlap = [...L.pos.values()].some((p, i, all) => all.some((q, j) => i < j && p.x === q.x && Math.abs(p.y - q.y) < p.h));
  assert.ok(!overlap, 'no two boxes sit on top of each other');
});

await check('the page, the menu entry and the Waiting for control exist', async () => {
  const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes("['#/dependencies', 'What waits for what']") && ui.includes('pageDependencies()') && ui.includes("'Waiting for'"));
});
await check('the top bar has a Work in progress button with who does what, and the useless "Running on this machine" is gone', async () => {
  const a = { id: 'w-neo', name: 'Neo', role: 'Developer', provider: 'mock', status: 'working', parentId: null, kind: 'worker', cwd: '/tmp', log: [] }; engine.agents[a.id] = a;
  const t = engine.tasks.add({ title: 'Move mail', status: 'inprogress', assignee: { id: a.id, name: 'Neo' } });
  const w = (await call('/api/work')).body; const row = w.find((x) => x.agentId === a.id);
  assert.equal(row.agent, 'Neo'); assert.equal(row.task.code, t.code); assert.equal(row.task.id, t.id);
  a.status = 'idle'; assert.ok(!(await call('/api/work')).body.some((x) => x.agentId === a.id), 'idle agents are not listed');
  const html = readFileSync(new URL('../public/index.html', import.meta.url), 'utf8'), ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(!html.includes('Running on this machine') && html.includes('id="wip"') && html.includes('aria-haspopup'));
  assert.ok(ui.includes("addEventListener('mouseenter', show)") && ui.includes("'/api/work'") && ui.includes("href: `#/task/${it.task.id}`"), 'hover opens it, each task links to itself');
  const css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8'), menuCss = /\.wipmenu\{[^}]*\}/.exec(css)[0];
  assert.ok(menuCss.includes('background-color:var(--bg)') && !/background:var\(--surface\)/.test(menuCss), 'the hover window has a solid background, never see-through');
  assert.ok(html.includes('class="live" hidden') && ui.includes('live.hidden = false'), 'the plain-http warning still shows when needed');
});
await check('the team talks in plain words in the chat: who takes a job and who hands it back, without any AI call', async () => {
  const lead = { id: 'w-lead', name: 'Lead', role: 'CEO', provider: 'mock', status: 'idle', parentId: null, kind: 'worker', cwd: '/tmp', log: [] }, w = { id: 'w-ned', name: 'Ned', role: 'Dev', provider: 'mock', status: 'idle', parentId: lead.id, kind: 'worker', cwd: '/tmp', log: [] };
  engine.agents[lead.id] = lead; engine.agents[w.id] = w;
  engine._say(lead, w, 'Done with T-0009. Handing it back to Lead.');
  const m = engine.messages(lead.id).at(-1);
  assert.equal(m.role, 'agent'); assert.equal(m.by.name, 'Ned'); assert.equal(m.narration, true);
  const src = readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8');
  assert.ok(src.includes("Handing it back to ${lead.name}") && src.includes("Handing it back to ${parent.name}") && src.includes("I'll take"), 'both ways of handing a job over are narrated');
});
console.log('deps checks passed');
done();
