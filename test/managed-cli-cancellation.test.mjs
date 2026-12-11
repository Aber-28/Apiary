import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,rm,access} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {providers} from '../src/providers.js';

// Disposable local fake CLIs. No account, network or real commands.
// Both the runner and a descendant ignore SIGTERM and retain their pipes.
if(process.platform!=='win32'){
 const root=await mkdtemp(path.join(tmpdir(),'apiary-managed-cancel-'));
 const oldPath=process.env.PATH;
 try{
  for(const provider of ['codex','claude']){
   const dir=path.join(root,provider);
   await import('node:fs/promises').then(fs=>fs.mkdir(dir));
   const child=path.join(dir,'child.cjs'),bin=path.join(dir,provider);
   await writeFile(child,`const fs=require('node:fs');
process.on('SIGTERM',()=>{});
fs.writeFileSync('ready',String(process.pid));
setTimeout(()=>fs.writeFileSync('late-effect','unexpected'),4500);
setInterval(()=>{},1000);
`);
   await writeFile(bin,`#!${process.execPath}
const fs=require('node:fs');
const {spawn}=require('node:child_process');
process.on('SIGTERM',()=>{});
fs.writeFileSync('parent',String(process.pid));
spawn(process.execPath,[${JSON.stringify(child)}],{stdio:['ignore','inherit','inherit']});
setInterval(()=>{},1000);
`,{mode:0o700});
   process.env.PATH=dir+path.delimiter+oldPath;
   const ctl=new AbortController();
   const run=providers.pick({provider,method:'cli'}).run({
    agent:{id:provider,provider,method:'cli',access:'safe',cwd:dir},
    prompt:'fixture',system:'fixture',signal:ctl.signal,managedExecution:true,
    onText:()=>{},onLog:()=>{},onActivity:()=>{}
   });
   run.catch(()=>{});
   let watchdog;
   try{
    let ready=false;
    for(let i=0;i<100;i++){
     if(await access(path.join(dir,'ready')).then(()=>true,()=>false)){ready=true;break;}
     await delay(50);
    }
    assert.ok(ready,provider+' descendant started');
    ctl.abort();
    await assert.rejects(Promise.race([run,new Promise((_,reject)=>{
     watchdog=setTimeout(()=>reject(Error('Cancellation failed to settle within five seconds')),5000);
    })]),{name:'AbortError'});
    clearTimeout(watchdog);
    // Give the descendant enough time to perform its delayed side effect.
    await delay(4800);
    assert.equal(await access(path.join(dir,'late-effect')).then(()=>true,()=>false),false,provider+' descendant survived managed abort');
   }finally{
    clearTimeout(watchdog);ctl.abort();
    for(const name of ['parent','ready']){
     const pid=Number(await readFile(path.join(dir,name),'utf8').catch(()=>0));
     if(Number.isSafeInteger(pid)&&pid>1)try{process.kill(pid,'SIGKILL');}catch{}
    }
   }
  }
  console.log('Managed Codex and Claude CLI cancellation kills SIGTERM-resistant descendants and settles within the bound');
 }finally{
  process.env.PATH=oldPath;
  await rm(root,{recursive:true,force:true});
 }
}
