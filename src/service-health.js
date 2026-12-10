import { API } from './cloud.js';
import { webChain, webVerdict } from './webchain.js';

const issue = (key, summary) => ({ key, summary });
const high = (used, total) => Number.isFinite(used) && Number.isFinite(total) && total > 0 && used / total >= 0.9;
const safeLabel = value => String(value ?? '').replace(/[^a-zA-Z0-9._:/ -]/g, '').slice(0, 100);
const named = (type, id, summary) => issue(type + ':' + safeLabel(id), summary + ' (' + safeLabel(id) + ')');

async function read(base, path, headers, fetchImpl) {
  const response = await fetchImpl(new URL(path, base), { headers, redirect: 'error', signal: AbortSignal.timeout(8000) });
  if (!response.ok) {
    await response.body?.cancel();
    throw Object.assign(Error('Monitoring endpoint refused the request'), { status: response.status });
  }
  return response.json();
}

export async function inspectService(item, token, { fetchImpl = fetch, inspectWeb = webChain } = {}) {
  const type = item.monitor?.type || (item.type === 'website' ? 'website' : item.lib);
  if (type === 'website') {
    const web = await inspectWeb(item);
    if (!web?.http?.status || web.http.status >= 500) return null;
    return [
      ['tls-expiry', webVerdict({ ...web, domain: null })],
      ['domain-expiry', webVerdict({ ...web, tls: null })],
    ].filter(([, verdict]) => verdict?.kind === 'warn').map(([key, verdict]) => issue(key, verdict.summary));
  }
  if (!token) return null;
  const target = new URL(item.url);
  if (target.protocol !== 'https:' || target.username || target.password) throw Error('Monitoring requires an HTTPS address without embedded credentials');
  const get = (path, headers = API[type]?.auth(token)) => read(target.origin, path, { accept: 'application/json', ...headers }, fetchImpl);
  if (type === 'proxmox') {
    const { data } = await get('/api2/json/cluster/resources');
    if (!Array.isArray(data)) throw Error('Unexpected Proxmox response');
    return data.flatMap(r => {
      const findings = [];
      const id = r.name || r.id;
      if (r.type === 'node') {
        if (r.status === 'offline') findings.push(named('node-offline', id, 'Proxmox node is offline'));
        if (high(r.mem, r.maxmem)) findings.push(named('node-memory', id, 'Proxmox node memory is at least 90% used'));
        if (high(r.disk, r.maxdisk)) findings.push(named('node-disk', id, 'Proxmox node disk is at least 90% used'));
      } else if (r.type === 'storage' && high(r.disk, r.maxdisk)) findings.push(named('storage', id, 'Proxmox storage is at least 90% used'));
      else if (['qemu','lxc'].includes(r.type) && r.status === 'stopped' && item.monitor.expectedGuests?.includes(String(r.vmid))) findings.push(named('guest-stopped', id, 'Expected Proxmox guest is stopped'));
      return findings;
    });
  }
  if (type === 'kubernetes') {
    const [nodes, pods] = await Promise.all([get('/api/v1/nodes'), get('/api/v1/pods')]);
    if (!Array.isArray(nodes.items) || !Array.isArray(pods.items) || nodes.metadata?.continue || pods.metadata?.continue) throw Error('Incomplete Kubernetes inventory');
    return [
      ...nodes.items.filter(n => n.status?.conditions?.some(c => c.type === 'Ready' && c.status !== 'True')).map(n => named('node-not-ready',n.metadata?.name,'Kubernetes node is not ready')),
      ...pods.items.filter(p => !p.metadata?.deletionTimestamp && !['Succeeded','Failed'].includes(p.status?.phase)).flatMap(p => {
        const id = [p.metadata?.namespace,p.metadata?.name].join('/');
        const containers = [...(p.status?.initContainerStatuses || []), ...(p.status?.containerStatuses || [])];
        if (containers.some(c => c.state?.waiting?.reason === 'CrashLoopBackOff')) return [named('crash-loop',id,'Kubernetes pod has a container in CrashLoopBackOff')];
        if (p.status?.conditions?.some(c => c.type === 'Ready' && c.status !== 'True')) return [named('pod-not-ready',id,'Kubernetes pod is not ready')];
        return [];
      }),
    ];
  }
  if (type === 'portainer') {
    const endpoint = item.monitor.endpointId;
    if (!Number.isSafeInteger(endpoint) || endpoint < 1) throw Error('Portainer requires an endpoint ID');
    const containers = await get(`/api/endpoints/${endpoint}/docker/containers/json?all=true`);
    if (!Array.isArray(containers)) throw Error('Unexpected Docker response');
    return containers.flatMap(c => {
      const id = c.Names?.[0] || c.Id?.slice(0,12);
      if (c.State === 'restarting') return [named('container-restarting',id,'Docker container is restarting')];
      if (/\(unhealthy\)/i.test(c.Status || '')) return [named('container-unhealthy',id,'Docker container is unhealthy')];
      if (['exited','dead'].includes(c.State) && item.monitor.expectedContainers?.includes(id?.replace(/^\//,''))) return [named('container-exited',id,'Expected Docker container exited')];
      return [];
    });
  }
  if (type === 'vsphere') {
    const authorization = 'Basic ' + Buffer.from(token.username + ':' + token.password).toString('base64');
    const sessionUrl = new URL('/api/session', target.origin);
    const response = await fetchImpl(sessionUrl, { method: 'POST', headers: { authorization }, redirect: 'error', signal: AbortSignal.timeout(8000) });
    if (!response.ok) {
      await response.body?.cancel();
      throw Error('vCenter refused the monitoring login');
    }
    const session = await response.json();
    if (typeof session !== 'string' || !session) throw Error('vCenter did not return a session');
    const headers = { 'vmware-api-session-id': session };
    try {
      const [hosts, vms, stores] = await Promise.all([get('/api/vcenter/host',headers),get('/api/vcenter/vm',headers),get('/api/vcenter/datastore',headers)]);
      if (![hosts,vms,stores].every(Array.isArray)) throw Error('Unexpected vCenter inventory response');
      return [
        ...hosts.filter(h => h.connection_state !== 'CONNECTED').map(h => named('host-disconnected', h.host, 'vCenter host is disconnected')),
        ...vms.filter(vm => vm.power_state === 'POWERED_OFF' && item.monitor.expectedGuests?.includes(vm.vm)).map(vm => named('vm-stopped', vm.vm, 'Expected vSphere virtual machine is powered off')),
        ...stores.filter(ds => high(ds.capacity - ds.free_space, ds.capacity)).map(ds => named('datastore', ds.datastore, 'vSphere datastore is at least 90% used')),
      ];
    } finally {
      try {
        const logout = await fetchImpl(sessionUrl, { method: 'DELETE', headers, redirect: 'error', signal: AbortSignal.timeout(5000) });
        await logout.body?.cancel();
      } catch { /* the server expires the session if it cannot be closed */ }
    }
  }
  if (type === 'github') {
    const repo = item.monitor.repository;
    if (!validRepository(repo) || target.hostname !== 'github.com') throw Error('GitHub monitoring requires a GitHub repository');
    const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${token}` };
    const getGitHub = suffix => read('https://api.github.com', `/repos/${repo}${suffix}`, headers, fetchImpl);
    const info = await getGitHub('');
    if (typeof info.default_branch !== 'string') throw Error('GitHub did not return the default branch');
    const results = await Promise.allSettled([
      getGitHub(`/actions/runs?branch=${encodeURIComponent(info.default_branch)}&status=completed&per_page=50`),
      getGitHub('/dependabot/alerts?state=open&per_page=1'),
      getGitHub('/code-scanning/alerts?state=open&per_page=1'),
    ]);
    const kinds = ['Failed GitHub Actions run on the default branch','Open GitHub Dependabot alert','Open GitHub code-scanning alert'];
    return results.flatMap((r,i) => {
      if (r.status === 'rejected') return [issue('github-unavailable-'+i, 'Cannot check the GitHub category: ' + kinds[i])];
      let list = i === 0 ? r.value.workflow_runs : r.value;
      if (i === 0 && Array.isArray(list)) {
        const latest = new Map();
        for (const run of list) if (!latest.has(run.workflow_id)) latest.set(run.workflow_id, run);
        list = [...latest.values()].filter(run => run.conclusion === 'failure');
      }
      if (!Array.isArray(list)) return [issue('github-unavailable-'+i,'Unexpected response for the GitHub category: ' + kinds[i])];
      return list.length ? [issue('github-'+i, kinds[i])] : [];
    });
  }
  return null;
}

const validRepository = value => typeof value === 'string' && /^[\w.-]+\/[\w.-]+$/.test(value) && value.split('/').every(part => part !== '.' && part !== '..');

export function serviceMonitorConfig(item, body) {
  const invalid = message => Object.assign(Error(message), { status: 400 });
  if (body === null || body?.enabled === false) return null;
  if (!body || typeof body !== 'object' || !['proxmox','kubernetes','portainer','github','vsphere'].includes(body.type)) throw invalid('Choose a supported service monitor');
  let url;
  try { url = new URL(item.url); } catch { throw invalid('Set the service HTTPS address on the device first'); }
  if (url.protocol !== 'https:' || url.username || url.password) throw invalid('Use an HTTPS address without embedded credentials');
  if (!item.secret) throw invalid('Link a saved monitoring credential to the device first');
  const binding = { type: body.type, origin: url.origin, secret: item.secret };
  const list = value => [...new Set((Array.isArray(value) ? value : []).map(safeLabel).filter(Boolean))].slice(0,100);
  if (body.type === 'github') {
    if (!validRepository(body.repository) || url.hostname !== 'github.com') throw invalid('Set a GitHub URL and a repository in owner/name format');
    return { ...binding, repository: body.repository };
  }
  if (body.type === 'portainer') {
    if (!Number.isSafeInteger(body.endpointId) || body.endpointId < 1) throw invalid('Enter the Portainer endpoint ID');
    return { ...binding, endpointId: body.endpointId, expectedContainers: list(body.expectedContainers) };
  }
  return { ...binding, ...(['proxmox','vsphere'].includes(body.type) ? { expectedGuests: list(body.expectedGuests) } : {}) };
}

export async function checkServiceHealth(engine) {
  const items = engine.infra.items.filter(item => item.state !== 'proposed' && (item.monitor || item.type === 'website' && item.url));
  const inspect = engine.serviceInspector || inspectService;
  for (let offset = 0; offset < items.length; offset += 4) {
    await Promise.all(items.slice(offset, offset + 4).map(async item => {
      const monitor = item.monitor, url = item.url, secret = item.secret;
      const website = !monitor && item.type === 'website';
      if (website && item.status?.ok === false) return;
      const now = Date.now();
      if (website && item.serviceHealth?.checkedAt > now - 3600000) return;
      let origin;
      try { origin = new URL(url).origin; } catch { /* missing website */ }
      if (monitor && (monitor.origin !== origin || monitor.secret !== secret)) return;
      const metadata = monitor && engine.vault.list().find(entry => entry.name === secret);
      const record = metadata && engine.vault.unlocked && engine.vault.byName(secret);
      const value = record && engine.vault.value(record.id);
      if (monitor && !(value && metadata.type === (monitor.type === 'vsphere' ? 'login' : 'token'))) return;
      const credential = monitor?.type === 'vsphere' ? { username: engine.vault.user(record.id), password: value } : value;
      let findings;
      try { findings = await inspect(item, credential); }
      catch { findings = [issue('monitor-unavailable', 'The monitoring check could not read the official service API. Check access, certificate trust and the saved credential.')]; }
      if (!findings || engine.infra.get(item.id) !== item || item.monitor !== monitor || item.url !== url || item.secret !== secret) return;
      const previous = item.serviceHealth?.active || {};
      const active = Object.create(null);
      const added = [];
      for (const finding of findings.slice(0, 100)) {
        if (Object.hasOwn(active, finding.key)) continue;
        const existing = Object.hasOwn(previous,finding.key) && engine.tickets.all[previous[finding.key]];
        if (existing) { active[finding.key] = existing.id; continue; }
        const kind = 'service-health:' + finding.key;
        const recurring = engine._recurrence?.({ ...item, trouble: { kind, report: { basic: { summary: finding.summary } } } }, kind);
        const needsReview = recurring?.on;
        const guidance = needsReview ? ' This finding keeps coming back. Compare previous ticket evidence and investigate the cause before attempting a permanent fix.' : '';
        const ticket = engine.tickets.add({ title: item.name + ' needs attention', description: finding.summary + guidance, priority: 'high' });
        ticket.reference = { deviceId:item.id, deviceName:item.name, type:item.type, kind, symptom:finding.summary, at:now };
        if (needsReview) ticket.awaitingFix = true;
        active[finding.key] = ticket.id;
        added.push({ ticket, summary: finding.summary + guidance });
      }
      for (const [key,id] of Object.entries(previous)) {
        if (Object.hasOwn(active,key) || !engine.tickets.all[id] || engine.tickets.all[id].awaitingFix || engine.tickets.all[id].status !== 'open') continue;
        // An unavailable endpoint is not evidence that an earlier issue cleared.
        if (Object.hasOwn(active,'monitor-unavailable') || key.startsWith('github-') && Object.hasOwn(active,key.replace('github-','github-unavailable-'))) {
          active[key] = id;
          continue;
        }
        engine.tickets.comment(id,'Apiary','The latest successful check no longer reports this finding.');
        engine.tickets.setStatus(id,'resolved');
      }
      item.serviceHealth = { checkedAt:now, active };
      engine.infra._save();
      if (added.length) engine.emit('ticket', { ticket:added[0].ticket, kind:'needs-you', text:added.slice(0,5).map(entry => entry.summary).join('\n'), by:'Service monitoring' });
    }));
  }
}
