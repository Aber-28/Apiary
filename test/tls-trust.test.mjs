// Trust this device's own certificate: a self-signed device is accepted only with the exact certificate the person trusted.
import assert from 'node:assert/strict';
import https from 'node:https';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { X509Certificate } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { certTarget, fetchFor, pinOf, readCertificate, setTrust } from '../src/tls-trust.js';
import { Infra, explainFetch } from '../src/infra.js';
import { webVerdict } from '../src/webchain.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'apiary-tls-'));
const make = (name) => {
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', `/CN=${name}`,
    '-keyout', path.join(dir, name + '.key'), '-out', path.join(dir, name + '.pem')], { stdio: 'ignore' });
  return { key: readFileSync(path.join(dir, name + '.key')), cert: readFileSync(path.join(dir, name + '.pem')) };
};
const one = make('unifi.local'), two = make('other.local');
const serve = (tlsOpts) => new Promise((resolve) => {
  const s = https.createServer(tlsOpts, (req, res) => {
    if (req.url === '/redir') { res.writeHead(302, { location: '/hello' }); return res.end(); }
    if (req.url === '/echo') { let b = ''; req.on('data', (d) => { b += d; }); req.on('end', () => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ method: req.method, body: b, key: req.headers['x-api-key'] || '' })); }); return; }
    res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ hello: 'unifi' }));
  });
  s.listen(0, '127.0.0.1', () => resolve(s));
});
const s1 = await serve(one), s2 = await serve(two);
const p1 = s1.address().port, p2 = s2.address().port;
const fp1 = new X509Certificate(one.cert).fingerprint256, fp2 = new X509Certificate(two.cert).fingerprint256;

