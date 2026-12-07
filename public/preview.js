const $=id=>document.getElementById(id);
let task=null,claim=null;
const boardId=new URLSearchParams(location.search).get('board');
if(boardId){
 $('task').readOnly=true;$('task').value='Link the board task to load its saved instructions.';
 $('seed').textContent='Manage or reopen board task';
 const note=document.createElement('p');note.textContent='Linking transfers execution control to PostgreSQL. The board reflects the database status; only independent acceptance can complete the task. Instructions are locked after linking.';
 $('seed').after(note);
 document.querySelector('details').hidden=true;
 const back=document.createElement('a');back.href='/#/task/'+encodeURIComponent(boardId);back.textContent='Return to original task';note.after(back);
}
async function api(op,body){
 const r=await fetch('/api/preview/'+op,body===undefined?{}:{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return Object.hasOwn(data,'result')?data.result:data;
}
function action(id,fn){$(id).onclick=async()=>{if($(id).disabled)return;$(id).disabled=true;try{$('result').textContent=JSON.stringify(await fn(),null,2)}catch(e){$('result').textContent=e.message}finally{$(id).disabled=false}}}
async function agents(){const list=await api('agents');$('agents').replaceChildren(...list.map(a=>new Option(a.label,a.id)));return list;}
function taskContext(){if(!task)throw Error('Create a task first');return task}
async function status(){const state=await api('status',taskContext());claim=state?.attempts?.[0]||null;return state}
function context(){if(!task||!claim?.id)throw Error('Acquire a claim first');return {...task,...claim}}
api('health').then(x=>$('health').textContent='PostgreSQL connected: '+x.database).catch(e=>$('health').textContent=e.message);
agents().catch(e=>$('result').textContent=e.message);
action('reload',agents);
action('seed',async()=>{
 if(!boardId){task=await api('seed',{title:$('task').value});claim=null;return task}
 const linked=await api('board',{legacyTaskId:boardId});
 task=linked.link;claim=linked.state.attempts[0]||null;
 $('task').value=linked.state.task.title;
 if(linked.preferredAgent){await agents();if([...$('agents').options].some(o=>o.value===linked.preferredAgent))$('agents').value=linked.preferredAgent;}
 return linked;
});
action('run',async()=>{if(!$('agents').value)throw Error('Configure an agent in Apiary first');const state=await api('run',{...taskContext(),realAgentId:$('agents').value});claim=state.attempts[0];return state});
action('status',status);
action('claim',async()=>{claim=await api('claim',taskContext());return claim});
action('evidence',()=>api('evidence',{...context(),kind:'manual-demo',payload:{sample:true}}));
action('finish',()=>api('finish',{...context(),outcome:'succeeded'}));
async function review(accepted){await status();const rationale=$('rationale').value.trim();if(!rationale)throw Error('Enter review notes');const ok=await api('verify',{...context(),accepted,rationale});if(!ok)throw Error('Verification rejected by database');return status()}
action('verify',()=>review(true));action('reject',()=>review(false));
