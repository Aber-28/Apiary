// Isolated spike: accepts a dedicated connected pg-compatible client.
import { readdir, readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
export async function migrate(client, directory = new URL('./migrations/',import.meta.url), { validateOnly = false } = {}) {
 const files = (await readdir(directory)).filter(n=>/^\d+_[a-z0-9_]+\.sql$/.test(n)).sort();
 await client.query('BEGIN');
 try {
  await client.query('SELECT pg_advisory_xact_lock(617234901)');
  await client.query('CREATE TABLE IF NOT EXISTS apiary_migrations (name text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())');
  const {rows} = await client.query('SELECT name, checksum FROM apiary_migrations');
  const applied = new Map(rows.map(r=>[r.name,r.checksum]));
  for(const name of applied.keys()) if(!files.includes(name)) throw Error('Missing applied migration: '+name);
  for(const name of files) {
   const sql = await readFile(new URL(name,directory),'utf8');
   const checksum = createHash('sha256').update(sql).digest('hex');
   if(applied.has(name)) { if(applied.get(name)!==checksum) throw Error('Migration checksum mismatch: '+name); continue; }
   await client.query(sql);
   await client.query('INSERT INTO apiary_migrations(name,checksum) VALUES ($1,$2)',[name,checksum]);
  }
  await client.query(validateOnly?'ROLLBACK':'COMMIT');
 } catch(error) { await client.query('ROLLBACK'); throw error; }
}
