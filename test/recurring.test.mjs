// A problem that keeps coming back: noticed, and looked into for its cause instead of replaying the same quick fix.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';
import { parseReport } from '../src/troubleshoot.js';

const { engine, call, done } = await setup('apiary-recurring');
const DAY = 86400000, mkRef = (dev, tk, o = {}) => { tk.reference = { deviceId: dev.id, deviceName: dev.name, type: 'server', kind: 'refused', symptom: 'nginx is refusing connections', how: 'restarted nginx', commands: ['systemctl restart nginx'], on: 'device', at: Date.now(), ...o }; tk.status = 'resolved'; };

await check('the setting is saved, checked, and defaults to the third time', async () => {
  assert.deepEqual(engine.recur, { after: 2, days: 30 });
  assert.equal((await call('/api/settings', 'PUT', { recur: { after: 2, days: 14 } })).body.recur.after, 2);
  assert.equal((await call('/api/settings', 'PUT', { recur: { after: 11 } })).status, 400);
  assert.equal((await call('/api/settings', 'PUT', { recur: { days: 0 } })).status, 400);
  assert.equal((await call('/api/state')).body.recur.days, 14);
  await call('/api/settings', 'PUT', { recur: { after: 2, days: 30 } });
});

await check('same device, same kind of problem, recently: it is a repeat', async () => {
  engine.setRecur({ after: 1 });
  const dev = engine.infra.add({ name: 'Rec web', type: 'server', address: '127.0.0.1', port: 1 });
  dev.trouble = { kind: 'refused', report: { basic: { summary: 'nginx is refusing connections' } } };
  assert.equal(engine._recurrence(dev).on, false, 'the first time is not a repeat');
  mkRef(dev, engine.tickets.add({ title: 'Rec web is not reachable' }));
  const r = engine._recurrence(dev); assert.equal(r.on, true); assert.equal(r.count, 1); assert.deepEqual(r.commands, ['systemctl restart nginx']); assert.match(r.nums[0], /^TK-\d{4}$/);
  dev.trouble.report.basic.summary = 'The network gives no answer at all';
  assert.equal(engine._recurrence(dev, 'silent').on, false, 'a different kind of problem is not the same problem');
  dev.trouble.report.basic.summary = 'nginx keeps refusing connections';
  assert.equal(engine._recurrence(dev, 'silent').count, 1, 'nearly the same words count as the same problem, whatever the label');
  const other = engine.infra.add({ name: 'Rec other', type: 'server', address: '127.0.0.1', port: 1 }); other.trouble = { kind: 'refused' };
  assert.equal(engine._recurrence(other).on, false, 'never another device');
});

await check('old fixes are not counted, and 0 turns it off', async () => {
  const dev = engine.infra.add({ name: 'Rec old', type: 'server', address: '127.0.0.1', port: 1 }); dev.trouble = { kind: 'refused' };
  mkRef(dev, engine.tickets.add({ title: 'old' }), { at: Date.now() - 40 * DAY });
  assert.equal(engine._recurrence(dev).on, false, 'older than the window');
  mkRef(dev, engine.tickets.add({ title: 'new' }));
  assert.equal(engine._recurrence(dev).on, true);
  engine.setRecur({ after: 0 }); assert.equal(engine._recurrence(dev).on, false, 'switched off'); engine.setRecur({ after: 2 });
  assert.equal(engine._recurrence(dev).on, false, 'needs two earlier fixes'); engine.setRecur({ after: 1 });
});

await check('the report keeps the real cause and the lasting fix apart', () => {
  const r = parseReport(`TRIED:\n- read the logs\nFOUND:\nOut of memory kills at 03:00.\nROOT CAUSE:\nThe VM has 2 GB and its services need about 3 GB.\nPERMANENT FIX:\n1. Give the VM 4 GB of memory in Proxmox.\n2. Restart it once.\nYOU NEED TO:\n- approve the change`);
  assert.match(r.rootCause, /2 GB/); assert.deepEqual(r.permanentFix, ['Give the VM 4 GB of memory in Proxmox.', 'Restart it once.']);
  assert.match(r.found, /Out of memory/); assert.deepEqual(r.needYou, ['approve the change'], 'the lasting fix is not mixed into the other lists');
});

await check('a repeat that came back up is still put to you, with the cause, and the ticket stays open', () => {
  const dev = engine.infra.add({ name: 'Rec mem', type: 'server', address: '127.0.0.1', port: 1 });
  const tk = engine.tickets.add({ title: 'Rec mem is not reachable' });
  dev.status = { ok: true, since: Date.now() - 60 * 60000 };
  dev.trouble = { ticketId: tk.id, ticketNum: tk.num, log: [], report: { by: 'Claude', tried: [], rootCause: 'It runs out of memory.', permanentFix: ['Give it 4 GB.'], recurring: { count: 3, days: 30, quick: ['restarted it'], cause: 'It runs out of memory.', fix: ['Give it 4 GB.'] } } };
  const seen = []; const on = (e) => seen.push(e); engine.on('ticket', on);
  engine._troubleClose(dev); engine.off('ticket', on);
  const msg = seen.find((e) => e.kind === 'needs-you');
  assert.ok(msg, 'you are told'); assert.match(msg.text, /3 times in 30 days/); assert.match(msg.text, /Real cause: It runs out of memory/); assert.match(msg.text, /1\. Give it 4 GB/);
  assert.ok(!seen.some((e) => e.kind === 'solved'), 'not reported as solved');
  assert.equal(engine.tickets.all[tk.id].status, 'open'); assert.ok(engine.tickets.all[tk.id].reference, 'still counted next time');
  assert.ok(engine.tickets.all[tk.id].comments.some((c) => /To fix it for good/.test(c.text)), 'the ticket has the lasting fix');
  engine._ticketResolve(dev, 'back for 15 minutes'); assert.equal(engine.tickets.all[tk.id].status, 'open', 'being up again does not close it');
});

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), sup = readFileSync(new URL('../src/engine/support.js', import.meta.url), 'utf8');
assert.ok(/Problems that come back/.test(app) && /Dig deeper after this many earlier fixes/.test(app), 'the setting is on the Delegation rules page');
assert.ok(/RECURRING PROBLEM/.test(sup) && /complexity: 'heavy'/.test(sup) && /Do NOT offer the same restart/.test(sup) && /PERMANENT FIX/.test(sup) && /class: 'rootcause'/.test(app), 'the repeat run asks for the cause and uses the most capable model');
console.log('recurring checks passed');
await done?.();
