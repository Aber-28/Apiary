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
