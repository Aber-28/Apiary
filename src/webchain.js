import { fetchFor, pinOf, readCertificate } from './tls-trust.js';
// Checks the whole path a website depends on, from the outside in, so a website that is down gets a reason and not just "down":
// the domain (registered? expired?), the name (DNS), Cloudflare in front (and what its error code means),
// the certificate (expired, for another name, self-signed), the reverse proxy (it answers, but the app behind it does not),
// and the devices it connects to or runs on (proxy, VM, host). Read-only. Nothing here changes anything.
import { isIP } from 'node:net';
import tls from 'node:tls';

// What Cloudflare's own 5xx codes mean, in plain words, and which part of the chain they point at.
export const CF_CODES = {
  520: ['origin', 'Cloudflare reached your server, but it sent back an empty or broken answer. The web app or the reverse proxy behind Cloudflare is misbehaving.'],
  521: ['origin', 'Cloudflare could not connect: your server refused the connection. The reverse proxy or web server on it is not running, or the firewall blocks Cloudflare.'],
  522: ['origin', 'Cloudflare could not connect in time. The server or VM behind it is probably off, frozen or overloaded, or a firewall is dropping the traffic.'],
  523: ['origin', 'Cloudflare cannot reach your server at all. The address Cloudflare has for it (the DNS record or the route) is wrong or the line is down.'],
  524: ['origin', 'Cloudflare connected, but your server took more than 100 seconds to answer. The app is stuck or the machine is overloaded (often memory or disk).'],
  525: ['cert', 'Cloudflare could not set up a secure connection to your server (SSL handshake failed). The certificate on your reverse proxy is missing or broken.'],
  526: ['cert', 'The certificate on your server is not valid (expired, or for another name), and Cloudflare is set to "Full (strict)".'],
  530: ['tunnel', 'Cloudflare cannot reach your server through the tunnel. The cloudflared connector is probably not running.'],
};

// The part of a name you register: example.com, or example.com.mt for two-part endings.
const TWO_PART = /\.(com|net|org|edu|gov|co|ac|gv|or|ne|me)\.[a-z]{2}$/i;
export function registrable(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, ''); const p = h.split('.');
  if (p.length < 2 || /^[\d.]+$/.test(h) || h.includes(':') || /\.(local|lan|home|internal|arpa|localhost)$/.test(h)) return '';
  return p.slice(TWO_PART.test(h) ? -3 : -2).join('.');
}

// Read certificate details from a verified connection and report verification errors separately.
export function certInfo(host, port = 443, timeout = 6000) {
  const address = host.replace(/^\[(.*)\]$/, '$1');
  return new Promise((res) => {
    const s = tls.connect({ host: address, port, servername: isIP(address) ? undefined : address, rejectUnauthorized: true, timeout }, () => {
      const c = s.getPeerCertificate() || {}; s.end();
      if (!c.valid_to) return res({ ok: false, why: 'The site showed no certificate.' });
      const until = new Date(c.valid_to).getTime();
      res({ ok: true, why: '', validTo: until, issuer: c.issuer?.O || c.issuer?.CN || '', names: String(c.subjectaltname || '').replace(/DNS:/g, '').slice(0, 200) });
    });
    s.on('timeout', () => { s.destroy(); res({ ok: false, why: 'No secure connection within 6 seconds.' }); });
    s.on('error', (e) => res({ ok: false, why: e.code || e.message }));
  });
}

// When the domain registration runs out, from the registry's public RDAP service. Not every registry offers it.
export async function domainInfo(domain, fetchImpl = fetch) {
  try {
    const r = await fetchImpl(`https://rdap.org/domain/${encodeURIComponent(domain)}`, { headers: { accept: 'application/rdap+json' }, signal: AbortSignal.timeout(8000) });
    if (r.status === 404) return { ok: null, why: 'The registry has no public record for it (or does not offer RDAP).' };
    if (!r.ok) return { ok: null, why: `The registry lookup answered HTTP ${r.status}.` };
    const j = await r.json(), exp = (j.events || []).find((e) => e.eventAction === 'expiration')?.eventDate;
    const status = (j.status || []).map(String), held = status.filter((s) => /hold|redemption|pending delete/i.test(s));
    const expires = exp ? new Date(exp).getTime() : null;
    return { ok: !held.length && !(expires && expires < Date.now()), expires, status: status.slice(0, 6), held };
  } catch (e) { return { ok: null, why: `Could not ask the registry (${e.name === 'TimeoutError' ? 'no answer' : e.cause?.code || e.message}).` }; }
}

