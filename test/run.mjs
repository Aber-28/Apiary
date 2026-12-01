// Runs every test file, each in its own process, a few at a time. Prints one line per file and exits non-zero if any failed.
//   node test/run.mjs              all files
//   node test/run.mjs telegram     only files whose name contains "telegram"
import { readdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const dir = path.dirname(new URL(import.meta.url).pathname);
const only = process.argv[2] || '';
const files = readdirSync(dir).filter((f) => (f.endsWith('.test.mjs') || f === 'e2e.mjs') && f.includes(only)).sort((a, b) => (a === 'e2e.mjs' ? -1 : b === 'e2e.mjs' ? 1 : a.localeCompare(b)));
const width = Math.max(2, Math.min(4, os.cpus().length));
let failed = 0, next = 0;
const t0 = Date.now();

function runOne(f) {
  return new Promise((resolve) => {
    const s = Date.now(), out = [];
    const c = spawn(process.execPath, [path.join(dir, f)], { env: { ...process.env, APIARY_MOCK: '1', APIARY_NO_UPDATE_CHECK: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
    c.stdout.on('data', (d) => out.push(d)); c.stderr.on('data', (d) => out.push(d));
    c.on('close', (code) => {
      const secs = ((Date.now() - s) / 1000).toFixed(1);
      if (code === 0) console.log(`  ok    ${f} (${secs}s)`);
      else { failed++; console.log(`  FAIL  ${f} (${secs}s)\n${Buffer.concat(out).toString().split('\n').filter((l) => !/^(fatal|warning):/.test(l)).slice(-30).join('\n')}`); }
      resolve();
    });
  });
}
async function worker() { while (next < files.length) await runOne(files[next++]); }
await Promise.all(Array.from({ length: Math.min(width, files.length) }, worker));
console.log(failed ? `\n${failed} of ${files.length} test files failed (${((Date.now() - t0) / 1000).toFixed(0)}s)` : `\nall ${files.length} test files passed (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
process.exit(failed ? 1 : 0);
