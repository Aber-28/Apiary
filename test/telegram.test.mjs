// Two-way Telegram: talk to the CEO, answer tickets, commands, ticket alerts, and buttons cleared after a restart.
import assert from 'node:assert/strict';
import http from 'node:http';
import { setup, check } from './harness.mjs';

const TOKEN = '123456789:AAEhBOweik6ad9r_QXMENQjcrGbqCr4K-Tq', CHAT = 4242;
const fake = { updates: [], sent: [], edits: [], actions: [], uid: 1 };
const tg = http.createServer((req, res) => {
  let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => {
    const body = b ? JSON.parse(b) : {}, m = /^\/bot([^/]+)\/(\w+)/.exec(req.url);
    res.setHeader('content-type', 'application/json');
    if (!m || m[1] !== TOKEN) { res.statusCode = 401; return res.end(JSON.stringify({ ok: false, description: 'Unauthorized' })); }
    if (m[2] === 'getUpdates') return res.end(JSON.stringify({ ok: true, result: fake.updates.splice(0) }));
    if (m[2] === 'sendMessage') { fake.sent.push(body); return res.end(JSON.stringify({ ok: true, result: { message_id: 5000 + fake.sent.length } })); }
    if (m[2] === 'editMessageText') { fake.edits.push(body); return res.end(JSON.stringify({ ok: true, result: {} })); }
    if (m[2] === 'sendChatAction') { fake.actions.push(body); return res.end(JSON.stringify({ ok: true, result: true })); }
    res.end(JSON.stringify({ ok: true, result: {} }));
  });
});
await new Promise((r) => tg.listen(0, '127.0.0.1', r));
process.env.APIARY_TELEGRAM_API = `http://127.0.0.1:${tg.address().port}`;
process.env.APIARY_SETTLE_MS = '50';

const { engine, call, until, done, tmp } = await setup('apiary-telegram');
const T = engine.telegram;
const say = (text, extra = {}) => fake.updates.push({ update_id: fake.uid++, message: { message_id: 100 + fake.uid, chat: { id: CHAT, type: 'private' }, text, ...extra } });
const lastText = () => fake.sent.at(-1)?.text || '';
const sentAfter = (n) => fake.sent.slice(n).map((x) => x.text).join('\n---\n');

assert.equal((await call('/api/vault/init', 'POST', { passphrase: 'correct horse battery' })).status, 201);
assert.equal((await call('/api/telegram', 'PUT', { token: TOKEN })).status, 200);
engine.store.data.settings.telegram.chatId = String(CHAT);
assert.equal((await call('/api/telegram', 'PUT', { enabled: true })).status, 200);
T.poll();

await check('two-way is off until you turn it on', async () => {
  assert.equal((await call('/api/telegram')).body.config.twoWay, false);
  const n = fake.sent.length; say('hello CEO');
  await until(() => fake.sent.length > n); assert.match(lastText(), /Two-way chat is off/);
  const m = fake.sent.length; say('/status'); await until(() => fake.sent.length > m); assert.match(lastText(), /working, .* approval/, '/status works either way');
  assert.equal((await call('/api/telegram', 'PUT', { twoWay: true })).status, 200);
});

const gen = await engine.general();
await check('a message goes to the CEO in the general chat and the answer comes back', async () => {
  const n = fake.sent.length; say('How are the backups zztg?');
  await until(() => sentAfter(n).includes('zztg'), 8000);
  assert.match(sentAfter(n), new RegExp(`${gen.name}:`)); assert.ok(fake.actions.length >= 1, 'shows typing');
  const msg = engine.messages(gen.id).find((x) => x.role === 'user' && /zztg/.test(x.text)); assert.equal(msg.via, 'telegram'); assert.ok(!msg.room, 'it is in the general chat');
});

await check('a plain question from Telegram is a chat, not a task', async () => {
  const before = engine.tasks.list.length, n = fake.sent.length; say('Is the weather good for cycling zzplain?');
  await until(() => sentAfter(n).includes('zzplain'), 8000); assert.equal(engine.tasks.list.length, before, 'no task was opened'); assert.ok(!/\bT-\d+/.test(sentAfter(n)), 'no task code in the answer');
});

