// Setup wizard: web sign-in for Claude and Codex, a Continue button that follows GitHub, and no stale "install" offers.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { check } from './harness.mjs';
const src = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
await check('the wizard offers the web sign-in once Claude or Codex is installed', () => {
  assert.match(src, /c\.cli\.found \? h\('div', \{ style: 'margin-bottom:10px' \}, aiSignIn\(c, test\)\) : null/);
});
await check('the install window offers the web sign-in and refreshes the page underneath', () => {
  assert.match(src, /aiSignIn\(\{ id: i \}/);
  assert.match(src, /the page underneath now knows the tools are installed/);
});
await check('the GitHub step button changes to Continue as soon as GitHub connects', () => {
  assert.match(src, /const nextBtn = h\('button'/); assert.match(src, /nextBtn\.textContent = W\.tests\.github\?\.ok \? 'Continue' : 'Skip for now'/);
});
await check('after signing in, the install window runs the test and shows the result', () => {
  assert.match(src, /Testing the connection with a tiny request/); assert.match(src, /works\. You can close this window/);
});
await check('closing the window or re-opening the step shows the real state, not an old "Not connected"', () => {
  assert.match(src, /c\.ready && !W\.tests\[id\]/);
  assert.match(src, /c\.readiness\?\.status==='verified'/);
  assert.match(src, /finally \{ notifyConnection\(id\); void refreshConns\(\); \}/);
  assert.match(src, /const done = \(\) => \{ close\(\); if \(after\) after\(\); else route\(\); \}/);
});
await check('the install buttons are not shown twice when none is installed', () => {
  assert.match(src, /const missing = ids\.filter\(\(id\) => !conn\(id\)\.cli\.found\)/); assert.match(src, /missing\.map\(\(id\) => installBtn\(id, afterInstall\)\)/);
});
await check('successful installation closes with OK rather than a retry', () => {
  assert.match(src, /ids\.every\(\(id\) => verified\.has\(id\)\)/);
  assert.match(src, /'OK \/ Close'/);
});
await check('account creation is optional in setup', () => {
  assert.doesNotMatch(src, /Create your sign-in first/);
  assert.match(src, /have \? 'Continue' : 'Skip for now'/);
});
await check('vault creation and task submission have clear labels', () => {
  assert.match(src, /W\.vaultMade \? '✔ Vault created successfully/);
  assert.match(src, /clearForm\(\); load\(\); \}\) \}, 'Submit'/);
});
console.log('wizard checks passed'); process.exit(0);
