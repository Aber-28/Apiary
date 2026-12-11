import assert from 'node:assert/strict';
import { GmailMonitor, gmailBriefItems, setGmailMonitor } from '../src/gmail-monitor.js';
import { pack } from '../src/gmail.js';
import { setup } from './harness.mjs';
import { buildBrief } from '../src/brief.js';

const {engine,call,store,done} = await setup('apiary-gmail-monitor');
engine.vault.init('a synthetic mailbox fixture passphrase');
const saved = engine.vault.add('Gmail fixture@gmail.com',pack('client','secret','refresh'),'','',{type:'token'});
engine.vault.add('Gmail business@example.test',pack('client','secret','refresh'),'','',{type:'token'});
let time = Date.parse('2026-12-10T12:00:00Z'), current = ['fixture-a'];
const configs = [
  {name:'Urgent',query:'label:urgent',delivery:'alert'},
  {name:'Bills',query:'label:bills',delivery:'brief'},
];
assert.equal((await call('/api/gmail/monitor')).body.accounts.length,1);
assert.equal((await call('/api/gmail/monitor','PUT',{enabled:true,accountId:saved.id,rules:[]})).status,400);
assert.throws(()=>setGmailMonitor(engine,{enabled:true,accountId:saved.id,rules:[configs[0],configs[0]]},time),/different name/);
const row = setGmailMonitor(engine,{enabled:true,accountId:saved.id,rules:configs},time);

const alerts = [], requests = [];
engine.on('ticket',event=>alerts.push(event));
const json = data => new Response(JSON.stringify(data),{headers:{'content-type':'application/json'}});
const monitor = new GmailMonitor(engine,{now:()=>time,fetchImpl:async(input,init)=>{
  const url = new URL(input);
  requests.push([url,init]);
  assert.equal(init.redirect,'error');
  if (url.hostname==='oauth2.googleapis.com') {
    assert.equal(init.method,'POST');
    assert.equal(new URLSearchParams(init.body).get('grant_type'),'refresh_token');
    return json({access_token:'synthetic'});
  }
  assert.equal(url.hostname,'gmail.googleapis.com');
  assert.match(url.pathname,/\/users\/me\/messages$/);
  assert.equal(url.searchParams.get('fields'),'messages(id),nextPageToken');
  assert.equal(init.method,undefined);
  assert.match(url.searchParams.get('q'),/^after:\d+ before:\d+ \(label:(urgent|bills)\)$/);
  return json({messages:current.map(id=>({id}))});
}});

time += 300000;
await monitor.poll();
assert.equal(alerts.length,1);
assert.equal(store.data.gmailMonitorCounts.status.state,'ok');
assert.deepEqual(gmailBriefItems(store,time),['Urgent: 1 match','Bills: 1 match']);
assert.ok(buildBrief(engine,time).short.includes('2 rules matched messages'));
await monitor.poll();
assert.equal(alerts.length,1,'overlapping searches do not send duplicates');
time += 300000;
current = ['fixture-a','fixture-b'];
await monitor.poll();
assert.equal(alerts.length,2);
assert.ok(!JSON.stringify(alerts).includes('fixture-b'));
assert.ok(!JSON.stringify(alerts).includes('label:urgent'));
assert.ok(!JSON.stringify(store.data.gmailMonitorCounts).includes('synthetic'));

const renamed = { ...row.rules[0], name:'Priority' };
setGmailMonitor(engine,{enabled:true,accountId:saved.id,rules:[renamed,row.rules[1]]},time);
await monitor.poll();
assert.equal(alerts.length,2,'renaming a rule preserves deduplication');
assert.deepEqual(gmailBriefItems(store,time),['Priority: 2 matches','Bills: 2 matches']);
const broken = new GmailMonitor(engine,{now:()=>time,fetchImpl:async()=>new Response('private failure',{status:500})});
await broken.poll();
assert.equal(store.data.gmailMonitorCounts.status.state,'unavailable');
assert.ok(!JSON.stringify(store.data.gmailMonitorCounts).includes('private failure'));
const before = requests.length;
setGmailMonitor(engine,{enabled:false,accountId:saved.id,rules:[]},time);
await monitor.poll();
assert.equal(requests.length,before);
assert.deepEqual(gmailBriefItems(store,time),[]);
console.log('Read-only Gmail rules, deduplication, generic alerts and brief counts passed');
done();
