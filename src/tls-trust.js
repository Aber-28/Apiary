// "Trust this device's own certificate": for home devices with a self-signed certificate (UniFi, Proxmox, Portainer…).
// The person ticks a box on the device. Apiary shows the certificate the device presents and, once they agree, remembers
// its SHA-256 fingerprint. From then on, connections to that device (same host and port) are accepted only when the
// device shows exactly that certificate: anything else, including a replaced or intercepted certificate, is refused.
// Nothing is sent before the fingerprint is checked. Other hosts keep normal certificate checks.
import tls from 'node:tls';
import http from 'node:http';
import { isIP } from 'node:net';

const FP = /^(?:[0-9A-F]{2}:){31}[0-9A-F]{2}$/;
const PEM = /^-----BEGIN CERTIFICATE-----\n[A-Za-z0-9+/=\n]+-----END CERTIFICATE-----\n$/;
const bare = (h) => String(h || '').replace(/^\[(.*)\]$/, '$1');
const fail = (message, code) => Object.assign(new Error(message), { code });
const toPem = (der) => der ? `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n` : '';
// Certificate checks that fail because the device shows a different certificate from the trusted one.
const VERIFY = /CERT|SELF_SIGNED|UNABLE_TO|ALTNAME|ISSUER|SIGNATURE|CHAIN|PIN/;

// Where the device's certificate is checked: its https web address, otherwise its address and port.
export function certTarget(item) {
  if (!item) return null;
  if (item.url) {
    try {
      const u = new URL(item.url);
      if (u.protocol === 'https:') return { host: bare(u.hostname), port: Number(u.port) || 443 };
      if (u.protocol === 'http:') return null;
    } catch { return null; }
  }
  if (item.address) return { host: bare(item.address), port: Number(item.port) || 443 };
  return null;
}

// The saved pin, only while it still belongs to the device's current address.
export function pinOf(item) {
  const p = item?.tlsPin, t = certTarget(item);
  if (!p || !FP.test(p.fp || '') || !PEM.test(p.pem || '') || !t) return null;
  return p.host.toLowerCase() === t.host.toLowerCase() && p.port === t.port ? p : null;
}

// Read the certificate a device presents, to show it to the person before they decide. This is the one place that
// accepts an unverified certificate: it only reads the certificate and closes, nothing is sent and nothing is trusted.
export function readCertificate(host, port, { timeout = 8000 } = {}) {
  const address = bare(host);
  return new Promise((resolve, reject) => {
    const s = tls.connect({ host: address, port, servername: isIP(address) ? undefined : address, rejectUnauthorized: false, timeout }, () => {
      const c = s.getPeerCertificate() || {}; const authorized = s.authorized, why = s.authorizationError; s.end();
      if (!c.fingerprint256) return reject(fail('The device did not present a certificate', 'NO_CERT'));
      resolve({
        fp: c.fingerprint256, pem: toPem(c.raw), subject: c.subject?.CN || c.subject?.O || '', issuer: c.issuer?.CN || c.issuer?.O || '',
        names: String(c.subjectaltname || '').replace(/DNS:|IP Address:/g, '').slice(0, 200),
        validFrom: Date.parse(c.valid_from) || null, validTo: Date.parse(c.valid_to) || null,
        trustedAnyway: !!authorized, why: authorized ? '' : String(why?.code || why || ''),
      });
    });
    s.once('timeout', () => s.destroy(fail('No answer (timed out)', 'ETIMEDOUT')));
    s.once('error', reject);
  });
}

// A verified TLS connection whose only trust anchor is the certificate the person trusted, and whose fingerprint must
// match it exactly. The host name is not compared: home devices rarely have one in their certificate, and the
// fingerprint already pins this one certificate. A different certificate fails the handshake, before anything is sent.
function pinnedSocket(host, port, pin, timeout, signal) {
  return new Promise((resolve, reject) => {
    const s = tls.connect({
      host, port, servername: isIP(host) ? undefined : host, ALPNProtocols: ['http/1.1'], timeout,
      rejectUnauthorized: true, ca: [pin.pem], allowPartialTrustChain: true,
      checkServerIdentity: (_name, cert) => (cert?.fingerprint256 === pin.fp ? undefined : fail('The certificate changed since you trusted it', 'CERT_PIN_MISMATCH')),
    }, () => {
      if (s.getPeerCertificate()?.fingerprint256 !== pin.fp) { s.destroy(); return reject(fail('The certificate changed since you trusted it', 'CERT_PIN_MISMATCH')); }
      s.setTimeout(0); signal?.removeEventListener('abort', onAbort); resolve(s);
    });
    const onAbort = () => s.destroy(signal.reason || fail('Aborted', 'ABORT_ERR'));
    if (signal?.aborted) return onAbort();
    signal?.addEventListener('abort', onAbort, { once: true });
    s.once('timeout', () => s.destroy(fail('No answer (timed out)', 'ETIMEDOUT')));
    s.once('error', (e) => reject(VERIFY.test(String(e?.code || '')) ? fail('The certificate changed since you trusted it', 'CERT_PIN_MISMATCH') : e));
  });
}

