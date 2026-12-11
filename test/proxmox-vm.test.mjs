import assert from 'node:assert/strict';
import { setup } from './harness.mjs';

const { call, engine, until, done } = await setup('apiary-proxmox');
const base = '/api/proxmox/vm-requests';
const chat = (await call('/api/chat')).body.id;
const messages = '/api/agents/' + chat + '/messages';
await call(messages, 'POST', { text: 'Create a VM named shop on Proxmox with 2 cores and 4 GB RAM' });
const posted = (await call(messages)).body.at(-1);
assert.match(posted.text, /No Proxmox API connection/);
const endpoint = base + '/' + posted.vmRequestId;
let draft = (await call(endpoint)).body;
assert.deepEqual(draft.targets, []);
assert.deepEqual([draft.brief.name, draft.brief.cores, draft.brief.memory], ['shop', 2, 4096]);

engine.vault.init('a strong fixture passphrase');
const addHost = async (name, address) => {
  const { status, body } = await call('/api/library/proxmox/add', 'POST', { name, address, method: 'token', secret: 'fixture@pve!api=fixture-only' });
  assert.equal(status, 201);
  return body;
};
const first = await addHost('Lab', 'first.example.test');
draft = (await call(endpoint)).body;
assert.equal(draft.suggested, first.id, 'resume the same request after linking Proxmox');
assert.doesNotMatch(JSON.stringify(draft), /fixture-only/);
const second = await addHost('Backup lab', 'second.example.test');
draft = (await call(endpoint)).body;
assert.deepEqual(draft.targets.map(host => host.id), [first.id, second.id]);
assert.equal(draft.suggested, null, 'ask which one when several could match');
await call(messages, 'POST', { text: 'Create a VM named spare on Proxmox Backup lab' });
const namedId = (await call(messages)).body.at(-1).vmRequestId;
assert.equal((await call(base + '/' + namedId)).body.suggested, second.id, 'reuse an explicitly named linked target');
for (const instruction of [
  'Create a VM on Proxmox, install Docker on it and deploy the website there',
  'Create a VM on Proxmox for testing, then write a report',
  'Create a VM with a bridged network on Proxmox Backup lab',
]) {
  const count = Object.keys(engine.store.data.proxmoxVmRequests).length;
  await call(messages, 'POST', { text: instruction });
  await until(async () => (await call(messages)).body.some(message =>
    message.role === 'agent' && message.text.includes(instruction)));
  assert.equal(Object.keys(engine.store.data.proxmoxVmRequests).length, count, 'keep unsupported instructions in the normal chat');
}
const posts = [];
const configs = new Map();
let drop = true, hide = false;
engine.proxmoxFetch = async (url, init) => {
  assert.equal(url.origin, 'https://first.example.test:8006');
  assert.equal(init.redirect, 'error');
  assert.equal(init.headers.authorization, 'PVEAPIToken=fixture@pve!api=fixture-only');
  if (url.pathname.endsWith('/nodes')) return Response.json({ data: [{ node: 'lab1', status: 'online' }, { node: 'lab2', status: 'offline' }] });
  if (url.pathname.endsWith('/nextid')) return Response.json({ data: url.searchParams.get('vmid') || '120' });
  if (url.pathname.endsWith('/qemu')) {
    assert.equal(init.method, 'POST');
    const config = Object.fromEntries(init.body);
    assert.equal(config.start, '0');
    posts.push(config);
    configs.set(config.vmid, config);
    if (drop) throw Error('Fixture: connection lost after submission');
    return Response.json({ data: 'UPID:test' });
  }
  if (url.pathname.endsWith('/status')) return Response.json({ data: { status: 'stopped', exitstatus: 'OK' } });
  const vmid = /\/qemu\/(\d+)\/config$/.exec(url.pathname)?.[1];
  if (vmid && !hide && configs.has(vmid)) return Response.json({ data: configs.get(vmid) });
  return new Response(null, { status: 404 });
};

const inventory = (await call(endpoint + '/inventory?target=' + first.id)).body;
assert.deepEqual(inventory.nodes, ['lab1']);
assert.equal(inventory.nextId, 120);
const spec = { targetId: first.id, reviewedName: inventory.target.name, reviewedOrigin: inventory.target.origin,
  node: 'lab1', name: 'shop', vmid: 120, cores: 2, memory: 4096 };
assert.equal((await call(endpoint + '/submit', 'POST', { ...spec, reviewedOrigin: 'https://other.example.test' })).status, 409);
assert.equal(posts.length, 0);
hide = true;
const responses = await Promise.all([call(endpoint + '/submit', 'POST', spec), call(endpoint + '/submit', 'POST', spec)]);
assert.deepEqual(responses.map(res => res.status).sort(), [200, 409]);
assert.equal((await call(endpoint)).body.state, 'pending');
assert.equal(posts.length, 1);
hide = false;
const verified = (await call(endpoint + '/recheck', 'POST', {})).body;
assert.equal(verified.state, 'verified');
assert.equal((await call(endpoint + '/submit', 'POST', spec)).status, 409);
assert.equal(posts.length, 1, 'verification never replays a create request');

drop = false;
const other = (await call(base, 'POST', {})).body;
const result = (await call(base + '/' + other.id + '/submit', 'POST', { ...spec, vmid: 121, name: 'another-vm' })).body;
assert.equal(result.state, 'verified', 'successful task and VM configuration are both verified');
console.log('No host, one host, several hosts, named target, approval snapshot, concurrency and VM verification passed');
done();
