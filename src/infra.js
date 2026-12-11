import { fetchFor, pinOf } from './tls-trust.js';
import { apiInfo } from './cloud.js';
// The map of the person's infrastructure: devices, servers, VMs, websites and the links between them.
// Things are added by hand, or proposed by an agent as "is this right?" cards that the person confirms.
// No passwords live here: an item only names the vault secret that gives access to it.
import { readFileSync, writeFileSync, renameSync, existsSync, chmodSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import path from 'node:path';
import { byId as libraryEntry } from './library.js';
import { loadJson } from './safefile.js';

export const TYPES = {
  router: 'Router or firewall', switch: 'Switch or access point', proxmox: 'Proxmox or hypervisor', server: 'Server or computer', vm: 'Virtual machine',
  container: 'Container', pi: 'Raspberry Pi or small board', nas: 'NAS or storage', website: 'Website', service: 'Service or app', database: 'Database',
  cloud: 'Cloud or hosting account', device: 'Smart home or other device', other: 'Other',
};
const HISTORY_MAX = 400;   // changes kept per device (each outage is two)
const DAY = 86400000;
const PORTS = { proxmox: 8006, server: 22, vm: 22, pi: 22, nas: 22, router: 443, container: 22 };
const err = (status, message) => Object.assign(new Error(message), { status });
const clean = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);

export class Infra {
  constructor(file) {
    this.file = file; this.items = [];
    this.items = loadJson(file, { items: [] })?.items || [];
  }
  _save() {
    mkdirSync(path.dirname(this.file), { recursive: true, mode: 0o700 });
    const tmp = this.file + '.tmp'; writeFileSync(tmp, JSON.stringify({ v: 1, items: this.items }), { mode: 0o600 }); renameSync(tmp, this.file);
    try { chmodSync(this.file, 0o600); } catch { /* best effort */ }
  }
  get(id) { return this.items.find((i) => i.id === id); }
  byName(name) { const n = String(name || '').trim().toLowerCase(); return n ? this.items.find((i) => i.name.toLowerCase() === n) : undefined; }
  view() { return this.items; }

