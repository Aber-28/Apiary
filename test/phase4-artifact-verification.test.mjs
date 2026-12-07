import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, symlink, link, truncate, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { verifyArtifact } from '../src/artifact-verification.js';

const root=await mkdtemp(join(tmpdir(),'apiary-artifact-'));
try{
 const workspace=join(root,'workspace');
 await mkdir(workspace);await mkdir(join(workspace,'documents'));
 const content='Independently checked artifact\n';
 const hash=createHash('sha256').update(content).digest('hex');
 const request={workspace,relativePath:'documents/result.txt',expectedSha256:hash};
 await writeFile(join(workspace,request.relativePath),content);
 if(process.platform!=='linux'){
  assert.equal((await verifyArtifact(request)).accepted,false);
 }else{
  const verified=await verifyArtifact(request);
  assert.equal(verified.accepted,true);
  assert.equal(verified.bytes,Buffer.byteLength(content));
  assert.equal((await verifyArtifact({...request,expectedSha256:'0'.repeat(64)})).accepted,false);
  assert.equal((await verifyArtifact({...request,relativePath:'missing.txt'})).accepted,false);
  await assert.rejects(verifyArtifact({...request,relativePath:'../outside.txt'}),/Safe relative/);
  await assert.rejects(verifyArtifact({...request,relativePath:'/etc/passwd'}),/Safe relative/);
  await assert.rejects(verifyArtifact({...request,expectedSha256:'not-a-digest'}),/SHA-256/);
  await writeFile(join(root,'outside.txt'),content);
  await symlink(join(root,'outside.txt'),join(workspace,'external-link'));
  await symlink(root,join(workspace,'external-dir'));
  assert.equal((await verifyArtifact({...request,relativePath:'external-link'})).accepted,false);
  assert.equal((await verifyArtifact({...request,relativePath:'external-dir/outside.txt'})).accepted,false);
  await link(join(root,'outside.txt'),join(workspace,'hardlink.txt'));
  assert.equal((await verifyArtifact({...request,relativePath:'hardlink.txt'})).accepted,false);
  await writeFile(join(workspace,'large.txt'),'x');
  await truncate(join(workspace,'large.txt'),10*1024*1024+1);
  assert.equal((await verifyArtifact({...request,relativePath:'large.txt'})).accepted,false);
  await writeFile(join(workspace,request.relativePath),'incorrect report');
  assert.equal((await verifyArtifact(request)).accepted,false);
 }
 console.log('Independent artifact verification rejects incorrect content and unsafe paths');
}finally{await rm(root,{recursive:true,force:true});}
