import { constants } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';

const MAX_BYTES=10*1024*1024;

// This verifier checks one predeclared, exact artifact contract. It never trusts
// an agent's report, executes a shell command, or claims general task correctness.
// Linux-only: descriptor-path validation deliberately fails closed elsewhere.
export async function verifyArtifact({workspace,relativePath,expectedSha256}){
 if(process.platform!=='linux')return {accepted:false,reason:'Descriptor verification requires Linux'};
 if(typeof workspace!=='string'||!path.isAbsolute(workspace))throw Error('Trusted absolute workspace required');
 if(typeof relativePath!=='string'||relativePath.length>512||relativePath.includes('\\')||relativePath.includes('\0')||relativePath.split('/').some(s=>!s||s==='.'||s==='..'))throw Error('Safe relative artifact path required');
 if(typeof expectedSha256!=='string'||!/^[a-f0-9]{64}$/i.test(expectedSha256))throw Error('Predeclared SHA-256 digest required');
 let handle;
 try{
  const root=await realpath(workspace);
  if(root===path.parse(root).root)return {accepted:false,reason:'Workspace cannot be a filesystem root'};
  const target=path.resolve(root,relativePath);
  if(!target.startsWith(root+path.sep)||await realpath(target)!==target)return {accepted:false,reason:'Artifact escapes workspace or uses symlinks'};
  handle=await open(target,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
  // Check the opened descriptor as well, so parent-directory substitution
  // between realpath and open cannot redirect the read outside this workspace.
  if(await realpath('/proc/self/fd/'+handle.fd)!==target)return {accepted:false,reason:'Opened artifact identity changed'};
  const before=await handle.stat({bigint:true});
  if(!before.isFile()||before.nlink!==1n||before.size>BigInt(MAX_BYTES))return {accepted:false,reason:'Artifact must be a regular, non-hardlinked file of at most 10 MiB'};
  const hash=createHash('sha256'),buf=Buffer.alloc(64*1024);
  let length=0;
  while(true){
   const {bytesRead}=await handle.read(buf,0,Math.min(buf.length,MAX_BYTES+1-length),length);
   if(!bytesRead)break;
   length+=bytesRead;
   if(length>MAX_BYTES)return {accepted:false,reason:'Artifact exceeds size limit'};
   hash.update(buf.subarray(0,bytesRead));
  }
  const after=await handle.stat({bigint:true});
  if(before.size!==BigInt(length)||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||await realpath('/proc/self/fd/'+handle.fd)!==target)return {accepted:false,reason:'Artifact changed during verification'};
  const accepted=hash.digest('hex')===expectedSha256.toLowerCase();
  return {accepted,reason:accepted?'Artifact matches the predeclared SHA-256 digest':'Artifact digest does not match the predeclared value',bytes:length};
 }catch(e){
  return {accepted:false,reason:'Artifact could not be safely opened or read'};
 }finally{if(handle)await handle.close();}
}
