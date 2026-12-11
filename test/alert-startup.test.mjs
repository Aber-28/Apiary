import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const home = await mkdtemp(path.join(tmpdir(), 'apiary-alert-startup-'));
const child = spawn(process.execPath, [new URL('../src/server.js', import.meta.url).pathname], {
  env: {
    ...process.env, APIARY_HOME: home, APIARY_KEYFILE: path.join(home, 'vault.key'),
    APIARY_HOST: '127.0.0.1', APIARY_PORT: '0', APIARY_TOKEN: '', APIARY_PREVIEW_DATABASE_URL: '',
    APIARY_ALERT_CHANNELS: 'bad-config-fixture', APIARY_MOCK: '1', APIARY_NO_UPDATE_CHECK: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
const exited = once(child, 'close');
let output = '';
child.stdout.on('data', chunk => { output += chunk; });
child.stderr.on('data', chunk => { output += chunk; });
try {
  let port;
  for (let attempt = 0; attempt < 100; attempt++) {
    port = /running at http:\/\/127\.0\.0\.1:(\d+)/.exec(output)?.[1];
    if (port || child.exitCode !== null) break;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  assert.ok(port, 'Apiary should listen even with malformed alert-channel settings');
  const response = await fetch('http://127.0.0.1:' + port + '/api/health/check', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}',
  });
  assert.equal(response.status, 200);
  assert.ok((await response.json()).items.some(item => item.id === 'alert-channel-config'));
  assert.doesNotMatch(output, /bad-config-fixture/);
} finally {
  child.kill();
  await exited;
  await rm(home, { recursive: true, force: true });
}
