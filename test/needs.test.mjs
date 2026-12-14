// "Waiting for you": every thing that needs the person has big visible buttons, pinned outside the scrolling list.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { check } from './harness.mjs';
import { quickFor, questionFor } from '../public/needs.js';

await check('each approval kind gets the same answers as its card, and typing kinds open the card', async () => {
  const b = (k) => quickFor({ kind: k }).buttons.map((x) => x.label);
  assert.deepEqual(b('merge'), ['Approve merge', 'Deny']);
  assert.deepEqual(b('stuck'), ['Try again', 'Give up']);
  assert.deepEqual(b('complete'), ['Approve maintenance', 'Deny']);
  assert.equal(quickFor({ kind: 'project-change', change: { maintenance: false } }).buttons[0].label, 'Approve handover');
  assert.deepEqual(b('command'), ['Allow once', 'Deny']);
  assert.deepEqual(b('secret'), ['Allow once', 'Deny']);
  assert.deepEqual(b('troubleshoot'), ['Approve', 'Deny']);
  for (const k of ['newsecret', 'pickSecret', 'plan', 'hire']) { const q = quickFor({ kind: k }); assert.ok(q.review && !q.buttons.length && q.label, `${k} must be reviewed in full`); }
  assert.equal(quickFor({ kind: 'command' }).buttons[0].body.mode, 'once');
});

await check('a chat question shows its scope and uses explicit choices or a written reply', async () => {
  const asks = (t) => /\?$/.test(t || '');
  assert.deepEqual(questionFor({ role: 'agent', text: 'Both profiles are available.', status: { state: 'needs-you', reason: 'Which profile should I use?', choices: ['Read checks only', 'Detailed checks'] } }, true, asks), {
    question: 'Which profile should I use?', context: 'Both profiles are available.', choices: ['Read checks only', 'Detailed checks'],
  });
  assert.deepEqual(questionFor({ role: 'agent', text: 'Shall I go ahead?' }, true, asks), { question: 'Shall I go ahead?', context: '', choices: [] });
  assert.deepEqual(questionFor({ role: 'agent', text: 'The last check is complete.', status: { state: 'needs-you', choices: ['Approve', 'Deny'] } }, true, asks), { question: 'The last check is complete.', context: '', choices: [] });
  assert.deepEqual(questionFor({ role: 'agent', text: '', status: { state: 'needs-you', reason: 'Waiting for approval', choices: [' Yes ', 'Deny', 'Continue'] } }, true, asks).choices, []);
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
await check('the task conversation reads like the chat: bubbles, events as lines, newest at the bottom, reply under it, nothing cut off', async () => {
  const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), srv = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  const fn = ui.slice(ui.indexOf('async function pageTask(id)'), ui.indexOf('// ---------- repositories'));
  assert.ok(fn.includes("bubble('me'") && fn.includes("bubble('them'") && fn.includes("class: 'cb-line'"), 'bubbles and event lines');
  assert.ok(fn.includes('const order = { newest: false }'), 'newest at the bottom by default');
  assert.ok(fn.includes("const draft = { role: 'user'") && fn.includes('msgs.push(draft); forceBottom = true; drawConvo()') && fn.includes('convo.scrollTop = convo.scrollHeight'), 'your message appears at once, scrolled to the bottom');
  assert.ok(fn.includes("e.key === 'Enter' && !e.shiftKey") && fn.includes("rich(clean(m.text), '', true)"), 'Enter sends, paragraphs stay');
  assert.ok(fn.includes('is working on this…') && fn.includes('needBar('), 'live line and approvals under the conversation');
  assert.ok(!fn.includes('slice(-14)') && !srv.includes('roomMessages(room).slice(-300)'), 'no fixed cut-off of the conversation');
});
await check('live updates never wipe what someone is typing (new task form, other forms), and the pages that keep their own input say so', async () => {
  const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const tasks = ui.slice(ui.indexOf('function pageTasks()'), ui.indexOf('// ---------- one task'));
  assert.ok(tasks.includes('if (!form) {') && tasks.includes('board.replaceChildren('), 'the new-task form is built once; only the board is redrawn');
  assert.ok(tasks.includes('clearForm(); load();'), 'it empties only after the task was added');
  assert.ok(ui.includes('function deliverToPage(ev)') && ui.includes('!page.keepsInput && typingInForm()') && ui.includes('deliverToPage(ev);'), 'other pages hold the update while someone is typing in a form');
  assert.equal((ui.match(/keepsInput: true/g) || []).length, 3, 'chat, task conversation and tickets keep their own input');
});
console.log('needs checks passed');
