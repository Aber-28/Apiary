import assert from 'node:assert/strict';
import {chromium} from 'playwright';
const base=process.env.PREVIEW_BASE||'http://127.0.0.1:7790';
async function call(path,body){
 const res=await fetch(base+path,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal(res.status,200,await res.clone().text());const data=await res.json();return Object.hasOwn(data,'result')?data.result:data;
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
 assert.deepEqual(errors,[]);
 console.log('Installed preview HTTP, browser and mock agent execution passed');
}finally{await browser.close();}
