// The interface refresh: bundled fonts, daily pages at the top of the menu, a calmer top bar, a ⋯ menu for risky actions, and motion that respects "reduce motion".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const t = await setup('apiary-ui-refresh');
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

await check('fonts ship with Apiary and load before sign-in, with nothing fetched from Google', async () => {
  for (const f of ['inter-latin-wght-normal.woff2', 'inter-latin-ext-wght-normal.woff2', 'jetbrains-mono-latin-wght-normal.woff2']) {
    const r = await fetch(`${t.base}/fonts/${f}`);
    assert.equal(r.status, 200, f); assert.equal(r.headers.get('content-type'), 'font/woff2', f);
    assert.match(r.headers.get('content-security-policy') || '', /font-src 'self'/);
    assert.doesNotMatch(r.headers.get('content-security-policy') || '', /googleapis|gstatic/);
  }
  assert.doesNotMatch(read('public/index.html'), /fonts\.googleapis/);
  assert.match(read('public/style.css'), /@font-face\{font-family:Inter;/);
});

await check('the pages used every day sit at the top of the menu', () => {
  const app = read('public/app.js');
  assert.ok(app.includes(`const DAILY = [['#/home', 'Dashboard'], ['#/chat', 'Chat'], ['#/projects', 'Projects'], ['#/tasks', 'Tasks'], ['#/approvals', 'Approvals'], ['#/stuck', "What's stuck"]];`));
  const ws = app.slice(app.indexOf("{ id: 'workspace'"), app.indexOf("{ id: 'agents'"));
  for (const href of ['#/chat', '#/projects', '#/tasks', '#/approvals']) assert.ok(!ws.includes(`'${href}'`), `${href} is not repeated inside Workspace`);
  assert.ok(app.includes('function renderBanner()'), 'the sign-in warning is a strip under the top bar');
});

await check('top bar: wide search, one Server chip, a Help menu', () => {
  const idx = read('public/index.html');
  assert.match(idx, /id="srv" class="srv-btn"/); assert.match(idx, /id="sys" class="sys"/);
  assert.match(idx, /id="help" class="icon-btn help-btn"/); assert.match(idx, /id="helpmenu"/);
  assert.doesNotMatch(idx, /class="gs-kbd"/, 'no Ctrl K label in the search box');
  assert.match(read('public/app.js'), /\$\('#srvdot'\)\.className = 'dot ' \+ tone/);
});

await check('the morning brief can always be hidden, with or without a brief yet', () => {
  const app = read('public/app.js');
  assert.ok(app.includes("if (st.closedAt && (!b || b.at <= st.closedAt)) return"), 'hidden stays hidden even before the first brief');
  assert.ok(app.includes("'aria-label': 'Hide the morning brief', onclick: () => save({ closed: true }) }"), 'the Hide button is always there');
});

await check('Delete project sits behind a ⋯ menu', () => {
  const app = read('public/app.js');
  assert.ok(app.includes('function moreMenu(label, items)'));
  assert.ok(app.includes("{ label: 'Delete project', icon: P.trash, danger: true"));
});

await check('Comfortable is the default spacing, Compact is a choice, and motion stops when the system asks', () => {
  const css = read('public/style.css'), theme = read('public/theme.js');
  assert.match(css, /html\[data-density=comfortable\] body\{font-size:14px/);
  assert.match(css, /html\[data-density=compact\] body\{font-size:12\.5px/);
  assert.ok(!/\nbody\{font-size:12\.5px/.test(css), 'the compact size is not applied to everyone');
  assert.match(theme, /window\.apiaryDensity = \{/);
  const rm = css.slice(css.lastIndexOf('@media (prefers-reduced-motion:reduce){'));
  for (const sel of ['.view.enter>*', '.dash-col i', 'dialog[open]', '.pop']) assert.ok(rm.includes(sel), `${sel} stops under reduced motion`);
  assert.ok(!/☀️|☕/.test(read('public/app.js')), 'line icons, not emoji');
});

await check('one Settings area: a single menu entry and a list of its pages beside the page', () => {
  const app = read('public/app.js'), idx = read('public/index.html');
  assert.ok(app.includes('const SETTINGS = ['), 'settings pages are listed in one place');
  const nav = app.slice(app.indexOf('const NAV = ['), app.indexOf('const navLeaves'));
  for (const id of ["id: 'connections'", "id: 'security'", "id: 'settings'"]) assert.ok(!nav.includes(id), `${id} is no longer its own menu folder`);
  for (const href of ['#/appearance', '#/behaviour', '#/connections', '#/signin', '#/secrets', '#/backups', '#/updates', '#/folders']) assert.ok(app.slice(app.indexOf('const SETTINGS = ['), app.indexOf('const SETTINGS_PAGES')).includes(`'${href}'`), `${href} is in Settings`);
  assert.match(idx, /<nav id="setnav" class="setnav" aria-label="Settings" hidden><\/nav>/);
  assert.ok(app.includes("class: 'nav-item nav-top nav-settings'"), 'the menu has one Settings entry');
});

await check('Appearance is only about looks; agent settings have their own page', () => {
  const app = read('public/app.js');
  const look = app.slice(app.indexOf('function pageAppearance()'), app.indexOf('function pageBehaviour()'));
  for (const t of ['Writing style', 'Model suggestions', 'Handover notes', 'matchCard()']) assert.ok(!look.includes(t), `${t} is not on Appearance`);
  const beh = app.slice(app.indexOf('function pageBehaviour()'), app.indexOf('function pageBehaviour()') + 6000);
  for (const t of ['Writing style', 'Model suggestions', 'Handover notes', 'matchCard()']) assert.ok(beh.includes(t), `${t} is on Agent behaviour`);
  assert.ok(app.includes("[/^#\\/behaviour$/, () => pageBehaviour()]"));
});

await check('phones get a bottom tab bar with the waiting approvals count and a More button', () => {
  const app = read('public/app.js'), css = read('public/style.css');
  assert.match(read('public/index.html'), /<nav id="tabbar" class="tabbar" aria-label="Quick links"><\/nav>/);
  assert.ok(app.includes("tab('#/approvals', 'Approvals', P.ok, n || null)"));
  assert.ok(app.includes("'aria-label': 'Open the full menu'"));
  assert.match(css, /\.tabbar\{display:none\}/);
});

console.log('ui refresh checks passed'); t.done();
