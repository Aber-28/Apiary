// Telegram: short messages to your own Telegram bot chat when something needs you, and (if you turn on two-way)
// a way to answer from there: talk to your CEO, reply to a support ticket, list what is open.
// Secrets are never sent (everything goes through the vault's redaction). The bot token is kept in the secrets vault.
// Only the one chat you linked is ever answered; anyone else who finds the bot is ignored.
import crypto from 'node:crypto';
import { NO_ACTIVE_TASK_RUN } from './engine/unblock.js';

const API = () => (process.env.APIARY_TELEGRAM_API || 'https://api.telegram.org').replace(/\/$/, '');
const err = (status, message) => Object.assign(new Error(message), { status });
export const TOKEN_NAME = 'Telegram bot token';
const DEFAULTS = { enabled: false, chatId: '', twoWay: false, events: { approvals: true, health: true, tasks: true, tickets: true }, longTaskMinutes: 10 };
const HELP = 'Commands:\n/status: what is going on\n/tickets: open support tickets\n/down: devices that are not answering\n/new: start a new task with your next message\n/help: this list\n\nAnything else you write goes to your CEO, and the answer comes back here. An answer to a question, or a quick follow-up, stays in the same task; something new opens a new one. Reply to a ticket message to answer that ticket.';
const clip = (t, n = 220) => String(t).replace(/\s+/g, ' ').trim().slice(0, n);
// Keeps the layout of a message: each bullet and numbered step on its own line, blank lines between parts, nothing squashed into one paragraph.
export function tgText(t, max = 1500) {
  let x = String(t ?? '').replace(/\r\n?/g, '\n');
  if ((x.match(/\s•\s/g) || []).length >= 2) x = x.replace(/[ \t]+•[ \t]+/g, '\n• ');   // bullets run together on one line
  x = x.split('\n').map((l) => l.replace(/[ \t]+$/g, '').replace(/^(\s*)[-*]\s+/, '$1• ').replace(/^\s*•\s*/, '• ')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  if (x.length > max) { const cut = x.slice(0, max), nl = cut.lastIndexOf('\n'); x = (nl > max * 0.6 ? cut.slice(0, nl) : cut.replace(/\s+\S*$/, '')).trimEnd() + '…'; }
  return x;
}
// Telegram HTML: escape everything, then turn **bold**, `code` and fenced code into tags. Anything unmatched stays as plain text.
export function tgHtml(t) {
  const esc = (v) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc(String(t)).replace(/```[\w+#.-]*\n?([\s\S]*?)```/g, (_, c) => `<pre>${c.replace(/\n$/, '')}</pre>`).replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
}
const body = (chat, text, extra = {}) => ({ chat_id: chat, text: tgHtml(text), parse_mode: 'HTML', disable_web_page_preview: true, ...extra });

const DAY = 86400000;
export class Telegram {
  constructor(engine) {
    this.engine = engine; this.sent = []; this.recent = new Map(); this.told = new Set(); this.offset = 0; this.linking = null; this.polling = false; this.lastError = ''; this.lastOk = 0; this.workStart = new Map();
    engine.on?.('event', (ev) => this._onEvent(ev));
    engine.on?.('health-new', (i) => this._health(i));
    engine.on?.('task-done', (d) => this._taskDone(d));
    engine.on?.('ticket', (d) => this._ticket(d));
  }
  get st() { return (this.engine.store.data.settings.telegram ||= {}); }
  get config() { const c = { ...DEFAULTS, ...this.st, events: { ...DEFAULTS.events, ...(this.st.events || {}) } }; return c; }
  get hasToken() { const v = this.engine.vault; return !!(v.exists && v.list().some((x) => x.name === TOKEN_NAME)); }
  get status() { const c = this.config; return { enabled: c.enabled, linked: !!c.chatId, hasToken: this.hasToken, vaultLocked: this.engine.vault.exists && !this.engine.vault.unlocked, lastError: this.lastError, lastOk: this.lastOk, linking: this.linking ? { code: this.linking.code, until: this.linking.until } : null }; }
  _token() {
    const v = this.engine.vault;
    if (!v.exists || !v.unlocked) return '';
    const it = v.byName(TOKEN_NAME); return it ? v.value(it.id) || '' : '';
  }
  setConfig(b = {}) {
    const c = this.config, st = this.st;
    if (b.token !== undefined && String(b.token).trim()) {
      const t = String(b.token).trim();
      if (!/^\d{5,}:[\w-]{20,}$/.test(t)) throw err(400, 'That does not look like a bot token. It looks like 123456789:ABCdef... and comes from @BotFather.');
      const v = this.engine.vault;
      if (!v.exists) throw err(409, 'Create the secrets vault first (Settings > Secrets vault). The bot token is stored there, encrypted.');
      if (!v.unlocked) throw err(409, 'Unlock the secrets vault first, so the bot token can be saved in it.');
      const it = v.byName(TOKEN_NAME);
      if (it) v.update(it.id, { value: t }); else v.add(TOKEN_NAME, t, 'Telegram bot for Apiary alerts', '', { type: 'token' });
      this.offset = 0;
    }
    if (b.enabled !== undefined) st.enabled = !!b.enabled;
    if (b.events && typeof b.events === 'object') st.events = { ...c.events, ...Object.fromEntries(['approvals', 'health', 'tasks', 'tickets'].filter((k) => k in b.events).map((k) => [k, !!b.events[k]])) };
    if (b.twoWay !== undefined) { st.twoWay = !!b.twoWay; this.engine.audit?.add('system', { actor: 'You', action: `turned two-way Telegram ${st.twoWay ? 'on' : 'off'}` }); }
    if (b.longTaskMinutes !== undefined) { const n = Math.round(Number(b.longTaskMinutes)); if (!(n >= 1 && n <= 600)) throw err(400, 'Long task time must be between 1 and 600 minutes'); st.longTaskMinutes = n; }
    if (st.enabled && !this.hasToken) throw err(400, 'Add the bot token first.');
    this.engine.store.save();
    this.poll();
    return this.status;
  }
  async _call(method, body = {}, timeoutMs = 15000) {
    const token = this._token(); if (!token) throw err(409, this.engine.vault.exists && !this.engine.vault.unlocked ? 'The secrets vault is locked, so the bot token cannot be read.' : 'No bot token saved.');
    const r = await fetch(`${API()}/bot${token}/${method}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.ok === false) throw err(502, `Telegram said: ${j.description || 'HTTP ' + r.status}`);
    return j.result;
  }
  // Sends one alert to the linked chat. Remembered across restarts: sent, again after 24 h, again after 48 h more, then never. Capped (30 an hour).
  async alert(text, { force = false, markup = null, onSent = null } = {}) {
    const c = this.config;
    if (!force && (!c.enabled || !c.chatId)) return false;
    if (!c.chatId) throw err(409, 'No chat is linked yet.');
    text = tgText(this.engine._redact(text));
    const now = Date.now();
    // Remembered on disk, so a restart never repeats an alert: the same alert may come again after 24 hours,
    // once more after a further 48 hours, and then never. Test alerts are not counted.
    const key = crypto.createHash('sha1').update(text).digest('hex').slice(0, 20), seen = (this.engine.store.data.telegramSent ||= {});
    if (!force) {
      const r = seen[key];
      if (r && now - r.t < (r.n === 1 ? DAY : r.n === 2 ? 2 * DAY : Infinity)) return false;
      this.sent = this.sent.filter((t) => t > now - 3600000); if (this.sent.length >= 30) return false;
      seen[key] = { n: (r?.n || 0) + 1, t: now };
      for (const [k, v] of Object.entries(seen)) if (now - v.t > 90 * DAY) delete seen[k];
      this.engine.store.save();
    }
    this.sent.push(now);
    try { const extra = markup ? { reply_markup: markup } : {}, sent = await this._call('sendMessage', body(c.chatId, text, extra)).catch(() => this._call('sendMessage', { chat_id: c.chatId, text, disable_web_page_preview: true, ...extra })); try { onSent?.(sent, text); } catch { /* bookkeeping only */ } this.lastOk = now; this.lastError = ''; this.engine.audit?.add('system', { actor: 'Apiary', action: 'sent a Telegram alert', detail: clip(text, 120) }); return true; }
    catch (e) { this.lastError = e.message; return false; }
  }
  async test() { await this.alert('✅ Apiary can reach you here. This is a test alert.', { force: true }); if (this.lastError) throw err(502, this.lastError); return { ok: true }; }
  _onEvent(ev) {
    // Answered somewhere else (the Approvals page, a chat button, a rule, a stop): take the buttons off the Telegram message and say so.
    if (ev.type === 'approval' && ev.approval && ev.approval.status !== 'pending') return this._settled(ev.approval);
    if (ev.type !== 'approval' || ev.approval?.status !== 'pending' || !this.config.events.approvals) return;
    const a = ev.approval, p = this.engine.agents[a.agentId];
    const seen = (this.engine.store.data.telegramSent ||= {}), tk = 'ap:' + a.id;   // one message per approval, even across restarts
    if (seen[tk]) return; seen[tk] = { n: 3, t: Date.now() };
    // A new secret's value is typed in Apiary, never in a chat, so that request can only be denied here.
    const secret = a.kind === 'newsecret' || a.kind === 'pickSecret';
    const row = secret ? [{ text: '⛔ Deny', callback_data: `ap:${a.id}:d` }] : [{ text: '✅ Approve', callback_data: `ap:${a.id}:a` }, { text: '⛔ Deny', callback_data: `ap:${a.id}:d` }];
    const extra = secret ? (a.kind === 'pickSecret' ? '\nChoose the secret in Apiary (Approvals page), not here.' : '\nThe value is typed in Apiary (Approvals page), not here.') : '';
    this.alert(`🔔 Approval waiting${p ? ` (${this.engine._pname(p) || 'CEO'})` : ''}: ${a.title}${extra}`, { markup: { inline_keyboard: [row] }, onSent: (r, text) => { const id = r?.message_id ?? r?.result?.message_id; if (id) { ((this.engine.store.data.telegramMsgs ||= {})[a.id] = { id, text }); this.engine.store.save(); } } });
  }
  // Approvals that ended while Telegram could not be reached (for example expired at a restart, with the vault still locked):
  // their buttons are taken off as soon as the bot token can be read again.
  settleLater(a) {
    (this.toSettle ||= []).push(a);
    clearTimeout(this._settleT); this._settleT = setTimeout(() => this.flushSettle(), Number(process.env.APIARY_SETTLE_MS ?? 8000)); this._settleT.unref?.();
  }
  async flushSettle() {
    if (!this.toSettle?.length || !this._token()) return;
    const list = this.toSettle.splice(0);
    for (const a of list) await this._settled(a).catch(() => {});
  }
  async _settled(a) {
    const book = this.engine.store.data.telegramMsgs, m = book?.[a.id], chat = this.config.chatId;
    if (!m || !chat) return;
    delete book[a.id]; this.engine.store.save();
    const word = { approved: '✅ Approved in Apiary', denied: '⛔ Denied in Apiary', cancelled: 'Cancelled (no longer needed)', expired: 'Expired' }[a.status] || 'Answered in Apiary';
    await this._call('editMessageText', { ...body(chat, `${m.text}\n\n${word}`.slice(0, 4000), { reply_markup: { inline_keyboard: [] } }), message_id: m.id }).catch(() => this._call('editMessageText', { chat_id: chat, message_id: m.id, text: `${m.text}\n\n${word}`.slice(0, 4000), reply_markup: { inline_keyboard: [] } })).catch(() => {});
  }
  // Which ticket a message we sent is about, so a reply to it goes to that ticket. Kept for 30 days.
  _remember(msgId, what) {
    if (!msgId) return; const book = (this.engine.store.data.telegramReplies ||= {}), now = Date.now();
    book[msgId] = { ...what, t: now };
    for (const [k, v] of Object.entries(book)) if (now - v.t > 30 * DAY) delete book[k];
    this.engine.store.save();
  }
  _ticket({ ticket, kind, text, by }) {
    if (!ticket || !this.config.events.tickets) return;
    const code = `TK-${String(ticket.num).padStart(4, '0')}`;
    const head = kind === 'solved' ? `✅ ${code} solved: ${ticket.title}` : kind === 'opened' ? `🛠 ${code} opened: ${ticket.title}` : `🎫 ${code} needs you: ${ticket.title}`;
    const tail = kind === 'needs-you' && this.config.twoWay ? '\n\nReply to this message to answer.' : '';
    this.alert(`${head}${by ? `\n${by}:` : ''}\n${String(text || '').slice(0, 900)}${tail}`, { onSent: (r) => this._remember(r?.message_id ?? r?.result?.message_id, { ticket: ticket.id }) });
  }
  _health(i) { if (this.config.events.health && (i.level === 'warn' || i.level === 'err')) this.alert(`${i.level === 'err' ? '🔴' : '🟠'} Health: ${i.title}. Open Apiary > Health for what to do.`); }
  _taskDone({ agent, ms, failed }) {
    const c = this.config; if (!c.events.tasks || ms < c.longTaskMinutes * 60000) return;
    this.alert(`${failed ? '⚠️ Stopped with an error' : '✅ Finished'}: ${agent.name}${this.engine._pname(agent) ? ` (${this.engine._pname(agent)})` : ''} after ${Math.round(ms / 60000)} min.`);
  }
  // Linking: you send a short code to the bot from your own chat. Nothing is accepted before that.
  startLink() {
    if (!this.hasToken) throw err(400, 'Add the bot token first.');
    this.linking = { code: String(crypto.randomInt(100000, 1000000)), until: Date.now() + 10 * 60000 };
    this.poll(); return this.status;
  }
  unlink() { this.st.chatId = ''; this.linking = null; this.engine.store.save(); return this.status; }
  // Long polling, only while enabled or linking. Replies only to the linked chat.
  async poll() {
    this.flushSettle().catch(() => {});
    if (this.polling) return; const want = () => (this.config.enabled || this.linking) && this._token();
    if (!want()) return;
    this.polling = true;
    try {
      while (want()) {
        if (this.linking && Date.now() > this.linking.until) this.linking = null;
        let ups;
        try { ups = await this._call('getUpdates', { offset: this.offset, timeout: process.env.APIARY_TELEGRAM_API ? 1 : 25, allowed_updates: ['message', 'callback_query'] }, 35000); this.lastError = ''; }
        catch (e) { this.lastError = e.message; await new Promise((r) => setTimeout(r, 15000)); continue; }
        for (const u of ups || []) { this.offset = u.update_id + 1; if (u.callback_query) await this._callback(u.callback_query).catch(() => {}); else await this._message(u.message).catch(() => {}); }
        if (process.env.APIARY_TELEGRAM_API) await new Promise((r) => setTimeout(r, 150));
      }
    } finally { this.polling = false; }
  }
  // A button press from the linked chat: approve or deny that request. Anything else gets no answer.
  async _callback(q) {
    const chat = String(q.message?.chat?.id || ''), c = this.config;
    const answer = (text) => this._call('answerCallbackQuery', { callback_query_id: q.id, text: String(text).slice(0, 180) }).catch(() => {});
    if (!c.chatId || chat !== String(c.chatId)) return answer('Not allowed');
    const m = /^ap:([\w-]+):(a|d)$/.exec(String(q.data || ''));
    if (!m) return answer('Unknown button');
    const [, id, act] = m;
    let result;
    try {
      const rec = this.engine.store.data.approvals[id];
      if (!rec) throw new Error('This request no longer exists.');
      if ((rec.kind === 'newsecret' || rec.kind === 'pickSecret') && act === 'a') throw new Error('Do this one in Apiary (Approvals page), not here.');
      this.engine.decide(id, { decision: act === 'a' ? 'approve' : 'deny', note: act === 'a' ? '' : 'Denied from Telegram' });
      result = act === 'a' ? `✅ Approved: ${rec.title}` : `⛔ Denied: ${rec.title}`;
      this.engine.audit?.add('system', { actor: 'You', action: `${act === 'a' ? 'approved' : 'denied'} from Telegram`, detail: rec.title });
    } catch (e) { result = e.status === 409 ? 'Already answered in Apiary.' : (e.message || 'Could not answer this request.'); }
    delete (this.engine.store.data.telegramMsgs || {})[id];
    await answer(result);
    const msg = q.message;
    if (msg?.message_id) await this._call('editMessageText', { chat_id: chat, message_id: msg.message_id, text: `${msg.text || 'Approval'}\n\n${result}`.slice(0, 4000), reply_markup: { inline_keyboard: [] } }).catch(() => {});
  }
  async _message(m) {
    if (!m || !m.chat || m.chat.type !== 'private') return;
    const chat = String(m.chat.id), text = String(m.text || '').trim(), c = this.config;
    if (c.chatId) {
      if (chat !== String(c.chatId)) return;   // a stranger: no answer at all
      if (/^\/status\b/i.test(text)) {
        const e = this.engine, pend = e.approvals().filter((a) => a.status === 'pending').length, work = Object.values(e.agents).filter((a) => a.status === 'working').length;
        await this._call('sendMessage', { chat_id: chat, text: `Apiary: ${work} working, ${pend} approval${pend === 1 ? '' : 's'} waiting, ${e.health.count} health warning${e.health.count === 1 ? '' : 's'}.` });
        return;
      }
      if (!c.twoWay) { if (text.startsWith('/') || text) await this.say(chat, 'Two-way chat is off. Turn it on in Apiary (Settings > Telegram) to talk to your CEO or answer tickets from here. /status works any time.'); return; }
      return this._twoWay(chat, m, text);
    }
    if (this.linking && text === this.linking.code) {
      this.st.chatId = chat; this.linking = null; this.engine.store.save();
      this.engine.audit?.add('system', { actor: 'You', action: 'linked a Telegram chat' });
      await this._call('sendMessage', { chat_id: chat, text: '✅ Linked. Apiary will send alerts to this chat. Send /status any time.' });
      this.engine.emit('event', { type: 'telegram' });
    }
  }
  // Sends a reply in this chat, formatted (lists stay lists), split into parts if it is long.
  async say(chat, text, extra = {}) {
    const all = tgText(this.engine._redact(String(text || '')), 12000), parts = [];
    for (let rest = all; rest.length;) { if (rest.length <= 3500) { parts.push(rest); break; } let cut = rest.lastIndexOf('\n', 3500); if (cut < 2000) cut = 3500; parts.push(rest.slice(0, cut)); rest = rest.slice(cut).replace(/^\n+/, ''); }
    let last = null;
    for (const p of parts) last = await this._call('sendMessage', body(chat, p, extra)).catch(() => this._call('sendMessage', { chat_id: chat, text: p, disable_web_page_preview: true, ...extra }));
    return last;
  }
  // Two-way: commands, a reply to a ticket message, or anything else to the CEO.
  async _twoWay(chat, m, text) {
    const e = this.engine;
    if (!text) return this.say(chat, 'Only text messages can be sent from here for now.');
    if (/^\/(help|start)\b/i.test(text)) return this.say(chat, HELP);
    if (/^\/tickets\b/i.test(text)) {
      const open = e.tickets.list.filter((t) => t.status === 'open' || t.status === 'working');
      return this.say(chat, open.length ? `Open support tickets:\n${open.slice(0, 15).map((t) => `- TK-${String(t.num).padStart(4, '0')} ${t.title} (${t.status === 'working' ? 'being worked on' : 'waiting'})`).join('\n')}\n\nReply to a ticket message, or write "TK-0004 your answer".` : 'No open support tickets.');
    }
    if (/^\/down\b/i.test(text)) {
      const down = e.infra.items.filter((i) => i.state !== 'proposed' && i.status && !i.status.ok);
      return this.say(chat, down.length ? `Not answering:\n${down.map((i) => `- ${i.name}${i.status.since ? ` since ${new Date(i.status.since).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : ''}`).join('\n')}` : 'Every device is answering.');
    }
    if (text.startsWith('/') && !/^\/new\b/i.test(text)) return this.say(chat, `I do not know that command.\n\n${HELP}`);
    // a ticket: by replying to its message, or "TK-0004 ..." at the start
    const ref = m.reply_to_message?.message_id && (e.store.data.telegramReplies || {})[m.reply_to_message.message_id];
    const named = /^TK-?(\d{1,6})\b[\s:,-]*([\s\S]*)$/i.exec(text);
    let ticket = ref?.ticket && e.tickets.all[ref.ticket];
    let answer = text;
    if (!ticket && named) { ticket = Object.values(e.tickets.all).find((t) => t.num === Number(named[1])); answer = named[2].trim(); if (!ticket) return this.say(chat, `There is no ticket TK-${named[1].padStart(4, '0')}.`); }
    if (ticket) {
      if (!answer) return this.say(chat, 'Write your answer after the ticket number.');
      const code = `TK-${String(ticket.num).padStart(4, '0')}`;
      e.tickets.comment(ticket.id, 'You', answer, 'human');
      if (ticket.status === 'resolved' || ticket.status === 'closed') e.tickets.setStatus(ticket.id, 'open');
      e.audit?.add('system', { actor: 'You', action: `answered ${code} from Telegram` });
      e.emit('event', { type: 'ticket', id: ticket.id });
      if (ticket.status === 'working') return this.say(chat, `Added to ${code}. An agent is already working on it and will see it.`);
      try { const j = await e.runTicket(ticket.id, answer); j.done.catch(() => {}); return this.say(chat, `Sent to ${code}. ${j.agent} is on it; you will get the answer here.`); }
      catch (err2) { return this.say(chat, `Added to ${code}, but it could not be started: ${err2.message}`); }
    }
    // everything else: the CEO, and the answer comes back here. A reply to an open question or a follow-up stays in the same
    // task; only something new opens a new one (so Telegram never fills the board with one task per message).
    let gen; try { gen = await e.general(); } catch (err2) { return this.say(chat, err2.message); }
    const conv = (e.store.data.telegramConv ||= {}), now = Date.now(), fresh = /^\/new\b\s*/i.exec(text);
    if (fresh) { text = text.slice(fresh[0].length).trim(); delete conv.taskId; if (!text) return this.say(chat, 'Done. Your next message starts a new task.'); }
    const task = (id) => (id && e.tasks.all[id]) || null;
    let t = fresh ? null : task(ref?.task), why = t ? 'reply' : '';
    if (!t && !fresh && task(conv.taskId)) {
      const c = task(conv.taskId), waiting = (c.status === 'blocked' && c.reason !== NO_ACTIVE_TASK_RUN) || (c.status === 'inprogress' && now - conv.at < 6 * 3600e3 && conv.asked);
      const recent = now - conv.at < 10 * 60e3 && text.length <= 240;   // a quick follow-up right after the last answer
      if (waiting || recent) { t = c; why = waiting ? 'waiting' : 'recent'; }
    }
    this._call('sendChatAction', { chat_id: chat, action: 'typing' }).catch(() => {});
    e.audit?.add('system', { actor: 'You', action: t ? `continued ${t.code} from Telegram` : 'wrote to the CEO from Telegram' });
    if (t && t.status === 'done') e.tasks.update(t.id, { status: 'inprogress' }, 'you');
    const opts = { via: 'telegram', ...(t ? { taskId: t.id } : {}), onTask: (x) => { t = x; } };
    e.send(gen.id, text, null, opts).then(async (reply) => {
      const st = opts.status, asked = st?.state === 'needs-you' || st?.state === 'blocked', ask = st?.state === 'needs-you' && st.choices?.length ? `\n\nAnswer with one of: ${st.choices.join(' / ')}` : '';
      if (t) { conv.taskId = t.id; conv.at = Date.now(); conv.asked = !!asked; e.store.save(); }
      const sent = await this.say(chat, `${gen.name}:\n${reply || '(no reply)'}${ask}${t ? `\n\n${t.code}${why ? ' (same conversation)' : ''}` : ''}`);
      const id = sent?.message_id ?? sent?.result?.message_id; if (id && t) this._remember(id, { task: t.id });
    }).catch((err2) => this.say(chat, `${gen.name} could not answer: ${err2.message}`).catch(() => {}));
    return null;
  }
}
