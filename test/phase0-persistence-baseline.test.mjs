// Known legacy defects, not desired behavior. Replace with acceptance tests on repair.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadJson } from '../src/safefile.js';
import { Store } from '../src/store.js';
const dir = mkdtempSync(join(tmpdir(), 'apiary-phase0-'));
try {
  const file = join(dir, 'state.json');
  writeFileSync(file, JSON.stringify({ marker: 'original' }));
  assert.equal(loadJson(file, {}).marker, 'original');
  unlinkSync(file);
  assert.deepEqual(loadJson(file, {}), {}, 'missing primary ignores valid backup');
  assert.equal(JSON.parse(readFileSync(file + '.bak', 'utf8')).marker, 'original');
  const a = new Store(file);
  a.data.marker = 'first'; a.flush();
  const b = new Store(file);
  a.data.marker = 'newer'; a.flush();
  b.data.other = true; b.flush();
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).marker, 'first', 'stale writer overwrites newer state');
  assert.equal(JSON.parse(readFileSync(file + '.bak', 'utf8')).marker, 'first', 'backup remains stale after flush');
  console.log('Legacy persistence defects characterized');
} finally { rmSync(dir, { recursive: true, force: true }); }
