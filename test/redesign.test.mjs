// One status vocabulary: every task falls into one of five plain groups.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { taskState, GROUPS, MOVE } from '../public/state.js';

const t = (o) => ({ id: 'x', code: 'T-001', title: 't', status: 'todo', dependsOn: [], waitingFor: [], assignee: { id: 'a1', name: 'Bruce' }, ...o });
const key = (o, ap) => taskState(t(o), { approvals: ap || [] }).key;

assert.deepEqual(GROUPS.map((g) => g[0]), ['needs', 'working', 'waiting', 'todo', 'done']);
assert.equal(key({ status: 'done' }), 'done');
assert.equal(key({ status: 'blocked', help: { why: 'The router password is missing. Add it.' } }), 'needs');
assert.match(taskState(t({ status: 'blocked', help: { why: 'The router password is missing. Add it.' } })).line, /^The router password is missing\.$/);
assert.equal(key({ status: 'review' }), 'needs');                         // review used to have no column at all
assert.equal(key({ status: 'inprogress' }), 'working');
assert.equal(key({ status: 'inprogress', dependsOn: [{ code: 'T-002', status: 'inprogress' }] }), 'waiting');
assert.equal(taskState(t({ status: 'inprogress', dependsOn: [{ code: 'T-002', status: 'inprogress' }], waitingFor: ['T-003'] })).line, 'Waiting on T-002, T-003');
assert.equal(key({ status: 'inprogress', dependsOn: [{ code: 'T-002', status: 'done' }] }), 'working');  // finished blockers do not hold it
assert.equal(key({ status: 'todo' }), 'todo'); assert.equal(key({ status: 'backburner' }), 'todo');
assert.equal(key({ status: 'inprogress' }, [{ status: 'pending', agentId: 'a1', title: 'Run ls' }]), 'needs');
assert.equal(key({ status: 'inprogress' }, [{ status: 'approved', agentId: 'a1' }]), 'working');
assert.ok(MOVE.every(([k]) => ['backburner', 'todo', 'inprogress', 'blocked', 'review', 'done'].includes(k)));

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
assert.ok(!/'Blocked'/.test(app.replace(/Blocked:/g, '')), 'no screen should say "Blocked" any more');
assert.ok(/class: 'cb-line narr'/.test(app), 'narration is a quiet line');
assert.ok(/class: 'btn primary tgo'/.test(app), 'a task that needs you has one clear button');
console.log('redesign checks passed');
