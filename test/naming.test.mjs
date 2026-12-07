// Naming the team after characters the person likes, and links that start with the chosen host name.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setup, check } from './harness.mjs';
const { engine, call, done, tmp } = await setup('apiary-naming');

await check('the four kinds of story each offer 20 titles', async () => {
  const r = (await call('/api/name-themes')).body;
  assert.deepEqual(r.map((t) => t.id).sort(), ['cartoons', 'comics', 'films', 'manga']);
  for (const t of r) { assert.equal(t.titles.length, 20, t.id); assert.equal(new Set(t.titles).size, 20); }
});
await check('auto suggest gives every job a different name, and works without the AI', async () => {
  const jobs = [{ key: 'ceo', title: 'CEO' }, { key: '0', title: 'Security', department: 'security' }, { key: '1', title: 'Networking', department: 'networking' }];
  const r = (await call('/api/names/suggest', 'POST', { themes: ['films'], titles: ['Star Wars', 'The Matrix'], jobs, taken: ['Neo'] })).body;
  assert.deepEqual(Object.keys(r.names).sort(), ['0', '1', 'ceo']);
  const vals = Object.values(r.names); assert.equal(new Set(vals.map((x) => x.toLowerCase())).size, 3); assert.ok(vals.every((x) => x && x.length <= 40));
  assert.ok(!vals.includes('Neo'), 'names already taken are not used again');
  assert.equal((await call('/api/names/suggest', 'POST', { themes: [], titles: [], jobs })).status, 400, 'a choice is needed first');
  assert.equal((await call('/api/names/suggest', 'POST', { themes: ['manga'], jobs: [] })).body.source, 'none');
});
await check('the token link starts with the host name chosen at install', () => {
  const home = path.join(tmp, 'h'); fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(path.join(home, 'host-name'), 'apiary.example.com\n');
  const out = execFileSync('node', [new URL('../bin/apiary.js', import.meta.url).pathname, 'token'], { env: { ...process.env, APIARY_HOME: home, APIARY_HOST: '0.0.0.0', APIARY_ALLOWED_HOSTS: '' } }).toString();
  const first = out.split('\n').find((l) => l.startsWith('http'));
  assert.match(first, /^http:\/\/apiary\.example\.com:7777\/\?token=[0-9a-f]+$/);
});
await check('the wizard asks about names before the CEO, then offers suggestions', () => {
  const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const ask = src.indexOf('What should your agents be called?'), ceo = src.indexOf("'Name your CEO'");
  assert.ok(ask > 0 && ceo > ask, 'the naming question comes before the CEO name');
  assert.match(src, /Generate names and profiles/); assert.match(src, /Suggest the names again/); assert.match(src, /separated by commas/);
});
await check('naming rounds return 20 choices and allow completion', async () => {
  const r = (await call('/api/name-themes','POST',{answers:[]})).body;
  assert.equal(r.choices.length,20); assert.equal(new Set(r.choices).size,20);
});
await check('starter profiles preserve CEO-only and selected workforce', async () => {
  const only = (await call('/api/starter-profiles','POST',{roles:[],titles:['Greek mythology']})).body;
  assert.equal(only.ceo.title,'CEO'); assert.equal(only.team.length,0);
  const starter = (await call('/api/starter-profiles','POST',{roles:['research','networking','marketing'],titles:['Films']})).body;
  assert.equal(starter.team.length,3);
  assert.deepEqual(starter.team.map(p=>p.department),['research','networking','marketing']);
  assert.ok(starter.team.every(p=>p.name && p.role && p.instructions.includes('Guardrails:')));
  assert.equal(new Set([starter.ceo,...starter.team].map(p=>p.name.toLowerCase())).size,4);
});
await check('interview can finish explicitly and preserves CEO-only choice', async () => {
  const r = (await call('/api/interview','POST',{answers:[],ceoName:'Atlas',workforce:[],finish:true})).body;
  assert.equal(r.done,true); assert.equal(r.team.length,0); assert.equal(r.suggestedCeoName,'Atlas');
});
await check('selected films determine the first CEO name even offline', async () => {
  const { NamingMethods } = await import('../src/engine/naming.js');
  const offline = { _oneShot: async () => { throw new Error('offline'); }, suggestNames: NamingMethods.prototype.suggestNames };
  const result = await NamingMethods.prototype.starterProfiles.call(offline,{roles:[],titles:['The Matrix; The Lord of the Rings']});
  assert.ok(['Morpheus','Neo','Trinity','Gandalf','Aragorn','Elrond'].includes(result.ceo.name));
  assert.notEqual(result.ceo.name,'Captain Atlas');
});
console.log('naming checks passed'); done();
