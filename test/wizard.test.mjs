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
  assert.match(src, /c\.ready && !W\.tests\[id\]\?\.ok && W\.tests\[id\]\?\.state !== 'checking'/);
  assert.match(src, /onclick: \(\) => \{ close\(\); if \(after\) after\(\); else route\(\); \} \}, 'Close'\)/);
});
await check('the install buttons are not shown twice when none is installed', () => {
  assert.match(src, /W\.nothingYet = !!getStartedCard/); assert.match(src, /isGh \|\| \(id !== 'gh' && W\.nothingYet\)/);
});
console.log('wizard checks passed'); process.exit(0);
