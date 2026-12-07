const $=id=>document.getElementById(id);
let task=null,claim=null;
async function api(op,body){
 const r=await fetch('/api/preview/'+op,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data.result??data;
}
function action(id,fn){$(id).onclick=async()=>{try{$('result').textContent=JSON.stringify(await fn(),null,2)}catch(e){$('result').textContent=e.message}}}
api('health').then(x=>$('health').textContent='PostgreSQL connected: '+x.database).catch(e=>$('health').textContent=e.message);
action('seed',async()=>{task=await api('seed',{title:$('task').value});claim=null;return task});
action('claim',async()=>{if(!task)throw Error('Create a task first');claim=await api('claim',task);return claim});
function context(){if(!task||!claim?.id)throw Error('Acquire a claim first');return {...task,...claim}}
action('evidence',()=>api('evidence',{...context(),kind:'manual-demo',payload:{sample:true}}));
action('finish',()=>api('finish',{...context(),outcome:'succeeded'}));
action('verify',()=>api('verify',{...context(),accepted:true,rationale:'Manual preview demonstration only'}));
