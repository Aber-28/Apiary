// Beta 1 acceptance check 1: the task panel's link to artifact contracts and scheduling is a visible, bordered control,
// and the task page stacks into one column on a phone so the panel stays readable.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const mt = read('public/managed-task.js'), css = read('public/style.css');
assert.match(mt, /h\('a',\{class:'btn mt-artifact-link',href:'\/preview\.html\?board='\+encodeURIComponent\(task\.id\)\},'Artifact contracts and scheduled execution'\)/, 'the link is drawn as a bordered button to the same task');
assert.match(css, /^\.btn\{[^}]*border:1px solid var\(--line\)/m, 'buttons have a visible border');
assert.ok(!/^\.task-grid\{grid-template-columns:minmax\(0,1fr\) 280px/m.test(css), 'the two-column task grid is not applied at every width');
assert.match(css, /@media \(min-width:981px\)\{\.task-grid\{grid-template-columns:minmax\(0,1fr\) 280px/, 'two columns only on wide screens');
assert.match(css, /@media \(max-width:980px\)\{\.task-grid\{grid-template-columns:minmax\(0,1fr\)\}/, 'one column below 981px');
console.log('artifact link checks passed');
