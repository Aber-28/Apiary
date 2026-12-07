// Characterization of known defects, NOT desired behavior. Replace these
// assertions with acceptance tests when the completion gate is implemented.
import assert from 'node:assert/strict';
import { Tasks } from '../src/tasks.js';
const tasks = new Tasks({ data: {}, save() {} });
const parent = tasks.add({ title: 'Parent', status: 'inprogress' });
const child = tasks.add({ title: 'Unfinished child', parent: parent.id });
const dependency = tasks.add({ title: 'Unfinished dependency' });
tasks.update(parent.id, { blockedBy: [dependency.id] });
assert.equal(tasks.waitsFor(parent).length, 2);
tasks.update(parent.id, { status: 'done' }, 'Apiary');
assert.equal(parent.status, 'done', 'baseline defect: closure despite unfinished work');
assert.equal(child.status, 'todo');
assert.equal(dependency.status, 'todo');
assert.equal(parent.closedBy, 'Apiary');
console.log('Known baseline defect characterized: completion without finished dependencies or evidence');
