// "Waiting for you": every thing that needs the person has big visible buttons, pinned outside the scrolling list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check } from './harness.mjs';
import { quickFor, questionFor } from '../public/needs.js';

await check('each approval kind gets the same answers as its card, and typing kinds open the card', async () => {
  const b = (k) => quickFor({ kind: k }).buttons.map((x) => x.label);
  assert.deepEqual(b('merge'), ['Approve merge', 'Deny']);
  assert.deepEqual(b('stuck'), ['Try again', 'Give up']);
  assert.deepEqual(b('complete'), ['Yes, close it out', 'No, there is more to do']);
  assert.deepEqual(b('command'), ['Allow once', 'Deny']);
  assert.deepEqual(b('secret'), ['Allow once', 'Deny']);
  assert.deepEqual(b('troubleshoot'), ['Approve', 'Deny']);
  for (const k of ['newsecret', 'pickSecret', 'plan', 'hire']) { const q = quickFor({ kind: k }); assert.ok(q.review && !q.buttons.length && q.label, `${k} must be reviewed in full`); }
  assert.equal(quickFor({ kind: 'command' }).buttons[0].body.mode, 'once');
});

await check('a question from the agent offers its own choices, or Approve/Deny; nothing when it is not waiting', async () => {
  const asks = (t) => /\?$/.test(t || '');
  assert.deepEqual(questionFor({ role: 'agent', text: 'x', status: { state: 'needs-you', choices: ['A', 'B'] } }, true, asks).choices, ['A', 'B']);
  assert.equal(questionFor({ role: 'agent', text: 'Shall I go ahead?' }, true, asks).yesNo, true);
  assert.equal(questionFor({ role: 'agent', text: 'Shall I go ahead?' }, false, asks), null, 'a working agent is not waiting');
  assert.equal(questionFor({ role: 'agent', text: 'Done.', status: { state: 'done' } }, true, asks), null);
  assert.equal(questionFor({ role: 'user', text: 'ok?' }, true, asks), null);
});

await check('the bar sits outside the scrolling list in chat, tickets and tasks, and the old inline buttons are gone', async () => {
  const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(ui.includes('el.body.replaceChildren(msgsEl, liveEl, needEl, composer)'));
  assert.ok(!ui.includes("class: 'quick-reply'"), 'no answer buttons buried at the end of the message list');
  assert.ok(ui.includes("role: 'region', 'aria-label': 'Waiting for you'"));
  assert.ok((ui.match(/needBar\(/g) || []).length >= 4, 'chat, ticket and task pages all use it');
  assert.ok(!ui.includes('needEl.contains(document.activeElement)'), 'the bar always redraws, even right after a button was clicked');
  assert.ok(css.includes('.needbar{') && css.includes('min-height:44px'));
});
console.log('needs checks passed');
