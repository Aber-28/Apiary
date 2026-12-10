import { randomUUID } from 'node:crypto';
import { apiBase, refresh, unpack } from './gmail.js';

const DAY = 86400000;
const OVERLAP = 15 * 60000;
const MAX_RULES = 10;
const MAX_SEEN = 1000;

export function viewGmailMonitor(engine) {
  const config = engine.store.data.settings.gmailMonitor || { enabled:false, accountId:'', rules:[] };
  const accounts = engine.vault.list().filter(account =>
    account.type === 'token' && /^Gmail [^\s@]+@gmail\.com$/i.test(account.name)).map(account=>({ id:account.id,name:account.name }));
  const counts = engine.store.data.gmailMonitorCounts || {};
  return { ...config, accounts, status:counts.status || null };
}

export function setGmailMonitor(engine, value, now = Date.now()) {
  const bad = message => Object.assign(Error(message), { status:400 });
  const old = viewGmailMonitor(engine);
  if (!value || typeof value.enabled !== 'boolean' || !Array.isArray(value.rules) || value.rules.length > MAX_RULES)
    throw bad('Choose an enabled state and up to ten Gmail rules');
  const accountId = String(value.accountId || '');
  if (accountId && !old.accounts.some(account=>account.id===accountId)) throw bad('Choose a connected personal Gmail account');
  if (value.enabled && (!accountId || !value.rules.length)) throw bad('Choose a Gmail account and configure at least one rule first');
  const existing = new Map((accountId === old.accountId ? old.rules : []).map(rule=>[rule.id,rule]));
  const names = new Set(), ids = new Set();
  const rules = value.rules.map(input => {
    const name = String(input?.name || '').trim(), query = String(input?.query || '').trim();
    if (!name || name.length > 60 || !query || query.length > 500 || /[\u0000-\u001f]/.test(query + name) || !['brief','alert'].includes(input.delivery))
      throw bad('Each rule needs a short name, a Gmail search and a delivery option');
    if (names.has(name.toLowerCase())) throw bad('Use a different name for each Gmail rule');
    names.add(name.toLowerCase());
    const prior = existing.get(input.id);
    if (prior && ids.has(prior.id)) throw bad('Each Gmail rule must have a unique ID');
    const id = prior?.query === query ? prior.id : randomUUID();
    ids.add(id);
    return { id,name,query,delivery:input.delivery,from:prior?.query === query && old.enabled ? prior.from : now };
  });
  const previous = engine.store.data.gmailMonitorCounts;
  if (!value.enabled || accountId !== old.accountId) delete engine.store.data.gmailMonitorCounts;
  else if (previous?.rules) {
    for (const id of Object.keys(previous.rules)) if (!ids.has(id)) delete previous.rules[id];
  }
  engine.store.data.settings.gmailMonitor = { enabled:value.enabled, accountId, rules };
  engine.store.save();
  return viewGmailMonitor(engine);
}

async function matchingMessages(token, query, after, before, fetchImpl) {
  const found = new Set();
  let pageToken;
  for (let page = 0; page < 10; page++) {
    const url = new URL(apiBase() + '/users/me/messages');
    const search = `after:${Math.floor(after / 1000)} before:${Math.floor(before / 1000)} (${query})`;
    url.search = new URLSearchParams({ q:search, maxResults:'100', fields:'messages(id),nextPageToken', ...(pageToken ? {pageToken} : {}) });
    const result = await fetchImpl(url,{headers:{authorization:'Bearer ' + token}});
    if (!result.ok) {
      await result.body?.cancel();
      throw Error('Gmail search failed');
    }
    const data = await result.json();
    if (!data || typeof data !== 'object' || data.messages != null && !Array.isArray(data.messages)) throw Error('Unexpected Gmail response');
    for (const message of data.messages || []) if (/^[A-Za-z0-9_-]{1,128}$/.test(message.id || '')) found.add(message.id);
    pageToken = data.nextPageToken;
    if (!pageToken) return { found, complete:true };
  }
  return { found, complete:false };
}

export class GmailMonitor {
  constructor(engine, { fetchImpl = fetch, now = Date.now } = {}) {
    this.engine = engine;
    this.now = now;
    this.fetchImpl = fetchImpl;
  }

  async poll() {
    if (this.running) return;
    const engine = this.engine, store = engine.store;
    const config = store.data.settings.gmailMonitor;
    if (!config?.enabled || !engine.vault.unlocked) return;
    this.running = true;
    const current = () => store.data.settings.gmailMonitor === config && engine.vault.unlocked;
    const now = this.now();
    const counts = store.data.gmailMonitorCounts ||= { rules:{} };
    const deadline = AbortSignal.timeout(60000);
    const get = (url, init) => this.fetchImpl(url,{...init,redirect:'error',signal:AbortSignal.any([deadline,AbortSignal.timeout(10000)])});
    try {
      const account = viewGmailMonitor(engine).accounts.find(value=>value.id===config.accountId);
      const credentials = account && unpack(engine.vault.value(account.id));
      if (!credentials) throw Error('Personal Gmail credential is unavailable');
      const token = await refresh(credentials,get);
      if (!token) throw Error('Gmail did not return a token');
      let failed = false, incomplete = false;
      const urgent = new Set();
      for (const rule of config.rules) {
        if (!current()) return;
        const prior = counts.rules[rule.id] || { seen:[], checkedAt:rule.from };
        try {
          const after = Math.max(rule.from, prior.checkedAt - OVERLAP, now - 2 * DAY);
          const { found, complete } = await matchingMessages(token,rule.query,after,now,get);
          if (!current()) return;
          const seen = new Map(prior.seen.filter(event=>event.at >= now - 2 * DAY).map(event=>[event.id,event.at]));
          for (const id of found) if (!seen.has(id)) {
            seen.set(id,now);
            if (rule.delivery === 'alert') urgent.add(id);
          }
          counts.rules[rule.id] = { checkedAt:complete ? now : prior.checkedAt, seen:[...seen].slice(-MAX_SEEN).map(([id,at])=>({id,at})) };
          incomplete ||= !complete;
        } catch { failed = true; }
      }
      if (!current()) return;
      counts.status = { at:now, state:failed ? 'partial' : incomplete ? 'limited' : 'ok' };
      if (urgent.size) {
        const description = urgent.size + ' new Gmail message(s) matched your alert rules. Review them in Gmail.';
        const ticket = engine.tickets.add({ title:'Gmail monitoring match',description,priority:'high' });
        engine.emit('event',{type:'ticket',ticketId:ticket.id});
        engine.emit('ticket',{ticket,kind:'needs-you',text:description,by:'Gmail monitoring'});
      }
      store.save();
    } catch {
      if (current()) { counts.status = { at:now,state:'unavailable' }; store.save(); }
    } finally { this.running = false; }
  }
}

export function gmailBriefItems(store, now) {
  const config = store.data.settings.gmailMonitor;
  if (!config?.enabled) return [];
  const rules = store.data.gmailMonitorCounts?.rules || {};
  return config.rules.flatMap(rule => {
    const count = (rules[rule.id]?.seen || []).filter(event=>event.at >= now - DAY && event.at <= now).length;
    return count ? [rule.name + ': ' + count + (count === 1 ? ' match' : ' matches')] : [];
  });
}
