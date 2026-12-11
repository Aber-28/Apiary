import { randomUUID } from 'node:crypto';
import { retryReviewMatches } from './retry-review.mjs';

// Dedicated connected client; trusted service supplies organisation context.
async function scoped(client,organisationId,fn){
 await client.query('BEGIN');
 try{
  await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
  const result=await fn();
  await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK');throw e;}
}
export async function scheduleExecution(client,{organisationId,taskId,workerId,dueAt,id=randomUUID(),retryReview}){
 if(typeof dueAt!=='string'||!Number.isFinite(Date.parse(dueAt))||!/(Z|[+-]\d\d:\d\d)$/i.test(dueAt))throw Error('An offset-aware due date is required');
 return scoped(client,organisationId,async()=>{
  const task=(await client.query('SELECT status,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,taskId])).rows[0];
  if(task?.status!=='todo'||(task.artifact_contract&&task.artifact_contract.workerId!==workerId))return null;
  if(!(await retryReviewMatches(client,[organisationId,taskId],retryReview)))return null;
  const r=await client.query("INSERT INTO execution_schedule (organisation_id,id,task_id,worker_id,due_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *",[organisationId,id,taskId,workerId,dueAt]);
  return r.rows[0]||null;
 });
}
export async function leaseDueExecution(client,{organisationId,leaseMs=60000,excludeIds=[]}){
 if(!Array.isArray(excludeIds)||excludeIds.length>20)throw Error('Invalid schedule exclusions');
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>3600000)throw Error('Invalid schedule lease duration');
 return scoped(client,organisationId,async()=>{
  const r=await client.query(`WITH candidate AS (
    SELECT s.id FROM execution_schedule s JOIN tasks t ON t.organisation_id=s.organisation_id AND t.id=s.task_id
    WHERE s.organisation_id=$1 AND s.state='queued' AND s.due_at<=clock_timestamp() AND t.status='todo' AND NOT (s.id=ANY($4::uuid[]))
    AND NOT EXISTS (SELECT 1 FROM task_dependencies d JOIN tasks p ON p.organisation_id=d.organisation_id AND p.id=d.prerequisite_id
      WHERE d.organisation_id=s.organisation_id AND d.task_id=s.task_id AND p.status<>'done')
    ORDER BY s.due_at,s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
   )
   UPDATE execution_schedule s SET state='leased',lease_token=$2,lease_until=clock_timestamp()+$3::bigint*interval '1 millisecond'
   FROM candidate WHERE s.organisation_id=$1 AND s.id=candidate.id RETURNING s.*`,[organisationId,randomUUID(),leaseMs,excludeIds]);
  return r.rows[0]||null;
 });
}
// The eventual dispatcher must acquire the normal task claim before executing.
// Completing this lease records dispatch acknowledgement, never task success.
export async function acknowledgeExecution(client,{organisationId,id,leaseToken}){
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='dispatched',finished_at=clock_timestamp(),lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2 AND state='leased' AND lease_token=$3 AND lease_until>clock_timestamp()",
  [organisationId,id,leaseToken])).rowCount);
}
export async function interruptExpiredExecution(client,{organisationId,id}){
 // No automatic requeue after an ambiguous dispatch. Inspect the task and
 // external side effects first; an operator can enqueue a new intent explicitly.
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='interrupted',finished_at=clock_timestamp(),lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2 AND state='leased' AND lease_until<=clock_timestamp()",
  [organisationId,id])).rowCount);
}
// Move an existing queued intent without changing its worker, identity or
// approval. The previous due time is an optimistic concurrency fence: stale
// browser sessions cannot overwrite a more recent operator decision.
export async function rescheduleExecution(client,{organisationId,taskId,id,expectedDueAt,dueAt}){
 for(const value of [expectedDueAt,dueAt]){
  if(typeof value!=='string'||!Number.isFinite(Date.parse(value))||!/(Z|[+-]\d\d:\d\d)$/i.test(value))throw Error('An offset-aware due date is required');
 }
 return scoped(client,organisationId,async()=>{
  const task=(await client.query('SELECT status FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,taskId])).rows[0];
  if(task?.status!=='todo')return null;
  const result=await client.query(`UPDATE execution_schedule SET due_at=$5::timestamptz
   WHERE organisation_id=$1 AND task_id=$2 AND id=$3 AND state='queued'
   AND date_trunc('milliseconds',due_at)=$4::timestamptz
   AND $5::timestamptz>clock_timestamp()
   RETURNING id,task_id,worker_id,due_at,state,created_at,finished_at`,[organisationId,taskId,id,expectedDueAt,dueAt]);
  return result.rows[0]||null;
 });
}
export async function cancelScheduledExecution(client,{organisationId,id}){
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='cancelled',finished_at=clock_timestamp() WHERE organisation_id=$1 AND id=$2 AND state='queued'",[organisationId,id])).rowCount);
}

 // Service-only recovery: never retry a dispatch with an unknown outcome.
export async function reapSchedules(client,{organisationId}){
 return scoped(client,organisationId,async()=>{
  const result=await client.query("UPDATE execution_schedule SET state='interrupted',finished_at=clock_timestamp(),lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND state='leased' AND lease_until<=clock_timestamp() RETURNING task_id",[organisationId]);
  return result.rows.map(row=>row.task_id);
 });
}
// A lease can be released only before a claim is acquired. The atomic claim
// consumes the lease, so a stale caller cannot requeue an actual dispatch.
export async function releaseSchedule(client,{organisationId,id,leaseToken}){
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='queued',lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2 AND state='leased' AND lease_token=$3 AND lease_until>clock_timestamp()",
  [organisationId,id,leaseToken])).rowCount);
}
export async function listSchedules(client,{organisationId,taskId}){
 return scoped(client,organisationId,async()=>(await client.query(
  "SELECT id,task_id,worker_id,due_at,state,created_at,finished_at FROM execution_schedule WHERE organisation_id=$1 AND task_id=$2 ORDER BY created_at DESC LIMIT 50",[organisationId,taskId])).rows);
}

 // Human approval for one agent-proposed delegation to a predeclared task.
 // Source attempt id is the stable schedule id, so replay cannot dispatch twice.
