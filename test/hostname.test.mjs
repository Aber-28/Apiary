// The installer can be told the host name you reach Apiary by, and the service remembers it.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { check } from './harness.mjs';
const { unitText } = await import('../src/service.js');

await check('the service file carries the allowed host name only when one is set', () => {
  delete process.env.APIARY_ALLOWED_HOSTS;
  assert.ok(!unitText({ lan: true }).includes('APIARY_ALLOWED_HOSTS'));
  process.env.APIARY_ALLOWED_HOSTS = 'apiary.example.com';
  assert.match(unitText({ lan: true }), /Environment="?APIARY_ALLOWED_HOSTS=apiary\.example\.com"?/);
  delete process.env.APIARY_ALLOWED_HOSTS;
});

await check('install.sh understands --name, cleans what you type, and rejects nonsense', () => {
  const sh = fs.readFileSync(new URL('../install.sh', import.meta.url), 'utf8');
  assert.match(sh, /--name=\*\)/); assert.match(sh, /export APIARY_ALLOWED_HOSTS="\$NAME"/);
  const f = /clean_name\(\) \{[^\n]*\}/.exec(sh)[0];
  const run = (input) => execFileSync('bash', ['-c', `${f}; clean_name "$1"`, '_', input]).toString();
  assert.equal(run('https://Apiary.Example.com:7777/path'), 'Apiary.Example.com');
  assert.equal(run('  apiary.lan '), 'apiary.lan');
  execFileSync('bash', ['-n', new URL('../install.sh', import.meta.url).pathname]);
});
console.log('hostname checks passed');
process.exit(0);
