// The Apiary logo is served as small web files and shows on the sign-in page, the sidebar and the setup welcome.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { setup, check } from './harness.mjs';

const t = await setup('apiary-brand');
const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

await check('logo and icon files are small and served with the right type', async () => {
  for (const [file, type, max] of [['brand/logo-512.webp', 'image/webp', 120e3], ['brand/logo-256.webp', 'image/webp', 60e3], ['brand/icon-32.png', 'image/png', 10e3], ['brand/icon-192.png', 'image/png', 120e3], ['brand/apple-touch-icon.png', 'image/png', 120e3]]) {
    assert.ok(statSync(new URL(`../public/${file}`, import.meta.url)).size < max, `${file} stays small`);
    const r = await fetch(`${t.base}/${file}`);
    assert.equal(r.status, 200, file);
    assert.equal(r.headers.get('content-type'), type, file);
  }
});

await check('the sign-in page can load its logo and icons before anyone signs in', () => {
  const server = read('src/server.js');
  for (const f of ['/brand/logo-512.webp', '/brand/icon-32.png', '/brand/icon-192.png', '/brand/apple-touch-icon.png']) assert.ok(server.includes(`'${f}'`), f);
  const login = read('public/login.html');
  assert.match(login, /<img class="logo" src="\/brand\/logo-512\.webp" alt="Apiary"/);
  assert.doesNotMatch(login, /Sign in to Apiary/);
  assert.match(login, /rel="icon" type="image\/png" sizes="32x32" href="\/brand\/icon-32\.png"/);
});

await check('the app uses the logo for the tab icon, the sidebar and the setup welcome', () => {
  assert.match(read('public/index.html'), /rel="icon" type="image\/png" sizes="32x32" href="\/brand\/icon-32\.png"/);
  assert.doesNotMatch(read('public/index.html'), /rel="icon" href="data:image\/svg/);
  const app = read('public/app.js');
  assert.match(app, /class: 'brand-logo', src: '\/brand\/logo-256\.webp'/);
  assert.match(app, /class: 'wiz-logo', src: '\/brand\/logo-512\.webp'/);
});

console.log('brand checks passed'); t.done();
