#!/usr/bin/env node
// Makes the screenshots and the short tour GIF used in the README and the documentation.
// Everything shown is made up: a demo Apiary with invented projects, agents and documentation-range addresses
// (192.0.2.x, 198.51.100.x, 203.0.113.x). Nothing touches a real installation or a real AI.
//
//   CHROME_PATH=/usr/bin/google-chrome node scripts/docs-screenshots.mjs [output-folder]
//
// Needs Playwright (and a Chrome or Chromium) and, for the GIF, ffmpeg. Writes to docs/images by default.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || path.join(ROOT, 'docs/images'));
const PORT = 7861, BASE = `http://127.0.0.1:${PORT}`;
const HOME = mkdtempSync(path.join(os.tmpdir(), 'apiary-docs-'));
const USER = 'demo', PASS = randomBytes(18).toString('base64url') + 'Qz7!';
let chromium;
try { ({ chromium } = await import('playwright')); } catch { ({ chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || '/opt/npm-tools/node_modules/playwright')); }

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.on('exit', () => { try { server?.kill('SIGKILL'); } catch {} });
let server = null, cookie = '';
async function start() {
  server = spawn(process.execPath, ['src/server.js'], { cwd: ROOT, env: { ...process.env, APIARY_HOME: HOME, APIARY_MOCK: '1', APIARY_NO_UPDATE_CHECK: '1', APIARY_PORT: String(PORT) }, stdio: 'ignore' });
  for (let i = 0; i < 50; i++) { try { await fetch(BASE + '/login'); return; } catch { await sleep(200); } }
  throw new Error('Apiary did not start');
}
async function stop() { if (!server) return; server.kill('SIGTERM'); await new Promise((r) => server.once('exit', r)); server = null; }
async function api(p, method = 'GET', body) {
  const r = await fetch(BASE + p, { method, headers: { 'content-type': 'application/json', cookie }, body: body === undefined ? undefined : JSON.stringify(body) });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${j.error || ''}`); return j;
}
const login = () => api('/api/login', 'POST', { username: USER, password: PASS });

// ---------- 1. create what the API can create ----------
await start();
await api('/api/account', 'POST', { username: USER, password: PASS });
await login();
const inf = {};
for (const [k, o] of Object.entries({
  router: { name: 'Edge router', type: 'router', address: '192.0.2.1', location: 'Hall cupboard' },
  sw: { name: 'Core switch', type: 'switch', address: '192.0.2.2', location: 'Hall cupboard' },
  pve: { name: 'pve-01', type: 'proxmox', address: '192.0.2.10', os: 'Proxmox VE 9' },
  web: { name: 'web-01', type: 'vm', address: '192.0.2.21', os: 'Ubuntu 26.04' },
  db: { name: 'db-01', type: 'vm', address: '192.0.2.22', os: 'Debian 13' },
  nas: { name: 'nas', type: 'nas', address: '192.0.2.30' },
  ha: { name: 'Home Assistant', type: 'device', address: '192.0.2.40' },
  shop: { name: 'bakery.example.com', type: 'website', url: 'https://bakery.example.com' },
})) inf[k] = (await api('/api/infra', 'POST', o)).id;
const link = (a, ...to) => api('/api/infra/' + inf[a], 'PUT', { links: to.map(([t, label]) => ({ to: inf[t], label })) });
await link('router', ['sw', 'uplink']); await link('sw', ['pve', '10 Gb'], ['nas', '1 Gb'], ['ha', '1 Gb']); await link('pve', ['web', 'hosts'], ['db', 'hosts']);
await link('web', ['db', 'SQL'], ['nas', 'backups']); await link('shop', ['web', 'served by']);
await api('/api/infra/' + inf.web, 'PUT', { parentId: inf.pve }); await api('/api/infra/' + inf.db, 'PUT', { parentId: inf.pve });
await stop();

// ---------- 2. fill in the demo team, chats and tasks ----------
const file = path.join(HOME, 'state.json'), S = JSON.parse(readFileSync(file, 'utf8'));
const now = Date.now(), min = 6e4, day = 864e5, ws = (n) => path.join(HOME, 'workspaces', n);
let general = Object.values(S.agents).find((a) => a.kind === 'general');
if (!general) { general = { status: 'idle', sessionId: null, createdAt: now - 7 * day, id: 'a551574e', name: 'Assistant', role: 'General assistant', provider: 'claude', method: 'cli', model: '', cwd: ws('general'), access: 'safe', parentId: null, depth: 0, approvals: true, kind: 'general', memKey: 'assistant' }; S.agents[general.id] = general; mkdirSync(general.cwd, { recursive: true }); }
const lead = (id, name, provider, goal) => (S.agents[id] = { status: 'idle', sessionId: null, createdAt: now - 6 * day, id, name, role: 'Lead', provider, method: 'cli', model: '', access: 'safe', parentId: null, depth: 0, approvals: true, cwd: ws(id), own: true, instructions: '', department: 'leadership', memKey: 'lead', stage: 'building', goal });
const member = (id, name, title, provider, parent, about) => (S.agents[id] = { status: 'idle', sessionId: null, createdAt: now - 5 * day, id, name, role: title, title, provider, method: 'cli', model: '', cwd: ws(parent), access: 'safe', parentId: parent, depth: 1, member: true, consult: false, memKey: title.toLowerCase().replace(/\W+/g, '-'), department: 'general', reportsTo: parent, hiredAt: now - 5 * day, profile: { title, role: about, department: 'general', departmentLabel: 'General', reason: about, custom: '', guardrails: [] }, instructions: `You are ${name}, the ${title}. ${about}` });
lead('b4e1c0de', 'Bakery website', 'claude', 'Launch the bakery website');
member('c0ffee01', 'Router Rex', 'Network engineer', 'claude', 'b4e1c0de', 'Firewalls, DNS, VPN, routing and reverse proxies');
member('c0ffee02', 'Shadow Shield', 'Security engineer', 'codex', 'b4e1c0de', 'Reviews risk, hardening, access, secrets and exposure');
member('c0ffee03', 'Professor Quill', 'Researcher', 'claude', 'b4e1c0de', 'Finds facts, compares options and reads documentation');
lead('ba5eba11', 'Home lab backups', 'codex', 'Nightly backups of the home lab to the NAS');
lead('9a4de11e', 'Garden centre shop', 'mock', 'An online shop for the garden centre');
for (const k of ['b4e1c0de', 'ba5eba11', '9a4de11e']) mkdirSync(ws(k), { recursive: true });
const by = (id) => ({ id, name: S.agents[id].name }), at = (m) => now - m * min;
S.messages.b4e1c0de = [
  { id: 'm1', ts: at(42), role: 'user', text: 'We open the shop online on Saturday. Make sure the domain and the server are ready, and that nothing private is exposed.' },
  { id: 'm2', ts: at(41), role: 'agent', by: by('b4e1c0de'), text: 'On it. Router Rex will check the DNS and the proxy, and Shadow Shield will review what the server exposes. I will tell you when both are done.' },
  { id: 'm3', ts: at(30), role: 'agent', by: by('c0ffee01'), text: 'DNS for bakery.example.com is ready. The main record points at web-01 (203.0.113.10) and www is an alias of it. I lowered the cache time to five minutes so launch day is quick. Rollback: set it back to one hour.' },
  { id: 'm4', ts: at(29), role: 'agent', narration: true, by: by('c0ffee02'), text: 'is reviewing Router Rex\'s work on T-0007' },
  { id: 'm5', ts: at(18), role: 'agent', by: by('c0ffee02'), text: 'Reviewed. Only ports 80 and 443 are open to the internet, the admin page is limited to the home network, and the certificate renews by itself. Nothing to change.' },
  { id: 'm6', ts: at(12), role: 'agent', by: by('b4e1c0de'), text: 'The domain and the server are ready for Saturday, and the security review found nothing to change. Next on the plan: the menu page and the opening hours. Shall I start?' },
];
S.messages[general.id] = [
  { id: 'g1', ts: at(95), role: 'user', text: 'What needs me today?' },
  { id: 'g2', ts: at(94), role: 'agent', text: 'Two things: approve the plan for the Garden centre shop (AP-0001), and look at T-0011, which needs the NAS password saved in the vault. Everything else is on track.' },
];
const T = Object.values(S.tasks); let num = Math.max(0, ...T.map((t) => t.num || 0));
const task = (title, status, who, project, ago, extra = {}) => { const id = Math.random().toString(16).slice(2, 10); num++; S.tasks[id] = { id, num, code: 'T-' + String(num).padStart(4, '0'), parent: null, title, notes: '', images: [], status, labels: [], assignee: who ? by(who) : null, project, source: 'agent', ref: null, createdAt: now - ago - day, updatedAt: now - ago, log: [{ at: now - ago - day, text: 'Created' }], ...(status === 'done' ? { doneAt: now - ago } : {}), ...extra }; };
const done = [[2, 'Check the DNS records', 'c0ffee01'], [26, 'Security review of web-01', 'c0ffee02'], [50, 'Compare three hosting plans', 'c0ffee03'], [75, 'Set up the reverse proxy', 'c0ffee01'], [100, 'Write the privacy page', 'b4e1c0de'], [124, 'Nightly backup script', 'ba5eba11'], [150, 'Test a restore from the NAS', 'ba5eba11'], [170, 'Turn on automatic certificates', 'c0ffee01'], [200, 'Close unused ports', 'c0ffee02'], [222, 'Pick a font for the menu', 'c0ffee03'], [245, 'Photograph the bread range', 'b4e1c0de'], [270, 'Find a payment provider', 'c0ffee03']];
for (const [h, t, w] of done) task(t, 'done', w, S.agents[w].parentId || w, h * 60 * min);
for (let i = 0; i < 9; i++) task(`Tidy-up ${i + 1}`, 'done', 'ba5eba11', 'ba5eba11', (2 + i * 1.3) * day); // a fuller chart
task('Approve the launch-day checklist', 'review', 'b4e1c0de', 'b4e1c0de', 20 * min);
task('Save the NAS password in the vault', 'blocked', 'ba5eba11', 'ba5eba11', 60 * min, { reason: 'Needs a password only you have' });
task('Menu page with prices', 'todo', 'c0ffee03', 'b4e1c0de', 30 * min);
task('Opening hours and map', 'todo', 'b4e1c0de', 'b4e1c0de', 35 * min);
task('Weekly restore test', 'todo', 'ba5eba11', 'ba5eba11', 40 * min);
task('Online ordering (later)', 'backburner', 'b4e1c0de', 'b4e1c0de', 3 * day);
task('Newsletter sign-up (later)', 'backburner', null, 'b4e1c0de', 4 * day);
Object.assign(S.settings, { onboardingDone: true, orgDone: true });
S.whatsNew = { seen: JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version }; // no "What's new" window over the pictures
writeFileSync(file, JSON.stringify(S));

// ---------- 3. a plan waiting for approval, then the pictures ----------
await start(); await login();
// the demo's only made-up AI (Apiary's test stand-in) proposes a plan, so the Approvals page has something real to show
await api('/api/agents/9a4de11e/messages', 'POST', { text: 'plan-it' });
for (let i = 0; i < 40 && !(await api('/api/state')).approvals.some((a) => a.status === 'pending'); i++) await sleep(250);
{ const r = await api('/api/tasks'); for (const t of (Array.isArray(r) ? r : Object.values(r).find(Array.isArray) || [])) if (/plan-it/.test(t.title)) await api('/api/tasks/' + t.id, 'PUT', { title: 'Plan the online shop' }).catch(() => {}); }

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
const ctx = async (theme, viewport = { width: 1440, height: 900 }, density = 'comfortable') => {
  const c = await browser.newContext({ viewport, deviceScaleFactor: viewport.width < 600 ? 2 : 1 });
  await c.addCookies([{ name: cookie.split('=')[0], value: cookie.split('=').slice(1).join('='), url: BASE }]);
  await c.addInitScript(([t, d]) => { try { localStorage.setItem('apiary-theme', t); localStorage.setItem('apiary-density', d); } catch {} }, [theme, density]);
  // calm, believable machine figures instead of whatever this computer shows
  await c.route('**/api/system', (r) => r.fulfill({ json: { cpu: 7, cores: 8, load: [0.4, 0.3, 0.3], mem: { used: 6.2e9, total: 32e9 }, disk: { used: 210e9, total: 1e12 }, net: { rx: 41000, tx: 12000 } } }));
  // the demo addresses are not real, so the background reachability check would mark every device offline
  await c.route('**/api/dashboard', async (r) => { const res = await r.fetch(); const j = await res.json(); j.offline = []; await r.fulfill({ response: res, json: j }); });
  await c.route('**/api/infra', async (r) => { if (r.request().method() !== 'GET') return r.continue(); const res = await r.fetch(); const j = await res.json(); for (const i of j.items || []) delete i.status; await r.fulfill({ response: res, json: j }); });
  await c.route('**/api/state', async (r) => { const res = await r.fetch(); const j = await res.json(); j.health = { count: 0, level: 'ok' }; await r.fulfill({ response: res, json: j }); });
  return c;
};
const shot = async (page, name, hash, wait = 1400, clip) => { await page.goto(BASE + '/' + hash); await page.waitForTimeout(wait); await page.mouse.move(5, 895); await page.screenshot({ path: path.join(OUT, name), ...(clip ? { clip } : {}) }); };
const frames = [];
{
  const c = await ctx('light'), p = await c.newPage();
  await shot(p, 'dashboard.png', '#/home', 2200);
  await shot(p, 'tasks.png', '#/tasks');
  await shot(p, 'library.png', '#/library');
  await shot(p, 'themes.png', '#/appearance');
  await shot(p, 'settings.png', '#/behaviour');
  await c.close();
}
{
  const c = await ctx('dark'), p = await c.newPage();
  await shot(p, 'chat.png', '#/project/b4e1c0de', 2000);
  await shot(p, 'approvals.png', '#/approvals');
  await shot(p, 'map.png', '#/infrastructure/map', 2200);
  for (const [h, w] of [['#/home', 2400], ['#/project/b4e1c0de', 1800], ['#/tasks', 1500], ['#/approvals', 1500], ['#/infrastructure/map', 2000], ['#/behaviour', 1500]]) {
    await p.goto(BASE + '/' + h); await p.waitForTimeout(w); await p.mouse.move(5, 895);
    const f = path.join(HOME, `frame-${frames.length}.png`); await p.screenshot({ path: f }); frames.push(f);
  }
  await c.close();
}
for (const [theme, name] of [['glass', 'chat-glass.png'], ['matrix', 'chat-matrix.png']]) { const c = await ctx(theme), p = await c.newPage(); await shot(p, name, '#/project/b4e1c0de', 2000); await c.close(); }
{
  const c = await ctx('light', { width: 390, height: 844 }), p = await c.newPage(), m = [];
  for (const h of ['#/home', '#/project/b4e1c0de', '#/approvals']) { const f = path.join(HOME, `m-${m.length}.png`); await p.goto(BASE + '/' + h); await p.waitForTimeout(1800); await p.screenshot({ path: f }); m.push(f); }
  await c.close();
  // three phone screens side by side on one picture, through a tiny HTML page
  const pc = await browser.newContext({ viewport: { width: 1320, height: 900 } }), pp = await pc.newPage();
  const img = (f) => `<img src="data:image/png;base64,${readFileSync(f).toString('base64')}" style="width:390px;height:844px;border-radius:28px;box-shadow:0 10px 30px rgba(0,0,0,.18);border:1px solid #d9dce2">`;
  await pp.setContent(`<body style="margin:0;background:#eef0f3;display:flex;gap:40px;justify-content:center;align-items:center;height:900px">${m.map(img).join('')}</body>`);
  await pp.screenshot({ path: path.join(OUT, 'mobile.png') }); await pc.close();
}
await browser.close();
await stop();

// ---------- 4. the tour GIF ----------
if (spawnSync('ffmpeg', ['-version']).status === 0) {
  const list = path.join(HOME, 'frames.txt');
  writeFileSync(list, frames.map((f) => `file '${f}'\nduration 2.2`).join('\n') + `\nfile '${frames.at(-1)}'\n`);
  const pal = path.join(HOME, 'pal.png');
  spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-vf', 'scale=960:-1:flags=lanczos,palettegen=max_colors=128', pal], { stdio: 'ignore' });
  spawnSync('ffmpeg', ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-i', pal, '-lavfi', 'scale=960:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=bayer:bayer_scale=4', '-loop', '0', path.join(OUT, 'demo.gif')], { stdio: 'ignore' });
} else console.log('ffmpeg not found: demo.gif not updated');
rmSync(HOME, { recursive: true, force: true });
console.log('Screenshots written to', OUT);