  _fields(b, cur = {}) {
    const o = {};
    if (b.name !== undefined || !cur.id) { o.name = clean(b.name, 60); if (!o.name) throw err(400, 'Give it a name'); }
    if (b.type !== undefined || !cur.id) { o.type = TYPES[b.type] ? b.type : 'other'; }
    if (b.address !== undefined) {
      o.address = clean(b.address, 253);
      if (/\s/.test(o.address) || /^[a-z]+:\/\//i.test(o.address)) throw err(400, 'The address is a name or IP like 10.0.0.5 or nas.local (put web links in the Web address box)');
    }
    if (b.port !== undefined) { const p = b.port === '' || b.port === null ? 0 : Number(b.port); if (!Number.isInteger(p) || p < 0 || p > 65535) throw err(400, 'The port must be a number from 1 to 65535'); o.port = p; }
    if (b.url !== undefined) { o.url = clean(b.url, 500); if (o.url && !/^https?:\/\/[^\s]+$/i.test(o.url)) throw err(400, 'The web address must start with http:// or https://'); }
    for (const [k, n] of [['notes', 1000], ['via', 10], ['secret', 80], ['location', 200], ['os', 80]]) if (b[k] !== undefined) o[k] = clean(b[k], n);
    if (b.parentId !== undefined) {
      const pid = b.parentId || '';
      if (pid && !this.get(pid)) throw err(400, 'The place it runs on does not exist');
      if (pid && cur.id) { for (let x = this.get(pid); x; x = this.get(x.parentId)) if (x.id === cur.id) throw err(400, 'That would make it run on itself'); }
      if (pid === cur.id && pid) throw err(400, 'That would make it run on itself');
      o.parentId = pid;
    }
    if (b.lib !== undefined) o.lib = libraryEntry(b.lib) ? String(b.lib) : '';
    if (b.autoTrouble !== undefined) o.autoTrouble = !!b.autoTrouble;   // troubleshoot by itself when it goes down
    if (b.links !== undefined) {
      o.links = [].concat(b.links || []).filter((l) => l && this.get(l.to) && l.to !== cur.id).slice(0, 30).map((l) => ({ to: String(l.to), label: clean(l.label, 40) }));
    }
    return o;
  }
  add(b, { proposed = false, by = '' } = {}) {
    const o = this._fields(b);
    if (this.byName(o.name)) throw err(409, `You already have "${o.name}"`);
    const it = { id: randomUUID().slice(0, 8), address: '', port: 0, url: '', notes: '', secret: '', location: '', os: '', parentId: '', links: [], ...o, state: proposed ? 'proposed' : 'confirmed', createdAt: Date.now() };
    if (it.type === 'website' && it.autoTrouble === undefined) it.autoTrouble = true;   // a website that goes down is looked into straight away
    if (proposed) { it.by = clean(by, 60); it.why = clean(b.why, 300); it.question = clean(b.question, 300); }
    this.items.push(it); this._save(); return it;
  }
  update(id, b) {
    const it = this.get(id); if (!it) throw err(404, 'No such item');
    const o = this._fields(b, it);
    if (o.name && o.name.toLowerCase() !== it.name.toLowerCase() && this.byName(o.name)) throw err(409, `You already have "${o.name}"`);
    Object.assign(it, o);
    if (it.tlsPin && !pinOf(it)) delete it.tlsPin;   // a trusted certificate belongs to one address; a new address must be trusted again
    this._save(); return it;
  }
  remove(id) {
    if (!this.get(id)) throw err(404, 'No such item');
    this.items = this.items.filter((i) => i.id !== id);
    for (const i of this.items) { if (i.parentId === id) i.parentId = ''; i.links = (i.links || []).filter((l) => l.to !== id); }
    this._save();
  }
  // "Is this right?" answers
  confirm(id, ok) {
    const it = this.get(id); if (!it) throw err(404, 'No such item');
    if (!ok) { this.remove(id); return null; }
    it.state = 'confirmed'; delete it.why; this._save(); return it;
  }
  answer(id, text) {
    const it = this.get(id); if (!it) throw err(404, 'No such item');
    const a = clean(text, 600); if (!a) throw err(400, 'Type an answer first');
    it.notes = [it.notes, `${it.question ? it.question + ' ' : ''}${a}`].filter(Boolean).join('\n').slice(0, 1000); delete it.question; this._save(); return it;
  }

  // An agent proposes things; nothing is trusted until the person confirms it.
  propose(by, list) {
    const added = [], notes = [];
    const raw = [].concat(list || []).slice(0, 20);
    for (const x of raw) {
      try {
        if (!x || !String(x.name || '').trim()) { notes.push('An apiary-infra item needs a "name".'); continue; }
        const ex = this.byName(x.name);
        if (ex) {   // already known: only a question or a detail can be added, never overwritten
          if (ex.state === 'proposed') continue;
          if (x.question && !ex.question) { ex.question = clean(x.question, 300); this._save(); added.push(ex); }
          continue;
        }
        const parent = x.hostedOn ? this.byName(x.hostedOn) : null;
        if (x.hostedOn && !parent) notes.push(`"${x.hostedOn}" is not in the map yet, so "${x.name}" was added without a place to run on. Add it first, or in the same block before this item.`);
        const it = this.add({ name: x.name, type: x.type, address: x.address && !/\s|:\/\//.test(String(x.address)) ? x.address : undefined, url: /^https?:\/\//i.test(x.url || '') ? x.url : undefined, notes: x.notes, os: x.os, location: x.location, parentId: parent?.id || '', why: x.why, question: x.question }, { proposed: true, by });
        for (const n of [].concat(x.connectsTo || [])) { const t = this.byName(typeof n === 'string' ? n : n?.to); if (t && t.id !== it.id) (it.links ||= []).push({ to: t.id, label: clean(typeof n === 'string' ? '' : n?.label, 40) }); }
        this._save(); added.push(it);
      } catch (e) { notes.push(`Could not add "${x?.name}": ${e.message}`); }
    }
    return { added, notes };
  }

  // Can it be reached right now? A website gets a web request, anything else a quick connection to its port.
  async test(id, { notify = true } = {}) {
    const it = this.get(id); if (!it) throw err(404, 'No such item');
    const t0 = Date.now(); let ok = false, detail = '';
    try {
      if (it.url && (it.type === 'website' || it.type === 'service' || !it.address)) {
        const r = await fetchFor(it)(it.url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(8000) });
        ok = r.status < 500; detail = `Answered with HTTP ${r.status}${pinOf(it) ? ' (trusted certificate)' : ''}`;
        r.body?.cancel?.().catch(() => {});
      } else if (it.address) {
        const port = it.port || PORTS[it.type] || 22;
        await new Promise((res, rej) => { const s = net.connect({ host: it.address, port, timeout: 5000 }); s.once('connect', () => { s.destroy(); res(); }); s.once('timeout', () => { s.destroy(); rej(new Error('No answer (timed out)')); }); s.once('error', rej); });
        ok = true; detail = `Port ${port} is open`;
      } else throw new Error('Add an address or a web address first');
    } catch (e) { detail = explainFetch(e); }
    const prev = it.status, at = Date.now();
    it.status = { ok, detail, at, ms: at - t0, since: prev && prev.ok === ok && prev.since ? prev.since : at };
    this.record(it, notify ? prev?.ok : undefined); this._save();
    return it;
  }
  // Device history: every change between working and not working, with when and why. A later check of the same test
  // (for example the login check after the port check) replaces the entry rather than adding a flap.
  record(it, wasOk = undefined) {
    const s = it.status; if (!s) return;
    const h = (it.history ||= []), last = h[h.length - 1];
    if (last && last.at === s.at) { last.ok = s.ok; last.d = String(s.detail || '').slice(0, 160); if (h.length > 1 && h[h.length - 2].ok === last.ok) h.pop(); }
    else if (!last || last.ok !== s.ok) h.push({ at: s.at, ok: s.ok, d: String(s.detail || '').slice(0, 160) });
    if (h.length > HISTORY_MAX) h.splice(0, h.length - HISTORY_MAX);
    if (wasOk !== undefined && wasOk !== s.ok) try { this.onChange?.(it, wasOk); } catch { /* listeners must not break a test */ }
  }
  // Short text for an agent: what is already on the map.
  summary() {
    if (!this.items.length) return '';
    const nm = (id) => this.get(id)?.name;
    const unifi = (i) => { const a = apiInfo(i.lib); if (!a || i.via !== 'token' || !i.secret || !i.address) return ''; const sch = (i.url || '').startsWith('http://') ? 'http' : 'https'; return ` [Official ${a.name} API, read it first and change nothing without asking: ${sch}://${i.address}${i.port ? ':' + i.port : ''}${a.base} with ${a.how}; the key is in its login "${i.secret}" (ask to use it); the certificate is often self-signed]`; };
    const mcp = (i) => { const e = i.lib && libraryEntry(i.lib); return e?.mcp && i.secret ? ` [MCP connector "${e.mcp.name}": ask to use its login "${i.secret}" and its tools appear on your next turn]` : ''; };
    return this.items.filter((i) => i.state !== 'proposed').map((i) => `- ${i.name} (${TYPES[i.type] || i.type})${i.address ? ' ' + i.address : ''}${mcp(i)}${unifi(i)}${i.parentId ? ` runs on ${nm(i.parentId)}` : ''}${(i.links || []).length ? ` connects to ${i.links.map((l) => nm(l.to)).join(', ')}` : ''}${i.secret ? ` [vault: ${i.secret}]` : ''}`).join('\n');
  }
}

// What the history says, for the page: each outage (start, end, how long, why), and for each of the last `days` days how
// much of the time it was working. Days before Apiary started watching the device have no figure (null).
// A failed request in plain words: the cause code is what matters ("fetch failed" says nothing).
export function explainFetch(e) {
  const c = e.cause?.code || e.code || '';
  const W = { ENOTFOUND: 'The name could not be found', ECONNREFUSED: 'Connection refused', ETIMEDOUT: 'No answer (timed out)', ECONNRESET: 'The connection was cut off', EHOSTUNREACH: 'The address cannot be reached', CERT_HAS_EXPIRED: 'The security certificate has expired', ERR_TLS_CERT_ALTNAME_INVALID: 'The security certificate is for another name', DEPTH_ZERO_SELF_SIGNED_CERT: 'The security certificate is self-signed. If this is your own device, open Update and tick Trust this device\'s own certificate.', SELF_SIGNED_CERT_IN_CHAIN: 'The security certificate is not trusted. If this is your own device, open Update and tick Trust this device\'s own certificate.', UNABLE_TO_VERIFY_LEAF_SIGNATURE: 'The security certificate cannot be verified. If this is your own device, open Update and tick Trust this device\'s own certificate.', UNABLE_TO_GET_ISSUER_CERT_LOCALLY: 'The security certificate is from an unknown issuer. If this is your own device, open Update and tick Trust this device\'s own certificate.', CERT_PIN_MISMATCH: 'The certificate changed since you trusted it. If you renewed it yourself, open Update and trust the new one; otherwise something may be in the way.' };
  if (W[c]) return W[c];
  if (e.name === 'TimeoutError' || e.name === 'AbortError') return 'No answer within 8 seconds';
  return c ? `${e.message} (${c})` : e.message;
}
export function historyView(it, now = Date.now(), days = 14) {
  const h = it.history || [], outages = [];
  for (let i = 0; i < h.length; i++) if (!h[i].ok) { const end = h.slice(i + 1).find((x) => x.ok); outages.push({ from: h[i].at, to: end ? end.at : null, ms: (end ? end.at : now) - h[i].at, why: h[i].cause || h[i].d || '', test: h[i].cause ? h[i].d || '' : '' }); }
  const start0 = new Date(now); start0.setHours(0, 0, 0, 0);
  const first = h[0]?.at;
  const upAt = (t) => { let ok = null; for (const x of h) { if (x.at > t) break; ok = x.ok; } return ok; };
  const out = [];
  for (let k = days - 1; k >= 0; k--) {
    const from = start0.getTime() - k * DAY, to = Math.min(from + DAY, now);
    if (!first || to <= first) { out.push({ day: from, up: null }); continue; }
    const a = Math.max(from, first); let down = 0, cur = upAt(a), t = a;
    for (const x of h) { if (x.at <= a || x.at >= to) continue; if (cur === false) down += x.at - t; cur = x.ok; t = x.at; }
    if (cur === false) down += to - t;
    out.push({ day: from, up: Math.round((1 - down / Math.max(1, to - a)) * 1000) / 10 });
  }
  const since30 = now - 30 * DAY, recent = outages.filter((o) => (o.to || now) > since30);
  return { outages: outages.slice(-50).reverse(), days: out, last30: { count: recent.length, downMs: recent.reduce((s, o) => s + Math.min(o.ms, (o.to || now) - since30), 0) }, watchingSince: first || null };
}

