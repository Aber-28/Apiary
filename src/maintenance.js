import { createHash } from 'node:crypto';
import { certInfo, domainInfo, registrable, webVerdict } from './webchain.js';

const DAY = 86400000;
const invalid = (message, status = 400) => Object.assign(new Error(message), { status });
const keyFor = (target, check) => target.id + ':' + check;
const CHECKS = {
  availability: 'Website availability',
  tls: 'TLS certificate expiry and trust',
  domain: 'Domain registration expiry',
  seo: 'Page title and meta description',
  monitor: 'Configured service health checks',
};

function options(item) {
  if (item.state === 'proposed') return [];
  const checks = [];
  if (item.type === 'website') {
    try {
      const url = new URL(item.url);
      if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) {
        checks.push('availability', 'seo');
        if (url.protocol === 'https:') checks.push('tls');
        if (registrable(url.hostname)) checks.push('domain');
      }
    } catch { /* No valid website address yet. */ }
  }
  if (item.monitor) checks.push('monitor');
  return checks;
}

function binding(item) {
  return createHash('sha256').update(JSON.stringify([item.type, item.url, item.address, item.secret, item.monitor])).digest('hex');
}

function project(engine, id) {
  const agent = Object.hasOwn(engine.agents, id) && engine.agents[id];
  if (!agent || agent.kind || agent.parentId || agent.retired) throw invalid('Choose an active project', 404);
  return agent;
}

function parseUrl(address) {
  try { return new URL(address); } catch { return null; }
}