// One request to the site, recording who answered (Cloudflare? nginx?) and how.
export async function httpInfo(url, fetchImpl = fetch) {
  const t0 = Date.now();
  try {
    const r = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
    const server = r.headers.get('server') || '', cf = /cloudflare/i.test(server) || !!r.headers.get('cf-ray');
    let body = ''; if (r.status >= 500) { try { body = (await r.text()).slice(0, 20000); } catch { /* keep going */ } } else r.body?.cancel?.().catch(() => {});
    const cfError = (/error code:?\s*(1\d{3})|Error\s+(1\d{3})/i.exec(body) || []).slice(1).find(Boolean) || '';
    return { status: r.status, ms: Date.now() - t0, server: server.slice(0, 60), cloudflare: cf, cfError };
  } catch (e) {
    const code = e.cause?.code || e.code || '';
    return { status: 0, ms: Date.now() - t0, why: code || (e.name === 'TimeoutError' ? 'no answer within 10 seconds' : e.message), certProblem: /CERT|SELF_SIGNED|ALTNAME|UNABLE_TO_VERIFY/.test(code) };
  }
}

// The devices it depends on: what it connects to and what each runs on, nearest first, up to four steps away.
export function dependencyChain(infra, it, max = 8) {
  const out = [], seen = new Set([it.id]); let level = [it];
  for (let depth = 1; depth <= 4 && level.length && out.length < max; depth++) {
    const next = [];
    for (const x of level) for (const id of [x.parentId, ...(x.links || []).map((l) => l.to)]) {
      const d = id && !seen.has(id) && infra.get(id); if (!d || d.state === 'proposed') continue;
      seen.add(id); next.push(d); out.push({ id: d.id, name: d.name, type: d.type, depth, via: x.name, how: x.parentId === id ? 'runs on' : 'connects to', ok: d.status?.ok ?? null, detail: d.status?.detail || 'not tested' });
    }
    level = next;
  }
  return out.slice(0, max);
}

// Everything above for one website, ready for the report and for the AI.
export async function webChain(it, infra, { fetchImpl = fetchFor(it), cert = certInfo, domain = domainInfo } = {}) {
  if (!it.url) return null;
  let u; try { u = new URL(it.url); } catch { return null; }
  const host = u.hostname, reg = registrable(host), https = u.protocol === 'https:';
  let [http, tlsr, dom] = await Promise.all([httpInfo(it.url, fetchImpl), https ? cert(host, Number(u.port) || 443) : null, reg ? domain(reg, fetchImpl) : null]);
  // A certificate the person trusted on this device counts as fine, as long as it is exactly that one.
  const pin = pinOf(it);
  if (pin && tlsr && !tlsr.ok && cert === certInfo) {
    const c = await readCertificate(pin.host, pin.port).catch(() => null);
    if (c?.fp === pin.fp) tlsr = { ok: true, why: '', validTo: c.validTo, issuer: c.issuer, names: c.names, pinned: true };
    else if (c) tlsr = { ok: false, why: 'CERT_PIN_MISMATCH' };
  }
  if (tlsr?.validTo) tlsr.daysLeft = Math.trunc((tlsr.validTo - Date.now()) / 86400000);
  if (dom?.expires) dom.daysLeft = Math.trunc((dom.expires - Date.now()) / 86400000);
  return { host, domain: reg ? { name: reg, ...dom } : null, http, tls: tlsr, chain: infra ? dependencyChain(infra, it) : [] };
}

