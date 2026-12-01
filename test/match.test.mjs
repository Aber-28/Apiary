// "Best AI for each role": a plan per agent, shown first, applied only for the ones chosen; busy agents are left alone.
import assert from 'node:assert/strict';
import { setup, check } from './harness.mjs';

const { engine, call, done } = await setup('apiary-match');
const { suggestProvider } = await import('../src/models.js');

await check('code and infrastructure work goes to Codex, planning and judgement to Claude, one AI means that AI', async () => {
  assert.equal(suggestProvider({ department: 'engineering', available: ['claude', 'codex'] }).provider, 'codex');
  assert.equal(suggestProvider({ department: 'networking', available: ['claude', 'codex'] }).provider, 'codex');
  assert.equal(suggestProvider({ department: 'legal', available: ['claude', 'codex'] }).provider, 'claude');
  assert.equal(suggestProvider({ department: 'leadership', available: ['claude', 'codex'] }).provider, 'claude');
  assert.equal(suggestProvider({ role: 'Backend developer', available: ['claude', 'codex'] }).provider, 'codex');
  assert.equal(suggestProvider({ department: 'engineering', available: ['claude', 'mock'] }).provider, 'claude', 'only Claude: it stays on Claude');
  assert.equal(suggestProvider({ department: 'legal', available: ['codex'] }).provider, 'codex');
});

await check('the plan covers every real agent, changes nothing, and apply only touches the ones chosen', async () => {
  Object.defineProperty(engine, 'available', { get: () => [{ id: 'claude', method: 'cli' }, { id: 'codex', method: 'cli' }, { id: 'mock', method: 'cli' }], configurable: true });
  const mk = (name, role, department, provider, status = 'idle') => { const a = { id: `m-${name}`, name, role, department, provider, model: '', status, parentId: null, kind: 'worker', cwd: '/tmp', log: [] }; engine.agents[a.id] = a; return a; };
  const dev = mk('Devi', 'Backend developer', 'engineering', 'claude'), lawyer = mk('Lex', 'Contract reviewer', 'legal', 'claude'), busy = mk('Busy', 'Platform developer', 'engineering', 'claude', 'working');
  const before = JSON.stringify([dev.provider, lawyer.provider]);
  const plan = (await call('/api/model-match')).body.agents; const row = (n) => plan.find((x) => x.name === n);
  assert.equal(row('Devi').to.provider, 'codex'); assert.equal(row('Devi').changes, true); assert.equal(row('Lex').to.provider, 'claude'); assert.equal(row('Lex').tier, 'heavy', 'legal work gets the most capable model');
  assert.equal(JSON.stringify([dev.provider, lawyer.provider]), before, 'reviewing changes nothing');
  assert.ok(!plan.some((x) => x.from.provider === 'mock'), 'test agents are left out');
  const r = (await call('/api/model-match', 'POST', { ids: [dev.id, busy.id] })).body;
  assert.equal(dev.provider, 'codex', 'the chosen agent moved to Codex'); assert.equal(lawyer.model === row('Lex').to.model, false, 'an agent that was not chosen is untouched');
  assert.ok(r.done.some((x) => x.name === 'Devi') && r.skipped.some((x) => x.name === 'Busy' && /busy/.test(x.why)), 'a busy agent is skipped and says why');
  assert.equal(busy.provider, 'claude'); assert.ok(engine.messages(dev.id).some((m) => /matched the team to its roles/.test(m.text)), 'the agent\'s chat records it');
  assert.equal((await call('/api/model-match')).body.agents.find((x) => x.name === 'Devi').changes, false, 'once applied it is already the best match');
  delete engine.agents[dev.id]; delete engine.agents[lawyer.id]; delete engine.agents[busy.id]; delete engine.available;
});

await check('the settings page has the review-and-apply card', async () => {
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('function matchCard') && ui.includes("'Review the team'") && ui.includes("'Apply selected'") && ui.includes('matchCard(),'));
});
await check('the agents table shows each agent\'s model instead of "Terminal"', async () => {
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes("['Name', 'Role', 'AI', 'Model', 'Status', 'Branch']") && ui.includes('modelOf(a)') && !ui.includes("a.method === 'api' ? 'Web' : 'Terminal'"));
});
await check('opening any ticket hides the new-ticket form', async () => {
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.ok(ui.includes('openId || (focus && !loaded) ? null : h(') && ui.includes('openId || (focus && !loaded) ? h(\'p\''));
});
await check('a ticket reply shows at once and the conversation stays at the bottom', async () => {
  const { readFileSync } = await import('node:fs'); const ui = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8'), css = readFileSync(new URL('../public/style.css', import.meta.url), 'utf8');
  assert.ok(ui.includes("t.comments.push({ at: Date.now(), who: 'You', text, kind: 'human' })") && ui.includes('c.scrollTop = c.scrollHeight') && ui.includes('view.scrollTop = scrollY'));
  assert.ok(!/\.tk-chat\{[^}]*[;{]scroll-behavior/.test(css), 'no smooth scrolling that makes the chat visibly run down');
});
console.log('match checks passed');
done();
