// Normal task-detail panel. PostgreSQL remains the authority; all mutations use
// the same guarded preview endpoints as the standalone diagnostic page.
export function managedTaskPanel({h,api,onChange}) {
 let task=null,state=null,workers=[],busy=false,error='',loaded=false,request=0,editBase=null,recurrence=null;
 const panel=h('section',{class:'card','aria-label':'PostgreSQL execution',style:'margin:12px 0'});
 const status=h('p',{role:'status','aria-live':'polite'});
 const details=h('div');
 const worker=h('select',{'aria-label':'Execution worker'});
 const rationale=h('textarea',{rows:3,'aria-label':'Independent review notes',placeholder:'Describe what you independently checked.'});
 const buttons=h('div',{class:'formrow',style:'flex-wrap:wrap'});
 const workerLabel=h('label',{class:'f'},'Execution worker',worker);
 // Accept and Reject stay disabled until the notes say what was checked; the hint says so, so they do not look broken.
 const notesHint=h('small',{class:'hint'},'Write what you checked to enable Accept or Reject.');
 const reviewLabel=h('label',{class:'f'},'Independent review notes',rationale,notesHint);
 const activate=h('button',{class:'btn primary'},'Enable PostgreSQL management');
 const refresh=h('button',{class:'btn'},'Refresh execution status');
 const run=h('button',{class:'btn primary'},'Run with selected agent');
 const recover=h('button',{class:'btn'},'Reconcile expired execution');
 const accept=h('button',{class:'btn primary'},'Accept verified result');
 const reject=h('button',{class:'btn'},'Reject result');
 const approve=h('button',{class:'btn primary'},'Approve proposed delegation');
 const due=h('input',{type:'datetime-local','aria-label':'Scheduled execution time'});
 const schedule=h('button',{class:'btn'},'Schedule execution');
 const cancel=h('button',{class:'btn'},'Cancel queued execution');
 const reschedule=h('button',{class:'btn'},'Reschedule queued execution');
 const dueLabel=h('label',{class:'f'},'Scheduled execution time (local)',due);
 const scheduleControls=h('div',{class:'formrow',style:'flex-wrap:wrap'},dueLabel,schedule,reschedule,cancel);
 const recurring=h('section',{'aria-label':'Recurring execution',style:'margin-top:16px'});
 const recurringInfo=h('div');
 const recurringWorker=h('select',{'aria-label':'Recurring worker'});
 const frequency=h('select',{'aria-label':'Recurrence frequency'},h('option',{value:'daily'},'Daily'),h('option',{value:'weekly'},'Weekly'));
 const weekday=h('select',{'aria-label':'Recurrence weekday'},...['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].map((d,i)=>h('option',{value:String(i+1)},d)));
 const weekdayLabel=h('label',{class:'f'},'Weekday',weekday);weekdayLabel.hidden=true;
 frequency.onchange=()=>{weekdayLabel.hidden=frequency.value!=='weekly';};
 const wallTime=h('input',{type:'time','aria-label':'Recurring local time',value:'08:00'});
 const timezone=h('input',{'aria-label':'Recurrence timezone',value:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'});
 const createRule=h('button',{class:'btn'},'Create paused recurrence');
 const recurringForm=h('div',{},h('label',{class:'f'},'Recurring worker',recurringWorker),h('label',{class:'f'},'Frequency',frequency),weekdayLabel,h('label',{class:'f'},'Local time',wallTime),h('label',{class:'f'},'Timezone (IANA)',timezone),createRule);
 const toggleRule=h('button',{class:'btn'},'Enable recurrence');
 recurring.append(h('h3',{},'Recurring execution'),h('p',{class:'hint'},'Each run creates a separate task requiring independent verification. Missed runs are not replayed; overlapping unfinished runs are skipped.'),recurringInfo,recurringForm,toggleRule);
 const drawRecurrence=()=>{
  const rule=recurrence?.rule;
  recurring.hidden=!recurrence?.eligible&&!rule;
  recurringForm.hidden=!!rule;
  toggleRule.hidden=!rule;
  toggleRule.disabled=busy||!loaded||(!rule?.enabled&&!rule?.workerAvailable);
  toggleRule.textContent=rule?.enabled?'Pause recurrence':'Enable recurrence';
  createRule.disabled=busy||!loaded||!recurringWorker.value;
  const local=(value,zone)=>{try{return new Date(value).toLocaleString(undefined,{timeZone:zone,timeZoneName:'short'});}catch{return String(value);}};
  recurringInfo.replaceChildren(
   rule?h('p',{role:'status'},rule.enabled?'Recurrence enabled':'Recurrence paused'):null,
   rule?h('p',{},rule.frequency+' · '+rule.local_time+' · '+rule.timezone+' · '+rule.workerLabel):null,
   rule?h('p',{class:'hint'},rule.enabled?'Next due: '+local(rule.next_due_at,rule.timezone):'Enabling starts at the next future occurrence.'):null,
   rule?.last_skipped_through?h('p',{class:'hint'},'Skipped through: '+local(rule.last_skipped_through,rule.timezone)):null,
   rule?h('p',{class:'hint'},'Pausing cancels unpublished reservations and prevents new ones. Already published tasks remain on the board; cancel their queued execution separately.'):null,
   ...(recurrence?.occurrences||[]).slice(0,20).map(o=>{
    const row=h('p',{},local(o.due_at,rule.timezone)+' · '+(o.closed_without_verification_at?'Closed without verification':o.state)
     +(o.task_status?' · task '+o.task_status:'')+(o.schedule_state?' · schedule '+o.schedule_state:''),
     o.boardId?h('a',{href:'/#/task/'+encodeURIComponent(o.boardId),style:'margin-left:8px'},'Open occurrence'):null);
    if(o.can_close_failure){
     const close=h('button',{class:'btn',disabled:busy||!loaded},'Close failed occurrence');
     close.onclick=()=>{
      if(!confirm('Have you reviewed the workspace and external effects? Closing keeps the history, prevents retries of this occurrence, and allows future occurrences when the rule is enabled.'))return;
      act(async()=>{await post('closeFailedOccurrence',{...context(),occurrenceId:o.id});});
     };
     row.append(' ',close);
    }
    return row;
   }));
 };
 const activeSchedule=()=>state?.schedules?.find(s=>['queued','leased'].includes(s.state));
 const interrupted=()=>!activeSchedule()&&state?.schedules?.[0]?.state==='interrupted';
 const failedAttempt=()=>['failed','interrupted'].includes(state?.attempts?.[0]?.status);
 const retryNeedsReview=()=>interrupted()||failedAttempt();
 const retryReview=()=>retryNeedsReview()?{attemptId:failedAttempt()?state.attempts[0].id:null,scheduleId:interrupted()?state.schedules[0].id:null}:null;
 const failureLabels={auth:'The provider could not authenticate. Check Connections and sign in again.',limit:'The provider reported a usage or quota limit. Check available quota before retrying.',stuck:'The provider stopped responding. Inspect the worker before retrying.',transient:'The provider connection failed. Check connectivity before retrying.',other:'The provider stopped with an error. Inspect the agent log.',unknown:'Execution stopped with an unclassified error. Inspect the agent log.'};
 const canAccept=()=>loaded&&!busy&&!!rationale.value.trim()&&(!state?.delegation||state.delegation.verified)&&(!state?.task?.artifact_contract||state.evidence.some(e=>e.attempt_id===state.attempts[0]?.id&&e.kind==='independent-artifact'&&e.payload.accepted));
 const states={pending:'Preparing database record',todo:'Ready to execute',running:'Execution in progress',blocked:'Awaiting independent review',done:'Independently verified',failed:'Retry limit reached'};
 const post=async(op,body)=>(await api('/api/preview/'+op,'POST',body)).result;
 const context=()=>task.postgresLink;
 const safeState=()=>state?.task?.status||task?.postgresStatus||'pending';
 const draw=()=>{
  panel.hidden=!task;
  if(!task)return;
  const linked=!!task.postgresLink,pg=safeState(),latest=state?.attempts?.[0];
  const reports=(state?.evidence||[]).filter(e=>e.attempt_id===latest?.id&&e.kind==='agent-report');
  const failure=(state?.evidence||[]).find(e=>e.attempt_id===latest?.id&&e.kind==='execution-failure')?.payload;
  const proposal=(state?.evidence||[]).find(e=>e.attempt_id===latest?.id&&e.kind==='managed-delegation')?.payload;
  const artifact=(state?.evidence||[]).find(e=>e.attempt_id===latest?.id&&e.kind==='independent-artifact')?.payload;
  const reviewable=linked&&pg==='blocked'&&latest?.status==='succeeded'&&reports.length>0;
  const waiting=(state?.dependencies||[]).filter(d=>d.status!=='done');
  const queued=activeSchedule();
  const delegated=state?.delegation;
  status.textContent=error||(!linked?'Enable database management to use verified execution. Activate prerequisites and subtasks first.':queued&&pg==='todo'?'Execution scheduled':waiting.length&&pg==='todo'?'Waiting for verified prerequisites':pg==='running'&&state?.lease?.expired?'Execution interrupted; awaiting reconciliation':states[pg]||'Unknown status');
  activate.hidden=linked;activate.disabled=busy;
  refresh.hidden=!linked;refresh.disabled=busy;
  workerLabel.hidden=!linked||pg!=='todo'||!!queued;
  recover.hidden=!linked||pg!=='running'||!state?.lease?.expired;recover.disabled=busy||!loaded;
  worker.disabled=busy;
  run.hidden=workerLabel.hidden||waiting.length>0;run.disabled=busy||!loaded||!worker.value||!!queued;
  scheduleControls.hidden=!linked||pg!=='todo';
  dueLabel.hidden=queued?.state==='leased';due.disabled=busy||!loaded;
  schedule.hidden=!!queued;schedule.disabled=busy||!loaded||!worker.value||!due.value;
  reschedule.hidden=queued?.state!=='queued';reschedule.disabled=busy||!loaded||!due.value||!editBase;
  cancel.hidden=queued?.state!=='queued';cancel.disabled=busy||!loaded;
  run.textContent=failedAttempt()?'Retry with selected agent':'Run with selected agent';
  reviewLabel.hidden=!reviewable; rationale.disabled=busy;
  accept.hidden=reject.hidden=!reviewable;
  approve.hidden=!reviewable||!proposal||!delegated?.canApprove;approve.disabled=busy||!loaded;
  accept.disabled=!canAccept();reject.disabled=busy||!loaded||!rationale.value.trim();notesHint.hidden=!!rationale.value.trim();
  drawRecurrence();
  details.replaceChildren(
   linked?h('p',{class:'hint'},'Instructions are locked after activation. An execution report is not proof of completion; only an independent review can close the task.'):null,
   linked?h('p',{},h('a',{class:'btn mt-artifact-link',href:'/preview.html?board='+encodeURIComponent(task.id)},'Artifact contracts and scheduled execution')):null,
   state?.task?.artifact_contract?h('p',{class:'hint'},'Locked artifact: '+state.task.artifact_contract.relativePath):null,
   artifact?h('p',{},'Independent artifact check: '+artifact.reason):null,
   interrupted()&&pg==='todo'?h('p',{class:'hint',role:'alert'},'Previous schedule was interrupted. It will not be replayed automatically. Inspect the worker and any external effects before explicitly starting or scheduling new work.'):null,
   queued?h('p',{class:'hint'},'Scheduled worker: '+queued.worker_name+' — '+new Date(queued.due_at).toLocaleString()+ (waiting.length?' (waiting for verified prerequisites)':'')):null,
   ...(state?.schedules||[]).slice(0,5).map(s=>h('p',{class:'hint'},'Schedule: '+new Date(s.due_at).toLocaleString()+' · '+s.worker_name+' · '+s.state+(s.state==='dispatched'?' (not proof of completion)':''))),
   delegated?h('p',{},delegated.verified?'Delegated work independently verified':delegated.retryReviewRequired&&!delegated.scheduleState?'Delegation blocked: the target has a failed or interrupted execution. Inspect its external effects and reject or replan this proposal; generic approval cannot authorize a retry.':!delegated.scheduleState?'Delegation awaiting approval':('Delegation: '+delegated.scheduleState+' · target '+(delegated.targetStatus||'unavailable'))):null,
   proposal?h('p',{},'Agent proposes delegating '+proposal.targetTitle+' to '+(workers.find(a=>a.id===proposal.targetRealAgentId)?.label||proposal.targetRealAgentId)+'. Approval schedules the existing task; this result cannot be accepted until that work is verified.'):null,
   state?h('p',{class:'hint'},'Attempts: '+state.attempts.length+' / '+state.task.max_attempts):null,
   latest?h('p',{},'Latest attempt: '+latest.status):null,
   failedAttempt()?h('p',{class:'hint',role:'alert'},(failure&&Object.hasOwn(failureLabels,failure.category)?failureLabels[failure.category]:'The previous execution failed or was interrupted.')+' Review external effects before explicitly retrying. Failed attempts are not proof of completion.'):null,
   ...(state?.dependencies||[]).map(d=>h('p',{class:'hint'},(d.status==='done'?'Verified prerequisite: ':'Waiting for: ')+d.title)),
   state?.lease?h('p',{class:'hint'},'Lease '+(state.lease.expired?'expired':'expires at '+new Date(state.lease.expires_at).toLocaleString())):null,
   ...reports.map(e=>h('div',{class:'card',style:'margin:8px 0'},h('b',{},'Agent execution report'),h('pre',{style:'white-space:pre-wrap;overflow-wrap:anywhere;max-height:400px;overflow:auto'},String(e.payload?.report||'')))),
   ...(state?.verifications||[]).map(v=>h('p',{},(v.accepted?'Accepted: ':'Rejected: ')+v.rationale)),
   linked&&pg==='running'?h('p',{class:'hint'},'Recovery is allowed only after the current database lease has expired. Avoid repeating work with external side effects.'):null);
 };
 const load=async()=>{
  if(!task?.postgresLink){request++;state=null;recurrence=null;loaded=false;return;}
  const id=++request;
  const [next,list]=await Promise.all([post('status',context()),api('/api/preview/agents?board='+encodeURIComponent(task.id))]);
  if(id!==request)return;
  const recurringState=next?.task?.status==='done'&&!task.recurrenceOccurrence&&task.postgresNamespace?.endsWith(':managed-v2')?await post('recurrenceStatus',context()):null;
  if(id!==request)return;
  state=next;recurrence=recurringState;workers=list.result||[];
  const previousRecurring=recurringWorker.value;
  recurringWorker.replaceChildren(...workers.map(a=>h('option',{value:a.id,selected:a.id===previousRecurring},a.label)));
  if(!workers.some(a=>a.id===previousRecurring)&&workers.length)recurringWorker.value=workers[0].id;
  if(editBase&&activeSchedule()?.id!==editBase.id){editBase=null;due.value='';}
  const previous=worker.value||task.assignee?.id;
  worker.replaceChildren(...workers.map(a=>h('option',{value:a.id,selected:a.id===previous},a.label)));
  if(!workers.some(a=>a.id===previous)&&workers.length)worker.value=workers[0].id;
  loaded=!!state;
 };
 // A run answers once it has started; follow it until the attempt is no longer running.
 const followRun=async()=>{
  for(let i=0;i<1200;i++){
   const next=await post('status',context());
   if(next?.attempts?.[0]?.status!=='running'&&next?.task?.status!=='running')return next;
   state=next;draw();
   await new Promise(r=>setTimeout(r,3000));
  }
  return post('status',context());
 };
 const act=async(fn)=>{
  if(busy)return;
  busy=true;error='';draw();
  try{await fn();await load();await onChange();}
  catch(e){error=e.message||String(e);try{await load();await onChange();}catch{loaded=false;}}
  finally{busy=false;draw();}
 };
 createRule.onclick=()=>act(async()=>{await post('createRecurrence',{...context(),realAgentId:recurringWorker.value,rule:{frequency:frequency.value,weekday:Number(weekday.value),time:wallTime.value,timezone:timezone.value.trim()}});});
 toggleRule.onclick=()=>{const enabled=!recurrence?.rule?.enabled;if(!confirm(enabled?'Enable recurring work with this worker? Each occurrence can execute independently and will require review.':'Pause future recurring work? Already published tasks remain on the board.'))return;act(async()=>{await post('setRecurrenceEnabled',{...context(),enabled});});};
 activate.onclick=()=>{if(confirm('Transfer execution control to PostgreSQL? The task instructions will be locked.'))act(async()=>{
  const linked=await post('board',{legacyTaskId:task.id});
  task={...task,postgresLink:linked.link,postgresStatus:linked.state.task.status};state=linked.state;
 });};
 refresh.onclick=()=>act(async()=>{if(task.postgresStatus==='pending')await post('board',{legacyTaskId:task.id});});
 run.onclick=()=>{if(retryNeedsReview()&&!confirm('The previous execution or schedule failed or was interrupted. Have you checked for external side effects and confirmed it is safe to start new work?'))return;act(async()=>{state=await post('run',{...context(),realAgentId:worker.value,retryReview:retryReview(),background:true});state=await followRun();});};
 recover.onclick=()=>act(async()=>{if(!await post('recover',context()))throw Error('The lease has not expired or execution is no longer running. Refresh and check.');});
 const review=accepted=>act(async()=>{
  const id=state?.attempts?.[0]?.id,notes=rationale.value.trim();
  if(!id||!notes)throw Error('Enter independent review notes.');
  const result=await post('verify',{...context(),id,accepted,rationale:notes});
  if(!result)throw Error('The review was not accepted by PostgreSQL. Refresh and check the latest attempt.');
  rationale.value='';
 });
 accept.onclick=()=>review(true);reject.onclick=()=>review(false);
 approve.onclick=()=>{if(confirm('Approve the proposed delegation and schedule its authorised worker now?'))act(async()=>{
  if(!await post('approveDelegation',{...context(),id:state?.attempts?.[0]?.id}))throw Error('Delegation could not be approved. Check the target task, its prerequisites, worker, active schedule and previous execution history.');
 });};
 schedule.onclick=()=>{if(retryNeedsReview()&&!confirm('The previous execution or schedule failed or was interrupted. Have you checked external effects and confirmed it is safe to schedule new work?'))return;act(async()=>{
  const date=new Date(due.value);
  if(!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw Error('Choose a future execution time.');
  if(!await post('schedule',{...context(),realAgentId:worker.value,dueAt:date.toISOString(),retryReview:retryReview()}))throw Error('Could not schedule this task. Refresh and check its execution state.');
  due.value='';editBase=null;
 });};
 reschedule.onclick=()=>act(async()=>{
  const base=editBase,date=new Date(due.value);
  if(!base||!Number.isFinite(date.getTime())||date.getTime()<=Date.now())throw Error('Choose a future execution time.');
  try{await post('reschedule',{...context(),id:base.id,expectedDueAt:base.due_at,dueAt:date.toISOString()});}
  finally{editBase=null;due.value='';}
 });
 cancel.onclick=()=>{const job=activeSchedule();if(job&&confirm('Cancel this queued execution?'))act(async()=>{
  if(!await post('cancelSchedule',{...context(),id:job.id}))throw Error('Execution is no longer queued; refresh its state.');
 });};
 rationale.oninput=()=>{accept.disabled=!canAccept();reject.disabled=busy||!loaded||!rationale.value.trim();notesHint.hidden=!!rationale.value.trim();};
 due.oninput=()=>{const job=activeSchedule();if(job?.state==='queued'&&!editBase)editBase={id:job.id,due_at:job.due_at};if(!due.value)editBase=null;schedule.disabled=busy||!loaded||!worker.value||!due.value;reschedule.disabled=busy||!loaded||!due.value||!editBase;};
 worker.onchange=()=>{run.disabled=busy||!loaded||!worker.value||!!activeSchedule();schedule.disabled=busy||!loaded||!worker.value||!due.value;};
 buttons.append(activate,refresh,run,recover,approve,accept,reject);
 panel.append(h('h2',{},'PostgreSQL execution'),status,workerLabel,scheduleControls,details,reviewLabel,buttons,recurring);
 panel.hidden=true;
 return {element:panel,async show(t){
  const changed=task?.id!==t?.id||task?.postgresLink?.taskId!==t?.postgresLink?.taskId||task?.postgresStatus!==t?.postgresStatus;
  task=t;
  if(changed&&!busy){state=null;recurrence=null;loaded=false;error='';due.value='';editBase=null;rationale.value='';draw();}
  // Queue changes do not necessarily change the task's status. Refresh on
  // task events even if the previous snapshot was ready and had no schedule.
  if(!busy){
   const generation=request+1;
   try{await load();if(request===generation)error='';}
   catch(e){if(request===generation){loaded=false;error=e.message||String(e);}}
  }
  draw();
 }};
}
