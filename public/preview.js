const $=id=>document.getElementById(id);
let task=null,claim=null;
const boardId=new URLSearchParams(location.search).get('board');
if(boardId){
 $('managed-tools').hidden=false;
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
async function agents(){const list=await api('agents'+(boardId?'?board='+encodeURIComponent(boardId):''));$('agents').replaceChildren(...list.map(a=>new Option(a.label,a.id)));return list;}
function taskContext(){if(!task)throw Error('Create a task first');return task}
async function status(){const state=await api('status',taskContext());claim=state?.attempts?.[0]||null;return state}
async function reviewRetry(){
 if(!boardId)return null;
 const current=await status();
 const attempt=current.attempts?.[0],job=current.schedules?.[0];
 const attemptId=['failed','interrupted'].includes(attempt?.status)?attempt.id:null;
 const scheduleId=job?.state==='interrupted'?job.id:null;
 if(!attemptId&&!scheduleId)return null;
 if(!confirm('Review the previous failed or interrupted execution and confirm that it is safe to retry after checking external effects.'))throw Error('Retry cancelled');
 return {attemptId,scheduleId};
}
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
action('run',async()=>{if(!$('agents').value)throw Error('Configure an agent in Apiary first');await api('run',{...taskContext(),realAgentId:$('agents').value,retryReview:await reviewRetry(),background:true});let state=await status();for(let i=0;i<1200&&(state?.attempts?.[0]?.status==='running'||state?.task?.status==='running');i++){$('result').textContent=JSON.stringify(state,null,2);await new Promise(r=>setTimeout(r,2000));state=await status();}claim=state.attempts[0];return state});
action('status',status);
action('claim',async()=>{claim=await api('claim',taskContext());return claim});
action('evidence',()=>api('evidence',{...context(),kind:'manual-demo',payload:{sample:true}}));
action('finish',()=>api('finish',{...context(),outcome:'succeeded'}));
async function review(accepted){await status();const rationale=$('rationale').value.trim();if(!rationale)throw Error('Enter review notes');const ok=await api('verify',{...context(),accepted,rationale});if(!ok)throw Error('Verification rejected by database');return status()}
action('verify',()=>review(true));action('reject',()=>review(false));

async function scheduleHistory(){
 const list=await api('listSchedules',taskContext());
 $('schedule-select').replaceChildren(...list.filter(s=>s.state==='queued').map(s=>new Option(new Date(s.due_at).toLocaleString(),s.id)));
 return list;
}
action('artifact-set',async()=>{
 if(!confirm('Lock this verification contract permanently for this task?'))return;
 const ok=await api('artifactContract',{...taskContext(),realAgentId:$('agents').value,relativePath:$('artifact-path').value,expectedSha256:$('artifact-hash').value.trim()});
 if(!ok)throw Error('Contract rejected; it must be set before the first attempt or schedule');
 return status();
});
action('schedule-set',async()=>{
 const date=new Date($('schedule-time').value);
 if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw Error('Choose a future execution time');
 const job=await api('schedule',{...taskContext(),realAgentId:$('agents').value,dueAt:date.toISOString(),retryReview:await reviewRetry()});
 if(!job)throw Error('Schedule not created; task may already have an active schedule or incompatible worker');
 return scheduleHistory();
});
action('schedule-list',scheduleHistory);
action('schedule-cancel',async()=>{
 const id=$('schedule-select').value;if(!id)throw Error('Choose a queued schedule');
 if(!await api('cancelSchedule',{...taskContext(),id}))throw Error('Schedule is no longer queued');
 return scheduleHistory();
});

action('delegate-approve',async()=>{
 const state=await status();
 const proposal=state.evidence.find(e=>e.attempt_id===claim?.id&&e.kind==='managed-delegation')?.payload;
 if(!proposal)throw Error('No current delegation proposal');
 if(!confirm('Approve delegation of '+proposal.targetTitle+' to the proposed project worker?'))return;
 const result=await api('approveDelegation',{...taskContext(),id:claim.id});
 if(!result)throw Error('Delegation could not be approved');
 return result;
});
