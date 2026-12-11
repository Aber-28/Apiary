import { fetchFor } from './tls-trust.js';
import { randomUUID } from 'node:crypto';
import { API } from './cloud.js';

const problem = (status, message) => Object.assign(new Error(message), { status });
const pending = new WeakSet();
const validName = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const validNode = /^[\w][\w.-]{0,62}$/;
const requestPattern = /^\s*(?:(?:please|can you|could you)\s+)?(?:create|provision)\s+(?:(?:a|an)\s+)?(?:new\s+)?(?:vm|virtual machine)\b([^\r\n]*?)\s+(?:on|in)\s+proxmox\b([^\r\n]*)$/i;

function requests(engine) {
  return (engine.store.data.proxmoxVmRequests ||= {});
}

// This shortcut handles only a VM specification. Leave the entire message in
// chat if any part is outside the fields in the request form.
function parseVmFields(text, brief) {
  let rest = text.trim();
  while (rest) {
    const value = /^(?:(?:,|with\b|and\b)\s*)?(?:(?:named|called)\s+["']?([a-z0-9-]+)["']?|(\d{1,3})\s*(?:v?cpus?|cores?)|(\d{1,7})\s*(gb|gib|mb|mib)\s*(?:of\s+)?(?:memory|ram)|vm\s*id\s*(\d{3,9}))(?=$|[\s,])/i.exec(rest);
    if (!value) return false;
    const [, name, cores, memory, units, vmid] = value;
    const field = name ? 'name' : cores ? 'cores' : memory ? 'memory' : 'vmid';
    if (Object.hasOwn(brief, field)) return false;
    brief[field] = name || Number(cores || memory || vmid) * (/^g/i.test(units || '') ? 1024 : 1);
    rest = rest.slice(value[0].length).trim();
  }
  return true;
}

export function proxmoxChatDraft(engine, text) {
  const input = String(text).trim();
  const match = input.length <= 1000 && requestPattern.exec(input.replace(/[.!?]$/, ''));
  if (!match) return null;
  const message = engine._redact(input).slice(0, 1000);
  const brief = { message, targetHint: '' };
  if (!parseVmFields(match[1], brief)) return null;
  let rest = match[2].trim();
  // Use exact names from the connection registry. A quoted name or a single
  // explicit host name is also useful while its connection is being added.
  const explicit = /^(?:(?:host|cluster)\s+)?(?:"([^"]+)"|'([^']+)')(?=$|[\s,])|^(?:host|cluster)\s+([a-z0-9.-]+)(?=$|[\s,])/i.exec(rest);
  if (explicit) {
    brief.targetHint = engine._redact(explicit[1] || explicit[2] || explicit[3]);
    rest = rest.slice(explicit[0].length).trim();
  } else {
    const name = targets(engine).flatMap(target => [target.name, new URL(target.origin).hostname])
      .sort((a, b) => b.length - a.length)
      .find(name => rest.slice(0, name.length).toLowerCase() === name.toLowerCase() && /^[\s,]?$/.test(rest.charAt(name.length)));
    if (name) {
      brief.targetHint = name;
      rest = rest.slice(name.length).trim();
    }
  }
  if (!parseVmFields(rest, brief)) return null;
  return newVmRequest(engine, brief);
}

export function newVmRequest(engine, brief = {}) {
  const all = requests(engine);
  const state = { id: randomUUID(), state: 'draft', createdAt: Date.now(), brief };
  // Only cull abandoned drafts. Requests with a possible remote effect are receipts.
  for (const draft of Object.values(all)) if (draft.state === 'draft' && draft.createdAt < Date.now() - 30 * 86400000) delete all[draft.id];
  all[state.id] = state;
  engine.store.flush();
  return state;
}

function request(engine, id) {
  if (!Object.hasOwn(requests(engine), id)) throw problem(404, 'VM request not found');
  return requests(engine)[id];
}

function connection(engine, item) {
  if (item.state === 'proposed' || item.lib !== 'proxmox' || item.via !== 'token' || !item.secret || !item.address) return null;
  const meta = engine.vault.list().find(entry => entry.name === item.secret && entry.type === 'token');
  if (!meta) return null;
  try {
    const host = item.address.includes(':') && !item.address.startsWith('[') ? `[${item.address}]` : item.address;
    const url = new URL(`https://${host}:${item.port || 8006}`);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    if (item.url && new URL(item.url).origin !== url.origin) return null;
    return { id: item.id, name: item.name, origin: url.origin, credentialId: meta.id };
  } catch { return null; }
}

const targets = engine => engine.infra.items.map(item => connection(engine, item)).filter(Boolean);
const publicTarget = ({ id, name, origin }) => ({ id, name, origin });

export function vmRequestView(engine, id) {
  const draft = request(engine, id);
  const linked = targets(engine);
  const hint = draft.brief.targetHint?.toLowerCase();
  const matches = hint ? linked.filter(target => [target.name.toLowerCase(), new URL(target.origin).hostname.toLowerCase()].includes(hint)) : linked;
  const { credentialId, ...receiptTarget } = draft.target || {};
  return {
    ...draft, target: draft.target ? receiptTarget : undefined, targets: linked.map(publicTarget),
    suggested: matches.length === 1 ? matches[0].id : null, vaultLocked: engine.vault.exists && !engine.vault.unlocked,
  };
}

function getTarget(engine, id) {
  const target = targets(engine).find(item => item.id === id);
  if (!target) throw problem(409, 'Choose a linked Proxmox API connection');
  if (!engine.vault.unlocked) throw problem(409, 'Unlock the Secrets vault before contacting Proxmox');
  const token = engine.vault.value(target.credentialId);
  if (!token || /[\r\n]/.test(token)) throw problem(409, 'The saved Proxmox token is unavailable');
  return { target, token };
}

async function remote(engine, { target, token }, path, body, query = {}) {
  // Start with the reviewed connection's origin. Request fields can only
  // select a path or query on that origin, even if a future caller adds one.
  const endpoint = new URL(target.origin);
  endpoint.pathname = '/api2/json' + path;
  for (const [key, value] of Object.entries(query)) endpoint.searchParams.set(key, value);
  let response;
  try {
    const headers = { accept: 'application/json', ...API.proxmox.auth(token) };
    if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
    response = await (engine.proxmoxFetch || fetchFor(engine.infra.get(target.id)))(endpoint, {
      headers, method: body ? 'POST' : 'GET', body, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
  } catch (e) { throw problem(502, e?.cause?.code === 'CERT_PIN_MISMATCH' || e?.code === 'CERT_PIN_MISMATCH' ? 'Proxmox showed a different certificate from the one you trusted. Check it, then trust it again under Infrastructure, Update.' : 'Proxmox could not be reached over trusted HTTPS. Check the connection, or if Proxmox uses its own self-signed certificate, tick Trust this device\'s own certificate under Infrastructure, Update.'); }
  if (!response.ok) {
    await response.body?.cancel();
    if ([401, 403].includes(response.status)) throw problem(response.status, 'Proxmox refused this token or its permissions.');
    throw problem(502, `Proxmox answered with HTTP ${response.status}.`);
  }
  try {
    const reader = response.body.getReader(), chunks = [];
    let size = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 2_000_000) throw Error('Response too large');
        chunks.push(value);
      }
    } finally { await reader.cancel().catch(() => {}); }
    return JSON.parse(Buffer.concat(chunks).toString('utf8')).data;
  } catch { throw problem(502, 'Proxmox did not return a readable API response.'); }
}

