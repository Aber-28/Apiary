import assert from 'node:assert/strict';
import { createSocket } from 'node:dgram';
import { connect, createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { UniFiLog, listenUniFiLog, parseUnifiCef, uniFiLogConfig } from '../src/unifi-log.js';

const prefix = '<134>Dec 10 08:02:01 gateway CEF:0|Ubiquiti|UniFi Network|9.0|42|';
const threat = prefix + 'Intrusion Blocked|8|src=192.168.1.5 dst=203.0.113.1 msg=ignored user=ignored';
assert.deepEqual(parseUnifiCef(threat), { kind: 'threat-blocked', severity: 8, src: '192.168.1.5', dst: '203.0.113.1' });
const real = '<14>Aug 05 15:35:08 gw CEF:0|Ubiquiti|UniFi Network|9.3.45|201|Threat Detected and Blocked|7|proto=TCP src=81.181.129.172 spt=4433 dst=192.168.1.20 dpt=22 msg=ET SCAN Possible Nmap User-Agent';
assert.deepEqual(parseUnifiCef(real), { kind: 'threat-blocked', severity: 7, src: '81.181.129.172', dst: '192.168.1.20', dpt: 22, proto: 'tcp' }, 'a real UniFi line: the generic event name is not kept as a signature, and msg is never read');
assert.equal(parseUnifiCef(prefix + 'ET SCAN Suspicious inbound to mySQL port 3306|8|src=203.0.113.9 dst=192.168.1.4 cat=Intrusion').sig, 'ET SCAN Suspicious inbound to mySQL port 3306');
assert.equal(parseUnifiCef(threat.replace('Ubiquiti','Other')), null);
assert.equal(parseUnifiCef(threat.replace('192.168.1.5','invalid')).src, null);
assert.equal(parseUnifiCef(prefix + 'Intrusion Detected|9|').kind, 'threat-detected');
assert.equal(uniFiLogConfig({}), null);
assert.throws(() => uniFiLogConfig({ APIARY_UNIFI_LOG_BIND: '0.0.0.0', APIARY_UNIFI_LOG_SOURCE: '192.168.0.1' }), /private IPv4/);
assert.equal(uniFiLogConfig({ APIARY_UNIFI_LOG_BIND: '192.168.0.8', APIARY_UNIFI_LOG_SOURCE: '192.168.0.1' }).port, 5514);

let time = 600000;
const alerts = [], store = { data: {}, save() {} };
const log = new UniFiLog(store, { retentionDays: 1, now: () => time, notify: event => alerts.push(event.kind) });
log.ingest(threat);
log.ingest(threat);
assert.deepEqual(alerts, ['threat-blocked']);
time += 300000;
for (let i = 0; i < 10; i++) log.ingest(prefix + 'Connection blocked|5|src=192.168.1.7');
assert.deepEqual(alerts, ['threat-blocked', 'connection-blocked']);
time += 300000;
for (let i = 0; i < 5; i++) log.ingest(prefix + 'Administrator login failed|6|src=192.168.1.7');
assert.deepEqual(alerts, ['threat-blocked', 'connection-blocked', 'admin-login-failed']);
assert.equal(log.search({ from: time, src: '192.168.1.7', severity: 6, limit: 3 }).length, 3);
assert.equal(log.search({ dst: '203.0.113.1' }).length, 2);
assert.ok(!JSON.stringify(store.data).includes('ignored'));
time += 86400001;
assert.equal(log.search().length, 0);

// Use loopback only in the fixture. The real configuration rejects it.
const probe = createServer();
await new Promise(resolve => probe.listen(0, '127.0.0.1', resolve));
const { port } = probe.address();
await new Promise(resolve => probe.close(resolve));
const messages = [];
const stop = await listenUniFiLog({ bind: '127.0.0.1', source: '127.0.0.1', port }, line => messages.push(line));
const udp = createSocket('udp4');
const foreign = createSocket('udp4');
const tcp = connect(port, '127.0.0.1');
try {
  udp.send(threat, port, '127.0.0.1');
  await new Promise(resolve => foreign.bind(0, '127.0.0.2', resolve));
  foreign.send('unexpected', port, '127.0.0.1');
  tcp.write(threat.slice(0, 25));
  tcp.end(threat.slice(25) + '\n');
  for (let i = 0; i < 40 && messages.length < 2; i++) await delay(25);
  assert.deepEqual(messages, [threat, threat]);
} finally {
  tcp.destroy();
  udp.close();
  foreign.close();
  stop();
}
console.log('UniFi CEF parsing, alert limits, retention, filtering and UDP/TCP ingestion passed');
