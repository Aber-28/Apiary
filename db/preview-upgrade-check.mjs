import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { migrate } from './migrate.mjs';

const [urlFile, mode] = process.argv.slice(2);
if (!urlFile || !['validate', 'apply', 'health'].includes(mode)) process.exit(2);

let client;
try {
  const connectionString = (await readFile(urlFile, 'utf8')).trim();
  client = new pg.Client({ connectionString, connectionTimeoutMillis: 5000, statement_timeout: 20000, query_timeout: 25000 });
  await client.connect();
  const busy = await client.query(`SELECT
    EXISTS (SELECT 1 FROM task_claims WHERE expires_at > clock_timestamp()) OR
    EXISTS (SELECT 1 FROM execution_schedule WHERE state='leased' AND lease_until > clock_timestamp()) AS active`);
  if (busy.rows[0].active) {
    console.error('PostgreSQL still has active execution or schedule leases. Wait for them to finish or expire.');
    process.exitCode = 1;
  } else if (mode === 'health') {
    await client.query('SELECT closed_without_verification_at FROM recurrence_occurrences LIMIT 0');
    console.log('Database health check passed.');
  } else {
    await migrate(client, undefined, { validateOnly: mode === 'validate' });
    console.log(mode === 'validate' ? 'Migration dry run passed.' : 'Migrations applied.');
  }
} catch (error) {
  console.error('PostgreSQL upgrade check failed (' + (error.code || 'migration validation') + ').');
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
