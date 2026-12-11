import { createSocket } from 'node:dgram';
import { createServer, isIP } from 'node:net';

const MAX_LINE = 8192;
const MAX_EVENTS = 3000;
const MINUTE = 60000;

const unescape = (v) => String(v || '').replace(/\\([|\\=])/g, '$1');

export function parseUnifiCef(line) {
  const match = /(?:^|\s)CEF:([01])\|((?:\\.|[^|\\])*)\|((?:\\.|[^|\\])*)\|((?:\\.|[^|\\])*)\|((?:\\.|[^|\\])*)\|((?:\\.|[^|\\])*)\|(\d{1,2})\|(.*)$/.exec(line);
  if (!match || !/^(?:Ubiquiti|UniFi)$/i.test(match[2]) || !/^UniFi(?: Network)?$/i.test(match[3]) || Number(match[7]) > 10) return null;
  const fields = Object.create(null);
  const extension = match[8];
  const keys = [...extension.matchAll(/(?:^| )([A-Za-z][A-Za-z0-9]*)=/g)];
  for (const [i, key] of keys.entries()) {
    fields[key[1]] = extension.slice(key.index + key[0].length, keys[i+1]?.index ?? extension.length).trim();
  }
  const name = match[6];
  const blocked = /^(?:block(?:ed)?|drop(?:ped)?|deny|denied)$/i.test(fields.act || '') || /\bblocked\b/i.test(name);
  let kind;
  if (/\b(?:intrusion|IPS|IDS|threat detected|threat blocked)\b/i.test(name + ' ' + (fields.cat || ''))) kind = blocked ? 'threat-blocked' : 'threat-detected';
  else if (/\b(?:admin|administrator)\b/i.test(name) && /\b(?:login|sign.in|authentication)\b/i.test(name) && /\b(?:failed|failure|denied)\b/i.test(name)) kind = 'admin-login-failed';
  else if (blocked) kind = 'connection-blocked';
  else if (/^unknown client (?:connected|detected)$/i.test(name)) kind = 'unknown-client';
  else kind = 'activity';
  // Select structured fields only. Event names and raw extension values can
  // contain attacker-controlled text or credentials. The one exception is the gateway's own threat signature name
  // (for example "ET SCAN Nmap Scripting Engine"), kept for threats only, cut short and limited to plain characters.
  const port = (v) => { const n = Number(v); return Number.isInteger(n) && n > 0 && n < 65536 ? n : null; };
  const out = { kind, severity: Number(match[7]), src: isIP(fields.src) ? fields.src : null, dst: isIP(fields.dst) ? fields.dst : null };
  const dpt = port(fields.dpt), proto = /^(?:tcp|udp|icmp|icmpv6|gre|esp)$/i.test(fields.proto || '') ? fields.proto.toLowerCase() : null;
  if (dpt) out.dpt = dpt;
  if (proto) out.proto = proto;
  if (kind.startsWith('threat-')) { const sig = unescape(name).replace(/[^A-Za-z0-9 .:_/()-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 100); if (sig && !/^(?:intrusion|threat)(?: detected| blocked| and| prevented)+$/i.test(sig)) out.sig = sig; }
  return out;
}

export class UniFiLog {
  constructor(store, { retentionDays = 7, unknownClients = false, notify = () => {}, now = Date.now } = {}) {
    this.store = store;
    this.retentionDays = retentionDays;
    this.unknownClients = unknownClients;
    this.notify = notify;
    this.now = now;
  }

  prune() {
    const cutoff = this.now() - this.retentionDays * 86400000;
    const state = this.store.data.unifiSecurity ||= { events: [], lastAlert: 0 };
    if (state.events.some(event => event.at < cutoff)) {
      state.events = state.events.filter(event => event.at >= cutoff);
      this.store.save();
    }
    return state;
  }

  ingest(line) {
    if (Buffer.byteLength(line) > MAX_LINE) return;
    const parsed = parseUnifiCef(line);
    if (!parsed) return;
    const state = this.prune(), at = this.now();
    const event = { ...parsed, at };
    state.events.push(event);
    if (state.events.length > MAX_EVENTS) state.events.shift();
    this.store.save();

    const threshold = { 'connection-blocked': 10, 'admin-login-failed': 5 }[event.kind];
    const recent = event.src ? state.events.filter(other => other.src === event.src && other.at >= at - MINUTE) : [];
    const burst = threshold && event.src && recent.filter(other => other.kind === event.kind).length === threshold;
    // A port scan: one source touching many ports, or many machines, within a minute.
    const ports = new Set(recent.filter(o => o.dpt).map(o => o.dpt)), hosts = new Set(recent.filter(o => o.dst).map(o => o.dst));
    const scan = event.src && (ports.size >= 15 || hosts.size >= 10);
    const kind = scan && !event.kind.startsWith('threat-') ? 'port-scan' : event.kind;
    const noteworthy = event.kind.startsWith('threat-') || burst || scan || (event.kind === 'unknown-client' && this.unknownClients);
    if (!noteworthy) return;
    // One alert per kind of attack and source every 15 minutes, and never more than 12 an hour, so an attack cannot flood Telegram.
    const keyOf = `${kind}|${event.src || ''}`;
    state.alerts = (state.alerts || []).filter(a => a.at >= at - 3600000);
    if (state.alerts.some(a => a.key === keyOf && a.at >= at - 15 * MINUTE) || state.alerts.length >= 12) return;
    if (state.lastAlert && at - state.lastAlert < 5 * MINUTE && state.alerts.some(a => a.key === keyOf)) return;
    state.alerts.push({ key: keyOf, at }); state.lastAlert = at; this.store.save();
    const count = event.src ? state.events.filter(o => o.src === event.src && o.at >= at - 10 * MINUTE).length : 1;
    this.notify({ ...event, kind, count, ports: ports.size, hosts: hosts.size });
  }

  search({ from = 0, to = this.now(), src, dst, ip, kind, severity = 0, limit = 100 } = {}) {
    return this.prune().events.filter(event => event.at >= from && event.at <= to && event.severity >= severity &&
      (!src || event.src === src) && (!dst || event.dst === dst) && (!ip || event.src === ip || event.dst === ip) &&
      (!kind || (kind === 'threat' ? event.kind.startsWith('threat-') : event.kind === kind))).slice(-limit).reverse();
  }

  // Counts for a period: by kind, and the sources seen most.
  summary({ from = this.now() - 86400000 } = {}) {
    const list = this.prune().events.filter(e => e.at >= from), byKind = {}, bySrc = {};
    for (const e of list) { byKind[e.kind] = (byKind[e.kind] || 0) + 1; if (e.src && e.kind !== 'activity') bySrc[e.src] = (bySrc[e.src] || 0) + 1; }
    const all = this.store.data.unifiSecurity?.events || [];
    return { total: list.length, byKind, topSources: Object.entries(bySrc).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([ip, count]) => ({ ip, count })), lastEventAt: all.at(-1)?.at || null, stored: all.length };
  }
}

