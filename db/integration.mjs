import assert from 'node:assert/strict';
import pg from 'pg';
import { randomUUID } from 'node:crypto';
import { migrate } from './migrate.mjs';
const client = new pg.Client({connectionString:process.env.DATABASE_URL});
await client.connect();
try {
 await migrate(client); await migrate(client);
 assert.equal((await client.query('SELECT count(*)::int AS n FROM apiary_migrations')).rows[0].n,1);
 await client.query('CREATE ROLE apiary_spike_app NOLOGIN NOSUPERUSER NOBYPASSRLS');
 await client.query('GRANT USAGE ON SCHEMA public TO apiary_spike_app');
 await client.query('GRANT SELECT, INSERT, UPDATE, DELETE ON organisations, projects, agents, tasks, attempts, evidence TO apiary_spike_app');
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
 console.log('Migration idempotency and tenant isolation passed');
} finally { await client.end(); }