try {
  // Reading the certificate does not trust it.
  const c = await readCertificate('127.0.0.1', p1);
  assert.equal(c.fp, fp1);
  assert.equal(c.subject, 'unifi.local');
  assert.equal(c.trustedAnyway, false);
  assert.match(c.why, /SELF_SIGNED/);

  // Without trust, the normal check refuses it, and the message says how to trust it.
  const item = { id: 'u1', name: 'UniFi', type: 'service', url: `https://127.0.0.1:${p1}`, address: '127.0.0.1', port: p1 };
  assert.deepEqual(certTarget(item), { host: '127.0.0.1', port: p1 });
  assert.equal(fetchFor(item), fetch);
  const strict = await fetch(item.url).then(() => null, (e) => e);
  assert.ok(strict, 'the normal fetch refuses a self-signed certificate');
  assert.match(explainFetch(strict), /self-signed.*Trust this device's own certificate/);

  // Trusting needs the fingerprint the person was shown.
  await assert.rejects(setTrust(item, { trust: true, fp: fp2 }), /not the one you were shown/);
  assert.equal(item.tlsPin, undefined);
  const pin = await setTrust(item, { trust: true, fp: fp1.toLowerCase() });
  assert.equal(pin.fp, fp1);
  assert.equal(pinOf(item).port, p1);

  // Trusted: GET, POST with a body and headers, redirects.
  const f = fetchFor(item);
  assert.notEqual(f, fetch);
  const r = await f(item.url + '/hello', { signal: AbortSignal.timeout(5000) });
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), { hello: 'unifi' });
  const e = await f(new URL('/echo', item.url), { method: 'POST', headers: { 'x-api-key': 'k' }, body: new URLSearchParams({ a: '1' }) });
  assert.deepEqual(await e.json(), { method: 'POST', body: 'a=1', key: 'k' });
  const manual = await f(item.url + '/redir', { redirect: 'manual' });
  assert.equal(manual.status, 302);
  await assert.rejects(f(item.url + '/redir', { redirect: 'error' }), (x) => x.cause?.code === 'REDIRECT');

  // Another host keeps normal checks, even with the pin.
  await assert.rejects(f(`https://localhost:${p1}/hello`));

  // A different certificate at the trusted address is refused before anything is sent.
  const swapped = { ...item, url: `https://127.0.0.1:${p2}`, port: p2, tlsPin: { ...item.tlsPin, port: p2 } };
  await assert.rejects(fetchFor(swapped)(swapped.url + '/echo', { method: 'POST', body: 'secret' }), (x) => x.cause?.code === 'CERT_PIN_MISMATCH' || x.code === 'CERT_PIN_MISMATCH');
  assert.match(explainFetch({ code: 'CERT_PIN_MISMATCH', message: '' }), /changed since you trusted it/);
  assert.match(webVerdict({ host: 'unifi.local', tls: { ok: false, why: 'CERT_PIN_MISMATCH' } }).summary, /different certificate/);

  // The device test turns green with the trust, and the trust is dropped when the address changes.
  const infra = new Infra(path.join(dir, 'infra.json'));
  const it = infra.add({ name: 'UniFi controller', type: 'service', address: '127.0.0.1', port: p1, url: `https://127.0.0.1:${p1}` });
  await infra.test(it.id, { notify: false });
  assert.equal(it.status.ok, false);
  assert.match(it.status.detail, /self-signed/);
  await setTrust(it, { trust: true, fp: fp1 });
  await infra.test(it.id, { notify: false });
  assert.equal(it.status.ok, true, it.status.detail);
  assert.match(it.status.detail, /trusted certificate/);
  infra.update(it.id, { notes: 'unchanged address keeps the trust' });
  assert.ok(it.tlsPin);
  infra.update(it.id, { url: `https://127.0.0.1:${p2}`, port: p2 });
  assert.equal(it.tlsPin, undefined, 'a new address must be trusted again');
  await infra.test(it.id, { notify: false });
  assert.equal(it.status.ok, false);

  // Proxmox-style: a leaf (not a CA) signed by the device's own root CA, and the device sends only the leaf.
  // Also a self-signed leaf that is explicitly not a CA. Both are trusted on their own fingerprint.
  const sh = (args) => execFileSync('openssl', args, { stdio: 'ignore', cwd: dir });
  sh(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=pve-root-ca', '-keyout', 'ca.key', '-out', 'ca.pem']);
  sh(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=pve.local', '-keyout', 'pve.key', '-out', 'pve.csr']);
  sh(['x509', '-req', '-in', 'pve.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-out', 'pve.pem']);
  sh(['req', '-newkey', 'rsa:2048', '-nodes', '-subj', '/CN=pve.local', '-keyout', 'pve2.key', '-out', 'pve2.csr']);
  sh(['x509', '-req', '-in', 'pve2.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '30', '-out', 'pve2.pem']);
  sh(['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '30', '-subj', '/CN=leaf.local', '-addext', 'basicConstraints=critical,CA:FALSE', '-keyout', 'leaf.key', '-out', 'leaf.pem']);
  const rd = (n) => readFileSync(path.join(dir, n));
  for (const [k, c] of [['pve.key', 'pve.pem'], ['leaf.key', 'leaf.pem']]) {
    const srv = await serve({ key: rd(k), cert: rd(c) });
    try {
      const port = srv.address().port, dev = { url: `https://127.0.0.1:${port}` };
      await setTrust(dev, { trust: true, fp: new X509Certificate(rd(c)).fingerprint256 });
      const ok = await fetchFor(dev)(dev.url + '/hello');
      assert.equal(ok.status, 200, c);
    } finally { srv.close(); }
  }
  // Same issuer, same name, different certificate: still refused.
  const a = await serve({ key: rd('pve.key'), cert: rd('pve.pem') }), b = await serve({ key: rd('pve2.key'), cert: rd('pve2.pem') });
  try {
    const dev = { url: `https://127.0.0.1:${a.address().port}` };
    await setTrust(dev, { trust: true, fp: new X509Certificate(rd('pve.pem')).fingerprint256 });
    const moved = { url: `https://127.0.0.1:${b.address().port}`, tlsPin: { ...dev.tlsPin, port: b.address().port } };
    await assert.rejects(fetchFor(moved)(moved.url + '/hello'), (x) => x.code === 'CERT_PIN_MISMATCH' || x.cause?.code === 'CERT_PIN_MISMATCH');
  } finally { a.close(); b.close(); }

  // Removing the trust.
  await setTrust(item, { trust: false });
  assert.equal(item.tlsPin, undefined);
  assert.equal(fetchFor(item), fetch);
  console.log('tls-trust ok');
} finally {
  s1.close(); s2.close(); rmSync(dir, { recursive: true, force: true });
}
