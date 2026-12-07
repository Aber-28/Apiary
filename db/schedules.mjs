import { randomUUID } from 'node:crypto';

// Dedicated connected client; trusted service supplies organisation context.
async function scoped(client,organisationId,fn){
 await client.query('BEGIN');
 try{
  await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
  const result=await fn();
  await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK');throw e;}
}
export async function scheduleExecution(client,{organisationId,taskId,workerId,dueAt,id=randomUUID()}){
 if(typeof dueAt!=='string'||!Number.isFinite(Date.parse(dueAt))||!/(Z|[+-]\d\d:\d\d)$/i.test(dueAt))throw Error('An offset-aware due date is required');
 return scoped(client,organisationId,async()=>{
  const task=(await client.query('SELECT status,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,taskId])).rows[0];
  if(task?.status!=='todo'||(task.artifact_contract&&task.artifact_contract.workerId!==workerId))return null;
  const r=await client.query("INSERT INTO execution_schedule (organisation_id,id,task_id,worker_id,due_at) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING RETURNING *",[organisationId,id,taskId,workerId,dueAt]);
  return r.rows[0]||null;
 });
}
export async function leaseDueExecution(client,{organisationId,leaseMs=60000}){
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>3600000)throw Error('Invalid schedule lease duration');
 return scoped(client,organisationId,async()=>{
  const r=await client.query(`WITH candidate AS (
    SELECT s.id FROM execution_schedule s JOIN tasks t ON t.organisation_id=s.organisation_id AND t.id=s.task_id
    WHERE s.organisation_id=$1 AND s.state='queued' AND s.due_at<=clock_timestamp() AND t.status='todo'
    AND NOT EXISTS (SELECT 1 FROM task_dependencies d JOIN tasks p ON p.organisation_id=d.organisation_id AND p.id=d.prerequisite_id
      WHERE d.organisation_id=s.organisation_id AND d.task_id=s.task_id AND p.status<>'done')
    ORDER BY s.due_at,s.id LIMIT 1 FOR UPDATE OF s SKIP LOCKED
   )
   UPDATE execution_schedule s SET state='leased',lease_token=$2,lease_until=clock_timestamp()+$3::bigint*interval '1 millisecond'
   FROM candidate WHERE s.organisation_id=$1 AND s.id=candidate.id RETURNING s.*`,[organisationId,randomUUID(),leaseMs]);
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
export async function cancelScheduledExecution(client,{organisationId,id}){
 return scoped(client,organisationId,async()=>!!(await client.query(
  "UPDATE execution_schedule SET state='cancelled',finished_at=clock_timestamp() WHERE organisation_id=$1 AND id=$2 AND state='queued'",[organisationId,id])).rowCount);
}

 // Service-only recovery: never retry a dispatch with an unknown outcome.
export async function reapSchedules(client,{organisationId}){
 return scoped(client,organisationId,async()=>{
  const result=await client.query("UPDATE execution_schedule SET state='interrupted',finished_at=clock_timestamp(),lease_token=NULL,lease_until=NULL WHERE organisation_id=$1 AND state='leased' AND lease_until<=clock_timestamp()",[organisationId]);
  return result.rowCount;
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
