import { randomUUID } from 'node:crypto';
// Dedicated client, trusted organisation context, no existing transaction.
export async function claimTask(client,{organisationId,taskId,agentId,leaseMs=60000}) {
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>3600000) throw Error('Invalid lease duration');
 await client.query('BEGIN');
 try {
  await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
  const args=[organisationId,taskId];
  const task=(await client.query('SELECT status FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',args)).rows[0];
  if(!task||!['todo','running'].includes(task.status)) {await client.query('ROLLBACK');return null;}
  const old=(await client.query('SELECT *, expires_at > clock_timestamp() AS live FROM task_claims WHERE organisation_id=$1 AND task_id=$2',args)).rows[0];
  if(old?.live){await client.query('ROLLBACK');return null;}
  if(old) await client.query("UPDATE attempts SET status='interrupted' WHERE organisation_id=$1 AND id=$2 AND status='running'",[organisationId,old.attempt_id]);
  const generation=(await client.query('SELECT coalesce(max(generation),0)+1 AS generation FROM attempts WHERE organisation_id=$1 AND task_id=$2',args)).rows[0].generation;
  const id=randomUUID();
  await client.query("INSERT INTO attempts (organisation_id,id,task_id,agent_id,generation,status) VALUES ($1,$2,$3,$4,$5,'running')",[organisationId,id,taskId,agentId,generation]);
  await client.query("INSERT INTO task_claims VALUES ($1,$2,$3,$4,clock_timestamp()+$5::bigint*interval '1 millisecond') ON CONFLICT (organisation_id,task_id) DO UPDATE SET attempt_id=excluded.attempt_id,generation=excluded.generation,expires_at=excluded.expires_at",[organisationId,taskId,id,generation,leaseMs]);
  await client.query("UPDATE tasks SET status='running' WHERE organisation_id=$1 AND id=$2",args);
  await client.query('COMMIT');
  return {id,generation};
 } catch(e){await client.query('ROLLBACK');throw e;}
}

 // Serialize all claim mutations on the same task row. Expired generations cannot write.
async function withClaim(client,claim,operation) {
 const {organisationId,taskId,id,generation}=claim;
 await client.query('BEGIN');
 try {
  await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[organisationId]);
  await client.query('SELECT id FROM tasks WHERE organisation_id=$1 AND id=$2 FOR UPDATE',[organisationId,taskId]);
  const args=[organisationId,taskId,id,generation];
  const live=await client.query('SELECT 1 FROM task_claims WHERE organisation_id=$1 AND task_id=$2 AND attempt_id=$3 AND generation=$4 AND expires_at>clock_timestamp()',args);
  if(!live.rowCount){await client.query('ROLLBACK');return false;}
  await operation(args);
  await client.query('COMMIT');return true;
 } catch(e){await client.query('ROLLBACK');throw e;}
}
export async function renewClaim(client,claim,leaseMs=60000) {
 if(!Number.isSafeInteger(leaseMs)||leaseMs<1000||leaseMs>3600000) throw Error('Invalid lease duration');
 return withClaim(client,claim,args=>client.query("UPDATE task_claims SET expires_at=clock_timestamp()+$5::bigint*interval '1 millisecond' WHERE organisation_id=$1 AND task_id=$2 AND attempt_id=$3 AND generation=$4",[...args,leaseMs]));
}
// Execution outcome is not task verification. Successful execution leaves task blocked for verification.
export async function finishAttempt(client,claim,outcome) {
 if(!['succeeded','failed'].includes(outcome))throw Error('Invalid attempt outcome');
 return withClaim(client,claim,async args=>{
  await client.query('UPDATE attempts SET status=$5 WHERE organisation_id=$1 AND task_id=$2 AND id=$3 AND generation=$4',[...args,outcome]);
  await client.query('DELETE FROM task_claims WHERE organisation_id=$1 AND task_id=$2 AND attempt_id=$3 AND generation=$4',args);
  await client.query('UPDATE tasks SET status=$3 WHERE organisation_id=$1 AND id=$2',[args[0],args[1],outcome==='succeeded'?'blocked':'failed']);
 });
}