export async function approveDelegation(client,{organisationId,taskId,id,targetTaskId,targetWorkerId}){
 return scoped(client,organisationId,async()=>{
  const source=(await client.query('SELECT status,project_id FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,taskId])).rows[0];
  const attempt=(await client.query('SELECT id,status,agent_id FROM attempts WHERE organisation_id=$1 AND task_id=$2 ORDER BY generation DESC LIMIT 1',[organisationId,taskId])).rows[0];
  if(source?.status!=='blocked'||attempt?.id!==id||attempt.status!=='succeeded'||attempt.agent_id===targetWorkerId||taskId===targetTaskId)return null;
  const proposal=await client.query("SELECT 1 FROM evidence WHERE organisation_id=$1 AND attempt_id=$2 AND kind='managed-delegation' AND payload->>'targetTaskId'=$3 AND payload->>'targetWorkerId'=$4",[organisationId,id,targetTaskId,targetWorkerId]);
  if(!proposal.rowCount)return null;
  const existing=(await client.query('SELECT * FROM execution_schedule WHERE organisation_id=$1 AND id=$2',[organisationId,id])).rows[0];
  if(existing)return existing.task_id===targetTaskId&&existing.worker_id===targetWorkerId?existing:null;
  const target=(await client.query('SELECT status,project_id,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,targetTaskId])).rows[0];
  if(target?.status!=='todo'||target.project_id!==source.project_id||(target.artifact_contract&&target.artifact_contract.workerId!==targetWorkerId))return null;
  // Generic delegation approval does not authorize replay of ambiguous effects.
  // Hold the target row while checking the same fence as manual scheduling.
  if(!(await retryReviewMatches(client,[organisationId,targetTaskId],null)))return null;
  const circular=await client.query(`WITH RECURSIVE deps(id) AS (
   SELECT prerequisite_id FROM task_dependencies WHERE organisation_id=$1 AND task_id=$2
   UNION SELECT d.prerequisite_id FROM task_dependencies d JOIN deps p ON p.id=d.task_id WHERE d.organisation_id=$1
  ) SELECT 1 FROM deps WHERE id=$3`,[organisationId,targetTaskId,taskId]);
  if(circular.rowCount)return null;
  const result=await client.query("INSERT INTO execution_schedule (organisation_id,id,task_id,worker_id,due_at) VALUES ($1,$2,$3,$4,clock_timestamp()) ON CONFLICT DO NOTHING RETURNING *",[organisationId,id,targetTaskId,targetWorkerId]);
  return result.rows[0]||null;
 });
}

 // Stop permanently unauthorised work without invoking its former worker.
export async function interruptSchedule(client,{organisationId,id,leaseToken}){
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='interrupted',finished_at=clock_timestamp(),lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND id=$2 AND state='leased' AND lease_token=$3 AND lease_until>clock_timestamp()",
  [organisationId,id,leaseToken])).rowCount);
}
