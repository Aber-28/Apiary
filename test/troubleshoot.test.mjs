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

const { historyView } = await import('../src/infra.js');
await check('device history records each change and sums it up per day', async () => {
  const H = 3600000, now = new Date(2026, 10, 20, 12, 0).getTime();
  const it = { history: [{ at: now - 3 * 24 * H, ok: true, d: 'Port 22 is open' }, { at: now - 26 * H, ok: false, d: 'Connection refused' }, { at: now - 25 * H, ok: true, d: 'Port 22 is open' }, { at: now - 2 * H, ok: false, d: 'No answer' }] };
  const v = historyView(it, now, 5);
  assert.equal(v.outages.length, 2); assert.equal(v.outages[0].to, null, 'the newest outage is still going'); assert.equal(v.outages[0].ms, 2 * H); assert.equal(v.outages[1].ms, H); assert.equal(v.outages[1].why, 'Connection refused');
  assert.equal(v.days.length, 5); assert.equal(v.days[0].up, null, 'days before watching started have no figure');
  assert.ok(v.days[3].up < 100 && v.days[3].up > 90, 'yesterday: one hour down'); assert.ok(v.days[4].up < 100, 'today: down now');
  assert.equal(v.last30.count, 2); assert.equal(v.last30.downMs, 3 * H);
});

await check('tests record only real changes, and the page gets a short summary', async () => {
  const net = await import('node:net');
  const srv = net.createServer((x) => x.destroy()); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const dev = engine.infra.add({ name: 'History box', type: 'server', address: '127.0.0.1', port: srv.address().port });
  await engine.testDevice(dev.id); await engine.testDevice(dev.id);
  assert.equal(dev.history.length, 1, 'two good tests in a row are one entry');
  srv.close(); await new Promise((r) => setTimeout(r, 50));
  await engine.testDevice(dev.id);
  assert.deepEqual(dev.history.map((x) => x.ok), [true, false]);
  const row = (await call('/api/infra')).body.items.find((x) => x.id === dev.id);
  assert.ok(!row.history, 'the full history is not sent with every list'); assert.equal(row.hist.days.length, 14); assert.equal(row.hist.last30.count, 1);
  const full = (await call(`/api/infra/${dev.id}/history?days=30`)).body; assert.equal(full.days.length, 30); assert.equal(full.outages.length, 1);
  assert.equal((await call('/api/infra/nope/history')).status, 404);
});

await check('troubleshoot by itself: opt-in, confirmed by a second check, then a ticket is opened and work starts', async () => {
  process.env.APIARY_AUTO_CONFIRM_MS = '60'; process.env.APIARY_FIX_WAIT_MS = '0';
  engine.troubleProbe = { lookup: async () => ({ address: '127.0.0.1' }), probe: async () => ({ open: false, why: 'refused' }) };
  const net = await import('node:net');
  const srv = net.createServer((x) => x.destroy()); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const off = engine.infra.add({ name: 'Manual box', type: 'server', address: '127.0.0.1', port });
  const on = engine.infra.add({ name: 'Auto box', type: 'server', address: '127.0.0.1', port });
  assert.equal((await call(`/api/infra/${on.id}`, 'PUT', { autoTrouble: true })).status, 200); assert.equal(on.autoTrouble, true);
  const seen = []; engine.on('device', (e) => seen.push([e.item.name, e.ok]));
  await engine.testDevice(off.id); await engine.testDevice(on.id);
  srv.close(); await new Promise((r) => setTimeout(r, 50));
  await engine.testDevice(off.id); await engine.testDevice(on.id);
  assert.deepEqual(seen.filter((x) => !x[1]).map((x) => x[0]).sort(), ['Auto box', 'Manual box'], 'both changes are announced');
  await until(() => on.trouble?.ticketId, 8000);
  const tk = engine.tickets.all[on.trouble.ticketId];
  assert.ok(tk.comments.some((c) => /Started automatically/.test(c.text)), 'the ticket says it started by itself'); assert.equal(on.trouble.auto, true);
  await new Promise((r) => setTimeout(r, 200)); assert.ok(!off.trouble, 'a device without the setting is left for you');
  // a blip: down, then back before the second check, starts nothing
  const srv2 = net.createServer((x) => x.destroy()); await new Promise((r) => srv2.listen(0, '127.0.0.1', r));
  const blip = engine.infra.add({ name: 'Blip box', type: 'server', address: '127.0.0.1', port: srv2.address().port, autoTrouble: true });
  await engine.testDevice(blip.id); const p2 = blip.port; blip.port = 1; await engine.testDevice(blip.id); blip.port = p2;
  await new Promise((r) => setTimeout(r, 300)); assert.ok(!blip.trouble, 'it was back at the second check, so nothing started'); srv2.close();
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('Troubleshoot by itself when it goes down') && ui.includes('function deviceHistory'));
});

void call; void until;
console.log('troubleshoot checks passed');
done();