// Which link in the chain broke, in plain words. Returns null when the chain looks fine.
export function webVerdict(w) {
  if (!w) return null;
  const { http = {}, tls: t, domain: d, chain = [] } = w;
  if (d && d.ok === false) {
    if (d.held?.length) return { kind: 'domain', summary: `The domain ${d.name} is on hold at the registry (${d.held.join(', ')}). That usually means it expired or a payment failed.`, checks: [`Log in to the registrar for ${d.name} and renew it or fix the payment.`, 'Turn on auto-renew so it does not happen again.'] };
    return { kind: 'domain', summary: `The domain ${d.name} expired on ${new Date(d.expires).toLocaleDateString()}.`, checks: [`Renew ${d.name} at your registrar now. It can take a few hours to work again after renewing.`, 'Turn on auto-renew.'] };
  }
  if (t && t.validTo && t.daysLeft < 0) return { kind: 'cert', summary: `The security certificate for ${w.host} expired ${-t.daysLeft} day(s) ago${t.issuer ? ` (issued by ${t.issuer})` : ''}. Browsers refuse the site.`, checks: ['Renew the certificate in your reverse proxy (in Nginx Proxy Manager: SSL Certificates, the three dots, Renew Now).', 'If it does not renew, check that port 80 reaches the proxy (Let\'s Encrypt needs it) or that the DNS challenge token is still valid.'] };
  if (t && !t.ok && t.why === 'CERT_HAS_EXPIRED') return { kind: 'cert', summary: `The security certificate for ${w.host} has expired. Browsers refuse the site.`, checks: ['Renew the certificate in your reverse proxy.'] };
  if (t && !t.ok && t.why === 'CERT_PIN_MISMATCH') return { kind: 'cert', summary: `${w.host} now shows a different certificate from the one you trusted.`, checks: ['If you renewed or replaced the certificate yourself, open the device under Infrastructure, choose Update and trust the new one.', 'If you did not, do not trust it: something may be between Apiary and the device.'] };
  if (t && !t.ok && /ALTNAME|HOSTNAME|IP: /i.test(t.why)) return { kind: 'cert', summary: `The site’s certificate is not valid for ${w.host}.`, checks: [`In the reverse proxy, attach the certificate for ${w.host} to this site.`] };
  if (t && !t.ok && /SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/i.test(t.why)) return { kind: 'cert', summary: `The site shows a certificate browsers do not trust (${t.why}).`, checks: ['Use a Let\'s Encrypt certificate in the reverse proxy instead of a self-signed one.'] };
  const down = chain.filter((x) => x.ok === false).sort((a, b) => b.depth - a.depth)[0];
  const cf = http.cloudflare && CF_CODES[http.status];
  if (http.status === 530 && /1033/.test(http.cfError)) return { kind: 'tunnel', summary: 'Cloudflare cannot reach your server through the tunnel (error 1033). The cloudflared connector is not running or lost its connection.', checks: ['Start or restart cloudflared on the machine that runs it, and check it shows as Healthy in Cloudflare Zero Trust, Networks, Tunnels.', ...(down ? [`${down.name} is down too, and cloudflared may run there.`] : [])] };
  if (down && (http.status >= 500 || !http.status)) return { kind: 'host', summary: `${down.name} (which ${w.host} depends on: ${down.via} ${down.how} it) is not reachable. That is the most likely reason the site is down.`, checks: [`Look at ${down.name} first: is it switched on? ${down.type === 'vm' || down.type === 'container' ? 'Is the VM or container running on its host?' : ''}`.trim(), ...(cf ? [`Cloudflare says: ${cf[1]}`] : [])] };
  if (cf) return { kind: cf[0] === 'cert' ? 'cert' : 'origin', summary: `Cloudflare answers, but shows error ${http.status}${http.cfError ? ` (${http.cfError})` : ''}. ${cf[1]}`, checks: ['Check the reverse proxy and the web app on the server behind Cloudflare.'] };
  if ([502, 503, 504].includes(http.status)) return { kind: 'proxy', summary: `The reverse proxy${http.server ? ` (${http.server})` : ''} answers, but the app behind it does not (HTTP ${http.status}). The proxy is fine; the web app or its container is down, stuck, or out of memory.`, checks: ['Check the web app\'s container or service on the machine behind the proxy, and its logs.', 'Check memory and disk on that machine.'] };
  if (http.certProblem) return { kind: 'cert', summary: `The secure connection fails: ${http.why}.`, checks: ['Check the certificate in the reverse proxy.'] };
  if (t && t.validTo && t.daysLeft <= 14) return { kind: 'warn', summary: `The site works, but its certificate runs out in ${t.daysLeft} day(s).`, checks: ['Check that automatic renewal works in the reverse proxy.'] };
  if (d && d.daysLeft != null && d.daysLeft <= 30) return { kind: 'warn', summary: `The site works, but the domain ${d.name} runs out in ${d.daysLeft} day(s).`, checks: ['Renew it, or turn on auto-renew.'] };
  return null;
}

// The chain as "what was checked" lines.
export function triedFromWeb(w) {
  if (!w) return [];
  const t = [], { http = {}, tls: c, domain: d, chain = [] } = w;
  if (d) t.push(d.ok == null ? `Checked the domain ${d.name} at the registry: ${d.why || 'no answer'}` : `Checked the domain ${d.name} at the registry: ${d.ok ? 'registered' : 'NOT active'}${d.daysLeft != null ? `, runs out in ${d.daysLeft} days` : ''}.`);
  t.push(http.status ? `Opened the site: HTTP ${http.status} in ${http.ms} ms${http.cloudflare ? ', answered by Cloudflare' : http.server ? `, answered by ${http.server}` : ''}${http.cfError ? ` (error ${http.cfError})` : ''}.` : `Opened the site: no answer (${http.why}).`);
  if (c) t.push(c.validTo ? `Read the certificate: ${c.ok ? 'valid' : `not valid (${c.why})`}, ${c.daysLeft < 0 ? `expired ${-c.daysLeft} days ago` : `runs out in ${c.daysLeft} days`}${c.issuer ? `, from ${c.issuer}` : ''}.` : `Read the certificate: ${c.why}`);
  for (const x of chain) t.push(`Checked ${x.name} (${x.via} ${x.how} it): ${x.ok === true ? 'reachable' : x.ok === false ? `NOT reachable (${x.detail})` : 'not tested yet'}.`);
  return t;
}
