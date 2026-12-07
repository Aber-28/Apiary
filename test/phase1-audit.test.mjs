import assert from 'node:assert/strict';
import { Audit } from '../src/audit.js';
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const dir = mkdtempSync(join(tmpdir(),'apiary-audit-'));
try {
 const parent = join(dir,'missing');
 const audit = new Audit(join(parent,'audit.jsonl'));
 assert.equal(audit.add('system',{action:'test'}),null);
 assert.ok(audit.lastWriteError);
 assert.ok(audit.search().lastWriteError);
 mkdirSync(parent);
 assert.ok(audit.add('system',{action:'recovered'}));
 assert.equal(audit.search().lastWriteError,null);
 assert.equal(audit.search().total,1);
} finally { rmSync(dir,{recursive:true,force:true}); }