function knownProjectResources(engine, agent) {
  const sources = [agent.git?.source, agent.plan?.goal, engine.messages(agent.id).find(message => message.role === 'user')?.text];
  return sources.flatMap(source => (source || '').match(/https?:\/\/[^\s<>"'\])]+/gi) || [])
    .map(address => parseUrl(address.replace(/[.,!?]+$/, ''))).filter(Boolean);
}

export function maintenanceView(engine, id) {
  const agent = project(engine, id);
  const known = knownProjectResources(engine, agent);
  const candidates = engine.infra.items.flatMap(item => {
    const linkedUrl = parseUrl(item.url);
    const repository = item.monitor?.type === 'github' && item.monitor.repository?.toLowerCase();
    const suggested = known.some(url => item.type === 'website' && linkedUrl?.href === url.href ||
      repository && url.hostname === 'github.com' && url.pathname.slice(1).replace(/\/$/, '').replace(/\.git$/, '').toLowerCase() === repository);
    return options(item).map(check => ({ id: keyFor(item, check), name: item.name, check, label: CHECKS[check], suggested }));
  });
  const plan = agent.maintenance;
  return { stage: engine.stageOf(agent), candidates, plan: plan ? {
    enabled: plan.enabled, cadence: plan.cadence, selected: plan.targets.map(target => keyFor(target, target.check)),
    nextDue: plan.nextDue, lastRun: plan.lastRun,
  } : null };
}

export function saveMaintenance(engine, id, body) {
  const agent = project(engine, id);
  if (body.enabled === false && agent.maintenance) {
    agent.maintenance.enabled = false;
  } else {
    if (engine.stageOf(agent) !== 'maintenance') throw invalid('Move the project to Maintenance before enabling checks');
    if (!['daily', 'weekly'].includes(body.cadence)) throw invalid('Choose daily or weekly checks');
    const selected = new Set(Array.isArray(body.selected) ? body.selected : []);
    if (!selected.size || selected.size > 24) throw invalid('Choose between 1 and 24 checks');
    const targets = engine.infra.items.flatMap(item => options(item).filter(check => selected.has(keyFor(item, check))).map(check => ({
      id: item.id, name: item.name, check, binding: binding(item),
    })));
    if (targets.length !== selected.size) throw invalid('A selected check is no longer available. Reload the plan.');
    agent.maintenance = { enabled: true, cadence: body.cadence, targets, nextDue: Date.now(), lastRun: agent.maintenance?.lastRun };
  }
  engine.audit.add('settings', { actor: 'You', project: agent.name, action: agent.maintenance.enabled ? 'approved maintenance checks' : 'paused maintenance checks' });
  engine.store.flush();
  return maintenanceView(engine, id);
}

const finding = (key, summary) => ({ key, summary });

async function inspectSeo(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
  if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html') || !response.body) {
    await response.body?.cancel();
    return [finding('unavailable', 'Could not read the HTML page. Check its address and use the final URL if it redirects.')];
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let head = '', size = 0, complete = false;
  try {
    while (size < 256000 && !/<\/head\s*>/i.test(head)) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      head += decoder.decode(value.slice(0, 256000 - size), { stream: true });
      size += value.byteLength;
    }
  } finally { await reader.cancel().catch(() => {}); }
  if (!complete && !/<\/head\s*>/i.test(head)) return [finding('unavailable', 'The HTML head exceeded the size limit for the SEO check.')];
  head = head.split(/<\/head\s*>/i)[0].replace(/<!--[\s\S]*?(?:-->|$)|<script\b[^<>]*>[\s\S]*?(?:<\/script\s*>|$)/gi, '');
  const title = /<title\b[^<>]*>([^<]*)<\/title\s*>/i.exec(head)?.[1].trim();
  const description = [...head.matchAll(/<meta\b[^<>]*>/gi)].some(([tag]) => {
    const attrs = new Map([...tag.matchAll(/\s([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)]
      .map(([, key, double, single, bare]) => [key.toLowerCase(), double ?? single ?? bare]));
    return attrs.get('name')?.toLowerCase() === 'description' && !!attrs.get('content')?.trim();
  });
  return [
    ...(!title ? [finding('title', 'The page is missing a title.')] : []),
    ...(!description ? [finding('description', 'The page is missing a meta description.')] : []),
  ];
}

async function inspect(engine, item, check, now) {
  if (check === 'availability') {
    const response = await fetch(item.url, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
    await response.body?.cancel();
    return response.status >= 200 && response.status < 400 ? [] : [finding('offline', 'The website did not pass its reachability check.')];
  }
  if (check === 'monitor') {
    if (!(item.serviceHealth?.checkedAt >= now - 900000)) return [finding('unavailable', 'The service monitor has no recent result. Check the monitor and unlock the vault if it uses a credential.')];
    return Object.entries(item.serviceHealth.active).flatMap(([key, id]) => {
      const ticket = engine.tickets.all[id];
      return ticket ? [finding(key, ticket.description)] : [];
    });
  }
  if (check === 'seo') return inspectSeo(item.url);
  const url = new URL(item.url);
  const web = { host: url.hostname };
  if (check === 'tls') {
    web.tls = await certInfo(url.hostname, Number(url.port) || 443);
    if (web.tls.validTo) web.tls.daysLeft = Math.floor((web.tls.validTo - now) / DAY);
  } else {
    const name = registrable(url.hostname);
    web.domain = { name, ...await domainInfo(name) };
    if (web.domain.expires) web.domain.daysLeft = Math.floor((web.domain.expires - now) / DAY);
  }
  const verdict = webVerdict(web);
  if (verdict) return [finding('renewal', verdict.summary)];
  if (web.tls && !web.tls.ok || web.domain && !web.domain.expires) {
    return [finding('unavailable', 'The expiry check could not confirm a renewal date.')];
  }
  return [];
}

// The existing health sweep serializes runs. Each project records its next due time
// with its task records so a restart does not enqueue a backlog of missed checks.
export async function runMaintenance(engine, now = Date.now(), inspectTarget = inspect) {
  for (const agent of Object.values(engine.agents)) {
    const plan = agent.maintenance;
    const active = () => engine.agents[agent.id] === agent && !agent.retired && engine.stageOf(agent) === 'maintenance' &&
      agent.maintenance === plan && plan.enabled;
    if (!plan || !active() || plan.nextDue > now) continue;
    const results = [];
    for (const target of plan.targets) {
      if (!active()) break;
      const item = engine.infra.get(target.id);
      if (!item || item.state === 'proposed' || binding(item) !== target.binding) {
        results.push({ target, findings: [finding('changed', 'This linked resource changed or was removed. Review and approve the maintenance plan again.')] });
        continue;
      }
      let findings;
      try { findings = await inspectTarget(engine, item, target.check, now); }
      catch { findings = [finding('unavailable', 'The check could not finish. Check connectivity and try again.')]; }
      if (engine.infra.get(target.id) === item && binding(item) === target.binding) results.push({ target, findings });
      else results.push({ target, findings: [finding('changed', 'This linked resource changed during the check. Review the maintenance plan.')] });
    }
    if (!active()) continue;
    const existing = new Set(engine.tasks.list.filter(task => task.project === agent.id && task.status !== 'done' && task.source === 'maintenance').map(task => task.ref));
    let count = 0, created = 0;
    for (const { target, findings } of results) for (const issue of findings) {
      count++;
      const ref = `maintenance:${target.id}:${target.check}:${issue.key}`;
      if (existing.has(ref)) continue;
      existing.add(ref);
      const task = engine.tasks.add({
        title: target.name + ' · ' + CHECKS[target.check], notes: issue.summary, status: 'todo', labels: ['maintenance'],
        assignee: { id: agent.id, name: agent.name }, project: agent.id, source: 'maintenance', ref,
      });
      created++;
      engine.emit('event', { type: 'task', task });
    }
    plan.lastRun = { at: now, checked: results.length, findings: count, created };
    plan.nextDue = now + (plan.cadence === 'daily' ? DAY : 7 * DAY);
    engine.store.flush();
    engine.emit('event', { type: 'maintenance', project: agent.id });
  }
}
