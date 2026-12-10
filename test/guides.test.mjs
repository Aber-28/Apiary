// The step-by-step guides open on the item itself: every guide a Library entry names exists, ships with Apiary,
// is served to a signed-in page (and nothing outside docs/connections is), and the page puts the Guide chip where it belongs.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';
import { view } from '../src/library.js';

const here = (p) => new URL('../' + p, import.meta.url);
const withGuide = view().filter((e) => e.guide);
assert.ok(withGuide.length >= 3, 'Cloudflare, Notion and Home Assistant have guides');
for (const e of withGuide) assert.ok(existsSync(here(`docs/connections/${e.guide}.md`)), `${e.name}: docs/connections/${e.guide}.md exists`);
for (const g of ['mcp', 'gmail', 'claude', 'codex']) assert.ok(existsSync(here(`docs/connections/${g}.md`)), `${g}.md exists`);
assert.ok(JSON.parse(readFileSync(here('package.json'), 'utf8')).files.includes('docs/connections'), 'the guides ship in the package');

const { engine, call, done } = await setup('apiary-guides');
await check('a guide is served with its title', async () => {
  const r = await call('/api/guides/cloudflare-mcp'); assert.equal(r.status, 200);
  assert.equal(r.body.title, 'Connect Cloudflare (MCP)'); assert.match(r.body.text, /## Step 1/);
});
await check('only guides, by plain name', async () => {
  assert.equal((await call('/api/guides/no-such-guide')).status, 404);
  for (const bad of ['..%2F..%2Fpackage', '..%2FSUMMARY', 'CLAUDE']) assert.notEqual((await call('/api/guides/' + bad)).status, 200, bad);
});
await check('a device made from a Library entry carries its guide', async () => {
  const it = engine.infra.add({ name: 'CF', type: 'service', url: 'https://api.cloudflare.com' }); it.lib = 'cloudflare';
  const r = await call('/api/infra'); assert.equal(r.body.items.find((x) => x.id === it.id).guide, 'cloudflare-mcp');
});

const app = readFileSync(here('public/app.js'), 'utf8'), guide = readFileSync(here('public/guide.js'), 'utf8');
assert.ok(/import \{ guideChip \} from '\.\/guide\.js'/.test(app));
for (const where of ["e.guide ? guideChip(e.guide)", "i.guide ? guideChip(i.guide)", "guideChip('gmail')", "guideChip('mcp')", "guideChip(id)"]) assert.ok(app.includes(where), where);
assert.ok(!/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML/.test(guide), 'the guide is built from DOM nodes, never innerHTML');
assert.ok(/rel: 'noopener noreferrer'/.test(guide) && /Escape/.test(guide) && /prefers-reduced-motion/.test(guide));
console.log('guides checks passed');
await done?.();
