import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
const phase=process.argv[2], file=process.env.PREVIEW_UPGRADE_RECORD;
const base='http://127.0.0.1:7793';
const password=process.env.PREVIEW_UPGRADE_TEST_PASSWORD;
assert.ok(file&&password);
let cookie='';
async function call(path,body,expected=200,method=body===undefined?'GET':'POST'){
 const res=await fetch(base+path,{method,headers:{'content-type':'application/json',...(cookie?{cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.equal(res.status,expected,await res.clone().text());
 if(path==='/api/login')cookie=res.headers.get('set-cookie').split(';',1)[0];
 const data=await res.json();return Object.hasOwn(data,'result')?data.result:data;
}
await call('/api/preview/health',undefined,401);
await call('/api/login',{username:'upgrade-user',password});
assert.equal((await call('/api/preview/health')).enabled,true);
if(phase==='before'){
 const agent=await call('/api/chat');
 const task=await call('/api/tasks',{title:'Existing verified DP4 task',notes:'Preserve completed work and evidence'},201);
 const link=(await call('/api/preview/board',{legacyTaskId:task.id})).link;
 const run=await call('/api/preview/run',{...link,realAgentId:agent.id});
 assert.equal(run.task.status,'blocked');
 assert.equal(await call('/api/preview/verify',{...link,id:run.attempts[0].id,accepted:true,rationale:'DP4 independent review'}),true);
 const dependent=await call('/api/tasks',{title:'Existing pending DP4 task'},201);
 await call('/api/tasks/'+dependent.id,{blockedBy:[task.id]},200,'PUT');
 const dep=(await call('/api/preview/board',{legacyTaskId:dependent.id})).link;
 const completed=await call('/api/preview/status',link);
 assert.equal(completed.task.status,'done');
 writeFileSync(file,JSON.stringify({task,link,dependent,dep,agentId:agent.id,attempt:completed.attempts[0].id,report:completed.evidence[0].payload.report}),{mode:0o600});
 console.log('Created populated DP4 database with a verified task, independent evidence, pending dependency and active web login');
}else if(phase==='after'){
 const record=JSON.parse(readFileSync(file,'utf8'));
 const state=await call('/api/preview/status',record.link);
 assert.equal(state.task.status,'done');
 assert.equal(state.attempts.length,1);
 assert.equal(state.attempts[0].id,record.attempt);
 assert.equal(state.evidence.find(e=>e.kind==='agent-report').payload.report,record.report);
 assert.ok(state.verifications.some(v=>v.accepted&&v.rationale==='DP4 independent review'));
 assert.equal(state.task.artifact_contract,null);
 assert.equal((await call('/api/tasks/'+record.task.id)).postgresStatus,'done');
 const dependent=await call('/api/preview/status',record.dep);
 assert.equal(dependent.task.status,'todo');
 assert.equal(dependent.dependencies[0].id,record.link.taskId);
 assert.equal(dependent.dependencies[0].status,'done');
 const run=await call('/api/preview/run',{...record.dep,realAgentId:record.agentId});
 assert.equal(run.task.status,'blocked');
 assert.equal(await call('/api/preview/verify',{...record.dep,id:run.attempts[0].id,accepted:true,rationale:'Verified after upgrade'}),true);
 console.log('DP4 populated upgrade retained login, verified evidence, dependencies and successfully executed new work under DP5');
}else throw Error('Expected before or after');
