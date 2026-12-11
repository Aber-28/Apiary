// Agents say how their work stands with an apiary-status block, instead of Apiary guessing from their wording.
import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';

const { engine, call, until, done } = await setup('apiary-status');
const { parseSpawns } = await import('../src/engine.js');
const fence = (o) => '```apiary-status\n' + JSON.stringify({ job: true, ...o }) + '\n```';   // job: the chat message is work, so it gets a task

await check('the block is read and removed from what you see', async () => {
  const r = parseSpawns('All fixed.\n\n' + fence({ state: 'done', reason: 'restarted nginx' }));
  assert.equal(r.clean, 'All fixed.'); assert.deepEqual(r.status, { state: 'done', job: true, reason: 'restarted nginx', choices: [] });
  assert.equal(parseSpawns('x\n' + fence({ state: 'maybe' })).errors.length, 1, 'an unknown state is reported back to the agent');
  assert.equal(parseSpawns('x\n```apiary-status\n{bad\n```').errors.length, 1);
  assert.equal(parseSpawns('no block here').status, null);
});

const gen = await engine.general();
await check('needs-you blocks the task and offers the agent\'s own answers as buttons', async () => {
  // the mock AI repeats what it is told, so the block in the message comes back in its reply
  await engine.send(gen.id, 'Shall I reboot it?\n' + fence({ state: 'needs-you', reason: 'Reboot the NAS now?', choices: ['Yes, reboot', 'Wait until tonight'] }));
  const last = engine.messages(gen.id).filter((m) => m.role === 'agent').at(-1);
  assert.equal(last.status.state, 'needs-you'); assert.deepEqual(last.status.choices, ['Yes, reboot', 'Wait until tonight']);
  assert.ok(!/apiary-status/.test(last.text), 'the block itself is not shown');
  const t = engine.tasks.list.find((x) => /Shall I reboot it/.test(x.title)); assert.equal(t.status, 'blocked'); assert.match(t.log.at(-1).text, /Reboot the NAS now/);
});

await check('done closes the task even when the words sound gloomy', async () => {
  await engine.send(gen.id, 'Failed earlier, but now it works.\n' + fence({ state: 'done', reason: 'works now' }));
  const t = engine.tasks.list.find((x) => /Failed earlier/.test(x.title)); assert.equal(t.status, 'done', 'the block wins over the "Failed" at the start');
});

await check('a working report keeps the task open for review if no run is active', async () => {
  await engine.send(gen.id, 'Part one done.\n' + fence({ state: 'working', reason: 'copying files next' }));
  const t = engine.tasks.list.find((x) => /Part one done/.test(x.title)); assert.equal(t.status, 'blocked'); assert.match(t.reason, /No active run/);
  assert.ok(t.log.some((entry) => /copying files next/.test(entry.text)));
});

await check('without a block the old wording rules still apply', async () => {
  const t = engine.tasks.add({ title: 'Old-style reply', status: 'inprogress' });
  engine.turnStatus.delete(gen.id); engine.stopped.delete(gen.id);
  engine._closeWork({ task: t, own: true }, gen, true, null, 'Blocked: no login for the router');
  assert.equal(engine.tasks.all[t.id].status, 'blocked');
});

await check('the instructions tell every agent about the block, and the page uses it', async () => {
  assert.match(engine._system(gen), /apiary-status/);
  const { readFileSync } = await import('node:fs');
  const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const needs = readFileSync(new URL('../public/needs.js', import.meta.url), 'utf8');
  assert.ok(needs.includes("last.status ? last.status.state === 'needs-you'") && needs.includes('last.status?.choices') && ui.includes('questionFor('));
});
void call; void until;
console.log('status checks passed');
done();