async function onlineNodes(engine, access) {
  const nodes = await remote(engine, access, '/nodes');
  if (!Array.isArray(nodes)) throw problem(502, 'Could not verify which Proxmox nodes are online');
  return nodes.filter(node => node.status === 'online' && validNode.test(node.node ?? '')).map(node => node.node);
}

export async function vmInventory(engine, id, targetId) {
  const draft = request(engine, id), access = getTarget(engine, targetId);
  if (draft.state !== 'draft') throw problem(409, 'This request has already been submitted');
  const [nodes, next] = await Promise.all([onlineNodes(engine, access), remote(engine, access, '/cluster/nextid')]);
  const nextId = Number(next);
  if (!Number.isSafeInteger(nextId) || nextId < 100 || nextId > 999999999) throw problem(502, 'Proxmox did not return an available VM ID');
  return { target: publicTarget(access.target), nodes, nextId };
}

function vmConfig(body) {
  const { name, node, vmid, cores, memory } = body;
  if (typeof name !== 'string' || !validName.test(name)) throw problem(400, 'Enter a VM name using letters, numbers and hyphens');
  if (typeof node !== 'string' || !validNode.test(node)) throw problem(400, 'Choose an online Proxmox node');
  for (const [label, value, min, max] of [['VM ID', vmid, 100, 999999999], ['CPU cores', cores, 1, 128], ['Memory in MiB', memory, 128, 1048576]]) {
    if (!Number.isSafeInteger(value) || value < min || value > max) throw problem(400, `${label} must be a whole number between ${min} and ${max}`);
  }
  return { name, node, vmid, cores, memory };
}

