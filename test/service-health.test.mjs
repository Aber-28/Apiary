import assert from 'node:assert/strict';
import { inspectService, checkServiceHealth, serviceMonitorConfig } from '../src/service-health.js';
import { setup } from './harness.mjs';

const reply = value => new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } });
const apis = {
  '/api2/json/cluster/resources': { data:[
    { type:'qemu', name:'Expected', vmid:100, status:'stopped' },
    { type:'qemu', name:'Intentional', vmid:101, status:'stopped' },
    { type:'node', name:'TestNode', mem:90, maxmem:100 },
  ] },
  '/api/v1/nodes': { items:[{ metadata:{name:'node'}, status:{conditions:[{ type:'Ready', status:'False' }]}}] },
  '/api/v1/pods': { items:[
    { metadata:{namespace:'demo',name:'loop'}, status:{containerStatuses:[{state:{waiting:{reason:'CrashLoopBackOff'}}}]} },
    { metadata:{namespace:'demo',name:'done'}, status:{phase:'Succeeded',conditions:[{type:'Ready',status:'False'}]} },
  ]},
  '/api/endpoints/4/docker/containers/json': [
    { Names:['/healthy'], State:'running', Status:'Up (healthy)' },
    { Names:['/dead'], State:'exited' }, { Names:['/once'], State:'exited' }, { Names:['/loop'], State:'restarting' },
  ],
  '/api/vcenter/host': [{ host:'host-1',connection_state:'DISCONNECTED' }],
  '/api/vcenter/vm': [{ vm:'vm-1',power_state:'POWERED_OFF' }],
  '/api/vcenter/datastore': [{ datastore:'store-1',capacity:100,free_space:9 }],
  '/repos/owner/repo': { default_branch:'main' },
  '/repos/owner/repo/actions/runs': { workflow_runs:[{ workflow_id:1, conclusion:'success' },{ workflow_id:1, conclusion:'failure' }] },
  '/repos/owner/repo/dependabot/alerts': [{}],
  '/repos/owner/repo/code-scanning/alerts': [],
};
const calls = [];
const fetchImpl = async (url, opts) => {
  assert.equal(opts.redirect,'error');
  calls.push([url.pathname,opts]);
  if (url.pathname === '/api/session') return opts.method === 'POST' ? reply('synthetic session') : new Response(null,{status:204});
  if (url.hostname === 'api.github.com') assert.equal(opts.headers.authorization, 'Bearer synthetic');
  assert.ok(Object.hasOwn(apis,url.pathname), 'unexpected endpoint ' + url.pathname);
  return reply(apis[url.pathname]);
};
const runGovc = async (_cmd,[command,json,simple,reference,property],options) => {
  assert.deepEqual([command,json,simple],['object.collect','-json','-s']);
  assert.equal(options.env.GOVC_INSECURE,'false');
  assert.equal(options.env.GOVC_PERSIST_SESSION,'false');
  const data = {
    triggeredAlarmState:[{alarm:{value:'alarm-4'},overallStatus:'red'}],
    datastore:[{value:'datastore-1'}], summary:{capacity:100,freeSpace:4}, 'runtime.powerState':'poweredOff',
  };
  assert.match(reference,/^(HostSystem|Datastore|VirtualMachine):/);
  assert.ok(Object.hasOwn(data,property));
  return {code:0,stdout:JSON.stringify(data[property])};
};
const item = { url:'https://test.example', secret:'Fixture' };
const keys = findings => findings.map(f => f.key);
assert.deepEqual(keys(await inspectService({ ...item,monitor:{type:'proxmox',expectedGuests:['100']} },'synthetic',{fetchImpl})),['guest-stopped:Expected','node-memory:TestNode']);
assert.deepEqual(keys(await inspectService({ ...item,monitor:{type:'kubernetes'} },'synthetic',{fetchImpl})),['node-not-ready:node','crash-loop:demo/loop']);
assert.deepEqual(keys(await inspectService({ ...item,monitor:{type:'portainer',endpointId:4,expectedContainers:['dead']} },'synthetic',{fetchImpl})),['container-exited:/dead','container-restarting:/loop']);
assert.deepEqual(keys(await inspectService({ ...item,monitor:{type:'vsphere',expectedGuests:['vm-1']} },{username:'test',password:'synthetic'},{fetchImpl,runGovc})),['host-alarm-host-1:alarm-4','host-disconnected:host-1','vm-stopped:vm-1','datastore:store-1']);
assert.equal(calls.at(-1)[1].method,'DELETE');
assert.deepEqual(keys(await inspectService({ ...item,monitor:{type:'esxi',hostId:'ha-host',expectedGuests:['vm-1']} },{username:'test',password:'synthetic'},{runGovc})),['host-alarm-ha-host:alarm-4','datastore:datastore-1','vm-stopped:vm-1']);
assert.deepEqual(keys(await inspectService({ ...item,url:'https://github.com/owner/repo',monitor:{type:'github',repository:'owner/repo'} },'synthetic',{fetchImpl})),['github-1']);
const web = { host:'test.example',http:{status:200},tls:{ok:true,validTo:Date.now(),daysLeft:3},domain:{ok:true,daysLeft:5} };
assert.deepEqual(keys(await inspectService({ ...item,type:'website' },null,{inspectWeb:async()=>web})),['tls-expiry','domain-expiry']);
assert.throws(()=>serviceMonitorConfig({...item,url:'http://test.example'},{type:'proxmox'}),/HTTPS/);

