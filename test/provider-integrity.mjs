import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {providers} from '../src/providers.js';

test('provider adapters reject partial, failed and truncated turns',async()=>{
 const dir=await mkdtemp(path.join(tmpdir(),'apiary-provider-fixtures-'));
 const oldPath=process.env.PATH;
 const oldAnthropic=process.env.APIARY_ANTHROPIC_URL;
 const oldOpenAI=process.env.APIARY_OPENAI_URL;
 let response=[],requestBody;
 const server=http.createServer((req,res)=>{
  let body='';
  req.setEncoding('utf8');
  req.on('data',chunk=>{body+=chunk;});
  req.on('end',()=>{
   requestBody=JSON.parse(body);
   res.writeHead(200,{'content-type':'text/event-stream'});
   for(const event of response)res.write('data: '+(typeof event==='string'?event:JSON.stringify(event))+'\n\n');
   res.end();
  });
 });
 const run=(provider,method='cli',images=[])=>providers.pick({provider,method}).run({
  agent:{provider,method,cwd:dir,access:'safe',model:'fixture'},prompt:'Reply OK',system:'Fixture',
  conn:{apiKey:'fixture-only',model:'fixture'},signal:AbortSignal.timeout(5000),images,
  onText:()=>{},onLog:()=>{},onActivity:()=>{}
 });
 const cli=async(name,events,exit=0)=>{
  await writeFile(path.join(dir,name),'#!/usr/bin/env node\n'+
   'process.stdin.resume(); process.stdin.on("end",()=>{for(const e of '+JSON.stringify(events)+')console.log(JSON.stringify(e));process.exitCode='+exit+';});\n',{mode:0o700});
 };
 try{
  process.env.PATH=dir+path.delimiter+oldPath;
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  process.env.APIARY_ANTHROPIC_URL=process.env.APIARY_OPENAI_URL='http://127.0.0.1:'+server.address().port;
  const assistant={type:'assistant',message:{content:[{type:'text',text:'OK'}]}};
  const result={type:'result',result:'OK',is_error:false};
  await cli('claude',[assistant,result]);
  assert.equal((await run('claude')).text,'OK');
  await cli('claude',[assistant,result],1);
  await assert.rejects(run('claude'),/exited with code 1/);
  await cli('claude',[assistant]);
  await assert.rejects(run('claude'),/without a final result/);
  await cli('claude',[assistant,{...result,is_error:true,result:'usage limit reached'}]);
  await assert.rejects(run('claude'),/usage limit/);
  const item={type:'item.completed',item:{type:'agent_message',text:'OK'}};
  const completed={type:'turn.completed',usage:{input_tokens:10,output_tokens:1}};
  await cli('codex',[item,completed]);
  assert.equal((await run('codex')).text,'OK');
  await cli('codex',[item,completed],1);
  await assert.rejects(run('codex'),/exited with code 1/);
  await cli('codex',[item]);
  await assert.rejects(run('codex'),/without turn completion/);
  await cli('codex',[item,{type:'turn.failed',error:{message:'quota exceeded'}}]);
  await assert.rejects(run('codex'),/quota exceeded/);
  // A recoverable warning followed by an explicit successful terminal event.
  await cli('codex',[{type:'error',message:'reconnecting'},item,completed]);
  assert.equal((await run('codex')).text,'OK');
  const anthropicText={type:'content_block_delta',delta:{type:'text_delta',text:'OK'}};
  const anthropicEnd={type:'message_delta',delta:{stop_reason:'end_turn'}};
  const notes={path:path.join(dir,'notes.txt'),name:'notes.txt',mime:'application/octet-stream'};
  const pdf={path:path.join(dir,'sample.pdf'),name:'sample.pdf',mime:'application/octet-stream'};
  await writeFile(notes.path,'Review the example attachment.');
  await writeFile(pdf.path,'%PDF-1.7 fixture');
  response=[anthropicText,anthropicEnd,{type:'message_stop'}];
  assert.equal((await run('claude','api',[notes,pdf])).text,'OK');
  let content=requestBody.messages.at(-1).content;
  assert.match(content[1].text,/Review the example attachment/);
  assert.equal(content[2].source.media_type,'application/pdf');
  response=[anthropicText];
  await assert.rejects(run('claude','api'),/did not complete normally/);
  response=[anthropicText,{type:'message_delta',delta:{stop_reason:'max_tokens'}},{type:'message_stop'}];
  await assert.rejects(run('claude','api'),/max_tokens/);
  const openaiText={choices:[{delta:{content:'OK'},finish_reason:null}]};
  const openaiEnd={choices:[{delta:{},finish_reason:'stop'}]};
  response=[openaiText,openaiEnd,'[DONE]'];
  assert.equal((await run('codex','api',[notes,pdf])).text,'OK');
  content=requestBody.messages.at(-1).content;
  assert.match(content[1].text,/Review the example attachment/);
  assert.match(content[2].file.file_data,/^data:application\/pdf;base64,/);
  response=[openaiText,openaiEnd];
  await assert.rejects(run('codex','api'),/did not complete normally/);
  response=[openaiText,{choices:[{finish_reason:'length'}]},'[DONE]'];
  await assert.rejects(run('codex','api'),/length/);
  response=[openaiText,{error:{message:'rate limit exceeded'}},'[DONE]'];
  await assert.rejects(run('codex','api'),/rate limit/);
  await cli('codex',[{type:'turn.completed'}]);
  await assert.rejects(providers.quickCheck({provider:'codex',method:'cli',access:'safe'},{}),/empty connection-test reply/);
 }finally{
  process.env.PATH=oldPath;
  if(oldAnthropic===undefined)delete process.env.APIARY_ANTHROPIC_URL;else process.env.APIARY_ANTHROPIC_URL=oldAnthropic;
  if(oldOpenAI===undefined)delete process.env.APIARY_OPENAI_URL;else process.env.APIARY_OPENAI_URL=oldOpenAI;
  server.closeAllConnections();
  await new Promise(resolve=>server.close(resolve));
  await rm(dir,{recursive:true,force:true});
 }
});

test('connection test exits even when Codex ignores SIGTERM',async()=>{
 if(process.platform==='win32')return;
 const dir=await mkdtemp(path.join(tmpdir(),'apiary-stalled-provider-'));
 const oldPath=process.env.PATH;
 try{
  await writeFile(path.join(dir,'codex'),'#!/usr/bin/env node\nprocess.on("SIGTERM",()=>{});process.stdin.resume();setInterval(()=>{},1000);\n',{mode:0o700});
  process.env.PATH=dir+path.delimiter+oldPath;
  const start=Date.now();
  await assert.rejects(providers.quickCheck({provider:'codex',method:'cli',access:'safe'},{},{timeoutMs:800}),{name:'AbortError'});
  assert.ok(Date.now()-start<6000,'hung CLI check exceeded bounded termination window');
 }finally{process.env.PATH=oldPath;await rm(dir,{recursive:true,force:true});}
});