const receiptMarker = draft => 'Apiary VM request ' + draft.id;
const vmPath = ({ node, vmid }) => `/nodes/${encodeURIComponent(node)}/qemu/${vmid}/config`;

async function verify(engine, access, draft) {
  const vm = draft.config;
  if (draft.upid) {
    const task = await remote(engine, access, `/nodes/${encodeURIComponent(vm.node)}/tasks/${encodeURIComponent(draft.upid)}/status`);
    if (task?.status !== 'stopped') return;
    if (task.exitstatus !== 'OK') {
      draft.state = 'failed';
      draft.detail = 'Proxmox reported a failed creation task. Inspect the node for partial changes before starting a new request.';
      return;
    }
  }
  const config = await remote(engine, access, vmPath(vm));
  if (config?.description !== receiptMarker(draft) || config.name !== vm.name || config.lock ||
      Number(config.cores ?? 1) !== vm.cores || Number(config.memory) !== vm.memory) return;
  draft.state = 'verified';
  draft.detail = 'Proxmox confirmed the VM ID, name, CPU cores and memory.';
  draft.verifiedAt = Date.now();
  engine.audit.add('infra', { actor: 'Apiary', action: 'verified Proxmox VM creation', detail: `${draft.target.name} / ${vm.node} / ${vm.vmid}` });
}

async function checkReceipt(engine, access, draft) {
  try { await verify(engine, access, draft); }
  catch { /* A slow or unreachable API is not evidence that the VM failed. */ }
  engine.store.flush();
  return vmRequestView(engine, draft.id);
}

export async function submitVmRequest(engine, id, body) {
  const draft = request(engine, id);
  if (draft.state !== 'draft' || pending.has(draft)) throw problem(409, 'This request has already been submitted. Check its result.');
  if (engine.updateHold) throw problem(409, 'An Apiary update is waiting. Submit after it completes.');
  const config = vmConfig(body), access = getTarget(engine, body.targetId);
  if (body.reviewedOrigin !== access.target.origin || body.reviewedName !== access.target.name) throw problem(409, 'The connection changed. Load and review it again.');
  pending.add(draft);
  try {
    const nodes = await onlineNodes(engine, access);
    if (!nodes.includes(config.node)) throw problem(409, 'The selected Proxmox node is no longer online');
    const next = await remote(engine, access, '/cluster/nextid', undefined, { vmid: config.vmid });
    if (Number(next) !== config.vmid) throw problem(409, 'Proxmox did not confirm that VM ID is available');
    const fresh = getTarget(engine, body.targetId);
    if (JSON.stringify(fresh) !== JSON.stringify(access)) throw problem(409, 'The connection changed during review. Reload the request.');
    Object.assign(draft, { state: 'pending', config, target: access.target, submittedAt: Date.now(),
      detail: 'Creation was requested. Check the result before attempting another creation.' });
    engine.store.flush();
    const { vmid, name, cores, memory, node } = config;
    try {
      const result = await remote(engine, access, `/nodes/${encodeURIComponent(node)}/qemu`, new URLSearchParams({
        vmid, name, cores, memory, start: '0', description: receiptMarker(draft),
      }));
      if (typeof result === 'string' && result.startsWith('UPID:') && result.length <= 512) draft.upid = result;
    } catch (error) {
      draft.detail = [401, 403].includes(error.status) ? error.message + ' Check on Proxmox before creating a new request.'
        : 'Apiary could not confirm the response. Check whether Proxmox created the VM before making another request.';
    }
    return await checkReceipt(engine, fresh, draft);
  } finally { pending.delete(draft); }
}

export async function recheckVmRequest(engine, id) {
  const draft = request(engine, id);
  if (draft.state !== 'pending' || pending.has(draft)) return vmRequestView(engine, id);
  const access = getTarget(engine, draft.target.id);
  if (access.target.origin !== draft.target.origin || access.target.credentialId !== draft.target.credentialId) throw problem(409, 'The original connection changed. Inspect the VM on Proxmox before retrying.');
  pending.add(draft);
  try { return await checkReceipt(engine, access, draft); }
  finally { pending.delete(draft); }
}
