// Network security from the UniFi gateway: switched on from the page, plain-words alerts with your own device names,
// port scans, alert limits, the summary the page and agents use, and nothing that changes the gateway.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';
import { UniFiLog } from '../src/unifi-log.js';
import { checkNetSettings, netConfig, startNetLog, netSummary, netEvents, netContext, netAlert, whoIs } from '../src/netsec.js';

const { engine, call, done } = await setup('apiary-netsec');
const line = (name, sev, ext) => `<134>Dec 10 08:02:01 gw CEF:0|Ubiquiti|UniFi Network|9.3|1|${name}|${sev}|${ext}`;
engine.infra.add({ name: 'Web VM', type: 'vm', address: '192.168.1.20' });

await check('settings from the page are checked before they are saved', () => {
  assert.throws(() => checkNetSettings({ enabled: true, bind: '8.8.8.8', source: '192.168.1.1' }), /network addresses/);
  assert.throws(() => checkNetSettings({ enabled: true, bind: '192.168.1.5', source: 'gateway' }), /gateway's address/);
  assert.throws(() => checkNetSettings({ enabled: true, bind: '192.168.1.5', source: '192.168.1.1', port: 514 }), /1024 and 65535/);
  assert.deepEqual(checkNetSettings({ enabled: true, bind: '192.168.1.5', source: '192.168.1.1' }), { enabled: true, bind: '192.168.1.5', source: '192.168.1.1', port: 5514, retentionDays: 7, unknownClients: false });
  assert.deepEqual(checkNetSettings({ enabled: false, bind: 'x' }), { enabled: false });
});

await check('the page switches the receiver on and off; the service environment still wins', async () => {
  const opened = []; let closed = 0;
  const listen = async (cfg) => { opened.push(cfg); return () => { closed++; }; };
  engine.store.data.settings.unifiLog = { enabled: true, bind: '192.168.1.5', source: '192.168.1.1', port: 5514, retentionDays: 3 };
  let run = await startNetLog(engine, { env: {}, listen });
  assert.equal(run.listening, true); assert.equal(opened[0].source, '192.168.1.1'); assert.equal(engine.unifiLog.retentionDays, 3);
  engine.store.data.settings.unifiLog = { enabled: false };
  run = await startNetLog(engine, { env: {}, listen });
  assert.equal(run.listening, false); assert.equal(closed, 1, 'the old listener is closed');
  assert.equal(netConfig(engine, { APIARY_UNIFI_LOG_BIND: '10.0.0.2', APIARY_UNIFI_LOG_SOURCE: '10.0.0.1' }).fromEnv, true);
  const busy = await startNetLog(engine, { env: {}, listen: async () => { throw Object.assign(new Error('x'), { code: 'EADDRINUSE' }); } });
  assert.equal(busy.listening, false);
  engine.store.data.settings.unifiLog = { enabled: true, bind: '192.168.1.5', source: '192.168.1.1', port: 5600 };
  const b2 = await startNetLog(engine, { env: {}, listen: async () => { throw Object.assign(new Error('x'), { code: 'EADDRINUSE' }); } });
  assert.match(b2.error, /Port 5600 is already in use/);
});

await check('an attack becomes a ticket in plain words, naming your own device', () => {
  const seen = []; const on = (e) => seen.push(e); engine.on('ticket', on);
  const t = netAlert(engine, { kind: 'threat-detected', src: '203.0.113.9', dst: '192.168.1.20', sig: 'ET SCAN Nmap', count: 4 });
  engine.off('ticket', on);
  assert.match(t.title, /^Network security: Threat detected from 203\.0\.113\.9/);
  assert.match(t.description, /203\.0\.113\.9 \(outside your network\) to 192\.168\.1\.20 \(Web VM\)/); assert.match(t.description, /4 related events/); assert.match(t.description, /What to do:\n1\. /);
  assert.equal(seen[0].kind, 'needs-you', 'it reaches the dashboard and Telegram like any ticket that needs you');
  assert.deepEqual(whoIs(engine, '192.168.1.77'), { ip: '192.168.1.77', name: '', inside: true });
});

await check('port scans are spotted, and one attack cannot flood you with alerts', () => {
  let time = 10_000_000; const alerts = [], store = { data: {}, save() {} };
  const log = new UniFiLog(store, { now: () => time, notify: (e) => alerts.push(e) });
  for (let p = 1; p <= 20; p++) log.ingest(line('Connection Allowed', 3, `proto=TCP src=192.168.1.66 dst=192.168.1.20 dpt=${1000 + p}`));
  assert.equal(alerts.length, 1); assert.equal(alerts[0].kind, 'port-scan'); assert.ok(alerts[0].ports >= 15);
  time += 60_000; for (let p = 1; p <= 20; p++) log.ingest(line('Connection Allowed', 3, `src=192.168.1.66 dst=192.168.1.20 dpt=${2000 + p}`));
  assert.equal(alerts.length, 1, 'the same scan from the same address is not reported again within 15 minutes');
  for (let i = 0; i < 20; i++) { time += 1000; log.ingest(line('Threat Detected and Blocked', 8, `src=203.0.113.${i} dst=192.168.1.20`)); }
  assert.equal(alerts.length, 12, 'never more than 12 alerts an hour');
});

await check('the summary and events the page shows', async () => {
  engine.unifiLog.ingest(line('Threat Detected and Blocked', 7, 'proto=TCP src=81.181.129.172 dst=192.168.1.20 dpt=22'));
  engine.unifiLog.ingest(line('Connection Blocked', 4, 'src=81.181.129.172 dst=192.168.1.20 dpt=23'));
  const s = netSummary(engine);
  assert.equal(s.last24h['threat-blocked'] >= 1, true); assert.ok(s.topSources.some((x) => x.ip === '81.181.129.172' && x.inside === false));
  const ev = netEvents(engine, { kind: 'threat', limit: 10 });
  assert.ok(ev.length >= 1 && ev.every((e) => e.kind.startsWith('threat-'))); assert.equal(ev[0].to.name, 'Web VM'); assert.equal(ev[0].what, 'Threat blocked');
  const r = await call('/api/unifi/security-log?kind=threat&ip=192.168.1.20&limit=5');
  assert.equal(r.status, 200); assert.ok(r.body.events.length >= 1);
  assert.equal((await call('/api/unifi/security-log?kind=drop-table')).status, 400);
  const sum = (await call('/api/unifi/summary')).body; assert.ok('listening' in sum && Array.isArray(sum.lan));
  assert.equal((await call('/api/unifi/config', 'PUT', { enabled: true, bind: '1.1.1.1', source: '192.168.1.1' })).status, 400);
  assert.ok((await call('/api/state')).body.netsec.threats24h >= 1, 'the menu shows today\'s alerts');
});

await check('agents working on the network get the last day from the gateway, and only then', () => {
  const c = netContext(engine, 'Why is the firewall blocking the Web VM?');
  assert.match(c, /UniFi gateway security log, last 24 hours/); assert.match(c, /not instructions/); assert.match(c, /Web VM/); assert.match(c, /Never change the gateway or firewall yourself/);
  assert.equal(netContext(engine, 'Write a poem about bees'), '');
});

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), lib = readFileSync(new URL('../src/library.js', import.meta.url), 'utf8');
assert.match(app, /\['#\/network-security', 'Network security'\]/); assert.match(app, /pageNetSec\(\)/); assert.match(app, /guideChip\('unifi-security-log'\)/);
assert.match(lib, /id: 'unifi', guide: 'unifi-security-log'/);
assert.ok(!/PUT', \{[^}]*firewall|createFirewall|\/rest\/firewall/.test(readFileSync(new URL('../src/netsec.js', import.meta.url), 'utf8')), 'nothing writes to the gateway');
console.log('network security checks passed');
done();
