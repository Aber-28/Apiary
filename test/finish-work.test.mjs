// Getting work really finished: "done" needs evidence, a report of everything stuck, and a specialist that tries to
// fix stuck work before it is put to the person.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync, readFileSync, utimesSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setup, check } from './harness.mjs';
import { changedFiles, claimedPaths, assessEvidence, evidenceLine } from '../src/evidence.js';

const dir = mkdtempSync(path.join(os.tmpdir(), 'evidence-'));
const old = Date.now() - 3600e3;
writeFileSync(path.join(dir, 'old.txt'), 'x'); utimesSync(path.join(dir, 'old.txt'), old / 1000, old / 1000);
mkdirSync(path.join(dir, 'node_modules')); writeFileSync(path.join(dir, 'node_modules', 'skip.js'), 'x');
const start = Date.now();

await check('only files changed during the work count, and noisy folders are skipped', () => {
  writeFileSync(path.join(dir, 'report.md'), '# done');
  assert.deepEqual(changedFiles(dir, start), ['report.md']);
});
await check('files the agent says it made are picked out of its reply', () => {
  assert.deepEqual(claimedPaths('I created `docs/setup.md` and updated src/app.js.\nSee https://x.io/a.js for more.'), ['docs/setup.md', 'src/app.js']);
  assert.deepEqual(claimedPaths('Read the README.md first.'), [], 'a file only mentioned is not a claim');
});
await check('the verdicts', () => {
  assert.equal(assessEvidence({ text: 'Done.', cwd: dir, since: Date.now() + 5000 }).kind, 'none');
  assert.equal(assessEvidence({ text: 'Done.', cwd: dir, since: start }).kind, 'changes');
  assert.equal(assessEvidence({ text: 'Restarted it.', cwd: dir, since: Date.now() + 5000, commands: ['ls -la', 'sudo systemctl restart nginx'] }).kind, 'commands');
  assert.equal(assessEvidence({ text: 'Done.', cwd: dir, since: Date.now() + 5000, commands: ['ls', 'cat x', 'git status'] }).kind, 'none', 'looking around is not doing');
  assert.equal(assessEvidence({ text: 'word '.repeat(45), cwd: dir, since: Date.now() + 5000 }).kind, 'answer');
  const miss = assessEvidence({ text: 'I created `notes/plan.md`. 12 tests passed.', cwd: dir, since: start });
  assert.equal(miss.kind, 'missing'); assert.equal(miss.ok, false); assert.deepEqual(miss.missing, ['notes/plan.md']); assert.ok(miss.testsClaimed);
  assert.match(evidenceLine(miss), /not there/);
  assert.match(evidenceLine(assessEvidence({ text: 'ok', cwd: dir, since: start })), /^Evidence: 1 file changed \(report\.md\)/);
});

process.env.APIARY_FINISH_MOCK = '1';
const { engine, call, done } = await setup('apiary-finish');
const lead = await engine.createLead({ name: 'Finish project', provider: 'mock', approvals: false });
mkdirSync(lead.cwd, { recursive: true });
const sent = []; engine.send = async (id, text, from, opts) => { sent.push({ id, text, opts }); return ''; };
const newTask = (title) => engine.tasks.add({ title, status: 'inprogress', assignee: { id: lead.id, name: lead.name }, project: lead.id });
const tick = () => new Promise((r) => setTimeout(r, 80));