const {engine,call,done} = await setup('apiary-service-health');
const device = engine.infra.add({ ...item,name:'Fixture',type:'service' });
assert.equal((await call('/api/infra/'+device.id+'/monitor','PUT',{type:'proxmox'})).status,200);
engine.vault.init('a synthetic health test passphrase');
engine.vault.add('Fixture','synthetic','','',{type:'token'});
const alerts = [];
engine.on('ticket', event => alerts.push(event.kind));
const hit = { key:'node-memory:TestNode',summary:'TestNode memory is at least 90% used' };
engine.serviceInspector = async () => [hit];
await checkServiceHealth(engine);
await checkServiceHealth(engine);
assert.equal(engine.tickets.list.length,1);
assert.deepEqual(alerts,['needs-you']);
assert.ok(engine.health.evaluate().some(f=>f.id.startsWith('service-health-')));
engine.serviceInspector = async () => { throw Error('unavailable'); };
await checkServiceHealth(engine);
assert.equal(engine.tickets.list.filter(t=>t.status==='open').length,2);
engine.serviceInspector = async () => [];
await checkServiceHealth(engine);
assert.equal(engine.tickets.list.filter(t=>t.status==='resolved').length,2);
engine.serviceInspector = async () => [hit];
await checkServiceHealth(engine);
engine.serviceInspector = async () => [];
await checkServiceHealth(engine);
engine.serviceInspector = async () => [hit];
await checkServiceHealth(engine);
const awaitingReview = engine.tickets.list.find(t=>t.awaitingFix && t.reference.kind==='service-health:node-memory:TestNode');
assert.ok(awaitingReview);
const ticketCount = engine.tickets.list.length;
engine.serviceInspector = async () => [];
await checkServiceHealth(engine);
assert.equal(awaitingReview.status, 'open');
engine.serviceInspector = async () => [hit];
await checkServiceHealth(engine);
assert.equal(engine.tickets.list.length, ticketCount, 'a returning finding reuses its open permanent-fix ticket');
assert.equal(device.serviceHealth.active[hit.key], awaitingReview.id);
assert.equal((await call('/api/infra/'+device.id+'/monitor','PUT',{enabled:false})).status,200);
assert.equal(device.monitor,null);
assert.equal(device.serviceHealth,undefined);
done();
