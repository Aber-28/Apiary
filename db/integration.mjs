import assert from 'node:assert/strict';
import pg from 'pg';
import { mkdtemp, cp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';
import { claimTask, renewClaim, finishAttempt, recordEvidence, verifyAttempt } from './claims.mjs';
import { migrate } from './migrate.mjs';
const client = new pg.Client({connectionString:process.env.DATABASE_URL});
await client.connect();
try {
 const other = new pg.Client({connectionString:process.env.DATABASE_URL});
 await other.connect();
 try { await Promise.all([migrate(client), migrate(other)]); } finally { await other.end(); }
 await migrate(client);
 const dir = await mkdtemp(join(tmpdir(),'apiary-migration-'));
 try {
  await cp(new URL('./migrations/',import.meta.url),dir,{recursive:true});
  await writeFile(join(dir,'004_failure.sql'),'CREATE TABLE rollback_probe (id int); SELECT nonexistent_function();');
  await assert.rejects(migrate(client,pathToFileURL(dir+'/')));
  assert.equal((await client.query("SELECT to_regclass('public.rollback_probe') AS relation")).rows[0].relation,null);
  assert.equal((await client.query('SELECT count(*)::int AS n FROM apiary_migrations')).rows[0].n,3);
  await writeFile(join(dir,'001_core.sql'),'SELECT 1;');
  await assert.rejects(migrate(client,pathToFileURL(dir+'/')), /checksum mismatch/);
 } finally { await rm(dir,{recursive:true,force:true}); }
 assert.equal((await client.query('SELECT count(*)::int AS n FROM apiary_migrations')).rows[0].n,3);
 await client.query('CREATE ROLE apiary_spike_app NOLOGIN NOSUPERUSER NOBYPASSRLS');
 await client.query('GRANT USAGE ON SCHEMA public TO apiary_spike_app');
 await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON organisations, projects, agents, tasks, attempts, evidence, task_claims, task_dependencies, verifications TO apiary_spike_app');
 const a=randomUUID(), b=randomUUID(), project=randomUUID();
 await client.query('BEGIN');
 await client.query('SET LOCAL ROLE apiary_spike_app');
 await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[a]);
 await client.query('INSERT INTO organisations VALUES ($1,$2)',[a,'A']);
 await client.query('INSERT INTO projects VALUES ($1,$2,$3)',[a,project,'Project']);
 await client.query('COMMIT');
 await client.query('BEGIN');
 await client.query('SET LOCAL ROLE apiary_spike_app');
 await client.query("SELECT set_config('apiary.organisation_id',$1,true)",[b]);
 assert.equal((await client.query('SELECT * FROM projects')).rowCount,0);
 await assert.rejects(client.query('INSERT INTO projects VALUES ($1,$2,$3)',[a,randomUUID(),'Denied']),{code:'42501'});
 await client.query('ROLLBACK');
 const taskId=randomUUID(),agentId=randomUUID();
 await client.query('INSERT INTO agents VALUES ($1,$2,$3)',[a,agentId,'Agent']);
 await client.query('INSERT INTO tasks (organisation_id,id,project_id,title) VALUES ($1,$2,$3,$4)',[a,taskId,project,'Task']);
 const worker=new pg.Client({connectionString:process.env.DATABASE_URL});
 await worker.connect();
 try {
  await client.query('SET ROLE apiary_spike_app');
  await worker.query('SET ROLE apiary_spike_app');
  const input={organisationId:a,taskId,agentId};
  const results=await Promise.all([claimTask(client,input),claimTask(worker,input)]);
  assert.equal(results.filter(Boolean).length,1);
  const first={...input,...results.find(Boolean)};
  assert.equal(await renewClaim(client,first),true);
  // Deterministically expire the claim rather than sleeping.
  await client.query('RESET ROLE');
  await client.query("UPDATE task_claims SET expires_at=clock_timestamp()-interval '1 second' WHERE organisation_id=$1 AND task_id=$2",[a,taskId]);
  await client.query('SET ROLE apiary_spike_app');
  assert.equal(await renewClaim(client,first),false);
  assert.equal(await finishAttempt(client,first,'succeeded'),false);
  const second={...input,...await claimTask(worker,input)};
  assert.equal(BigInt(second.generation),BigInt(first.generation)+1n);
  assert.equal(await finishAttempt(client,first,'succeeded'),false);
  assert.equal(await recordEvidence(client,first,'test',{passed:true}),false);
  assert.equal(await recordEvidence(worker,second,'test',{passed:true}),true);
  assert.equal(await finishAttempt(worker,second,'succeeded'),true);
  await client.query('RESET ROLE');
  assert.equal((await client.query('SELECT status FROM tasks WHERE organisation_id=$1 AND id=$2',[a,taskId])).rows[0].status,'blocked');
  assert.equal((await client.query('SELECT status FROM attempts WHERE organisation_id=$1 AND id=$2',[a,first.id])).rows[0].status,'interrupted');
  const verifierId=randomUUID(), dependent=randomUUID();
  await client.query('INSERT INTO agents VALUES ($1,$2,$3)',[a,verifierId,'Verifier']);
  await client.query('INSERT INTO tasks (organisation_id,id,project_id,title,max_attempts) VALUES ($1,$2,$3,$4,1)',[a,dependent,project,'Dependent']);
  await client.query('INSERT INTO task_dependencies VALUES ($1,$2,$3)',[a,dependent,taskId]);
  await client.query('SET ROLE apiary_spike_app');
  const dep={organisationId:a,taskId:dependent,agentId};
  assert.equal(await claimTask(client,dep),null);
  const decision={organisationId:a,taskId,id:second.id,accepted:true,rationale:'Test evidence reviewed'};
  assert.equal(await verifyAttempt(client,{...decision,verifierId:agentId}),false);
  assert.equal(await verifyAttempt(client,{...decision,verifierId}),true);
  const third={...dep,...await claimTask(client,dep)};
  assert.equal(await finishAttempt(client,third,'succeeded'),true);
  assert.equal(await verifyAttempt(client,{...decision,taskId:dependent,id:third.id,verifierId}),false);
  assert.equal(await verifyAttempt(client,{...decision,taskId:dependent,id:third.id,verifierId,accepted:false}),true);
  assert.equal(await claimTask(client,dep),null);
 } finally {await worker.end();}
 console.log('Migration, tenant isolation, concurrent claims, recovery and fencing passed');
} finally { await client.end(); }
