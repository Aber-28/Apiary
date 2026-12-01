// Troubleshooting devices: saved fixes, automatic troubleshooting and device history.
import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';

const { engine, call, until, done } = await setup('apiary-trouble');
const { basicAdvice } = await import('../src/troubleshoot.js');

await check('each problem is sorted into a kind', async () => {
  const base = { name: 'X', address: 'x', ports: {}, neighbours: [] };
  assert.equal(basicAdvice({ ...base, dns: { ok: false } }).kind, 'name');
  assert.equal(basicAdvice({ ...base, ports: { 80: { open: false, why: 'refused' } } }).kind, 'refused');
  assert.equal(basicAdvice({ ...base, ports: { 80: { open: false, why: 'timeout' } } }).kind, 'silent');
  assert.equal(basicAdvice({ ...base, runsOn: { ok: false, name: 'host' } }).kind, 'host');
});

await check('a saved fix is replayed only for the same kind of problem on the same device', async () => {
  const dev = engine.infra.add({ name: 'Kind web', type: 'server', address: '127.0.0.1', port: 1 });
  const tk = engine.tickets.add({ title: 'Kind web is not reachable' });
  tk.reference = { deviceId: dev.id, deviceName: dev.name, type: 'server', kind: 'refused', symptom: 'refused', how: 'restarted', commands: ['systemctl restart nginx'], on: 'device', at: Date.now() };
  assert.ok(engine._knownFix(dev, 'refused'), 'same kind: the fix is tried first');
  assert.equal(engine._knownFix(dev, 'silent'), null, 'no answer at all is a different problem: the fix is not replayed');
  const other = engine.infra.add({ name: 'Other web', type: 'server', address: '127.0.0.1', port: 1 });
  assert.equal(engine._knownFix(other, 'refused'), null, 'never on another device');
  tk.reference.kind = undefined; assert.ok(engine._knownFix(dev, 'silent'), 'older saved fixes without a kind still work');
});

void call; void until;
console.log('troubleshoot checks passed');
done();
