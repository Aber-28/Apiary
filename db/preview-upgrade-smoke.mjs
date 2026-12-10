import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const phase=process.argv[2], file=process.env.PREVIEW_UPGRADE_RECORD;
const baseline=process.env.PREVIEW_UPGRADE_BASELINE||'DP4';
assert.ok(['DP4','DP8','DP9','Beta 3'].includes(baseline));
const offline = ['DP9','Beta 3'].includes(baseline);
const base=process.env.PREVIEW_BASE||'http://127.0.0.1:7793';
const password=process.env.PREVIEW_UPGRADE_TEST_PASSWORD;
assert.ok(file&&password);
let cookie='';
async function call(path,body,expected=200,method=body===undefined?'GET':'POST'){
 const res=await fetch(base+path,{method,signal:AbortSignal.timeout(20000),headers:{'content-type':'application/json',...(cookie?{cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.equal(res.status,expected,await res.clone().text());
 if(path==='/api/login')cookie=res.headers.get('set-cookie').split(';',1)[0];
 const data=await res.json();return Object.hasOwn(data,'result')?data.result:data;
}
await call('/api/preview/health',undefined,401);
await call('/api/login',{username:'upgrade-user',password});
assert.equal((await call('/api/preview/health')).enabled,true);
if(phase==='before'){
 const agent=await call('/api/chat');
 const task=await call('/api/tasks',{title:'Existing verified '+baseline+' task',notes:'Preserve completed work and evidence'},201);
 const link=(await call('/api/preview/board',{legacyTaskId:task.id})).link;
 const run=await call('/api/preview/run',{...link,realAgentId:agent.id});
 assert.equal(run.task.status,'blocked');
 assert.equal(await call('/api/preview/verify',{...link,id:run.attempts[0].id,accepted:true,rationale:baseline+' independent review'}),true);
 const dependent=await call('/api/tasks',{title:'Existing pending '+baseline+' task'},201);
 await call('/api/tasks/'+dependent.id,{blockedBy:[task.id]},200,'PUT');
 const dep=(await call('/api/preview/board',{legacyTaskId:dependent.id})).link;
 const completed=await call('/api/preview/status',link);
 assert.equal(completed.task.status,'done');
 const extra={};
 if(offline){
  const interrupted=await call('/api/tasks',{title:'Crash recovery fixture'},201);
  extra.recoveryLink=(await call('/api/preview/board',{legacyTaskId:interrupted.id})).link;
 }
 if(baseline!=='DP4'){
  const queued=await call('/api/tasks',{title:'Existing queued '+baseline+' task'},201);
  extra.queuedLink=(await call('/api/preview/board',{legacyTaskId:queued.id})).link;
  extra.schedule=await call('/api/preview/schedule',{...extra.queuedLink,realAgentId:agent.id,dueAt:new Date(Date.now()+3600000).toISOString()});
  assert.equal(extra.schedule.state,'queued');
  const failed=await call('/api/tasks',{title:'recover-flaky '+baseline+' upgrade fixture'},201);
  extra.failedLink=(await call('/api/preview/board',{legacyTaskId:failed.id})).link;
  await call('/api/preview/run',{...extra.failedLink,realAgentId:agent.id},500);
  extra.failedState=await call('/api/preview/status',extra.failedLink);
  assert.equal(extra.failedState.attempts[0].status,'failed');
  assert.ok(extra.failedState.evidence.some(e=>e.kind==='execution-failure'));
 }
 writeFileSync(file,JSON.stringify({task,link,dependent,dep,agentId:agent.id,attempt:completed.attempts[0].id,report:completed.evidence[0].payload.report,extra}),{mode:0o600});
 console.log('Created populated '+baseline+' database with verified work, pending dependency and active web login');
}else if(phase==='after'){
 const record=JSON.parse(readFileSync(file,'utf8'));
 const state=await call('/api/preview/status',record.link);
 assert.equal(state.task.status,'done');
 assert.equal(state.attempts.length,1);
 assert.equal(state.attempts[0].id,record.attempt);
 assert.equal(state.evidence.find(e=>e.kind==='agent-report').payload.report,record.report);
 assert.ok(state.verifications.some(v=>v.accepted&&v.rationale===baseline+' independent review'));
 assert.equal(state.task.artifact_contract,null);
 assert.equal((await call('/api/tasks/'+record.task.id)).postgresStatus,'done');
 if(offline){
  const link=record.extra.recoveryLink;
  let recovered;
  for(let i=0;i<20;i++){
   recovered=await call('/api/preview/status',link);
   if(recovered.attempts[0]?.status==='interrupted')break;
   await new Promise(resolve=>setTimeout(resolve,300));
  }
  assert.equal(recovered.attempts.length,1);
  assert.equal(recovered.attempts[0].status,'interrupted');
  assert.equal(recovered.evidence.length,0);
  await call('/api/preview/run',{...link,realAgentId:record.agentId},409);
  assert.equal((await call('/api/preview/status',link)).attempts.length,1);
  console.log('Expired attempt reconciled after application and database restart without replay');
 }
 const dependent=await call('/api/preview/status',record.dep);
 assert.equal(dependent.task.status,'todo');
 assert.equal(dependent.dependencies[0].id,record.link.taskId);
 assert.equal(dependent.dependencies[0].status,'done');
 const run=await call('/api/preview/run',{...record.dep,realAgentId:record.agentId});
 assert.equal(run.task.status,'blocked');
 assert.equal(await call('/api/preview/verify',{...record.dep,id:run.attempts[0].id,accepted:true,rationale:'Verified after upgrade'}),true);
 if(baseline!=='DP4'){
  const {queuedLink,schedule,failedLink,failedState}=record.extra;
  const queued=await call('/api/preview/status',queuedLink);
  assert.equal(queued.attempts.length,0);
  assert.equal(queued.schedules[0].id,schedule.id);
  assert.equal(queued.schedules[0].due_at,schedule.due_at);
  assert.equal(queued.schedules[0].worker_id,schedule.worker_id);
  assert.equal(queued.schedules[0].state,'queued');
  const failed=await call('/api/preview/status',failedLink);
  assert.deepEqual(failed.attempts,failedState.attempts);
  assert.deepEqual(failed.evidence,failedState.evidence);
  await call('/api/preview/run',{...failedLink,realAgentId:record.agentId},409);
  assert.equal((await call('/api/preview/status',failedLink)).attempts.length,1);
  assert.equal(await call('/api/preview/cancelSchedule',{...queuedLink,id:schedule.id}),true);
  const rec=await call('/api/preview/recurrenceStatus',record.link);
  assert.equal(rec.eligible,true);assert.equal(rec.rule,null);
  const created=await call('/api/preview/createRecurrence',{...record.link,realAgentId:record.agentId,rule:{frequency:'daily',time:'08:00',timezone:'Europe/Malta'}});
  assert.equal(created.enabled,false);
  assert.equal((await call('/api/preview/status',record.link)).attempts[0].id,record.attempt);
  console.log('Upgrade preserved queued work, failure evidence and retry fencing, and created a paused recurrence from historical verified work');
 }
 console.log(baseline+' populated upgrade retained login, verified evidence, dependencies and successfully executed new work');
}else throw Error('Expected before or after');
