// A website that is down gets a reason: the whole chain from the domain to the VM is checked, and the first broken link is named.
import assert from 'node:assert/strict';
import { registrable, webChain, webVerdict, triedFromWeb, dependencyChain, CF_CODES } from '../src/webchain.js';
import { basicAdvice } from '../src/troubleshoot.js';
import { explainFetch, historyView } from '../src/infra.js';

const DAY = 86400000, now = Date.now();
const res = (status, headers = {}, body = '') => ({ status, ok: status < 400, headers: new Headers(headers), text: async () => body, json: async () => JSON.parse(body), body: { cancel: async () => {} } });
const infra = (items) => ({ items, get: (id) => items.find((x) => x.id === id) });
const okCert = async () => ({ ok: true, validTo: now + 60 * DAY, issuer: "Let's Encrypt", names: 'example.com' });
const okDomain = async () => ({ ok: true, expires: now + 200 * DAY, status: ['active'], held: [] });
const site = { id: 'w', name: 'Drama site', type: 'website', url: 'https://www.example.com.mt/', links: [{ to: 'p' }] };
const proxy = { id: 'p', name: 'Proxy', type: 'service', parentId: 'vm', status: { ok: true, detail: 'Port 443 is open' } };
const vm = { id: 'vm', name: 'Web VM', type: 'vm', parentId: 'pve', status: { ok: false, detail: 'No answer' } };
const pve = { id: 'pve', name: 'Proxmox', type: 'server', status: { ok: true, detail: 'ok' } };

// the part you register
assert.equal(registrable('www.example.com.mt'), 'example.com.mt');
assert.equal(registrable('blog.example.com'), 'example.com');
assert.equal(registrable('nas.local'), '');
assert.equal(registrable('10.0.0.5'), '');

// the chain of devices, nearest first, with how each is connected
const chain = dependencyChain(infra([site, proxy, vm, pve]), site);
assert.deepEqual(chain.map((x) => [x.name, x.depth, x.how]), [['Proxy', 1, 'connects to'], ['Web VM', 2, 'runs on'], ['Proxmox', 3, 'runs on']]);

{ // the deepest broken device is named, with Cloudflare's own words
  const w = await webChain(site, infra([site, proxy, vm, pve]), { fetchImpl: async () => res(522, { server: 'cloudflare', 'cf-ray': 'x' }), cert: okCert, domain: okDomain });
  assert.equal(w.domain.name, 'example.com.mt'); assert.equal(w.http.cloudflare, true);
  const v = webVerdict(w); assert.equal(v.kind, 'host'); assert.match(v.summary, /Web VM/); assert.ok(v.checks.some((c) => c.includes(CF_CODES[522][1])));
  assert.ok(triedFromWeb(w).some((l) => /Web VM.*NOT reachable/.test(l)));
}
{ // the domain ran out
  const v = webVerdict(await webChain(site, null, { fetchImpl: async () => res(0), cert: okCert, domain: async () => ({ ok: false, expires: now - 3 * DAY, held: [] }) }));
  assert.equal(v.kind, 'domain'); assert.match(v.summary, /expired/);
}
{ // the certificate ran out
  const v = webVerdict(await webChain(site, null, { fetchImpl: async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'CERT_HAS_EXPIRED' } }); }, cert: async () => ({ ok: false, why: 'CERT_HAS_EXPIRED', validTo: now - 2 * DAY, issuer: "Let's Encrypt" }), domain: okDomain }));
  assert.equal(v.kind, 'cert'); assert.match(v.summary, /expired 2 day/); assert.match(v.checks[0], /Nginx Proxy Manager/);
}
{ // a strict TLS handshake can report expiration without returning certificate details
  const v = webVerdict({host: 'example.com', tls: {ok: false, why: 'CERT_HAS_EXPIRED'}});
  assert.equal(v.kind, 'cert'); assert.match(v.summary, /expired/); assert.match(v.checks[0], /Renew/);
}
{ // the reverse proxy answers, the app behind it does not
  const v = webVerdict(await webChain({ ...site, links: [] }, null, { fetchImpl: async () => res(502, { server: 'openresty' }), cert: okCert, domain: okDomain }));
  assert.equal(v.kind, 'proxy'); assert.match(v.summary, /openresty/);
}
{ // a Cloudflare tunnel that lost its connector
  const v = webVerdict(await webChain({ ...site, links: [] }, null, { fetchImpl: async () => res(530, { server: 'cloudflare' }, 'Error 1033 Argo Tunnel error'), cert: okCert, domain: okDomain }));
  assert.equal(v.kind, 'tunnel'); assert.match(v.checks[0], /cloudflared/);
}
{ // up, but the certificate is about to run out: a warning, not a cause
  const v = webVerdict(await webChain({ ...site, links: [] }, null, { fetchImpl: async () => res(200), cert: async () => ({ ok: true, validTo: now + 5 * DAY }), domain: okDomain }));
  assert.equal(v.kind, 'warn');
  assert.equal(webVerdict(await webChain({ ...site, links: [] }, null, { fetchImpl: async () => res(200), cert: okCert, domain: okDomain })), null, 'all fine');
}

// the troubleshooter uses it for a site that is down
{
  const web = await webChain({ ...site, links: [] }, null, { fetchImpl: async () => res(504, { server: 'nginx' }), cert: okCert, domain: okDomain });
  const a = basicAdvice({ name: 'Drama site', address: '', url: site.url, lastTest: { ok: false, detail: 'Answered with HTTP 504' }, dns: { ok: true, ip: '1.2.3.4' }, ports: {}, neighbours: [], web });
  assert.equal(a.kind, 'proxy'); assert.match(a.summary, /app behind it/);
}

// plain words for a failed request, and the reason kept on the outage
assert.equal(explainFetch(Object.assign(new TypeError('fetch failed'), { cause: { code: 'CERT_HAS_EXPIRED' } })), 'The security certificate has expired');
const hv = historyView({ history: [{ at: now - 3600000, ok: false, d: 'Answered with HTTP 502', cause: 'The web app ran out of memory.' }, { at: now - 1800000, ok: true }] }, now);
assert.equal(hv.outages[0].why, 'The web app ran out of memory.'); assert.equal(hv.outages[0].test, 'Answered with HTTP 502');
console.log('website chain checks passed');
