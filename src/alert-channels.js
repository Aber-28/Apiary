import { connect } from 'node:tls';
import { createInterface } from 'node:readline';

const minute = 60000;
const mailbox = value => typeof value === 'string' && /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/.test(value);

export function alertChannelConfig(raw) {
  if (!raw) return [];
  let channels;
  try { channels = JSON.parse(raw); } catch { throw Error('Alert channels must be a JSON list'); }
  if (!Array.isArray(channels) || channels.length > 3) throw Error('Configure up to three alert channels');
  const seen = new Set();
  return channels.map(entry => {
    const { type, secret, host, port = 465, from, to } = entry || {};
    if (!['slack','discord','smtp'].includes(type) || seen.has(type) || typeof secret !== 'string' || !secret.trim()) throw Error('Choose a unique alert channel and a vault credential');
    seen.add(type);
    if (type !== 'smtp') return { type, secret };
    if (typeof host !== 'string' || !/^[a-zA-Z0-9.-]{1,253}$/.test(host) || !host.includes('.') ||
        !Number.isSafeInteger(port) || port < 1 || port > 65535 || !mailbox(from) || !mailbox(to))
      throw Error('SMTP requires a host, implicit TLS port and valid sender and recipient addresses');
    return { type, secret, host, port, from, to };
  });
}

export function webhookTarget(type, input) {
  const url = new URL(input);
  const routes = {
    slack: ['hooks.slack.com', /^\/services\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+$/],
    discord: ['discord.com', /^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/],
  };
  if (!routes[type] || url.protocol !== 'https:' || url.host !== routes[type][0] ||
      !routes[type][1].test(url.pathname) || url.username || url.password || url.search || url.hash)
    throw Error('Use an official incoming webhook URL');
  return url;
}

export async function sendSmtp(channel, username, password, message, connectTls = connect) {
  if (!mailbox(channel.from) || !mailbox(channel.to) || /[\u0000\r\n]/.test(username + password))
    throw Error('Invalid SMTP envelope or credential');
  const socket = connectTls({ host:channel.host, port:channel.port, servername:channel.host, rejectUnauthorized:true });
  socket.setTimeout(10000, () => socket.destroy(Error('SMTP timed out')));
  const deadline = setTimeout(() => socket.destroy(Error('SMTP deadline exceeded')),15000);
  const lines = createInterface({ input:socket, crlfDelay:Infinity, terminal:false });
  const reader = lines[Symbol.asyncIterator]();
  async function expect(codes) {
    for (let count = 0; count < 50; count++) {
      const row = await reader.next();
      const match = row.done ? null : /^(\d{3})([- ])/.exec(row.value);
      if (!match || !codes.includes(Number(match[1]))) throw Error('SMTP command was refused');
      if (match[2] === ' ') return;
    }
    throw Error('SMTP response exceeds line limit');
  }
  async function command(text, codes) {
    socket.write(text + '\r\n');
    await expect(codes);
  }
  try {
    await expect([220]);
    await command('EHLO apiary.local',[250]);
    const auth = Buffer.from('\0' + username + '\0' + password).toString('base64');
    await command('AUTH PLAIN ' + auth,[235]);
    await command('MAIL FROM:<' + channel.from + '>',[250]);
    await command('RCPT TO:<' + channel.to + '>',[250,251]);
    await command('DATA',[354]);
    const body = message.replace(/\r?\n/g,'\r\n').replace(/^\./gm,'..');
    await command(`From: ${channel.from}\r\nTo: ${channel.to}\r\nSubject: Apiary alert\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n.`,[250]);
    socket.end('QUIT\r\n');
  } finally {
    clearTimeout(deadline);
    lines.close();
    socket.destroy();
  }
}

export function startAlertChannels(engine, channels, { fetchImpl = fetch, smtp = sendSmtp, now = Date.now } = {}) {
  const emitted = new Map();
  const window = new Map();
  const notify = async ({ ticket, kind }) => {
    if (!ticket || !Number.isSafeInteger(ticket.num) || !['opened','needs-you','solved'].includes(kind) || !engine.vault.unlocked) return;
    const at = now();
    for (const [key, stamp] of emitted) if (at - stamp >= 5 * minute) emitted.delete(key);
    const code = 'TK-' + String(ticket.num).padStart(4,'0');
    const status = { opened:'opened', 'needs-you':'needs review', solved:'resolved' }[kind];
    const message = 'Apiary ticket ' + code + ' ' + status + '. Open Apiary to view the details.';
    await Promise.all(channels.map(async channel => {
      const key = [channel.type,code,kind].join(':');
      const times = (window.get(channel.type) || []).filter(stamp => at - stamp < minute);
      if (emitted.has(key) || times.length >= 5) return;
      const secret = engine.vault.byName(channel.secret);
      const value = secret && engine.vault.value(secret.id);
      if (!value) return;
      emitted.set(key,at);
      window.set(channel.type,[...times,at]);
      try {
        if (channel.type === 'smtp') {
          await smtp(channel,engine.vault.user(secret.id),value,message);
        } else {
          const url = webhookTarget(channel.type,value);
          const body = channel.type === 'slack' ? { text:message } : { content:message, allowed_mentions:{ parse:[] } };
          const response = await fetchImpl(url,{ method:'POST', headers:{ 'content-type':'application/json' },
            body:JSON.stringify(body), redirect:'error', signal:AbortSignal.timeout(8000) });
          await response.body?.cancel();
          if (!response.ok) throw Error('Webhook delivery failed');
        }
      } catch {
        engine.audit.add('notifications',{ actor:'Apiary', action:'alert delivery failed', detail:channel.type });
      }
    }));
  };
  const dispatch = event => void notify(event).catch(() => {
    engine.audit.add('notifications',{ actor:'Apiary', action:'alert processing failed' });
  });
  engine.on('ticket',dispatch);
  return () => engine.off('ticket',dispatch);
}