await check('a bare "Done." is not accepted: the agent is asked once to show what was done', async () => {
  const t = newTask('Write the setup notes');
  engine._closeWork({ task: t, own: true, startedAt: Date.now() + 5000 }, lead, true, null, 'Done.');
  await tick();
  assert.equal(engine.tasks.all[t.id].status, 'inprogress'); assert.ok(engine.tasks.all[t.id].evidenceAsked);
  assert.equal(sent.length, 1); assert.equal(sent[0].opts.taskId, t.id); assert.equal(sent[0].opts.evidenceRetry, true); assert.match(sent[0].text, /show what was done/);
  assert.ok(engine.tasks.all[t.id].log.some((l) => /No evidence/.test(l.text)));
});
await check('still nothing after asking: the task is stuck, and a specialist gets one go before you are asked', async () => {
  const t = Object.values(engine.tasks.all).find((x) => x.title === 'Write the setup notes');
  sent.length = 0;
  engine._closeWork({ task: t, own: true, startedAt: Date.now() + 5000 }, lead, true, null, 'It is done now.');
  await tick();
  const x = engine.tasks.all[t.id];
  assert.equal(x.status, 'blocked'); assert.match(x.reason, /Finished without evidence/);
  assert.match(engine.stuckHelp(x).why, /nothing to show for it/);
  assert.ok(x.fixTried, 'the specialist step ran'); assert.equal(sent.length, 1); assert.match(sent[0].text, /troubleshooting specialist/); assert.equal(sent[0].opts.evidenceRetry, true);
  assert.ok(x.log.some((l) => /A specialist .*is trying to fix it/.test(l.text)));
  assert.equal(engine._fixBlocked(x), false, 'only one go');
});
await check('real changes close the task, with the evidence on it', async () => {
  const t = newTask('Make the report');
  const at = Date.now();
  writeFileSync(path.join(lead.cwd, 'report.md'), 'ok');
  engine._closeWork({ task: t, own: true, startedAt: at - 10 }, lead, true, null, 'Wrote `report.md`.');
  const x = engine.tasks.all[t.id];
  assert.equal(x.status, 'done'); assert.equal(x.evidence.kind, 'changes'); assert.ok(x.evidence.files.includes('report.md'));
  assert.ok(x.log.some((l) => /^Evidence: 1 file changed/.test(l.text)));
});
await check('commands the agent ran count as evidence', async () => {
  const t = newTask('Restart the web server');
  engine.workCmds.set(lead.id, ['systemctl status nginx', 'sudo systemctl restart nginx']);
  engine._closeWork({ task: t, own: true, startedAt: Date.now() + 5000 }, lead, true, null, 'Restarted.');
  assert.equal(engine.tasks.all[t.id].status, 'done'); assert.equal(engine.tasks.all[t.id].evidence.commandsCount, 2);
  engine.workCmds.delete(lead.id);
});
await check('only the person can answer some things: those are not given to the specialist', async () => {
  const t = newTask('Needs a login'); sent.length = 0;
  engine.tasks.update(t.id, { status: 'blocked', reason: 'Claude is not signed in (401 unauthorized)' }, 'Apiary');
  await tick();
  assert.ok(!engine.tasks.all[t.id].fixTried); assert.equal(sent.length, 0);
});
await check('the switches turn each step off', async () => {
  let r = await call('/api/settings', 'PUT', { checkEvidence: false, fixFirst: false });
  assert.equal(r.body.checkEvidence, false); assert.equal(r.body.fixFirst, false);
  const t = newTask('Quick question'); sent.length = 0;
  engine._closeWork({ task: t, own: true, startedAt: Date.now() + 5000 }, lead, true, null, 'Yes.');
  assert.equal(engine.tasks.all[t.id].status, 'done', 'no evidence check when it is off');
  const u = newTask('Breaks'); engine.tasks.update(u.id, { status: 'blocked', reason: 'Something odd happened' }, 'Apiary'); await tick();
  assert.ok(!engine.tasks.all[u.id].fixTried);
  r = await call('/api/settings', 'PUT', { checkEvidence: true, fixFirst: true });
  assert.equal(r.body.checkEvidence, true);
  assert.equal((await call('/api/state')).body.fixFirst, true);
});
await check('what is stuck: one report, grouped by cause, and a summary with no content', async () => {
  const r = (await call('/api/stuck')).body;
  assert.ok(r.blocked >= 3); assert.ok(r.groups.some((g) => g.cause === 'Finished without evidence'));
  assert.ok(r.groups.some((g) => g.cause === 'An AI is signed out'));
  const item = r.groups.flatMap((g) => g.items).find((i) => i.title === 'Needs a login');
  assert.ok(item.steps.length && item.why && item.code);
  const s = (await call('/api/stuck/summary')).body.text;
  assert.match(s, /^Stuck right now: \d+ \(\d+ blocked/); assert.match(s, /An AI is signed out/); assert.ok(!/Needs a login|setup notes/.test(s), 'no task titles');
});

const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), bin = readFileSync(new URL('../bin/apiary.js', import.meta.url), 'utf8');
assert.match(app, /\['#\/stuck', "What's stuck"\]/); assert.match(app, /\[\/\^#\\\/stuck\$\/, \(\) => pageStuck\(\)\]/); assert.match(app, /t\.evidence \? evidenceBox\(t\.evidence\)/);
assert.match(app, /checkEvidence: evi\.checked, fixFirst: fix\.checked/);
assert.match(bin, /cmd === 'why-blocked'/);
console.log('finish-work checks passed');
done();
