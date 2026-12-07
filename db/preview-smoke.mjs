import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.PREVIEW_BASE||'http://127.0.0.1:7790';
async function call(path,body,expected=200){
 const res=await fetch(base+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal(res.status,expected,await res.clone().text());const data=await res.json();return Object.hasOwn(data,'result')?data.result:data;
}
assert.equal((await call('/api/preview/health')).enabled,true);
const agent=await call('/api/chat');
assert.ok(agent.id);
const browser=await chromium.launch({args:['--no-sandbox']});
try {
 const page=await browser.newPage();
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 await page.goto(base+'/preview.html');
 await page.waitForFunction(()=>document.querySelector('#health').textContent.includes('PostgreSQL connected'));
 await page.waitForFunction(()=>document.querySelector('#agents').options.length>0);
 await page.selectOption('#agents',agent.id);
 async function click(id,predicate){
  await page.click('#'+id);await page.waitForFunction(predicate,null,{timeout:30000});
 }
 await click('seed',()=>document.querySelector('#result').textContent.includes('organisationId'));
 const task=JSON.parse(await page.locator('#result').textContent());
 await click('run',()=>document.querySelector('#result').textContent.includes('"blocked"'));
 const state=JSON.parse(await page.locator('#result').textContent());
 assert.equal(state.task.status,'blocked');
 assert.equal(state.evidence[0].kind,'agent-report');
 await page.fill('#rationale','Reviewed mock provider report in integration smoke test');
 await click('verify',()=>document.querySelector('#result').textContent.includes('"done"'));
 assert.equal((await call('/api/preview/status',task)).task.status,'done');
 // A normal task can be copied into PostgreSQL once and reopened after navigating away.
 assert.equal((await call('/api/state')).previewEnabled,true);
 const board=await call('/api/tasks',{title:'Board integration smoke',notes:'Preserve these instructions.'},201);
 const request={legacyTaskId:board.id};
 const [left,right]=await Promise.all([call('/api/preview/board',request),call('/api/preview/board',request)]);
 assert.deepEqual(left.link,right.link);
 assert.match(left.state.task.title,/Preserve these instructions/);
 await page.goto(base+'/preview.html?board='+encodeURIComponent(board.id));
 await click('seed',()=>document.querySelector('#result').textContent.includes('"sourceCode"'));
 const linked=JSON.parse(await page.locator('#result').textContent());
 assert.deepEqual(linked.link,left.link);
 await page.waitForFunction(()=>document.querySelector('#agents').options.length>0);
 await page.selectOption('#agents',agent.id);
 await click('run',()=>document.querySelector('#result').textContent.includes('"blocked"'));
 await page.fill('#rationale','Board-copy report independently reviewed in smoke test');
 await click('verify',()=>document.querySelector('#result').textContent.includes('"done"'));
 await page.reload();
 await click('seed',()=>document.querySelector('#result').textContent.includes('"sourceCode"'));
 assert.equal(JSON.parse(await page.locator('#result').textContent()).state.task.status,'done');
 assert.equal((await call('/api/tasks/'+board.id)).status,'todo');
 assert.deepEqual(errors,[]);
 console.log('Installed preview HTTP, browser and mock agent execution passed');
}finally{await browser.close();}
