// Restarts, damaged data files, chat rooms and chat history.
import assert from 'node:assert/strict';
import { writeFileSync, readFileSync, readdirSync, existsSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, check } from './harness.mjs';

const { engine, store, call, until, done, tmp } = await setup('apiary-reliability');
const { loadJson, damaged } = await import('../src/safefile.js');

await check('a damaged data file is kept aside and the last good copy is used', async () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'apiary-safe-')), f = path.join(d, 'state.json');
  writeFileSync(f, JSON.stringify({ agents: { a: 1 } }));
  assert.deepEqual(loadJson(f, {}), { agents: { a: 1 } }); assert.ok(existsSync(f + '.bak'), 'a good load refreshes the backup copy');
  writeFileSync(f, '{"agents": {"a": 1');   // cut off half-way, like a power cut
  const before = damaged.length;
  assert.deepEqual(loadJson(f, {}), { agents: { a: 1 } }, 'the last good copy is used');
  assert.ok(readdirSync(d).some((x) => x.startsWith('state.json.damaged-')), 'the damaged file is kept, never deleted');
  assert.equal(damaged.length, before + 1); assert.equal(damaged.at(-1).restored, true);
  // no good copy at all: start empty, but still keep the damaged file
  const g = path.join(d, 'other.json'); writeFileSync(g, 'nonsense');
  assert.deepEqual(loadJson(g, { items: [] }), { items: [] }); assert.ok(readdirSync(d).some((x) => x.startsWith('other.json.damaged-')));
  const h = engine.health.evaluate().find((x) => x.id === 'damaged-other.json'); assert.ok(h && h.level === 'err', 'the Health page says what happened');
});

await check('work cut off by a restart is put back so you can act on it', async () => {
  const tk = engine.tickets.add({ title: 'Router down' }); engine.tickets.setStatus(tk.id, 'working');
  const dev = engine.infra.add({ name: 'Restart box', type: 'server', address: '127.0.0.1', port: 1 });
  dev.trouble = { state: 'working', report: { tried: [], couldnt: [] }, log: [] };
  engine._afterRestart();
  assert.equal(engine.tickets.all[tk.id].status, 'open', 'the ticket is no longer stuck on working');
  assert.match(engine.tickets.all[tk.id].comments.at(-1).text, /restarted/, 'and it says why');
  assert.equal(dev.trouble.state, 'done'); assert.ok(dev.trouble.report.couldnt.some((x) => /restarted/.test(x)), 'the device panel says it stopped');
  // a fresh engine on the same data does the same at start-up
  engine.tickets.setStatus(tk.id, 'working'); store.flush();
  const { Store } = await import('../src/store.js'), { Engine } = await import('../src/engine.js');
  const e2 = new Engine(new Store(path.join(tmp, 'state.json')));
  assert.equal(e2.tickets.all[tk.id].status, 'open');
});

await check('an approval belongs to a ticket only when the work is for that ticket', async () => {
  const gen = await engine.general();
  const tk = engine.tickets.add({ title: 'Needs a secret' });
  const task = engine.tasks.add({ title: `Ticket #${tk.num}`, status: 'inprogress', source: 'ticket', ref: `ticket:${tk.id}` });
  const sub = engine.tasks.add({ title: 'Sub job', status: 'inprogress', parent: task.id });
  engine.curTask.set(gen.id, sub.id);
  assert.equal(engine._ticketOfWork(gen), tk.id, 'work under the ticket task is tied to the ticket');
  engine.curTask.set(gen.id, engine.tasks.add({ title: 'Unrelated', status: 'inprogress', source: 'chat' }).id);
  assert.equal(engine._ticketOfWork(gen), null, 'other work by the same agent is not');
  const live = engine.ticketLive(engine.tickets.all[tk.id]); assert.deepEqual(live.approvals, []);
});

await check('a standalone task and a ticket are rooms: their chat stays out of the general chat', async () => {
  const gen = await engine.general();
  const t = (await call('/api/tasks', 'POST', { title: 'Check the backups zzroom', notes: 'room test' })).body;
  assert.equal(engine._roomOfTask(engine.tasks.all[t.id]), `task:${t.id}`);
  await call(`/api/tasks/${t.id}/start`, 'POST');
  await until(() => engine.roomMessages(`task:${t.id}`).some((m) => /zzroom/.test(m.text || '')), 10000);
  engine.stop(gen.id); await new Promise((r) => setTimeout(r, 300));
  const general = (await call(`/api/agents/${gen.id}/messages`)).body;
  assert.ok(!general.some((m) => /zzroom/.test(m.text || '')), 'nothing from the task shows in the general chat');
  const inTask = (await call(`/api/tasks/${t.id}/messages`)).body;
  assert.ok(inTask.some((m) => /zzroom/.test(m.text || '')) && inTask.every((m) => m.room === `task:${t.id}`), 'the task page shows its own conversation');
  // a normal chat message is not in any room
  await engine.send(gen.id, 'hello from the general chat zzgeneral');
  assert.ok((await call(`/api/agents/${gen.id}/messages`)).body.some((m) => /zzgeneral/.test(m.text || '')));
  assert.equal(engine._roomOfTask(engine.tasks.add({ title: 'chat', source: 'chat' })), null);
});

await check('old chat history moves to an archive and can still be loaded', async () => {
  const a = engine._add({ id: 'archivist1', name: 'Archivist', provider: 'mock', parentId: null, kind: 'member', member: true });
  const list = engine.messages(a.id); for (let i = 0; i < 60; i++) list.push({ id: 'm' + i, ts: 1000 + i, role: 'user', text: 'msg ' + i });
  assert.equal(engine.archiveMessages(20, 30), 40, '40 old messages moved'); assert.equal(engine.messages(a.id).length, 20, 'the newest 20 stay in the main file');
  const first = engine.messagePage(a.id, { limit: 10 }); assert.equal(first.messages.length, 10); assert.equal(first.messages.at(-1).text, 'msg 59'); assert.equal(first.more, true);
  const older = engine.messagePage(a.id, { before: first.messages[0].ts, limit: 25 });
  assert.equal(older.messages.at(-1).text, 'msg 49'); assert.ok(older.messages.some((m) => m.text === 'msg 30'), 'reaches into the archive'); assert.equal(older.more, true);
  const page = (await call(`/api/agents/${a.id}/messages?page=1&limit=5`)).body; assert.equal(page.messages.length, 5); assert.equal(page.more, true);
  assert.ok(Array.isArray((await call(`/api/agents/${a.id}/messages`)).body), 'the plain call still returns a list');
  assert.ok(existsSync(path.join(tmp, 'archive', `${a.id}.jsonl`)));
  assert.ok(readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').includes('Show earlier messages'));
});

console.log('reliability checks passed');
done();