await check('Telegram replies stay in one task; only something new opens another', async () => {
  const count = () => engine.tasks.list.filter((x) => x.source === 'chat').length;
  const base = count(), n0 = fake.sent.length; say('Please look at the printer zzone\n```apiary-status\n{"state":"working","job":true}\n```');
  await until(() => /T-\d+/.test(sentAfter(n0)), 8000);
  const afterFirst = count(); const first = engine.tasks.all[engine.store.data.telegramConv.taskId];
  assert.ok(first, 'the conversation remembers its task'); assert.ok(afterFirst <= base + 1, 'one message opens at most one task');
  // a quick follow-up and a reply to our own message stay in that task
  const n1 = fake.sent.length; say('and the scanner too'); await until(() => /T-\d+/.test(sentAfter(n1)), 8000);
  assert.equal(engine.store.data.telegramConv.taskId, first.id, 'a quick follow-up stays in the same task'); assert.equal(count(), afterFirst, 'no new task');
  const id = Object.entries(engine.store.data.telegramReplies).find(([, v]) => v.task === first.id)?.[0]; assert.ok(id, 'our reply is tied to its task');
  const n2 = fake.sent.length; say('what did you find?', { reply_to_message: { message_id: Number(id) } }); await until(() => /T-\d+/.test(sentAfter(n2)), 8000);
  assert.equal(count(), afterFirst, 'a reply to our message stays in the same task');
  // something new, long after: /new starts another task, and an old conversation is not continued
  const n3 = fake.sent.length; say('/new Check the garden lights zznew\n```apiary-status\n{"state":"working","job":true}\n```'); await until(() => /T-\d+/.test(sentAfter(n3)), 8000);
  assert.notEqual(engine.store.data.telegramConv.taskId, first.id, '/new opens a new task'); assert.equal(count(), afterFirst + 1);
  engine.store.data.telegramConv.at = Date.now() - 3600e3; engine.store.data.telegramConv.asked = false;
  const cur = engine.store.data.telegramConv.taskId, n4 = fake.sent.length; say('Order new batteries for the doorbell\n```apiary-status\n{"state":"working","job":true}\n```'); await until(() => /T-\d+/.test(sentAfter(n4)), 8000);
  assert.notEqual(engine.store.data.telegramConv.taskId, cur, 'an hour later, a new topic is a new task'); assert.equal(count(), afterFirst + 2);
});

await check('commands: /help, /tickets, /down, unknown', async () => {
  const tk = engine.tickets.add({ title: 'NAS is slow' }); engine.infra.add({ name: 'Dead box', type: 'server', address: '127.0.0.1', port: 1 }).status = { ok: false, detail: 'No answer', at: Date.now(), since: Date.now() };
  for (const [cmd, re] of [['/help', /\/tickets/], ['/tickets', /TK-\d{4} NAS is slow/], ['/down', /Dead box/], ['/nope', /do not know that command/]]) {
    const n = fake.sent.length; say(cmd); await until(() => re.test(sentAfter(n)));
  }
  void tk;
});

await check('a ticket that needs you is sent, and replying to it answers the ticket', async () => {
  const tk = engine.tickets.add({ title: 'Router is down' });
  const n = fake.sent.length;
  engine.emit('ticket', { ticket: tk, kind: 'needs-you', text: 'What you need to do:\n- Plug the cable back in\n- Tell me when done', by: 'Neo' });
  await until(() => fake.sent.length > n);
  const sent = fake.sent.at(-1); assert.match(sent.text, /TK-\d{4} needs you: Router is down/); assert.match(sent.text, /\n• Plug the cable back in\n• Tell me when done/, 'the list stays a list'); assert.match(sent.text, /Reply to this message/);
  const msgId = 5000 + fake.sent.length;
  say('Done, the cable is back in zzreply', { reply_to_message: { message_id: msgId } });
  await until(() => engine.tickets.all[tk.id].comments.some((c) => /zzreply/.test(c.text)), 6000);
  const c = engine.tickets.all[tk.id].comments.find((x) => /zzreply/.test(x.text)); assert.equal(c.kind, 'human');
  await until(() => /Sent to TK-|Added to TK-/.test(sentAfter(n + 1)), 6000);
});