export function uniFiLogConfig(env) {
  if (!env.APIARY_UNIFI_LOG_BIND && !env.APIARY_UNIFI_LOG_SOURCE) return null;
  const bind = env.APIARY_UNIFI_LOG_BIND;
  const source = env.APIARY_UNIFI_LOG_SOURCE;
  const isLan = ip => isIP(ip) === 4 && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
  if (!isLan(bind) || !isLan(source)) throw Error('UniFi logging requires explicit private IPv4 listener and gateway addresses');
  const port = Number(env.APIARY_UNIFI_LOG_PORT || 5514);
  const retentionDays = Number(env.APIARY_UNIFI_LOG_RETENTION_DAYS || 7);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw Error('Invalid UniFi log port');
  if (!Number.isInteger(retentionDays) || retentionDays < 1 || retentionDays > 30) throw Error('Invalid UniFi log retention');
  return { bind, source, port, retentionDays, unknownClients: env.APIARY_UNIFI_LOG_UNKNOWN_CLIENTS === '1' };
}

export async function listenUniFiLog({ bind, source, port }, ingest) {
  let windowAt = Date.now(), input = 0;
  const receive = (line) => {
    const now = Date.now();
    if (now - windowAt >= 1000) { windowAt = now; input = 0; }
    if (++input <= 100 && line.length <= MAX_LINE) ingest(line.toString('utf8'));
  };
  const udp = createSocket('udp4');
  const sockets = new Set();
  const tcp = createServer(socket => {
    if (socket.remoteAddress !== source || sockets.size >= 16) return socket.destroy();
    sockets.add(socket);
    socket.setTimeout(30000, () => socket.destroy());
    socket.on('error', () => socket.destroy());
    socket.on('close', () => sockets.delete(socket));
    let pending = Buffer.alloc(0);
    socket.on('data', chunk => {
      const data = Buffer.concat([pending, chunk]);
      let start = 0;
      for (let end; (end = data.indexOf(10, start)) !== -1; start = end + 1) {
        if (end - start > MAX_LINE) return socket.destroy();
        receive(data.subarray(start, end));
      }
      pending = Buffer.from(data.subarray(start));
      if (pending.length > MAX_LINE) socket.destroy();
    });
  });
  const close = () => {
    for (const socket of sockets) socket.destroy();
    if (tcp.listening) tcp.close();
    try { udp.close(); } catch { /* socket already closed */ }
  };
  udp.on('message', (message, peer) => { if (peer.address === source) receive(message); });
  const results = await Promise.allSettled([
    new Promise((resolve, reject) => { udp.once('error', reject); udp.bind(port, bind, resolve); }),
    new Promise((resolve, reject) => { tcp.once('error', reject); tcp.listen(port, bind, resolve); }),
  ]);
  const failed = results.find(result => result.status === 'rejected');
  if (failed) { close(); throw failed.reason; }
  udp.on('error', close);
  tcp.on('error', close);
  return close;
}
