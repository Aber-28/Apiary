import assert from 'node:assert/strict';
import http from 'node:http';
import { setup } from './harness.mjs';
const {base, call, done} = await setup('apiary-http-limits');
const send = (chunks, length) => new Promise((resolve,reject) => {
 const req = http.request(base+'/api/tasks',{method:'POST',headers:{'content-type':'application/json',...(length === undefined ? {} : {'content-length':length})}},res=>{
  res.resume(); res.on('end',()=>resolve(res.statusCode));
 });
 req.on('error',reject);
 for(const chunk of chunks) req.write(chunk);
 req.end();
});
assert.equal(await send(['{']),400);
const large = JSON.stringify({title:'x'.repeat(1000000)});
assert.equal(await send([large],Buffer.byteLength(large)),413);
const unicode = JSON.stringify({title:'é'.repeat(510000)});
assert.equal(await send([unicode.slice(0,200000),unicode.slice(200000)]),413);
assert.equal((await call('/api/tasks','POST',{title:'Still responsive'})).status,201);
done();
