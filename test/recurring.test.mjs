// A problem that keeps coming back: noticed, and looked into for its cause instead of replaying the same quick fix.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const { engine, call, done } = await setup('apiary-recurring');
const DAY = 86400000, mkRef = (dev, tk, o = {}) => { tk.reference = { deviceId: dev.id, deviceName: dev.name, type: 'server', kind: 'refused', symptom: 'nginx is refusing connections', how: 'restarted nginx', commands: ['systemctl restart nginx'], on: 'device', at: Date.now(), ...o }; tk.status = 'resolved'; };

await check('the setting is saved, checked, and defaults to the second time', async () => {
  assert.deepEqual(engine.recur, { after: 1, days: 30 });
  assert.equal((await call('/api/settings', 'PUT', { recur: { after: 2, days: 14 } })).body.recur.after, 2);
  assert.equal((await call('/api/settings', 'PUT', { recur: { after: 11 } })).status, 400);
  assert.equal((await call('/api/settings', 'PUT', { recur: { days: 0 } })).status, 400);
  assert.equal((await call('/api/state')).body.recur.days, 14);
  await call('/api/settings', 'PUT', { recur: { after: 1, days: 30 } });
});

await check('same device, same kind of problem, recently: it is a repeat', async () => {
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

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), sup = readFileSync(new URL('../src/engine/support.js', import.meta.url), 'utf8');
assert.ok(/Problems that come back/.test(app) && /Dig deeper after this many earlier fixes/.test(app), 'the setting is on the Delegation rules page');
assert.ok(/RECURRING PROBLEM/.test(sup) && /complexity: 'heavy'/.test(sup) && /Do NOT offer the same restart/.test(sup), 'the repeat run asks for the cause and uses the most capable model');
console.log('recurring checks passed');
await done?.();