const headerObject = (h) => { const o = {}; new Headers(h || {}).forEach((v, k) => { o[k] = v; }); return o; };
const bodyOf = (b) => (b == null ? undefined : typeof b === 'string' || Buffer.isBuffer(b) ? b : b instanceof URLSearchParams ? b.toString() : b instanceof Uint8Array ? Buffer.from(b) : String(b));

// fetch() with the same shape, for one pinned host and port. Redirects are never followed (redirect: 'error' refuses them).
function pinnedFetch(pin, { maxBytes = 5e6 } = {}) {
  return async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    if (url.protocol !== 'https:' || bare(url.hostname).toLowerCase() !== pin.host.toLowerCase() || (Number(url.port) || 443) !== pin.port) return fetch(input, init);
    const host = bare(url.hostname), port = pin.port, signal = init.signal, method = (init.method || 'GET').toUpperCase();
    const socket = await pinnedSocket(host, port, pin, 8000, signal);
    const body = bodyOf(init.body), headers = { ...headerObject(init.headers), host: url.host };
    if (body !== undefined && headers['content-length'] === undefined) headers['content-length'] = String(Buffer.byteLength(body));
    return new Promise((resolve, reject) => {
      // Plain http over the already-checked TLS socket: the request is written only after the fingerprint matched.
      const req = http.request({ host, port, path: url.pathname + url.search, method, headers, createConnection: () => socket }, (res) => {
        const status = res.statusCode || 0;
        if (status >= 300 && status < 400 && init.redirect === 'error') { res.destroy(); return reject(new TypeError('fetch failed', { cause: fail('The device answered with a redirect', 'REDIRECT') })); }
        const chunks = []; let size = 0;
        res.on('data', (d) => { size += d.length; if (size > maxBytes) res.destroy(fail('The answer was too large', 'TOO_LARGE')); else chunks.push(d); });
        res.on('end', () => {
          const h = new Headers();
          for (const [k, v] of Object.entries(res.headers)) if (v != null) h.set(k, Array.isArray(v) ? v.join(', ') : String(v));
          const empty = method === 'HEAD' || [204, 205, 304].includes(status);
          try { resolve(new Response(empty ? null : Buffer.concat(chunks), { status: status < 200 ? 502 : status, statusText: res.statusMessage || '', headers: h })); } catch (e) { reject(e); }
        });
        res.on('error', reject);
      });
      const onAbort = () => req.destroy(signal.reason || fail('Aborted', 'ABORT_ERR'));
      if (signal?.aborted) onAbort(); else signal?.addEventListener('abort', onAbort, { once: true });
      req.on('error', (e) => reject(e?.code ? new TypeError('fetch failed', { cause: e }) : e));
      req.on('close', () => signal?.removeEventListener('abort', onAbort));
      req.end(body);
    });
  };
}

// The fetch to use for a device: pinned when the person trusted its certificate, the normal one otherwise.
export function fetchFor(item) {
  const pin = pinOf(item);
  return pin ? pinnedFetch(pin) : fetch;
}

// Save or remove the trust. `fp` must be the fingerprint the person was shown, so a certificate that changed in between is not trusted.
export async function setTrust(item, { trust, fp }, read = readCertificate) {
  if (!trust) { delete item.tlsPin; return null; }
  const t = certTarget(item);
  if (!t) throw Object.assign(new Error('Add an https web address or an address first'), { status: 400 });
  const c = await read(t.host, t.port).catch((e) => { throw Object.assign(new Error(`Could not read the certificate (${e.code || e.message})`), { status: 502 }); });
  if (!fp || String(fp).toUpperCase() !== c.fp) throw Object.assign(new Error('The certificate is not the one you were shown. Look at it again before trusting it.'), { status: 409 });
  item.tlsPin = { fp: c.fp, pem: c.pem, host: t.host, port: t.port, subject: c.subject, issuer: c.issuer, validTo: c.validTo, at: Date.now() };
  return item.tlsPin;
}
