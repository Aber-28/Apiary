import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const record=JSON.parse(readFileSync(process.env.PREVIEW_RESTART_RECORD,'utf8'));
const base=process.env.PREVIEW_BASE||'http://127.0.0.1:7790';
async function call(path,method='GET',body,expected=200){
 const r=await fetch(base+path,{method,headers:{'content-type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.equal(r.status,expected,await r.clone().text());return r.json();
}
const path='/api/tasks/'+record.id;
const task=await call(path);
assert.equal(task.status,'done');
assert.equal(task.postgresStatus,'done');
assert.equal(task.closedBy,'Independent reviewer');
assert.deepEqual(task.postgresLink,record.link);
const state=(await call('/api/preview/status','POST',record.link)).result;
assert.equal(state.task.status,'done');
assert.equal(state.attempts.length,1);
assert.ok(state.verifications.some(v=>v.accepted));
await call(path+'/start','POST',{},409);
await call(path,'PUT',{status:'todo'},409);
await call(path+'/cancel','POST',{},409);
await call('/api/agents/'+record.agentId+'/messages','POST',{taskId:record.id,text:'Run this again'},409);
console.log('Restart reconciliation and legacy bypass checks passed');

if(record.scheduledLink){
 let state;
 for(let i=0;i<100;i++){
  state=(await call('/api/preview/status','POST',record.scheduledLink)).result;
  if(state.task.status==='blocked')break;
  await new Promise(r=>setTimeout(r,500));
 }
 assert.equal(state.task.status,'blocked');
 assert.equal(state.attempts.length,1);
 const schedules=(await call('/api/preview/listSchedules','POST',record.scheduledLink)).result;
 assert.equal(schedules.find(s=>s.id===record.scheduleId)?.state,'dispatched');
 await call('/api/preview/verify','POST',{...record.scheduledLink,id:state.attempts[0].id,accepted:true,rationale:'Reviewed once after restart'});
 assert.equal((await call('/api/preview/status','POST',record.scheduledLink)).result.task.status,'done');
 console.log('DP5 scheduled intent executed exactly once after server restart');
}

if(record.recurrenceRestart){
 const expected=record.recurrenceRestart;
 const current=(await call('/api/preview/recurrenceStatus','POST',expected.templateLink)).result;
 assert.equal(current.rule.enabled,true);
 assert.equal(current.rule.next_due_at,expected.nextDueAt);
 assert.equal(current.occurrences.length,1);
 assert.equal(current.occurrences[0].id,expected.occurrenceId);
 assert.equal(current.occurrences[0].task_status,'done');
 assert.equal(current.occurrences[0].schedule_state,'dispatched');
 const execution=(await call('/api/preview/status','POST',expected.runLink)).result;
 assert.equal(execution.task.status,'done');
 assert.equal(execution.attempts.length,1);
 assert.equal(execution.attempts[0].id,expected.attemptId);
 console.log('DP9 recurring definition and verified occurrence survive server restart without replay');
}
