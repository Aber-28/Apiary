// The preview uninstall script removes only what install-preview.sh created, and asks first.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync, chmodSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { check } from './harness.mjs';

const script = new URL('../scripts/preview-uninstall.sh', import.meta.url).pathname;
execFileSync('bash', ['-n', script]);
// The script refuses to run as root by design; CI runs as a normal user.
if (process.getuid?.() === 0) { console.log('preview uninstall checks skipped: running as root (the script refuses root)'); process.exit(0); }

function fakeHome({ localDb = true, mount = 'apiary-preview-db' } = {}) {
  const home = mkdtempSync(path.join(tmpdir(), 'apiary-uninstall-'));
  const bin = path.join(home, 'bin'), log = path.join(home, 'calls.log');
  mkdirSync(bin);
  // Stand-ins record what would have been run instead of touching the real system.
  writeFileSync(path.join(bin, 'systemctl'), `#!/bin/sh\necho "systemctl $*" >> "${log}"\n`);
  writeFileSync(path.join(bin, 'docker'), `#!/bin/sh\necho "docker $*" >> "${log}"\ncase "$1" in info) exit 0;; inspect) echo "${mount}";; esac\nexit 0\n`);
  for (const f of ['systemctl', 'docker']) chmodSync(path.join(bin, f), 0o755);
  mkdirSync(path.join(home, '.local/share/apiary-preview'), { recursive: true });
  mkdirSync(path.join(home, '.apiary-preview/workspaces'), { recursive: true });
  mkdirSync(path.join(home, '.config/systemd/user'), { recursive: true });
  writeFileSync(path.join(home, '.config/systemd/user/apiary-preview.service'), '[Service]\n');
  if (localDb) writeFileSync(path.join(home, '.apiary-preview/docker-db.env'), 'POSTGRES_PASSWORD=x\n');
  mkdirSync(path.join(home, '.claude'));
  mkdirSync(path.join(home, 'apiary-backups'));
  return { home, log, env: { ...process.env, HOME: home, PATH: `${bin}:/usr/bin:/bin` } };
}
const calls = (log) => (existsSync(log) ? readFileSync(log, 'utf8') : '');

await check('removes the service, checkout, data and the installer Docker database, and keeps AI sign-ins and backups', () => {
  const f = fakeHome();
  const out = execFileSync('bash', [script, '--yes'], { env: f.env, encoding: 'utf8' });
  assert.match(out, /The preview is uninstalled/);
  for (const p of ['.local/share/apiary-preview', '.apiary-preview', '.config/systemd/user/apiary-preview.service']) assert.ok(!existsSync(path.join(f.home, p)), p);
  for (const p of ['.claude', 'apiary-backups']) assert.ok(existsSync(path.join(f.home, p)), p);
  const c = calls(f.log);
  assert.match(c, /systemctl --user disable --now apiary-preview\.service/);
  assert.match(c, /docker rm -f apiary-preview-db/);
  assert.match(c, /docker volume rm apiary-preview-db/);
});

await check('asks first and removes nothing without the word REMOVE', () => {
  const f = fakeHome();
  const r = spawnSync('bash', [script], { env: f.env, input: 'no\n', encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.ok(existsSync(path.join(f.home, '.apiary-preview')));
  assert.equal(calls(f.log), '');
});

await check('leaves Docker alone when the installer did not create the database', () => {
  const f = fakeHome({ localDb: false });
  execFileSync('bash', [script, '--yes'], { env: f.env, encoding: 'utf8' });
  assert.doesNotMatch(calls(f.log), /docker (rm|volume rm)/);
  assert.ok(!existsSync(path.join(f.home, '.apiary-preview')));
});

await check('refuses to remove a container that does not use the installer volume', () => {
  const f = fakeHome({ mount: 'someone-elses-volume' });
  const r = spawnSync('bash', [script, '--yes'], { env: f.env, encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /does not use the installer's volume/);
  assert.doesNotMatch(calls(f.log), /docker rm -f/);
  assert.ok(existsSync(path.join(f.home, '.apiary-preview')), 'data kept when the database check fails');
});

console.log('preview uninstall checks passed');
