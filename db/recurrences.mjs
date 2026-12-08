import {randomUUID} from 'node:crypto';
import {normalizeRecurrence,nextOccurrence,latestOccurrence,planOccurrence} from './recurrence-calendar.mjs';

async function scoped(client,organisationId,fn){
 await client.query('BEGIN');
 try{
  await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
  const result=await fn();await client.query('COMMIT');return result;
 }catch(e){await client.query('ROLLBACK');throw e;}
}
const ruleOf=row=>({frequency:row.frequency,time:row.local_time,timezone:row.timezone,weekday:row.weekday});
const clock=async client=>(await client.query('SELECT clock_timestamp() AS now')).rows[0].now;

// Only a completed template is eligible. A definition is initially paused;
// the operator must explicitly enable it. Caller authorizes the worker.
export async function createRecurrence(client,{organisationId,templateTaskId,workerId,rule,id=randomUUID()}){
 const normalized=normalizeRecurrence(rule);
 return scoped(client,organisationId,async()=>{
  const template=(await client.query('SELECT status,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,templateTaskId])).rows[0];
  if(template?.status!=='done'||template.artifact_contract)return null;
  const next=nextOccurrence(normalized,await clock(client));
  return (await client.query(`INSERT INTO recurrence_rules
   (organisation_id,id,template_task_id,worker_id,frequency,local_time,timezone,weekday,next_due_at)
   VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING RETURNING *`,
   [organisationId,id,templateTaskId,workerId,normalized.frequency,normalized.time,normalized.timezone,normalized.weekday,next])).rows[0]||null;
 });
}
export async function setRecurrenceEnabled(client,{organisationId,id,enabled}){
 if(typeof enabled!=='boolean')throw Error('Explicit enable/disable required');
 return scoped(client,organisationId,async()=>{
  const row=(await client.query('SELECT * FROM recurrence_rules WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,id])).rows[0];
  if(!row)return null;
  if(!enabled)await client.query("UPDATE recurrence_occurrences SET state='cancelled' WHERE organisation_id=$1 AND recurrence_id=$2 AND state='reserved'",[organisationId,id]);
  if(row.enabled===enabled)return row;
  // Enabling does not catch up occurrences from the paused interval.
  const next=enabled?nextOccurrence(ruleOf(row),await clock(client)):row.next_due_at;
  return (await client.query('UPDATE recurrence_rules SET enabled=$3,next_due_at=$4 WHERE organisation_id=$1 AND id=$2 RETURNING *',[organisationId,id,enabled,next])).rows[0];
 });
}
// No external side effects. Reservation and cursor movement commit together.
// A reserved or not-yet-verified linked occurrence prevents overlap. The
// scheduler may later reconcile a reservation, but must never recreate it.
export async function reserveDueOccurrence(client,{organisationId,id}){
 return scoped(client,organisationId,async()=>{
  const row=(await client.query('SELECT * FROM recurrence_rules WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,id])).rows[0];
  if(!row?.enabled)return null;
  const now=await clock(client);
  if(row.next_due_at>now)return null;
  const rule=ruleOf(row),plan=planOccurrence(rule,row.next_due_at,now);
  const outstanding=await client.query(`SELECT 1 FROM recurrence_occurrences o LEFT JOIN tasks t ON
   t.organisation_id=o.organisation_id AND t.id=o.linked_task_id
   WHERE o.organisation_id=$1 AND o.recurrence_id=$2 AND
   (o.state='reserved' OR (o.state='linked' AND o.closed_without_verification_at IS NULL AND t.status IS DISTINCT FROM 'done')) LIMIT 1`,[organisationId,id]);
  const allowed=!!plan.dueAt&&!outstanding.rowCount;
  const skippedThrough=!allowed?latestOccurrence(rule,now):plan.skipped?latestOccurrence(rule,Date.parse(plan.dueAt)-1):null;
  let occurrence=null;
  if(allowed){
   occurrence=(await client.query(`INSERT INTO recurrence_occurrences (organisation_id,id,recurrence_id,due_at)
    VALUES ($1,$2,$3,$4) ON CONFLICT (organisation_id,recurrence_id,due_at) DO NOTHING RETURNING *`,
    [organisationId,randomUUID(),id,plan.dueAt])).rows[0]||null;
  }
  await client.query('UPDATE recurrence_rules SET next_due_at=$3,last_skipped_through=COALESCE($4,last_skipped_through) WHERE organisation_id=$1 AND id=$2',
   [organisationId,id,plan.nextDueAt,skippedThrough]);
  return occurrence;
 });
}
export async function listRecurrences(client,{organisationId}){
 return scoped(client,organisationId,async()=>(await client.query('SELECT * FROM recurrence_rules WHERE organisation_id=$1 ORDER BY created_at,id',[organisationId])).rows);
}
const reviewableFailure = `(t.status='failed' OR (t.status='todo' AND
 (a.status IN ('failed','interrupted') OR s.state IN ('cancelled','interrupted'))))`;

export async function listOccurrences(client,{organisationId,id}){
 return scoped(client,organisationId,async()=>(await client.query(`SELECT o.*,t.status AS task_status,s.state AS schedule_state,
  (o.closed_without_verification_at IS NULL AND ${reviewableFailure}
   AND NOT EXISTS (SELECT 1 FROM execution_schedule pending WHERE pending.organisation_id=t.organisation_id AND pending.task_id=t.id AND pending.state IN ('queued','leased'))
  ) IS TRUE AS can_close_failure
  FROM recurrence_occurrences o
  LEFT JOIN tasks t ON t.organisation_id=o.organisation_id AND t.id=o.linked_task_id
  LEFT JOIN LATERAL (SELECT status FROM attempts WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY generation DESC LIMIT 1) a ON TRUE
  LEFT JOIN LATERAL (SELECT state FROM execution_schedule WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY created_at DESC,id LIMIT 1) s ON TRUE
  WHERE o.organisation_id=$1 AND o.recurrence_id=$2 ORDER BY o.due_at DESC LIMIT 100`,[organisationId,id])).rows);
}

// The operator reviewed the failed occurrence and wants future occurrences to
// proceed. Keep all history and make the abandoned task permanently unrunnable.
export async function closeFailedOccurrence(client,{organisationId,recurrenceId,id}){
 return scoped(client,organisationId,async()=>{
  await client.query('SELECT id FROM recurrence_rules WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,recurrenceId]);
  const args=[organisationId,id];
  const occurrence=(await client.query(`SELECT linked_task_id,closed_without_verification_at FROM recurrence_occurrences
   WHERE organisation_id=$1 AND id=$2 AND recurrence_id=$3 AND state='linked' FOR UPDATE`,[...args,recurrenceId])).rows[0];
  if(!occurrence)return false;
  if(occurrence.closed_without_verification_at)return true;
  const taskArgs=[organisationId,occurrence.linked_task_id];
  await client.query('SELECT id FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',taskArgs);
  const scheduled=await client.query("SELECT id FROM execution_schedule WHERE organisation_id=$1 AND task_id=$2 AND state IN ('queued','leased') FOR UPDATE",taskArgs);
  if(scheduled.rowCount)return false;
  const result=await client.query(`UPDATE tasks t SET status='failed' WHERE t.organisation_id=$1 AND t.id=$2 AND EXISTS (
   SELECT 1 FROM (SELECT 1) seed
   LEFT JOIN LATERAL (SELECT status FROM attempts WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY generation DESC LIMIT 1) a ON TRUE
   LEFT JOIN LATERAL (SELECT state FROM execution_schedule WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY created_at DESC,id LIMIT 1) s ON TRUE
   WHERE ${reviewableFailure})`,taskArgs);
  if(!result.rowCount)return false;
  await client.query('UPDATE recurrence_occurrences SET closed_without_verification_at=clock_timestamp() WHERE organisation_id=$1 AND id=$2',args);
  return true;
 });
}

// Trusted dispatcher operations. The local task must first be durably staged
// with taskId=occurrence.id. Publishing creates the task, one-shot intent and
// linked ledger entry in one transaction. Repeating publication cannot replay.
export async function listReservedOccurrences(client,{organisationId}){
 return scoped(client,organisationId,async()=>(await client.query(
  "SELECT o.*,r.template_task_id,r.worker_id,r.enabled FROM recurrence_occurrences o JOIN recurrence_rules r ON r.organisation_id=o.organisation_id AND r.id=o.recurrence_id WHERE o.organisation_id=$1 AND o.state='reserved' ORDER BY o.due_at,o.id LIMIT 50",[organisationId])).rows);
}
export async function publishOccurrence(client,{organisationId,recurrenceId,id,authorize=false}){
 return scoped(client,organisationId,async()=>{
  const rule=(await client.query('SELECT * FROM recurrence_rules WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,recurrenceId])).rows[0];
  if(!rule)return null;
  const occurrence=(await client.query('SELECT * FROM recurrence_occurrences WHERE organisation_id=$1 AND recurrence_id=$2 AND id=$3 FOR UPDATE',[organisationId,recurrenceId,id])).rows[0];
  if(!occurrence)return null;
  if(occurrence.state!=='reserved')return occurrence;
  const template=(await client.query('SELECT id,project_id,title,status,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2',[organisationId,rule.template_task_id])).rows[0];
  const now=await clock(client);
  if(authorize!==true||!rule.enabled||template?.status!=='done'||template.artifact_contract||now-occurrence.due_at>300000){
   return (await client.query("UPDATE recurrence_occurrences SET state='cancelled' WHERE organisation_id=$1 AND id=$2 RETURNING *",[organisationId,id])).rows[0];
  }
  // No copied artifact contract: a historical file hash cannot demonstrate
  // new work. Each occurrence needs its own execution and independent review.
  await client.query('INSERT INTO tasks (organisation_id,id,project_id,title) VALUES ($1,$2,$3,$4)',[organisationId,id,template.project_id,template.title]);
  await client.query('INSERT INTO execution_schedule (organisation_id,id,task_id,worker_id,due_at) VALUES ($1,$2,$2,$3,$4)',[organisationId,id,rule.worker_id,occurrence.due_at]);
  return (await client.query("UPDATE recurrence_occurrences SET state='linked',linked_task_id=$2 WHERE organisation_id=$1 AND id=$2 RETURNING *",[organisationId,id])).rows[0];
 });
}
