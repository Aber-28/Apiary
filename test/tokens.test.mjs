// Where the tokens went: per-run log, size of the added instructions, costliest jobs, and the retry setting on the page.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sectionSizes } from '../src/usage.js';
import { setup, check } from './harness.mjs';

const sys = ['You are Bruce.', 'Be brief.', '', 'RUNBOOKS: save steps', 'more runbook text here', 'INFRASTRUCTURE MAP: devices', 'x'.repeat(400), 'CURRENT TASK: T-001 "a"'].join('\n');
const sz = sectionSizes(sys);
assert.ok(sz['Base role and rules'] > 0 && sz['Runbooks'] > 0 && sz['Current task'] > 0, 'sections found');
assert.ok(sz['Infrastructure map'] > sz['Runbooks'] * 3, 'the big section is the big number');

const t = await setup('tokens');
const { engine, call } = t;
const u = engine.usage;
const mk = (task, title, input, output, sys = 500, prompt = 100) => u.noteTurn({ agentId: 'a', name: 'A', task, title, sys, prompt, sections: { Runbooks: 300, 'Base role and rules': 200 }, input, output });
mk('T-001', 'Lights', 9000, 1000); mk('T-001', 'Lights', 8000, 500); mk('T-002', 'Router', 3000, 200); mk('', '', 1000, 100);
const b = (await call('/api/usage/breakdown?days=7')).body;
assert.equal(b.runs, 4);
assert.equal(b.topJobs[0].task, 'T-001', 'the costliest job is first');
assert.equal(b.topJobs[0].runs, 2); assert.equal(b.topJobs[0].total, 18500);
assert.ok(b.topJobs.some((j) => j.task === '' && /Chat/.test(j.title)), 'untasked work is called Chat');
assert.ok(Math.abs(b.addedShare - 500 / 600) < 1e-9 && b.avgAdded === 500, 'added share and average');
assert.equal(b.sections[0].name, 'Runbooks'); assert.equal(b.sections[0].avg, 300);
assert.equal((await call('/api/usage/breakdown?days=0')).status, 200);
// the log is capped
for (let i = 0; i < 250; i++) mk('T-9', 'x', 1, 1);
assert.ok(u.d.turns.length <= 200, 'the run log stays small');

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(/Retries when a run fails or gets stuck/.test(app) && /field\('maxRetries'/.test(app), 'the retry setting is on the Delegation rules page');
assert.ok(/Where did the tokens go\?/.test(app), 'the usage page has the breakdown');
console.log('token checks passed');
await t.done();
