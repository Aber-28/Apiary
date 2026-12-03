// The uninstaller (uninstall.sh): runs it against a fake home folder, with fake systemctl/loginctl/npm, never the real machine.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, symlinkSync, chmodSync, copyFileSync, readFileSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';
import { check } from './harness.mjs';

const SCRIPT = new URL('../uninstall.sh', import.meta.url).pathname;
const w = (p, s = 'x') => { mkdirSync(path.dirname(p), { recursive: true }); writeFileSync(p, s); };
const mangle = (p) => p.replace(/[^A-Za-z0-9]/g, '-');

// A fake machine: an Apiary install with data, a service, Claude Code (installed by Apiary), Codex and gh (installed by the person).
const roots = [];
function build() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'apiary-uninst-')); roots.push(root);
  const home = path.join(root, 'home'), bin = path.join(home, '.local', 'bin'), prog = path.join(home, '.local', 'share', 'apiary');
  const data = path.join(home, '.apiary'), tmp = path.join(root, 'tmp'), fake = path.join(root, 'fakebin');
  w(path.join(prog, 'package.json'), '{ "name": "apiary", "version": "9" }');
  w(path.join(prog, 'bin', 'apiary.js'), 'setInterval(() => {}, 1000);\n');
  mkdirSync(bin, { recursive: true }); symlinkSync(path.join(prog, 'bin', 'apiary.js'), path.join(bin, 'apiary'));
  w(path.join(data, 'state.json'), '{}'); w(path.join(data, 'vault.json'), '{}'); w(path.join(data, 'workspaces', 'p1', 'file.txt'));
  w(path.join(data, 'installed-by-apiary'), 'claude 2026-12-03T10:00:00Z\nlinger 2026-12-03T10:00:00Z\n');
  w(path.join(data, 'backups', 'apiary-backup-20260101-020000.tgz'), 'backup');
  w(path.join(home, '.config', 'apiary', 'vault.key'), 'key');
  w(path.join(home, '.config', 'systemd', 'user', 'apiary.service'), '[Service]\n');
  // Claude Code, native layout
  w(path.join(home, '.local', 'share', 'claude', 'versions', '1.0.0'), 'bin'); symlinkSync(path.join(home, '.local', 'share', 'claude', 'versions', '1.0.0'), path.join(bin, 'claude'));
  w(path.join(home, '.claude', 'settings.json')); w(path.join(home, '.claude', 'projects', mangle(data) + '-workspaces-p1', 'chat.jsonl')); w(path.join(home, '.claude', 'projects', '-home-someone-realproject', 'chat.jsonl')); w(path.join(home, '.claude.json'));
  // Codex and gh were there before Apiary (no record), so they must stay
  w(path.join(home, '.local', 'lib', 'node_modules', '@openai', 'codex', 'bin.js')); symlinkSync(path.join(home, '.local', 'lib', 'node_modules', '@openai', 'codex', 'bin.js'), path.join(bin, 'codex'));
  w(path.join(home, '.codex', 'auth.json')); w(path.join(bin, 'gh')); chmodSync(path.join(bin, 'gh'), 0o755); w(path.join(home, '.config', 'gh', 'hosts.yml'));
  // leftovers in the temporary folder
  w(path.join(tmp, 'apiary-run1', 'mcp.json')); w(path.join(tmp, 'apiary-mine', 'notes.txt')); w(path.join(tmp, 'apiary.log'));
  // fake system commands that only write down how they were called
  mkdirSync(fake, { recursive: true });
  for (const c of ['systemctl', 'loginctl', 'npm']) { w(path.join(fake, c), `#!/bin/sh\necho "${c} $*" >> "${root}/calls.log"\nexit 0\n`); chmodSync(path.join(fake, c), 0o755); }
  const copy = path.join(root, 'uninstall.sh'); copyFileSync(SCRIPT, copy);
  return { root, home, bin, prog, data, tmp, fake, copy };
}
const env = (m, extra = {}) => ({ PATH: `${m.fake}:${process.env.PATH}`, HOME: m.home, TMPDIR: m.tmp, USER: 'tester', LANG: 'C', ...extra });
// setsid: the script must have no keyboard, whatever terminal the tests run in
const run = (m, args, extra = {}, script = m.copy) => spawnSync(existsSync('/usr/bin/setsid') ? 'setsid' : 'bash', existsSync('/usr/bin/setsid') ? ['-w', 'bash', script, ...args] : [script, ...args], { env: env(m, extra), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const live = (m) => { const c = spawn(process.execPath, [path.join(m.prog, 'bin', 'apiary.js'), 'start'], { stdio: 'ignore', detached: true }); c.unref(); return c; };
const alive = (pid) => { try { return !/^\d+ \(.*\) Z/.test(readFileSync(`/proc/${pid}/stat`, 'utf8')); } catch { return false; } };   // a zombie is finished

await check('a dry run lists everything and changes nothing', async () => {
  const m = build(); const proc = live(m); await new Promise((r) => setTimeout(r, 300));
  const r = run(m, ['--dry-run']);
  assert.equal(r.status, 0, r.stderr); assert.ok(/Dry run: nothing was changed/.test(r.stdout), r.stdout);
  for (const x of ['Stop the running Apiary', 'start-at-login service', 'Claude Code', m.data, 'vault key', 'Apiary program']) assert.ok(r.stdout.includes(x), `lists: ${x}\n${r.stdout}`);
  for (const p of [m.data, m.prog, path.join(m.bin, 'claude'), path.join(m.home, '.claude'), path.join(m.home, '.config', 'apiary', 'vault.key')]) assert.ok(existsSync(p), 'still there: ' + p);
  assert.ok(alive(proc.pid), 'the running Apiary was not stopped'); process.kill(proc.pid);
  assert.ok(!existsSync(path.join(m.root, 'calls.log')), 'no system command was run');
});

await check('without a keyboard it refuses unless told --yes', async () => {
  if (!existsSync('/usr/bin/setsid')) return;
  const m = build(); const r = run(m, []);
  assert.equal(r.status, 1); assert.ok(/--yes/.test(r.stderr)); assert.ok(existsSync(m.data));
});

await check('--yes removes what Apiary created and keeps what the person installed', async () => {
  const m = build(); const proc = live(m); await new Promise((r) => setTimeout(r, 300));
  const r = run(m, ['--yes']);
  assert.equal(r.status, 0, r.stderr + r.stdout); assert.ok(/Apiary has been removed/.test(r.stdout));
  assert.ok(!alive(proc.pid), 'the running Apiary was stopped');
  const gone = [path.join(m.data, 'state.json'), path.join(m.data, 'vault.json'), path.join(m.data, 'workspaces'), path.join(m.data, 'installed-by-apiary'), m.prog, path.join(m.bin, 'apiary'),
    path.join(m.home, '.config', 'systemd', 'user', 'apiary.service'), path.join(m.bin, 'claude'), path.join(m.home, '.local', 'share', 'claude'), path.join(m.home, '.claude'), path.join(m.home, '.claude.json'), path.join(m.tmp, 'apiary-run1'), path.join(m.tmp, 'apiary.log')];
  for (const p of gone) assert.ok(!existsSync(p), 'removed: ' + p);
  const kept = [path.join(m.bin, 'codex'), path.join(m.home, '.codex', 'auth.json'), path.join(m.bin, 'gh'), path.join(m.home, '.config', 'gh', 'hosts.yml'), path.join(m.tmp, 'apiary-mine', 'notes.txt')];
  for (const p of kept) assert.ok(existsSync(p), 'kept (not installed by Apiary): ' + p);
  // backups are only deleted when asked, and the key that opens their vault stays with them
  assert.ok(existsSync(path.join(m.data, 'backups', 'apiary-backup-20260101-020000.tgz')), 'backups kept by default');
  assert.ok(existsSync(path.join(m.home, '.config', 'apiary', 'vault.key')), 'the vault key stays while backups stay');
  const calls = readFileSync(path.join(m.root, 'calls.log'), 'utf8');
  assert.ok(/systemctl --user disable --now apiary/.test(calls) && new RegExp("loginctl disable-linger " + os.userInfo().username).test(calls), calls);
  assert.ok(!/npm uninstall/.test(calls), 'Codex was not removed');
  assert.ok(/revoke the keys and tokens/i.test(r.stdout) && /myaccount\.google\.com/.test(r.stdout), 'it says what only the person can undo');
});

await check('--include-backups and --tools=all remove everything, run from inside the program folder', async () => {
  const m = build(); const inside = path.join(m.prog, 'uninstall.sh'); copyFileSync(SCRIPT, inside);
  const r = run(m, ['--yes', '--tools=all', '--include-backups'], {}, inside);   // the program folder is found from where the script lives
  assert.equal(r.status, 0, r.stderr + r.stdout);
  for (const p of [m.data, m.prog, path.join(m.bin, 'apiary'), path.join(m.bin, 'claude'), path.join(m.bin, 'codex'), path.join(m.bin, 'gh'), path.join(m.home, '.codex'), path.join(m.home, '.config', 'gh'), path.join(m.home, '.config', 'apiary', 'vault.key')]) assert.ok(!existsSync(p), 'removed: ' + p);
  assert.ok(/npm uninstall -g --prefix .*@openai\/codex/.test(readFileSync(path.join(m.root, 'calls.log'), 'utf8')), 'Codex removed through npm');
  assert.ok(existsSync(m.home), 'the home folder itself is untouched');
});

await check('--keep-data and --tools=none remove only the program and the service', async () => {
  const m = build(); const r = run(m, ['--yes', '--keep-data', '--tools=none']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(!existsSync(m.prog) && !existsSync(path.join(m.bin, 'apiary')), 'program removed');
  for (const p of [m.data, path.join(m.data, 'vault.json'), path.join(m.home, '.config', 'apiary', 'vault.key'), path.join(m.bin, 'claude'), path.join(m.home, '.claude')]) assert.ok(existsSync(p), 'kept: ' + p);
});

await check('--keep-tool-settings removes a tool but keeps its login; kept Claude Code loses only the conversations Apiary had', async () => {
  const m = build(); const r = run(m, ['--yes', '--keep-tool-settings']);
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(!existsSync(path.join(m.bin, 'claude')) && existsSync(path.join(m.home, '.claude', 'settings.json')), 'tool gone, settings kept');
  const m2 = build(); const r2 = run(m2, ['--yes', '--tools=none']);
  assert.equal(r2.status, 0, r2.stderr + r2.stdout);
  assert.ok(existsSync(path.join(m2.bin, 'claude')) && existsSync(path.join(m2.home, '.claude', 'settings.json')), 'Claude Code stays');
  assert.ok(!existsSync(path.join(m2.home, '.claude', 'projects', mangle(m2.data) + '-workspaces-p1')), "Apiary's conversations are gone");
  assert.ok(existsSync(path.join(m2.home, '.claude', 'projects', '-home-someone-realproject', 'chat.jsonl')), "the person's own conversations stay");
});

await check('it will not delete a data folder that is the home folder or too shallow', async () => {
  const m = build();
  for (const bad of [m.home, '/', '/tmp']) {
    const r = run(m, ['--yes', '--tools=none', '--keep-program'], { APIARY_HOME: bad });
    assert.ok(existsSync(m.home) && existsSync(path.join(m.home, '.claude')), 'home untouched for ' + bad);
    assert.ok(r.status !== 0 || !/Remove all Apiary data/.test(r.stdout), 'no wholesale delete for ' + bad);
  }
});

await check('a custom data folder only loses the things Apiary creates in it', async () => {
  const m = build(); const custom = path.join(m.root, 'mydata'); w(path.join(custom, 'state.json')); w(path.join(custom, 'my-own-notes.txt'));
  const r = run(m, ['--yes', '--tools=none', '--keep-program'], { APIARY_HOME: custom });
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.ok(!existsSync(path.join(custom, 'state.json')) && existsSync(path.join(custom, 'my-own-notes.txt')), "Apiary's file removed, the person's file kept");
});

await check('Apiary notes down what it installs itself, and not what was already there', async () => {
  const home = mkdtempSync(path.join(os.tmpdir(), 'apiary-note-')); roots.push(home); process.env.HOME = home; process.env.APIARY_HOME = path.join(home, '.apiary');
  const { ToolInstaller } = await import('../src/tools.js'); const { installedByApiary } = await import('../src/footprint.js');
  const marker = path.join(home, '.apiary', 'installed-by-apiary');
  const recipes = {
    zzfresh: { label: 'Fresh', needs: [], cmd: 'sh', args: ['-c', `mkdir -p "$HOME/.local/bin" && printf '#!/bin/sh\\necho 1.0\\n' > "$HOME/.local/bin/zzfresh" && chmod +x "$HOME/.local/bin/zzfresh"`] },
    node: { label: 'Node', needs: [], cmd: 'true', args: [] },   // already on this machine: must not be recorded
  };
  const ti = new ToolInstaller({ recipes, heartbeat: 60000, marker });
  ti.start(['zzfresh', 'node']); for (let i = 0; i < 100 && ti.running; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(ti.status.state, 'done', JSON.stringify(ti.status.failed));
  const got = installedByApiary(marker); assert.ok(got.has('zzfresh') && !got.has('node'), [...got].join());
});

for (const r of roots) rmSync(r, { recursive: true, force: true });
console.log('uninstall checks passed');
process.exit(0);
