import assert from 'node:assert/strict';
import { Auth } from '../src/auth.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(), 'apiary-session-'));
try {
  const file = join(dir,'auth.json');
  const auth = new Auth(file);
  await auth.set('operator','synthetic password 123');
  const cookie = auth.cookie();
  assert.ok(auth.validCookie(cookie));
  assert.equal(auth.validCookie(cookie+'.extra'),false);
  assert.equal(auth.validCookie(cookie.split('.')[0]+'.'+'é'.repeat(43)),false);
  assert.equal(auth.revokeSessions('invalid'),false);
  assert.ok(auth.validCookie(cookie));
  assert.ok(auth.revokeSessions(cookie));
  assert.equal(auth.validCookie(cookie),false);
  const restarted = new Auth(file);
  assert.equal(restarted.validCookie(cookie),false);
  assert.ok(restarted.validCookie(restarted.cookie()));
} finally { rmSync(dir,{recursive:true,force:true}); }
console.log('Session revocation checks passed');
