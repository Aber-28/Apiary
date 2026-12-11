import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import { setImmediate } from 'node:timers/promises';
import { inspectConnector, extraMonitorConfig } from '../src/connector-health.js';
import { inspectService, serviceMonitorConfig } from '../src/service-health.js';
import { alertChannelConfig, webhookTarget, sendSmtp, startAlertChannels } from '../src/alert-channels.js';

const now = Date.parse('2026-12-10T12:00:00Z');
const old = '2026-12-08T12:00:00Z';
const recent = '2026-12-10T11:50:00Z';
const responses = {
  '/api2/json/admin/datastore/depot/snapshots':{data:[{'backup-time':Date.parse(old)/1000}]},
  '/api2/json/nodes/localhost/tasks?limit=100':{data:[{worker_type:'backup',status:'error',endtime:Date.parse(recent)/1000}]},
  '/api/v1/sessions?typeFilter=Backup&orderColumn=CreationTime&orderAsc=false&limit=100':{data:[{result:{result:'Success'},endTime:old},{result:{result:'Failed'},endTime:recent}]},
  '/api/v2/tailnet/team.example/devices':{devices:[{id:'one',name:'test',authorized:false}]},
  ['/api/v1/query?query=' + encodeURIComponent('up == 0')]:{status:'success',data:{result:[{metric:{job:'fixture',instance:'one'}}]}},
  '/api/v1/alerts':{status:'success',data:{alerts:[{state:'firing',labels:{alertname:'Fixture'}}]}},
  '/api/v3/events/events/?action=login_failed&ordering=-created&page_size=100':{results:Array.from({length:5},()=>({created:recent}))},
  '/status.php':{installed:true,maintenance:true},
  '/System/Info/Public':{Version:'10.0',StartupWizardCompleted:false},
  '/api/stats':{cameras:{office:{camera_fps:0},outside:{camera_fps:4}}},
};
const gets = [];
const get = async (path,headers) => { gets.push([path,headers]); assert.ok(Object.hasOwn(responses,path),path); return responses[path]; };
const requests = [];
const request = async (path,options) => { requests.push([path,options]); return {access_token:'synthetic bearer'}; };
const opts = { get,request,now };
const keys = findings => findings.map(entry=>entry.key);
assert.deepEqual(keys(await inspectConnector('pbs',{scope:'depot',maxAgeHours:24},'test',opts)),['backup-stale','backup-failed']);
assert.match(gets[0][1].authorization,/^PBSAPIToken=/);
assert.deepEqual(keys(await inspectConnector('veeam',{scope:'1.2-rev1',maxAgeHours:24},{username:'test',password:'synthetic'},opts)),['backup-stale','backup-failed']);
assert.equal(requests.at(-1)[1].body.get('grant_type'),'password');
assert.deepEqual(keys(await inspectConnector('tailscale',{scope:'team.example'},'test',opts)),['device-review:one']);
assert.deepEqual(keys(await inspectConnector('prometheus',{},'test',opts)),['target-down:fixture/one','alert-firing:Fixture']);
assert.deepEqual(keys(await inspectConnector('authentik',{},'test',opts)),['failed-logins']);
assert.deepEqual(await inspectConnector('vaultwarden',{},null,opts),[]);
assert.equal(requests.at(-1)[0],'/alive');
assert.deepEqual(keys(await inspectConnector('nextcloud',{},null,opts)),['maintenance']);
assert.deepEqual(keys(await inspectConnector('jellyfin',{},null,opts)),['unconfigured']);
assert.deepEqual(keys(await inspectConnector('frigate',{},'test',opts)),['camera-offline:office']);
assert.throws(()=>extraMonitorConfig({type:'pbs'},{scope:'..'},new URL('https://pbs.example'),Error));
assert.throws(()=>serviceMonitorConfig({secret:'Tailnet',url:'https://example.test'},{type:'tailscale',scope:'team.example'}),/api\.tailscale\.com/);
assert.deepEqual(await inspectService({ url:'https://vault.example',monitor:{type:'vaultwarden'} },null,{fetchImpl:async(url,init)=>{
  assert.equal(url.pathname,'/alive');
  assert.equal(init.headers.authorization,undefined);
  assert.equal(init.redirect,'error');
  return new Response('fixture');
}}),[]);

const channels = alertChannelConfig(JSON.stringify([
  {type:'slack',secret:'Slack fixture'},
  {type:'discord',secret:'Discord fixture'},
  {type:'smtp',secret:'Mail fixture',host:'smtp.example.test',from:'apiary@example.test',to:'owner@example.test'},
]));
assert.throws(()=>alertChannelConfig(JSON.stringify([channels[0],channels[0]])),/unique/);
assert.throws(()=>webhookTarget('slack','https://hooks.slack.com.example.test/services/a/b/c'),/official/);
assert.throws(()=>webhookTarget('discord','https://discord.com/api/webhooks/123/fake?thread_id=1'),/official/);

const sent = [];
class FakeSmtp extends Duplex {
  setTimeout() {}
  _read() {}
  _write(data,_encoding,next) {
    const line = data.toString();
    sent.push(line);
    if (line.startsWith('EHLO')) this.push('250-server\r\n250 AUTH PLAIN\r\n');
    else if (line.startsWith('AUTH')) this.push('235 accepted\r\n');
    else if (line === 'DATA\r\n') this.push('354 then dot\r\n');
    else if (line !== 'QUIT\r\n') this.push('250 accepted\r\n');
    next();
  }
}
await sendSmtp(channels[2],'user','fixture','A test\n.second line',options => {
  assert.equal(options.rejectUnauthorized,true);
  assert.equal(options.port,465);
  const socket = new FakeSmtp();
  queueMicrotask(()=>socket.push('220 test server\r\n'));
  return socket;
});
assert.ok(sent.some(line=>line.includes('\r\n..second line\r\n.\r\n')));

const engine = new EventEmitter();
const values = { 'Slack fixture':'https://hooks.slack.com/services/a/b/c', 'Discord fixture':'https://discord.com/api/webhooks/123/fake','Mail fixture':'synthetic' };
engine.vault = { unlocked:true, byName:name=>({id:name}), value:id=>values[id], user:()=> 'mail-user' };
engine.audit = { add:()=>assert.fail('delivery should succeed') };
const deliveries = [];
const stop = startAlertChannels(engine,channels,{
  fetchImpl:async(_url,options)=>{ deliveries.push(options.body); return new Response(null,{status:204}); },
  smtp:async(_channel,_user,_pass,text)=>deliveries.push(text),
});
const event = { ticket:{ num:22,title:'Private fixture title' },kind:'needs-you',text:'Sensitive fixture' };
engine.emit('ticket',event);
engine.emit('ticket',event);
await setImmediate();
assert.equal(deliveries.length,3);
assert.ok(deliveries.every(text=>text.includes('TK-0022') && !text.includes('Private fixture') && !text.includes('Sensitive fixture')));
stop();
console.log('Official connector probes, private notification payloads and SMTP transport fixtures passed');
