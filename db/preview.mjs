import { randomUUID, createHash } from 'node:crypto';
import { migrate } from './migrate.mjs';
import { claimTask, renewClaim, recordEvidence, finishAttempt, verifyAttempt, listExpiredClaims, recoverExpired, setArtifactContract } from './claims.mjs';
import { scheduleExecution,rescheduleExecution,leaseDueExecution,cancelScheduledExecution,reapSchedules,releaseSchedule,listSchedules,approveDelegation,interruptSchedule } from './schedules.mjs';
import {createRecurrence,setRecurrenceEnabled,reserveDueOccurrence,listRecurrences,listOccurrences,listReservedOccurrences,publishOccurrence,closeFailedOccurrence} from './recurrences.mjs';
export function workerIdentity(organisationId,realAgentId){
 const h=createHash('sha256').update(JSON.stringify([organisationId,'real-worker',realAgentId])).digest('hex');
 return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
}
// Internal single-owner bridge: IDs are stable across retries and server restarts.
function boardIds(namespace,legacyTaskId,projectKey=null) {
 const uuid=kind=>{
  const h=createHash('sha256').update(JSON.stringify([namespace,namespace.endsWith(':managed-v2')&&kind!=='taskId'?(kind==='projectId'&&projectKey?'project:'+projectKey:'shared'):legacyTaskId,kind])).digest('hex');
  return h.slice(0,8)+'-'+h.slice(8,12)+'-5'+h.slice(13,16)+'-8'+h.slice(17,20)+'-'+h.slice(20,32);
 };
 return Object.fromEntries(['organisationId','projectId','agentId','verifierId','taskId'].map(kind=>[kind,uuid(kind)]));
}
export async function openPreview(connectionString) {
 const {default:pg}=await import('pg');
 const pool=new pg.Pool({connectionString,max:4,connectionTimeoutMillis:5000,statement_timeout:20000,query_timeout:25000});
 const client=await pool.connect();
 try {await migrate(client);} catch(e){client.release();await pool.end();throw e;}
 client.release();
 return {close:()=>pool.end(), async dispatch(method,body={}) {
  // Never release a pooled connection before its transaction settles.
  const c=await pool.connect();
  let failure;
  try {
   if(method==='health')return {enabled:true, database:(await c.query('SELECT current_database() AS name')).rows[0].name};
   if(method==='boardRef')return boardIds(body.namespace,body.legacyTaskId,body.projectKey);
   if(method==='seed'||method==='seedBoard'){
    const linked=method==='seedBoard';
    const {organisationId,projectId,agentId,verifierId,taskId}=linked?boardIds(body.namespace,body.legacyTaskId,body.projectKey):{organisationId:randomUUID(),projectId:randomUUID(),agentId:randomUUID(),verifierId:randomUUID(),taskId:randomUUID()};
    await c.query('BEGIN');
    try{
     await c.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
     await c.query('INSERT INTO organisations VALUES ($1,$2) ON CONFLICT DO NOTHING',[organisationId,'Preview']);
     await c.query('INSERT INTO projects VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[organisationId,projectId,String(body.projectName||'Preview').slice(0,200)]);
     await c.query('INSERT INTO agents VALUES ($1,$2,$3),($1,$4,$5) ON CONFLICT DO NOTHING',[organisationId,agentId,'Worker',verifierId,'Verifier']);
     const inserted=await c.query('INSERT INTO tasks (organisation_id,id,project_id,title) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',[organisationId,taskId,projectId,String(body.title||'Preview task').slice(0,linked?4300:500)]);
     if(linked&&!inserted.rowCount){
      const existing=(await c.query('SELECT project_id FROM tasks WHERE organisation_id=$1 AND id=$2',[organisationId,taskId])).rows[0];
      if(existing?.project_id!==projectId)throw Error('Managed task project identity mismatch');
     }
     if(linked&&body.namespace.endsWith(':managed-v2')){
      const ids=[...new Set(body.prerequisiteIds||[])].sort();
      if(ids.includes(taskId))throw Error('Self dependency');
      if(inserted.rowCount){
       for(const prerequisite of ids)await c.query('INSERT INTO task_dependencies (organisation_id,task_id,prerequisite_id) VALUES ($1,$2,$3)',[organisationId,taskId,prerequisite]);
      }else{
       const existing=(await c.query('SELECT prerequisite_id FROM task_dependencies WHERE organisation_id=$1 AND task_id=$2 ORDER BY prerequisite_id',[organisationId,taskId])).rows.map(r=>r.prerequisite_id);
       if(JSON.stringify(ids)!==JSON.stringify(existing))throw Error('Managed dependencies cannot be changed');
      }
     }
     await c.query('COMMIT');
     return {organisationId,projectId,agentId,verifierId,taskId};
    }catch(e){await c.query('ROLLBACK');throw e;}
   }
   if(method==='projectStatus'){
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
     await c.query("SELECT set_config('apiary.organisation_id',$1,true)",[body.organisationId]);
     const project=(await c.query('SELECT id,name FROM projects WHERE organisation_id=$1 AND id=$2',[body.organisationId,body.projectId])).rows[0];
     if(!project){await c.query('ROLLBACK');return null;}
     const tasks=(await c.query(`SELECT t.id,t.status,
       (t.status='done' AND a.status='succeeded' AND v.accepted IS TRUE
       AND EXISTS(SELECT 1 FROM evidence e WHERE e.organisation_id=t.organisation_id AND e.attempt_id=a.id AND e.kind='agent-report')
       AND NOT EXISTS(SELECT 1 FROM task_dependencies d JOIN tasks p ON p.organisation_id=d.organisation_id AND p.id=d.prerequisite_id WHERE d.organisation_id=t.organisation_id AND d.task_id=t.id AND p.status<>'done')
       AND NOT EXISTS(SELECT 1 FROM task_claims c WHERE c.organisation_id=t.organisation_id AND c.task_id=t.id)) IS TRUE AS verified
       FROM tasks t LEFT JOIN LATERAL (SELECT id,status FROM attempts WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY generation DESC LIMIT 1) a ON TRUE
       LEFT JOIN verifications v ON v.organisation_id=t.organisation_id AND v.attempt_id=a.id
       WHERE t.organisation_id=$1 AND t.project_id=$2 ORDER BY t.id`,[body.organisationId,body.projectId])).rows;
     await c.query('COMMIT');return {project,tasks};
    }catch(e){await c.query('ROLLBACK');throw e;}
   }
   if(method==='status'){
    await c.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    try{
     await c.query("SELECT set_config('apiary.organisation_id',$1,true)",[body.organisationId]);
     const task=(await c.query('SELECT id,title,status,max_attempts,project_id,artifact_contract FROM tasks WHERE organisation_id=$1 AND id=$2',[body.organisationId,body.taskId])).rows[0];
     if(!task){await c.query('ROLLBACK');return null;}
     const attempts=(await c.query('SELECT id,generation,status,agent_id FROM attempts WHERE organisation_id=$1 AND task_id=$2 ORDER BY generation DESC',[body.organisationId,body.taskId])).rows;
     const evidence=(await c.query('SELECT e.attempt_id,e.kind,e.payload FROM evidence e JOIN attempts a ON a.organisation_id=e.organisation_id AND a.id=e.attempt_id WHERE a.organisation_id=$1 AND a.task_id=$2',[body.organisationId,body.taskId])).rows;
     const verifications=(await c.query('SELECT v.attempt_id,v.accepted,v.rationale,v.verified_at FROM verifications v JOIN attempts a ON a.organisation_id=v.organisation_id AND a.id=v.attempt_id WHERE a.organisation_id=$1 AND a.task_id=$2',[body.organisationId,body.taskId])).rows;
     const dependencies=(await c.query('SELECT p.id,p.title,p.status FROM task_dependencies d JOIN tasks p ON p.organisation_id=d.organisation_id AND p.id=d.prerequisite_id WHERE d.organisation_id=$1 AND d.task_id=$2 ORDER BY p.id',[body.organisationId,body.taskId])).rows;
     const lease=(await c.query('SELECT expires_at,expires_at<=clock_timestamp() AS expired FROM task_claims WHERE organisation_id=$1 AND task_id=$2',[body.organisationId,body.taskId])).rows[0]||null;
     // A coherent snapshot of the execution, queue and current delegation.
     const schedules=(await c.query(`SELECT s.id,s.task_id,s.worker_id,a.name AS worker_name,s.due_at,s.state,s.created_at,s.finished_at
       FROM execution_schedule s JOIN agents a ON a.organisation_id=s.organisation_id AND a.id=s.worker_id
       WHERE s.organisation_id=$1 AND s.task_id=$2 ORDER BY s.created_at DESC,s.id LIMIT 50`,[body.organisationId,body.taskId])).rows;
     let delegation=null;
     const latest=attempts[0];
     const proposal=evidence.find(e=>e.attempt_id===latest?.id&&e.kind==='managed-delegation')?.payload;
     if(proposal){
      const target=(await c.query(`SELECT t.id,t.title,t.status,s.state AS schedule_state,s.worker_id,
       a.agent_id AS latest_worker,a.status AS latest_attempt_status,recent.state AS latest_schedule_state
       FROM tasks t LEFT JOIN execution_schedule s ON s.organisation_id=t.organisation_id AND s.task_id=t.id AND s.id=$3
       LEFT JOIN LATERAL (SELECT agent_id,status FROM attempts WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY generation DESC LIMIT 1) a ON TRUE
       LEFT JOIN LATERAL (SELECT state FROM execution_schedule WHERE organisation_id=t.organisation_id AND task_id=t.id ORDER BY created_at DESC,id LIMIT 1) recent ON TRUE
       WHERE t.organisation_id=$1 AND t.id=$2 AND t.project_id=$4`,[body.organisationId,proposal.targetTaskId,latest.id,task.project_id])).rows[0];
      const verified=!!target&&target.status==='done'&&target.schedule_state==='dispatched'&&target.worker_id===proposal.targetWorkerId&&target.latest_worker===proposal.targetWorkerId&&target.latest_attempt_status==='succeeded';
      const retryReviewRequired=!!target&&(['failed','interrupted'].includes(target.latest_attempt_status)||target.latest_schedule_state==='interrupted');
      delegation={retryReviewRequired,targetTaskId:proposal.targetTaskId,targetRealAgentId:proposal.targetRealAgentId,targetTitle:proposal.targetTitle,targetStatus:target?.status||null,scheduleState:target?.schedule_state||null,verified,
       canApprove:task.status==='blocked'&&latest.status==='succeeded'&&target?.status==='todo'&&!target.schedule_state&&!retryReviewRequired};
     }
     await c.query('COMMIT');return {task,attempts,evidence,verifications,dependencies,lease,schedules,delegation};
    }catch(e){await c.query('ROLLBACK');throw e;}
   }
   // Internal trusted bridge: persist the actual selected worker identity, not
   // the synthetic demonstration worker used by older preview records.
   if(method==='workerRef'){
    const {organisationId,realAgentId,name}=body;
    const id=workerIdentity(organisationId,realAgentId);
    await c.query('BEGIN');
    try{
     await c.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
     await c.query('INSERT INTO agents VALUES ($1,$2,$3) ON CONFLICT DO NOTHING',[organisationId,id,String(name||realAgentId).slice(0,200)]);
     await c.query('COMMIT');return id;
    }catch(e){await c.query('ROLLBACK');throw e;}
   }
   if(method==='createRecurrence')return await createRecurrence(c,body);
   if(method==='setRecurrenceEnabled')return await setRecurrenceEnabled(c,body);
   if(method==='reserveDueOccurrence')return await reserveDueOccurrence(c,body);
   if(method==='listRecurrences')return await listRecurrences(c,body);
   if(method==='listOccurrences')return await listOccurrences(c,body);
   if(method==='listReservedOccurrences')return await listReservedOccurrences(c,body);
   if(method==='closeFailedOccurrence')return await closeFailedOccurrence(c,body);
   if(method==='publishOccurrence')return await publishOccurrence(c,body);
   if(method==='approveDelegation')return await approveDelegation(c,body);
   if(method==='artifactContract')return await setArtifactContract(c,body);
   if(method==='schedule')return await scheduleExecution(c,body);
   if(method==='reschedule')return await rescheduleExecution(c,body);
   if(method==='leaseSchedule')return await leaseDueExecution(c,body);
   if(method==='cancelSchedule')return await cancelScheduledExecution(c,body);
   if(method==='interruptSchedule')return await interruptSchedule(c,body);
   if(method==='reapSchedules')return await reapSchedules(c,body);
   if(method==='releaseSchedule')return await releaseSchedule(c,body);
   if(method==='listSchedules')return await listSchedules(c,body);
   if(method==='listExpiredClaims')return await listExpiredClaims(c,body);
   if(method==='recover')return await recoverExpired(c,body);
   if(method==='claim')return await claimTask(c,body);
   if(method==='renew')return await renewClaim(c,body,body.leaseMs);
   if(method==='evidence')return await recordEvidence(c,body,body.kind,body.payload);
   if(method==='finish')return await finishAttempt(c,body,body.outcome,body.evidence);
   if(method==='verify')return await verifyAttempt(c,body);
   throw Object.assign(Error('Unknown preview operation'),{status:404});
  }catch(e){failure=e;throw e;}finally{c.release(failure);}
 }};
}