await check('"TK-0001 ..." answers a ticket by its number', async () => {
  const tk = engine.tickets.add({ title: 'Printer offline' }), code = `TK-${String(tk.num).padStart(4, '0')}`;
  const n = fake.sent.length; say(`${code} it is back on zznum`);
  await until(() => engine.tickets.all[tk.id].comments.some((c) => /it is back on zznum/.test(c.text)), 6000);
  const m = fake.sent.length; say('TK-9999 hello'); await until(() => /no ticket TK-9999/.test(sentAfter(m)));
  void n;
});

await check('solved and opened-by-itself tickets are announced; the setting turns them off', async () => {
  const tk = engine.tickets.add({ title: 'Web is down' });
  await new Promise((r) => setTimeout(r, 1500));   // let earlier ticket runs finish talking
  let n = fake.sent.length; engine.emit('ticket', { ticket: tk, kind: 'solved', text: 'Restarted nginx', by: 'Troubleshooter' }); await until(() => /✅ TK-\d{4} solved: Web is down/.test(sentAfter(n)));
  n = fake.sent.length; engine.emit('ticket', { ticket: tk, kind: 'opened', text: 'Web stopped answering', by: 'Apiary' }); await until(() => /opened: Web is down/.test(sentAfter(n)));
  await call('/api/telegram', 'PUT', { events: { tickets: false } });
  n = fake.sent.length; engine.emit('ticket', { ticket: tk, kind: 'needs-you', text: 'zzquiet' }); await new Promise((r) => setTimeout(r, 300)); assert.ok(!/zzquiet/.test(sentAfter(n)));
  await call('/api/telegram', 'PUT', { events: { tickets: true } });
});

await check('a stranger is never answered', async () => {
  const n = fake.sent.length; fake.updates.push({ update_id: fake.uid++, message: { message_id: 1, chat: { id: 999, type: 'private' }, text: 'hi zzstranger' } });
  await new Promise((r) => setTimeout(r, 400)); assert.ok(fake.sent.slice(n).every((x) => String(x.chat_id) === String(CHAT)), 'nothing goes to anyone else');
});

await check('approvals that expire because of a restart lose their Telegram buttons', async () => {
  engine.store.data.approvals.zzexp1 = { id: 'zzexp1', kind: 'command', title: 'Run a thing', status: 'pending', createdAt: Date.now() };
  (engine.store.data.telegramMsgs ||= {}).zzexp1 = { id: 777, text: '🔔 Approval waiting: Run a thing' };
  engine.store.flush();
  const { Store } = await import('../src/store.js'), { Engine } = await import('../src/engine.js'), path = await import('node:path');
  const e2 = new Engine(new Store(path.join(tmp, 'state.json')));
  assert.equal(e2.store.data.approvals.zzexp1.status, 'expired');
  await new Promise((r) => setTimeout(r, 150)); assert.ok(!fake.edits.some((x) => x.message_id === 777), 'the vault is still locked, so it waits');
  await e2.vault.unlock('correct horse battery'); await e2.telegram.flushSettle();
  await until(() => fake.edits.some((x) => x.message_id === 777), 6000);
  assert.match(fake.edits.find((x) => x.message_id === 777).text, /Expired/); assert.deepEqual(fake.edits.find((x) => x.message_id === 777).reply_markup, { inline_keyboard: [] });
});

await check('the settings page has the two-way switch', async () => {
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('Answer from Telegram') && ui.includes('twoWay: two.checked'));
});

engine.store.data.settings.telegram.enabled = false; tg.close();
console.log('telegram checks passed');
done();
