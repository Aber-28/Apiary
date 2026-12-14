#!/usr/bin/env node
import { startNetLog, netSummary, netEvents, checkNetSettings } from './netsec.js';
// HTTP + SSE server. Binds to localhost by default because agents can run commands on this machine.
import { certTarget, pinOf, readCertificate, setTrust } from './tls-trust.js';
import { typeOf } from './vault.js';
import { alertChannelConfig, startAlertChannels } from './alert-channels.js';
import { serviceMonitorConfig } from './service-health.js';
import { maintenanceView, saveMaintenance } from './maintenance.js';
import { newVmRequest, recheckVmRequest, submitVmRequest, vmInventory, vmRequestView } from './proxmox-vm.js';
import { watchExecutionLease } from './execution-lease.js';
import { verifyArtifact } from './artifact-verification.js';
import { previewAccess, previewSecure, previewOriginMatches, checkPreviewRequest } from './preview-access.js';
import { realpath } from 'node:fs/promises';
import * as gmail from './gmail.js';
import { GmailMonitor, viewGmailMonitor, setGmailMonitor } from './gmail-monitor.js';
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import http from 'node:http';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, statSync, existsSync, readdirSync } from 'node:fs';
import { CONNECTION_IDS } from './connections.js';
import { guideFor } from './library.js';
import { github } from './github.js';
import { localRepos, inspect as inspectRepo } from './repomap.js';
import { perform as gitPerform } from './gitops.js';
import { briefTick, deliver as deliverBrief, setBrief, briefSettings } from './brief.js';
import { providers } from './providers.js';
import * as service from './service.js';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { Store, HOME } from './store.js';
import { Auth, COOKIE, maxAge } from './auth.js';
import { Engine } from './engine.js';
import { Updater, cmpVer } from './updater.js';
import { search as globalSearch } from './search.js';
import { KINDS, ACTIONS } from './policy.js';
import { authArgs } from './github.js';
import * as orgfiles from './orgfiles.js';
import * as transfer from './transfer.js';
import { TYPES, historyView, explainFetch } from './infra.js';
import { ResetGate, factoryReset } from './reset.js';
import { snapshot as systemSnapshot } from './system.js';
import { createReadStream } from 'node:fs';
const gmailPending = new Map();
import { EVERY } from './limits.js';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
const VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;
// The address stamp for the page's style and script files: the version plus a short fingerprint of the files themselves.
// A change to the interface without a version bump still gets a new address, so browsers and Cloudflare cannot keep showing the old look.
const ASSET_STAMP = (() => {
  const h = createHash('sha256');
  const walk = (dir) => { for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) { const f = path.join(dir, e.name); if (e.isDirectory()) walk(f); else if (/\.(html|css|js)$/.test(e.name)) { h.update(e.name); h.update(readFileSync(f)); } } };
  try { walk(fileURLToPath(new URL('../public/', import.meta.url))); } catch { return VERSION; }
  return `${VERSION}-${h.digest('hex').slice(0, 10)}`;
})();

// ---- "What is new" shown after an update ----
function changelogEntries() {
  let txt = ''; try { txt = readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'); } catch { return []; }
  const out = []; let cur = null;
  for (const line of txt.split('\n')) {
    const h = line.match(/^## (\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?)\s*$/);
    if (h) { cur = { version: h[1], items: [] }; out.push(cur); continue; }
    const b = cur && line.match(/^[-*] (.+)$/); if (b) cur.items.push(b[1].trim());
  }
  return out.filter((e) => e.items.length);
}
function whatsNew(engine) {
  const d = (engine.store.data.whatsNew ||= {});
  let from = d.seen;
  if (!from) { if (!engine.store.data.settings?.onboardingDone) { d.seen = VERSION; engine.store.save(); return { version: VERSION, entries: [] }; } from = null; }
  const entries = changelogEntries().filter((e) => cmpVer(e.version, VERSION) <= 0 && (from ? cmpVer(e.version, from) > 0 : e.version === VERSION)).slice(0, 12);
  return { version: VERSION, from, entries: from === VERSION ? [] : entries };
}
// The step-by-step connection guides ship with Apiary (docs/connections), so they open on the item itself, even offline.
const GUIDES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'connections');
function readGuide(name) {
  let text; try { text = readFileSync(path.join(GUIDES, `${name}.md`), 'utf8'); } catch { throw Object.assign(new Error('There is no guide by that name'), { status: 404 }); }
  return { name, title: (/^#\s+(.+)$/m.exec(text) || [])[1] || name, text: text.slice(0, 100000) };
}
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
const HOST = process.env.APIARY_HOST || '127.0.0.1';
const PORT = Number(process.env.APIARY_PORT || 7777);
const TOKEN = process.env.APIARY_TOKEN || '';
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
const PREVIEW_ACCESS=previewAccess(process.env);
const EXTRA_HOSTS = new Set((process.env.APIARY_ALLOWED_HOSTS || '').split(',').map((s) => s.trim()).filter(Boolean));

export function createServer(engine, { updater = null, restart = () => {}, preview = null, executionLeaseMs = 60000, auth = new Auth(path.join(HOME, 'auth.json')) } = {}) {
  engine.backups.version = VERSION;
  const clients = new Set();
  const projectionQueues=new Map();
  const activePreviewAgents=engine.managedWorkerReservations, activePreviewTasks=new Set(), activeLeases=new Set();
  let shuttingDown=false;
  const managed=(b)=>engine.tasks.list.find(t=>t.postgresLink?.taskId===b.taskId);
  const managedOrganisation=b=>engine.tasks.list.some(t=>t.postgresLink?.organisationId===b.organisationId);
  const previewWorkers=t=>{
    if(!t?.project)return engine.assignable().filter(a=>!engine.agents[a.id]?.retired);
    const root=engine.agents[t.project];
    if(!root||root.parentId||root.kind==='general'||root.retired||engine.stageOf(root)==='closed')return [];
    return Object.values(engine.agents).filter(a=>!a.retired&&engine.rootOf(a)?.id===root.id).map(a=>({id:a.id,label:engine._agentLabel(a)}));
  };
  const canonicalUuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(x);
  async function projectTask(t) {
    const previous=projectionQueues.get(t.id)||Promise.resolve();
    const next=previous.catch(()=>{}).then(async()=>{
      if(!preview)throw Object.assign(Error('Managed task database unavailable'),{status:503});
      let state;
      try{state=await preview.dispatch('status',t.postgresLink);}catch(e){console.error('Managed task status query failed:',e.code||(/timeout/i.test(e.message||'')?'TIMEOUT':'UNKNOWN'));throw Object.assign(Error('Managed task database unavailable'),{status:503});}
      if(!state){
        if(t.postgresStatus==='pending')return null;
        throw Object.assign(Error('Managed task missing from PostgreSQL'),{status:503});
      }
      const before=t.postgresStatus;
      engine.tasks.projectPostgres(t.id,state);
      engine.learnedSkills.reconcile(t,state);
      if(before!==t.postgresStatus)engine.emit('event',{type:'task',taskId:t.id});
      return state;
    });
    projectionQueues.set(t.id,next);
    try{return await next;}finally{if(projectionQueues.get(t.id)===next)projectionQueues.delete(t.id);}
  }
  async function projectBoard(){for(const t of engine.tasks.list)if(t.postgresLink)await projectTask(t);}
  async function verifiedProject(rootId){
    const root=engine.agents[rootId];
    if(!root||root.parentId||root.kind==='general')throw Object.assign(Error('No such project'),{status:404});
    const linked=engine.tasks.list.filter(t=>t.project===rootId&&t.postgresLink);
    if(!linked.length)return {managed:false,ready:false};
    if(!preview)throw Object.assign(Error('Managed project database unavailable'),{status:503});
    const first=linked[0].postgresLink;
    if(linked.some(t=>t.postgresLink.organisationId!==first.organisationId||t.postgresLink.projectId!==first.projectId))
      return {...engine.managedProjectCompletion(rootId),managed:true,ready:false,reason:'Project database identity mismatch'};
    for(const t of linked)await projectTask(t);
    const db=await preview.dispatch('projectStatus',first);
    if(!db)throw Object.assign(Error('Managed project missing from PostgreSQL'),{status:503});
    const current=engine.tasks.list.filter(t=>t.project===rootId&&t.postgresLink);
    const local=engine.managedProjectCompletion(rootId);
    const expected=current.map(t=>t.postgresLink.taskId).sort();
    const actual=db.tasks.map(t=>t.id).sort();
    const match=JSON.stringify(expected)===JSON.stringify(actual)&&current.every(t=>t.postgresLink.organisationId===first.organisationId&&t.postgresLink.projectId===first.projectId);
    const verified=db.tasks.filter(t=>t.verified).length;
    return {...local,managed:true,databaseTasks:db.tasks.length,databaseVerified:verified,ready:!!local?.ready&&match&&verified===db.tasks.length,reason:!match?'Project membership differs from PostgreSQL':undefined};
  }


  async function runPreview(b,respond,scheduled=null,{started=null}={}){
          if(shuttingDown)return respond(503,{error:'Apiary is shutting down'});
          if(!canonicalUuid(b.organisationId)||!canonicalUuid(b.taskId))return respond(400,{error:'Invalid task identity'});
          const linked=managed(b);
          if(!linked&&managedOrganisation(b))return respond(409,{error:'Task identity mismatch'});
          if(linked){
            if(b.organisationId!==linked.postgresLink.organisationId||b.taskId!==linked.postgresLink.taskId)return respond(409,{error:'Task identity mismatch'});
            b={...linked.postgresLink,realAgentId:b.realAgentId,retryReview:b.retryReview??null};
          }
          const agent=engine.agents[b.realAgentId];
          if (!agent || agent.retired || !previewWorkers(linked).some(a=>a.id===agent.id)) return respond(400,{error:'Choose an active agent'});
          if(activePreviewAgents.has(agent.id)||activePreviewTasks.has(b.taskId)||engine.chains.has(agent.id))return respond(409,{error:'Agent or task is already executing'});
          engine.applyPendingProviderFailover();
          // Reserve synchronously before any database await; two concurrent HTTP
          // requests must not queue multiple managed turns onto the same agent.
          activePreviewAgents.add(agent.id);activePreviewTasks.add(b.taskId);
          try {
          const state=await preview.dispatch('status',b);
          if (!state) return respond(404,{error:'Task not found'});
          if(state.dependencies?.some(d=>d.status!=='done'))return respond(409,{error:'Waiting for independently verified prerequisites'});
          if(linked&&state.task.status==='running')return respond(409,{error:'Reconcile the expired execution before retrying'});
          if(linked)b={...b,agentId:await preview.dispatch('workerRef',{organisationId:b.organisationId,realAgentId:agent.id,name:agent.name})};
          if(state.task.artifact_contract && (!linked||state.task.artifact_contract.workerId!==b.agentId||state.task.artifact_contract.workspace!==await realpath(agent.cwd).catch(()=>null)))return respond(409,{error:'Artifact contract requires the original approved worker and workspace'});
          const startedAt=performance.now();
          const claim=await preview.dispatch('claim',{...b,retryReview:b.retryReview??null,leaseMs:executionLeaseMs,scheduleId:scheduled?.id||null,scheduleToken:scheduled?.lease_token||null});
          if (!claim) {if(linked)await projectTask(linked);return respond(409,{error:'Task is not available or retry review is outdated; refresh and review before retrying'});}
          const ctx={...b,...claim};
          const lease=watchExecutionLease({
            startedAt,leaseMs:executionLeaseMs,renew:()=>preview.dispatch('renew',ctx),
          });
          activeLeases.add(lease);
          if(shuttingDown)lease.cancel();
          // Background runs answer as soon as the attempt holds its claim; the page then follows
          // the attempt through status. A proxy timeout (Beta 1 D-7, Cloudflare: 100 s) cannot cut it off.
          if(started)await Promise.resolve(started(await preview.dispatch('status',ctx).catch(()=>null))).catch(()=>{});
          let projected=false, finishing=false;
          const leaseLost=()=>respond(409,{error:'Execution lease could not be confirmed. Review the workspace before retrying.'});
          const finish=async(outcome,evidence=[])=>{
            lease.check();
            // The final transaction checks the database fence. A renewal
            // queued behind that transaction would see the completed claim.
            lease.close();
            finishing=true;
            return preview.dispatch('finish',{...ctx,outcome,evidence});
          };
          try {
            if(linked)await projectTask(linked);
            lease.check();
            const contract=claim.artifactContract;
            if(contract&&(!linked||contract.workerId!==b.agentId||contract.workspace!==await realpath(agent.cwd).catch(()=>null))){
              if(!await finish('failed'))return leaseLost();
              return respond(409,{error:'Artifact contract workspace or worker changed'});
            }
            // Only already planned tasks in this project and existing team
            // members are offered. The agent may propose one, never dispatch it.
            const targets=linked?.project?engine.tasks.list.filter(t=>t!==linked&&t.project===linked.project&&t.postgresLink?.organisationId===b.organisationId&&t.postgresLink.projectId===linked.postgresLink.projectId&&t.postgresStatus==='todo').slice(0,20):[];
            const teammates=linked?.project?previewWorkers(linked).filter(a=>a.id!==agent.id).slice(0,20):[];
            const delegationPrompt=targets.length&&teammates.length?'\n\nControlled delegation: you may propose assigning ONE already-planned task to another listed teammate. Do not send legacy delegation directives. If needed, put exactly one standalone line APIARY_DELEGATE {"taskId":"<listed task UUID>","agentId":"<listed teammate ID>"} in your final report. The human must approve; Apiary asks them for you, so do not ask them yourself and end with an apiary-status of done, not needs-you. Your task cannot complete until the delegated task is independently verified. Existing task instructions are immutable. If no delegation is necessary, omit the line.\nTasks: '+JSON.stringify(targets.map(t=>({taskId:t.postgresLink.taskId,title:t.title})))+'\nTeammates: '+JSON.stringify(teammates):'';
            lease.check();
            const opts={noQuick:true,noTask:true,managedExecution:true,managedTaskId:linked?.id,signal:lease.signal};
            const reply=await engine.send(agent.id,state.task.title+delegationPrompt,null,opts);
            lease.check();
            // A single controlled-delegation line is itself the request for the human's approval.
            // Agents are told to end with needs-you whenever the human must decide, so that status
            // must not discard the proposal; Apiary validates the line below and asks the human.
            const proposing=String(reply||'').split(/\r?\n/).filter(line=>line.trim().startsWith('APIARY_DELEGATE')).length===1&&targets.length>0&&teammates.length>0;
            if(engine.stopped.has(agent.id)||['blocked','working'].includes(opts.status?.state)||(opts.status?.state==='needs-you'&&!proposing)){
              if(!await finish('failed'))return leaseLost();
              return respond(409,{error:'Agent did not finish; task not completed'});
            }
            const report=engine._redact(String(reply||'')).trim().slice(0,16000);
            if(!report){if(!await finish('failed'))return leaseLost();return respond(409,{error:'No execution report received'});}
            const evidence=[{kind:'agent-report',payload:{agent:agent.id,report}}];
            const proposals=String(reply||'').split(/\r?\n/).filter(line=>line.trim().startsWith('APIARY_DELEGATE'));
            if(proposals.length){
              let proposal;
              try{if(proposals.length!==1)throw Error('Multiple proposals');proposal=JSON.parse(proposals[0].trim().slice('APIARY_DELEGATE'.length).trim());}catch{}
              const target=targets.find(t=>t.postgresLink.taskId===proposal?.taskId);
              const delegate=teammates.find(a=>a.id===proposal?.agentId);
              if(!target||!delegate||!previewWorkers(target).some(a=>a.id===delegate.id)){
                if(!await finish('failed'))return leaseLost();
                return respond(409,{error:'Invalid controlled delegation proposal'});
              }
              lease.check();
              const targetWorkerId=await preview.dispatch('workerRef',{organisationId:b.organisationId,realAgentId:delegate.id,name:engine.agents[delegate.id].name});
              evidence.push({kind:'managed-delegation',payload:{targetTaskId:target.postgresLink.taskId,targetWorkerId,targetRealAgentId:delegate.id,targetTitle:target.title,requestedBy:agent.id}});
            }
            let artifact=null;
            if(contract){
              lease.check();
              artifact=await realpath(contract.workspace).catch(()=>null)===contract.workspace?await verifyArtifact(contract):{accepted:false,reason:'Approved workspace identity changed'};
              evidence.push({kind:'independent-artifact',payload:{...artifact,contract}});
            }
            engine.learnedSkills.stage(linked,ctx.id,agent,opts.learnedDraft);
            if(!await finish('succeeded',evidence))return leaseLost();
            if(artifact&&!proposals.length)await preview.dispatch('verify',{...linked.postgresLink,id:ctx.id,accepted:artifact.accepted,rationale:artifact.reason});
            const result=linked?await projectTask(linked):await preview.dispatch('status',ctx);
            projected=!!linked;
            return respond(200,{result});
          } catch(e) {
            if(lease.signal.aborted)return leaseLost();
            if(!finishing){
              const category=['auth','limit','stuck','transient','other'].includes(e?.managedFailureKind)?e.managedFailureKind:'unknown';
              // Persist only the category, never provider stderr or prompts.
              const failed=await finish('failed',[{kind:'execution-failure',payload:{category}}]).catch(()=>null);
              if(failed===false||lease.signal.aborted)return leaseLost();
            }
            return respond(500,{error:'Execution outcome could not be confirmed. Inspect the task and agent logs before retrying.'});
          } finally {lease.close();activeLeases.delete(lease);if(linked&&!projected)await projectTask(linked).catch(e=>console.error('PostgreSQL projection failed:',e.code||'UNKNOWN'));}
          } finally {activePreviewAgents.delete(agent.id);activePreviewTasks.delete(b.taskId);}
        }

  // Only service-owned schedule leases enter the common execution path.
  // Claim and dispatch acknowledgement commit together; an interrupted claim
  // is never silently replayed after a restart.
  // Reconcile reservation -> local protected task -> atomic DB publication.
  // Local staging is persisted before any runnable intent exists. Both steps
  // are replay-safe following a process restart, without replaying execution.
  async function reconcileRecurrence(organisationId,rule,occurrence,workerIdentity){
    const template=managed({taskId:rule.template_task_id});
    const pending=engine.tasks.all['rec-'+occurrence.id];
    const valid=template&&template.postgresLink.organisationId===organisationId&&template.postgresNamespace?.endsWith(':managed-v2')&&template.postgresStatus==='done'&&
      previewWorkers(template).some(a=>workerIdentity(organisationId,a.id)===rule.worker_id);
    let task=pending;
    if(valid&&rule.enabled&&!task)task=engine.tasks.stageRecurrence(template,occurrence);
    else if(valid&&task)task=engine.tasks.stageRecurrence(template,occurrence);
    const result=await preview.dispatch('publishOccurrence',{organisationId,recurrenceId:rule.id,id:occurrence.id,authorize:!!(valid&&task)});
    if(!result)throw Error('Missing recurring reservation');
    if(result.state==='cancelled'){
      if(task&&engine.tasks.discardCancelledRecurrence(task))engine.emit('event',{type:'task',taskId:task.id});
      return;
    }
    if(result.state==='linked'&&task){
      await projectTask(task);engine.emit('event',{type:'task',taskId:task.id});
    }
  }
  async function recurrenceTick(organisationId,workerIdentity){
    const rules=await preview.dispatch('listRecurrences',{organisationId});
    const byId=new Map(rules.map(r=>[r.id,r]));
    const handled=new Set();
    // Pending local records can survive a crash after the DB transaction,
    // including cancelled reservations that have not yet been removed.
    for(const t of engine.tasks.list.filter(t=>t.postgresLink?.organisationId===organisationId&&t.postgresStatus==='pending'&&t.recurrenceOccurrence)){
      const o=t.recurrenceOccurrence,rule=byId.get(o.recurrenceId);
      if(!rule)continue;
      try{await reconcileRecurrence(organisationId,rule,{id:o.id,recurrence_id:o.recurrenceId,due_at:o.dueAt},workerIdentity);handled.add(o.id);}
      catch(e){console.error('Recurring pending reconciliation failed:',e.code||'UNKNOWN');}
    }
    for(const occurrence of await preview.dispatch('listReservedOccurrences',{organisationId})){
      const rule=byId.get(occurrence.recurrence_id);
      if(!rule||handled.has(occurrence.id))continue;
      try{await reconcileRecurrence(organisationId,rule,occurrence,workerIdentity);}
      catch(e){console.error('Recurring reservation reconciliation failed:',e.code||'UNKNOWN');}
    }
    for(const rule of rules.filter(r=>r.enabled&&Date.parse(r.next_due_at)<=Date.now()).slice(0,16)){
      try{
        const occurrence=await preview.dispatch('reserveDueOccurrence',{organisationId,id:rule.id});
        if(occurrence)await reconcileRecurrence(organisationId,rule,occurrence,workerIdentity);
      }catch(e){console.error('Recurring reservation failed:',e.code||'UNKNOWN');}
    }
  }
  let schedulerBusy=false;
  // Limit concurrency across scheduled jobs, not across the whole application.
  // runPreview still synchronously reserves each individual worker and task.
  const scheduledJobs=new Set();
  const maxScheduledWorkers=3;
  async function schedulerTick(){
    if(!preview||schedulerBusy||shuttingDown)return;
    schedulerBusy=true;
    try{
      const organisations=[...new Set(engine.tasks.list.filter(t=>t.postgresLink&&t.postgresStatus!=='pending').map(t=>t.postgresLink.organisationId))];
      const {workerIdentity}=await import('../db/preview.mjs');
      for(const organisationId of organisations){
        try{await recurrenceTick(organisationId,workerIdentity);}catch(e){console.error('Recurring scheduler tick failed:',e.code||'UNKNOWN');}
        const taskIds=engine.tasks.list.filter(t=>t.postgresLink?.organisationId===organisationId&&!activePreviewTasks.has(t.postgresLink.taskId)).map(t=>t.postgresLink.taskId);
        const expired=taskIds.length?await preview.dispatch('listExpiredClaims',{organisationId,taskIds}):[];
        for(const taskId of expired){
          const t=managed({taskId});
          if(!t||t.postgresLink.organisationId!==organisationId||activePreviewTasks.has(taskId))continue;
          if(await preview.dispatch('recover',t.postgresLink))await projectTask(t);
        }
        const interrupted=await preview.dispatch('reapSchedules',{organisationId});
        for(const taskId of interrupted){const t=managed({taskId});if(t&&t.postgresLink.organisationId===organisationId)engine.emit('event',{type:'task',taskId:t.id});}
        const excludeIds=[];
        for(let i=0;i<16&&scheduledJobs.size<maxScheduledWorkers;i++){
          const job=await preview.dispatch('leaseSchedule',{organisationId,excludeIds});
          if(!job)break;
          excludeIds.push(job.id);
          const lease={organisationId,id:job.id,leaseToken:job.lease_token};
          const t=managed({taskId:job.task_id});
          const agent=t&&t.postgresLink.organisationId===organisationId&&previewWorkers(t).find(a=>workerIdentity(organisationId,a.id)===job.worker_id);
          if(!agent||(t?.recurrenceOccurrence&&Date.now()-Date.parse(job.due_at)>300000)){if(await preview.dispatch('interruptSchedule',lease)&&t)engine.emit('event',{type:'task',taskId:t.id});continue;}
          if(activePreviewAgents.has(agent.id)||activePreviewTasks.has(job.task_id)||engine.chains.has(agent.id)){
            await preview.dispatch('releaseSchedule',lease);
            continue;
          }
          // Reserve the scheduler slot before invoking any asynchronous work.
          scheduledJobs.add(job.id);
          void (async()=>{
            try{await runPreview({...t.postgresLink,realAgentId:agent.id},()=>{},job);}
            catch(e){console.error('Scheduled execution failed:',e.code||'UNKNOWN');}
            finally{
              // No-op after a successful atomic claim. Otherwise retry only
              // an undispatched intent; never replay an acknowledged attempt.
              try{await preview.dispatch('releaseSchedule',lease);}
              catch(e){console.error('Schedule lease release failed:',e.code||'UNKNOWN');}
              finally{scheduledJobs.delete(job.id);}
            }
          })();
        }
      }
    }catch(e){console.error('Managed scheduler tick failed:',e.code||'UNKNOWN');}
    finally{schedulerBusy=false;}
  }

  const resetGate = new ResetGate();
  engine.on('event', (ev) => {
    const data = `data: ${JSON.stringify(ev)}\n\n`;
    for (const res of clients) res.write(data);
  });
  setInterval(() => { for (const res of clients) res.write(': ping\n\n'); }, 20000).unref();

  // Sent on every answer: stops framing, content sniffing, outside scripts and referrer leaks.
  const SECURITY_HEADERS = {
    'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
    'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  };
  const json = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };
  const readBody = (req, max = 1e6) => new Promise((resolve, reject) => {
    let chunks = [], bytes = 0, failed = false;
    const fail = (message, status) => { if (failed) return; failed = true; chunks = []; reject(Object.assign(new Error(message), { status })); };
    if (Number(req.headers['content-length']) > max) fail('Body too large', 413);
    req.on('data', (d) => {
      if (failed) return;
      bytes += d.length;
      if (bytes > max) return fail('Body too large', 413);
      chunks.push(d);
    });
    req.on('error', () => fail('Request interrupted', 400));
    req.on('aborted', () => fail('Request interrupted', 400));
    req.on('end', () => {
      if (failed) return;
      try { resolve(bytes ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { fail('Bad JSON', 400); }
    });
  });

  // Compare in constant time so the token cannot be guessed from response timing.
  const sameToken = (given) => {
    if (typeof given !== 'string') return false;
    const a = createHash('sha256').update(given).digest(), b = createHash('sha256').update(TOKEN).digest();
    return timingSafeEqual(a, b);
  };

  // what can be reached before signing in
  // The sign-in page also shows the logo, browser-tab icons and the bundled fonts before anyone is signed in.
  const OPEN = new Set(['/login', '/login.js', '/login.css', '/theme.js', '/style.css', '/themes.css', '/api/login', '/brand/logo-512.webp', '/brand/icon-32.png', '/brand/icon-192.png', '/brand/apple-touch-icon.png', '/fonts/inter-latin-wght-normal.woff2', '/fonts/inter-latin-ext-wght-normal.woff2', '/fonts/jetbrains-mono-latin-wght-normal.woff2']);
  const secure = (req) => PREVIEW_ACCESS ? previewSecure(PREVIEW_ACCESS,req) : req.socket.encrypted || req.headers['x-forwarded-proto'] === 'https';
  const ipOf = (req) => req.socket.remoteAddress || '?';

  function guard(req, url) {
    if(auth.unavailable)return [503,'The sign-in configuration could not be read. Repair it locally before using Apiary.'];
    // Stops other websites (CSRF) and DNS-rebinding from driving a local agent runner.
    const remoteCheck=checkPreviewRequest(PREVIEW_ACCESS,req,auth.exists);
    if(remoteCheck)return remoteCheck;
    const hostName = (req.headers.host || '').replace(/:\d+$/, '');
    // A bare IP address cannot be used for DNS rebinding, so with a token set it is safe to accept (LAN use).
    const ipHost = /^(\d{1,3}\.){3}\d{1,3}$/.test(hostName) || /^\[[0-9a-fA-F:]+\]$/.test(hostName);
    if (!LOOPBACK.has(hostName) && !EXTRA_HOSTS.has(hostName) && !(PREVIEW_ACCESS?.mode==='fqdn'&&PREVIEW_ACCESS.fqdn===hostName.toLowerCase()) && !((TOKEN || auth.exists) && ipHost)) return [403, (TOKEN || auth.exists) ? 'Host not allowed. Use the server\'s IP address, or set APIARY_ALLOWED_HOSTS=<name>' : 'Host not allowed. To open Apiary from another device, start it with: apiary start --lan'];
    if (req.headers.origin) {
      let o; try { o = new URL(req.headers.origin); } catch { return [403, 'Bad origin']; }
      if (!previewOriginMatches(PREVIEW_ACCESS,req,o)) return [403, 'Cross-origin request blocked'];
    }
    if (TOKEN || auth.exists) {
      const cookies = req.headers.cookie || '';
      const pick = (n) => { const v = new RegExp(`(?:^|;\\s*)${n}=([^;]+)`).exec(cookies)?.[1]; try { return v && decodeURIComponent(v); } catch { return ''; } };
      const given = req.headers['x-apiary-token'] || url.searchParams.get('token') || pick('apiary_token');
      const okToken = !!TOKEN && sameToken(given);
      const okSession = auth.exists && auth.validCookie(pick(COOKIE));
      if (!okToken && !okSession && !OPEN.has(url.pathname)) return [401, auth.exists ? 'Sign in required' : 'Token required'];
    }
    const upload = url.pathname === '/api/import' && /^application\/(gzip|x-gzip|octet-stream)/.test(req.headers['content-type'] || '') && req.headers['x-apiary-import'] === '1';
    if (['POST', 'PUT', 'DELETE'].includes(req.method) && !upload && !(req.headers['content-type'] || '').startsWith('application/json')) {
      return [415, 'Use application/json'];
    }
    return null;
  }

  // Updates: an install waits, without starting anything new, until the work already running has finished.
  const unavailableUpdate = preview
    ? 'Managed installations use a pinned offline upgrade with a database backup.'
    : 'Updates are not available here.';
  const startUpdate = () => {
    if (!updater) return;
    engine.holdNewWork(true); updater.s.queued = false; updater.s.busy = 0;
    updater.install().then(() => { updater.markRestarting(); setTimeout(()=>{restart();engine.holdNewWork(false);},1800); }).catch((e) => {
      if(updater.s.state==='ready')engine.holdNewWork(false);
      console.error('Update failed:', e.message);
    });
  };
  const runQueuedUpdate = () => {
    if (!updater || !updater.s.queued || updater.s.state === 'installing') return;
    // Nothing is running any more: say so, and wait for the person to press Update now! (new work stays on hold until then).
    const b = engine.busy(); updater.s.busy = b.total;
  };
  if (updater) {
    engine.on('event', runQueuedUpdate);
    setInterval(runQueuedUpdate, 5000).unref();
  }
  const server=http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    try {
      // The approval bridge that a safe-mode Claude run starts. Only this machine may call it, and only with that run's one-time token.
      if (url.pathname === '/api/approval-bridge' && req.method === 'POST') {
        const from = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
        const auth = req.headers.authorization || '';
        if (!(from === '127.0.0.1' || from === '::1') || !auth.startsWith('Bearer ')) return json(res, 403, { error: 'Not allowed' });
        return json(res, 200, await engine.requestCommandApproval(auth.slice(7), await readBody(req)));
      }
      const bad = guard(req, url);
      if (bad && bad[0] === 401 && auth.exists && req.method === 'GET' && (req.headers.accept || '').includes('text/html')) {
        res.writeHead(302, { location: '/login', 'cache-control': 'no-store' });
        return res.end();
      }
      if (bad && bad[0] === 401 && req.method === 'GET' && (req.headers.accept || '').includes('text/html')) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Apiary</title><body style="font:16px system-ui;max-width:34em;margin:15vh auto;padding:0 1em"><h1>Apiary needs its access link</h1><p>This Apiary is protected. Open the full link printed in the terminal where it was started (it ends with <code>/?token=…</code>), or run <code>apiary token</code> on that machine.</p>');
      }
      if (bad) return json(res, bad[0], { error: bad[1] });
      if (TOKEN && sameToken(url.searchParams.get('token')) && req.method === 'GET' && url.pathname === '/') {
        // Remember the token in a cookie, then drop it from the address bar (history, screenshots, shoulder-surfing).
        res.writeHead(302, { location: '/', 'cache-control': 'no-store', 'set-cookie': `apiary_token=${encodeURIComponent(TOKEN)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${req.socket.encrypted ? '; Secure' : ''}` });
        return res.end();
      }
      if(req.method==='GET'&&['/api/tasks','/api/state','/api/dashboard','/api/dependencies','/api/work','/api/refs'].includes(url.pathname))await projectBoard();
      else if(req.method==='GET'&&/^\/api\/tasks\/[\w-]+$/.test(url.pathname)){const t=engine.tasks.all[url.pathname.split('/').pop()];if(t?.postgresLink)await projectTask(t);}
      const m = (re) => re.exec(url.pathname);
      let r;

      // ----- sign-in -----
      if (req.method === 'GET' && url.pathname === '/login') { url.pathname = '/login.html'; }
      if (req.method === 'POST' && url.pathname === '/api/login') {
        if (!auth.exists) return json(res, 400, { error: 'No account has been created yet.' });
        const b = await readBody(req);
        let value;
        try { value = await auth.login(b.username, b.password, ipOf(req)); } catch (e) { engine.audit.add('signin', { actor: String(b.username || '?').slice(0, 40), action: 'failed sign-in', detail: ipOf(req) }); throw e; }
        engine.audit.add('signin', { actor: auth.username, action: 'signed in', detail: ipOf(req) });
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}` });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (req.method === 'POST' && url.pathname === '/api/logout') {
        const raw = /(?:^|;\s*)apiary_session=([^;]+)/.exec(req.headers.cookie || '')?.[1];
        let session; try { session = decodeURIComponent(raw || ''); } catch { session = ''; }
        auth.revokeSessions(session);
        engine.audit.add('signin', { actor: auth.username || 'You', action: 'signed out', detail: ipOf(req) });
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': [`${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure(req) ? '; Secure' : ''}`, `apiary_token=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0${secure(req) ? '; Secure' : ''}`] });
        return res.end(JSON.stringify({ ok: true }));
      }
      if (url.pathname === '/api/account') {
        const info = () => ({ exists: auth.exists, username: auth.username, secure: secure(req) || LOOPBACK.has((req.headers.host || '').replace(/:\d+$/, '')) });
        if (req.method === 'GET') return json(res, 200, info());
        const b = await readBody(req);
        // changing or removing needs the current password, so a borrowed open window is not enough
        if (auth.exists && !(await auth.verifyThrottled(b.current, ipOf(req)))) { await new Promise((r) => setTimeout(r, 800)); return json(res, 403, { error: 'The current password is not right.' }); }
        if (req.method === 'POST') {
          await auth.set(b.username || auth.username, b.password);
          const value = auth.cookie();
          res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store', 'set-cookie': `${COOKIE}=${encodeURIComponent(value)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secure(req) ? '; Secure' : ''}` });
          return res.end(JSON.stringify(info()));
        }
        if (req.method === 'DELETE') { if(PREVIEW_ACCESS&&PREVIEW_ACCESS.mode!=='local')return json(res,409,{error:'Disable remote access before removing the web login'}); await auth.remove(); return json(res, 200, info()); }
      }

      if (req.method === 'GET' && !url.pathname.startsWith('/api/')) {
        let dec; try { dec = decodeURIComponent(url.pathname); } catch { return json(res, 400, { error: 'Bad address' }); }
        const rel = url.pathname === '/' ? 'index.html' : dec.replace(/^\/+/, '');
        const file = path.resolve(PUBLIC, rel);
        if (!file.startsWith(PUBLIC + path.sep)) return json(res, 403, { error: 'Forbidden' });
        let body; try { body = readFileSync(file); } catch { return json(res, 404, { error: 'Not found' }); }
        const headers = { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' };
        // Stamp the files with the version and a fingerprint of their content, so a proxy or browser that keeps old copies fetches the new ones after any change.
        const ext = path.extname(file);
        if (ext === '.html') body = Buffer.from(body.toString('utf8').replace(/(href|src)="\/(style|themes|theme|app|login|preview)\.(css|js)"/g, `$1="/$2.$3?v=${ASSET_STAMP}"`));
        // Every module app.js imports gets the stamp too: a proxy that ignores no-cache (Beta 1 D-6, Cloudflare) kept an old managed-task.js.
        else if (path.basename(file) === 'app.js') body = Buffer.from(body.toString('utf8').replace(/from '\.\/([\w-]+\.js)'/g, `from './$1?v=${ASSET_STAMP}'`));
        res.writeHead(200, headers);
        return res.end(body);
      }
      if (req.method === 'GET' && url.pathname === '/api/state') {
        const ns = engine.unifiLog?.summary?.(); const netsec = { on: !!engine.netLog?.listening, threats24h: ns ? (ns.byKind['threat-blocked'] || 0) + (ns.byKind['threat-detected'] || 0) + (ns.byKind['port-scan'] || 0) + (ns.byKind['admin-login-failed'] || 0) : 0 };
        return json(res, 200, { netsec, previewEnabled: !!preview, recur: engine.recur, handover: engine.handoverOn, modelAuto: engine.modelAutoOn, agents: Object.values(engine.agents), providers: engine.available, limits: engine.limits, checkEvidence: engine.checkEvidence, fixFirst: engine.fixFirst, defs: Object.values(engine.defs), teams: Object.values(engine.teams), memory: { enabled: engine.memoryEnabled, count: engine.memory.items.length }, account: { exists: auth.exists, username: auth.username }, approvals: engine.approvals(), approvalsDefault: engine.approvalsDefault, reviewWork: engine.reviewWork, onboardingDone: engine.onboardingDone, defaultProvider: engine.defaultProvider, orgDone: engine.orgDone, meeting: engine.meeting, autoUpdate: engine.autoUpdate, updateCheck: engine.updateCheck, plainEnglish: engine.plainEnglish, imageKeepDays: engine.imageKeepDays, vault: { exists: engine.vault.exists, unlocked: engine.vault.unlocked, auto: engine.vault.auto }, update: updater ? updater.status : { state: 'unsupported', error: unavailableUpdate }, tasks: engine.tasks.counts(), health: engine.health.summary, runbookDrafts: engine.runbooks.draftCount, usageLimits: engine.usage.limits, version: VERSION });
      }
      if (url.pathname === '/api/settings') {
        if (req.method === 'GET') return json(res, 200, { limits: engine.limits, reviewWork: engine.reviewWork, checkEvidence: engine.checkEvidence, fixFirst: engine.fixFirst, approvalsDefault: engine.approvalsDefault, onboardingDone: engine.onboardingDone, defaultProvider: engine.defaultProvider, orgDone: engine.orgDone, meeting: engine.meeting, autoUpdate: engine.autoUpdate, updateCheck: engine.updateCheck, plainEnglish: engine.plainEnglish, imageKeepDays: engine.imageKeepDays, recur: engine.recur });
        if (req.method === 'PUT') {
          const b = await readBody(req);
          const limits = engine.setLimits(b.limits || {});
          if (b.approvalsDefault !== undefined) engine.setApprovalsDefault(b.approvalsDefault);
          if (b.reviewWork !== undefined) engine.setReviewWork(b.reviewWork);
          if (b.checkEvidence !== undefined) engine.setCheckEvidence(b.checkEvidence);
          if (b.fixFirst !== undefined) engine.setFixFirst(b.fixFirst);
          if (b.memory !== undefined) engine.setMemoryEnabled(b.memory);
          if (b.imageKeepDays !== undefined) engine.setImageKeepDays(b.imageKeepDays);
          engine.setSettings(b);
          return json(res, 200, { limits, checkEvidence: engine.checkEvidence, fixFirst: engine.fixFirst, approvalsDefault: engine.approvalsDefault, onboardingDone: engine.onboardingDone, defaultProvider: engine.defaultProvider, orgDone: engine.orgDone, meeting: engine.meeting, autoUpdate: engine.autoUpdate, updateCheck: engine.updateCheck, plainEnglish: engine.plainEnglish, imageKeepDays: engine.imageKeepDays, recur: engine.recur });
        }
      }
      // ----- task board -----
      if (url.pathname === '/api/stuck' && req.method === 'GET') return json(res, 200, engine.stuckReport());
      if (url.pathname === '/api/stuck/summary' && req.method === 'GET') return json(res, 200, { text: engine.stuckSummary() });
      if (url.pathname === '/api/library' && req.method === 'GET') return json(res, 200, engine.library());
      { const gm = /^\/api\/guides\/([a-z0-9-]{1,60})$/.exec(url.pathname); if (gm && req.method === 'GET') return json(res, 200, readGuide(gm[1])); }
      { // a Library icon is fetched live from the public internet the first time, then the kept copy is used for good
        const ic = /^\/api\/library\/icon\/([a-z0-9]+)$/.exec(url.pathname);
        if (ic && req.method === 'GET') {
          const svg = await engine.icon(ic[1]);
          if (!svg) { res.writeHead(404, { 'cache-control': 'no-store' }); res.end(); return; }
          res.writeHead(200, { 'content-type': 'image/svg+xml', 'cache-control': 'private, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'x-content-type-options': 'nosniff' }); res.end(svg); return;
        }
      }
      { const la = /^\/api\/library\/([a-z0-9]+)\/add$/.exec(url.pathname); if (la && req.method === 'POST') return json(res, 201, engine.addFromLibrary(la[1], await readBody(req))); }
      if (url.pathname === '/api/images' && req.method === 'POST') return json(res, 201, engine.images.save(await readBody(req, 12e6)));
      if (req.method === 'GET' && (r = m(/^\/api\/images\/(img-[a-f0-9]{16})$/))) {
        const im = engine.images.read(r[1]); if (!im) throw Object.assign(new Error('No such picture'), { status: 404 });
        res.writeHead(200, { 'content-type': im.mime, 'content-length': im.buf.length, 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'", 'cache-control': 'private, max-age=86400' });
        return res.end(im.buf);
      }
      if (url.pathname === '/api/attachments' && req.method === 'POST') return json(res, 201, engine.images.saveFile(await readBody(req, 12e6)));
      if (req.method === 'GET' && (r = m(/^\/api\/attachments\/(file-[a-f0-9]{16})$/))) {
        const file = engine.images.find(r[1]);
        if (!file) return json(res, 404, { error: 'This attachment is no longer available.' });
        const bytes = readFileSync(file.path);
        res.writeHead(200, {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${file.name.replace(/[^\w .()-]/g, '_')}"`,
          'content-length': bytes.length,
          'cache-control': 'no-store',
          'content-security-policy': "default-src 'none'; sandbox",
          'x-content-type-options': 'nosniff',
        });
        return res.end(bytes);
      }
      if (url.pathname === '/api/refs' && req.method === 'GET') return json(res, 200, { refs: engine.refs(), ips: engine.infraIps() });
      if (url.pathname.startsWith('/api/preview/')) {
        if (!preview) return json(res,404,{error:'PostgreSQL preview disabled'});
        const operation=url.pathname.slice('/api/preview/'.length);
        if (operation==='health' && req.method==='GET') return json(res,200,await preview.dispatch(operation));
        if(operation==='project'&&req.method==='GET')return json(res,200,{result:await verifiedProject(url.searchParams.get('project'))});
        if (req.method==='GET' && operation==='agents') {const id=url.searchParams.get('board');return json(res,200,{result:previewWorkers(id?engine.tasks.get(id):null)});}
        if (req.method==='POST' && operation==='board') {
          const b=await readBody(req);
          if(typeof b.legacyTaskId!=='string') return json(res,400,{error:'Choose an existing board task'});
          const t=engine.tasks.get(b.legacyTaskId);
          const settings=engine.store.data.settings;
          const inactiveAncestors=()=>{
            const seen=new Set([t.id]);let current=t;
            while(current.parent){
              const parent=engine.tasks.all[current.parent];
              if(!parent||seen.has(parent.id)||parent.project!==t.project||parent.postgresLink||parent.autoStart||!['todo','backburner'].includes(parent.status))return false;
              seen.add(parent.id);current=parent;
            }
            return true;
          };
          const eligible=()=>engine.tasks.all[t.id]===t&&!t.autoStart&&['todo','backburner'].includes(t.status)&&t.source==='human'&&!t.ref&&!t.images?.length&&(!t.project||previewWorkers(t).length>0)&&inactiveAncestors();
          if(!t.postgresLink){
            if(!eligible())return json(res,409,{error:'Managed preview requires a not-started human task with not-started ancestors in an open project, with automatic start off and no image or ticket attachments'});
            if(!settings.previewNamespace)settings.previewNamespace=randomBytes(16).toString('hex');
            const namespace=settings.previewNamespace+':managed-v2';
            const projectKey=t.project||null;
            const link=await preview.dispatch('boardRef',{namespace,legacyTaskId:t.id,projectKey});
            if(!t.postgresLink){
              if(!eligible()||(t.project||null)!==projectKey)return json(res,409,{error:'Source task changed; reopen it'});
              const dependencies=engine.tasks.waitsFor(t).map(id=>engine.tasks.all[id]);
              if(dependencies.some(d=>!d?.postgresLink||d.postgresLink.organisationId!==link.organisationId||d.postgresStatus==='pending'))
                return json(res,409,{error:'Enable PostgreSQL management on all prerequisites first. Older separately managed tasks are not supported as prerequisites.'});
              t.postgresLink=link;t.postgresStatus='pending';
              t.postgresNamespace=namespace;
              t.postgresProjectKey=projectKey;
              t.postgresProjectName=projectKey?engine.agents[projectKey].name:'Preview';
              t.postgresPrerequisites=dependencies.map(d=>d.postgresLink.taskId).sort();
              t.postgresSnapshot=[t.code+' '+t.title,t.notes].filter(Boolean).join('\n\n');
            }
          }
          // Guard and immutable prerequisite list must survive before the DB record is executable.
          engine.store.flush();
          if(t.postgresStatus==='pending'&&t.recurrenceOccurrence)return json(res,409,{error:'Recurring task is awaiting scheduler reconciliation'});
          if(t.postgresStatus==='pending'){
            await preview.dispatch('seedBoard',{namespace:t.postgresNamespace||settings.previewNamespace+':managed-v1',legacyTaskId:t.id,title:t.postgresSnapshot,prerequisiteIds:t.postgresPrerequisites||[],projectKey:t.postgresProjectKey||null,projectName:t.postgresProjectName});
          }
          const state=await projectTask(t);
          if(!state)return json(res,503,{error:'Managed task initialization incomplete; reopen to retry'});
          return json(res,200,{result:{link:t.postgresLink,state,sourceCode:t.code,preferredAgent:t.assignee?.id||null}});
        }
        if(req.method==='POST'&&['recurrenceStatus','createRecurrence','setRecurrenceEnabled','closeFailedOccurrence'].includes(operation)){
          const b=await readBody(req);
          const t=managed(b);
          if(!t||b.organisationId!==t.postgresLink.organisationId||!t.postgresNamespace?.endsWith(':managed-v2')||t.recurrenceOccurrence)return json(res,404,{error:'Recurring task template not found'});
          const link=t.postgresLink,organisationId=link.organisationId;
          const rules=await preview.dispatch('listRecurrences',{organisationId});
          const rule=rules.find(r=>r.id===link.taskId&&r.template_task_id===link.taskId);
          if(operation==='recurrenceStatus'){
            const state=await projectTask(t);
            const {workerIdentity}=await import('../db/preview.mjs');
            const selected=rule&&previewWorkers(t).find(w=>workerIdentity(organisationId,w.id)===rule.worker_id);
            const eligible=state?.task?.status==='done'&&!state.task.artifact_contract&&!t.parent&&!t.postgresPrerequisites?.length&&!engine.tasks.children(t).length;
            const occurrences=rule?await preview.dispatch('listOccurrences',{organisationId,id:rule.id}):[];
            return json(res,200,{result:{eligible:!!eligible,rule:rule?{...rule,workerLabel:selected?.label||'Unavailable worker',workerAvailable:!!selected}:null,occurrences:occurrences.map(o=>({...o,boardId:o.linked_task_id?managed({taskId:o.linked_task_id})?.id||null:null}))}});
          }
          if(operation==='createRecurrence'){
            const state=await projectTask(t);
            if(rule||state?.task?.status!=='done'||state.task.artifact_contract||t.parent||t.postgresPrerequisites?.length||engine.tasks.children(t).length)return json(res,409,{error:'Use an independently verified standalone template without an artifact contract or prerequisites; only one rule is allowed'});
            const agent=engine.agents[b.realAgentId];
            if(!agent||agent.retired||!previewWorkers(t).some(a=>a.id===agent.id))return json(res,400,{error:'Choose an authorised worker'});
            let normalized;
            try{const {normalizeRecurrence}=await import('../db/recurrence-calendar.mjs');normalized=normalizeRecurrence(b.rule);}catch(e){return json(res,400,{error:'Choose daily or weekly frequency, valid HH:MM and an explicit IANA timezone'});}
            const workerId=await preview.dispatch('workerRef',{...link,realAgentId:agent.id,name:agent.name});
            const result=await preview.dispatch('createRecurrence',{organisationId,id:link.taskId,templateTaskId:link.taskId,workerId,rule:normalized});
            if(!result)return json(res,409,{error:'Recurrence already exists or template is no longer eligible'});
            engine.emit('event',{type:'task',taskId:t.id});
            return json(res,200,{result});
          }
          if(operation==='closeFailedOccurrence'){
            if(!rule||!canonicalUuid(b.occurrenceId))return json(res,400,{error:'Choose an existing occurrence'});
            if(activePreviewTasks.has(b.occurrenceId))return json(res,409,{error:'Wait for the local worker to exit before closing this occurrence'});
            const closed=await preview.dispatch(operation,{organisationId,recurrenceId:rule.id,id:b.occurrenceId});
            if(!closed)return json(res,409,{error:'Only failed, interrupted or cancelled occurrences without pending work can be closed'});
            const occurrenceTask=managed({taskId:b.occurrenceId});
            if(occurrenceTask)await projectTask(occurrenceTask);
            engine.emit('event',{type:'task',taskId:t.id});
            return json(res,200,{result:closed});
          }
          if(!rule||typeof b.enabled!=='boolean')return json(res,400,{error:'Choose an existing recurrence and explicit enabled state'});
          if(b.enabled){
            const {workerIdentity}=await import('../db/preview.mjs');
            if(!previewWorkers(t).some(a=>workerIdentity(organisationId,a.id)===rule.worker_id))return json(res,409,{error:'The recurring worker is no longer authorised'});
          }
          const result=await preview.dispatch('setRecurrenceEnabled',{organisationId,id:rule.id,enabled:b.enabled});
          engine.emit('event',{type:'task',taskId:t.id});
          return json(res,200,{result});
        }
        if(req.method==='POST'&&operation==='run'){
          const body=await readBody(req);
          if(body.background!==true)return await runPreview(body,(status,data)=>json(res,status,data));
          // Errors before the claim still come back as usual; after it, only the 202.
          let sent=false;const send=(status,data)=>{if(sent)return;sent=true;json(res,status,data);};
          return await runPreview(body,send,null,{started:(state)=>send(202,{result:state,started:true})});
        }
        if(req.method==='POST'&&['artifactContract','schedule','reschedule','listSchedules','cancelSchedule','approveDelegation'].includes(operation)){
          const b=await readBody(req);
          const t=managed(b);
          if(!t||b.organisationId!==t.postgresLink.organisationId)return json(res,404,{error:'Managed task not found'});
          const link=t.postgresLink;
          if(operation==='approveDelegation'){
            const state=await projectTask(t);
            const attempt=state?.attempts?.[0];
            const proposal=state?.evidence?.find(e=>e.attempt_id===attempt?.id&&e.kind==='managed-delegation')?.payload;
            if(!proposal||b.id!==attempt.id||!t.project)return json(res,409,{error:'No current agent delegation proposal'});
            const target=managed({taskId:proposal.targetTaskId});
            const delegate=engine.agents[proposal.targetRealAgentId];
            if(!target||target.project!==t.project||target.postgresLink.organisationId!==link.organisationId||!delegate||delegate.retired||!previewWorkers(target).some(a=>a.id===delegate.id))return json(res,409,{error:'Delegation target or worker is no longer authorised'});
            const result=await preview.dispatch(operation,{...link,id:attempt.id,targetTaskId:proposal.targetTaskId,targetWorkerId:proposal.targetWorkerId});
            if(result){engine.emit('event',{type:'task',taskId:t.id});engine.emit('event',{type:'task',taskId:target.id});}
            return json(res,200,{result});
          }
          if(operation==='listSchedules')return json(res,200,{result:await preview.dispatch(operation,link)});
          if(operation==='reschedule'){
            if(!canonicalUuid(b.id)||typeof b.expectedDueAt!=='string'||typeof b.dueAt!=='string'||!Number.isFinite(Date.parse(b.expectedDueAt))||!Number.isFinite(Date.parse(b.dueAt))||!/(Z|[+-]\d\d:\d\d)$/i.test(b.expectedDueAt)||!/(Z|[+-]\d\d:\d\d)$/i.test(b.dueAt)||Date.parse(b.dueAt)<=Date.now())return json(res,400,{error:'Choose a valid future execution time and current schedule'});
            const result=await preview.dispatch('reschedule',{...link,id:b.id,expectedDueAt:b.expectedDueAt,dueAt:b.dueAt});
            if(!result)return json(res,409,{error:'Schedule changed or is no longer queued; refresh before retrying'});
            engine.emit('event',{type:'task',taskId:t.id});
            return json(res,200,{result});
          }
          if(operation==='cancelSchedule'){
            const history=await preview.dispatch('listSchedules',link);
            if(!history.some(s=>s.id===b.id))return json(res,404,{error:'Schedule not found'});
            const result=await preview.dispatch(operation,{...link,id:b.id});
            if(result)engine.emit('event',{type:'task',taskId:t.id});
            return json(res,200,{result});
          }
          const agent=engine.agents[b.realAgentId];
          if(!agent||agent.retired||!previewWorkers(t).some(a=>a.id===agent.id))return json(res,400,{error:'Choose an authorised project worker'});
          const workerId=await preview.dispatch('workerRef',{...link,realAgentId:agent.id,name:agent.name});
          if(operation==='artifactContract'){
            if(typeof agent.cwd!=='string'||!path.isAbsolute(agent.cwd))return json(res,400,{error:'Worker requires a local workspace'});
            const workspace=await realpath(agent.cwd).catch(()=>null);
            if(!workspace||workspace===path.parse(workspace).root)return json(res,400,{error:'Invalid worker workspace'});
            const contract={workerId,workspace,relativePath:b.relativePath,expectedSha256:typeof b.expectedSha256==='string'?b.expectedSha256.toLowerCase():''};
            const result=await preview.dispatch(operation,{...link,contract});
            if(result)engine.emit('event',{type:'task',taskId:t.id});
            return json(res,200,{result});
          }
          const dueAt=b.dueAt;
          if(typeof dueAt!=='string'||!Number.isFinite(Date.parse(dueAt))||Date.parse(dueAt)<=Date.now())return json(res,400,{error:'Choose a future execution time'});
          const result=await preview.dispatch('schedule',{...link,workerId,dueAt,retryReview:b.retryReview??null});
          if(result)engine.emit('event',{type:'task',taskId:t.id});
          return json(res,200,{result});
        }
        if (req.method==='POST' && ['seed','claim','renew','evidence','finish','verify','status','recover'].includes(operation)) {
          try {
            let b=await readBody(req);
            if(operation!=='seed'&&(!canonicalUuid(b.organisationId)||!canonicalUuid(b.taskId)))return json(res,400,{error:'Invalid task identity'});
            const linked=managed(b);
            if(!linked&&managedOrganisation(b))return json(res,409,{error:'Task identity mismatch'});
            if(linked){
              if(b.organisationId!==linked.postgresLink.organisationId||b.taskId!==linked.postgresLink.taskId)return json(res,409,{error:'Task identity mismatch'});
              if(!['status','verify','recover'].includes(operation))return json(res,409,{error:'Manual execution is disabled for managed tasks'});
              if(operation==='status')return json(res,200,{result:await projectTask(linked)});
              if(operation==='recover'){
                if(activePreviewTasks.has(linked.postgresLink.taskId))return json(res,409,{error:'The local worker is still active; stop it and wait for execution to exit before recovery'});
                const result=await preview.dispatch('recover',linked.postgresLink);
                await projectTask(linked);
                return json(res,200,{result});
              }
              const state=await projectTask(linked);
              if(!state||!state.evidence.some(e=>e.attempt_id===b.id&&e.kind==='agent-report'))return json(res,409,{error:'A real execution report is required for review'});
              b={...linked.postgresLink,id:b.id,accepted:b.accepted,rationale:b.rationale};
              const result=await preview.dispatch('verify',b);
              await projectTask(linked);
              return json(res,200,{result});
            }
            // Keep the diagnostic endpoint separate from the server-owned
            // attempt completion envelope and renewal interval.
            const { evidence, leaseMs, ...input }=b;
            return json(res,200,{result:await preview.dispatch(operation,input)});
          }
          catch(e){ return json(res,e.status||400,{error:'Preview operation failed'}); }
        }
        return json(res,404,{error:'Unknown preview operation'});
      }
      if (url.pathname === '/api/tasks' && req.method === 'GET') return json(res, 200, { tasks: engine.tasksView(), counts: engine.tasks.counts() });
      if ((r = m(/^\/api\/tasks\/([\w-]+)\/cancel$/)) && req.method === 'POST') return json(res, 200, engine.cancelTask(r[1]));
      if (url.pathname === '/api/tasks' && req.method === 'POST') return json(res, 201, engine.createTask(await readBody(req)));
      if (req.method === 'GET' && url.pathname === '/api/tasks/agents') return json(res, 200, engine.assignable());
      if (req.method === 'POST' && (r = m(/^\/api\/tasks\/([\w-]+)\/start$/))) return json(res, 202, engine.startTask(r[1]));
      if (req.method === 'GET' && url.pathname === '/api/work') return json(res, 200, engine.workNow());
      if (req.method === 'GET' && url.pathname === '/api/dependencies') return json(res, 200, engine.dependencyGraph());
      if (req.method === 'GET' && (r = m(/^\/api\/tasks\/([\w-]+)\/messages$/))) {
        const t = engine.tasks.get(r[1]), room = engine._roomOfTask(t);
        if (room) return json(res, 200, engine.roomMessages(room));
        const who = t.assignee && engine.agents[t.assignee.id]; return json(res, 200, who ? engine.messagePage(who.id, { limit: 5000 }).messages : []);
      }
      if ((r = m(/^\/api\/tasks\/([\w-]+)$/))) {
        if (req.method === 'GET') { const t = engine.tasksView().find((x) => x.id === r[1]); if (!t) throw Object.assign(new Error('No such task'), { status: 404 }); return json(res, 200, t); }
        if (req.method === 'PUT') return json(res, 200, engine.updateTask(r[1], await readBody(req)));
        if (req.method === 'DELETE') { engine.tasks.remove(r[1]); return json(res, 200, { ok: true }); }
      }
      // ----- usage -----
      // ----- install the AI tools (Claude Code, Codex) from inside Apiary -----
      if (url.pathname === '/api/tools' && req.method === 'GET') { const have = engine.toolInstaller.installed(); return json(res, 200, { installed: have, anyAI: engine.available.some((p) => p.id !== 'mock'), install: engine.toolInstaller.status }); }
      if (url.pathname === '/api/tools/install' && req.method === 'POST') { const b = await readBody(req); return json(res, 202, engine.toolInstaller.start(Array.isArray(b.tools) ? b.tools : [])); }
      if (url.pathname === '/api/provider-usage' && req.method === 'GET') { const v = engine.limitsView(); if (v.pending.length) engine.refreshLimits().catch(() => {}); return json(res, 200, v); }
      if (url.pathname === '/api/provider-usage/refresh' && req.method === 'POST') { const b = await readBody(req); await engine.refreshLimits(b.id || null, true); return json(res, 200, engine.limitsView()); }
      if (url.pathname === '/api/dashboard' && req.method === 'GET') return json(res, 200, engine.dashboard());
      if (url.pathname === '/api/usage' && req.method === 'GET') return json(res, 200, engine.usage.summary(Number(url.searchParams.get('days')) || 14));
      if (url.pathname === '/api/usage/breakdown' && req.method === 'GET') return json(res, 200, engine.usage.breakdown(Number(url.searchParams.get('days')) || 7));
      if (url.pathname === '/api/usage/limits' && req.method === 'PUT') { engine.usage.setLimits((await readBody(req)).limits || {}); return json(res, 200, engine.usage.summary()); }
      // ----- repositories -----
      if (url.pathname === '/api/repos' && req.method === 'GET') return json(res, 200, engine.repos.list);
      if (url.pathname === '/api/repos' && req.method === 'POST') return json(res, 201, await engine.repos.add(await readBody(req)));
      if ((r = m(/^\/api\/repos\/([\w-]+)$/))) {
        if (req.method === 'PUT') return json(res, 200, engine.repos.update(r[1], await readBody(req)));
        if (req.method === 'DELETE') { engine.repos.remove(r[1]); return json(res, 200, { ok: true }); }
      }
      if ((r = m(/^\/api\/repos\/([\w-]+)\/sync$/)) && req.method === 'POST') return json(res, 200, await engine.repos.sync(r[1]));
      // ----- support tickets -----
      if (url.pathname === '/api/tickets' && req.method === 'GET') return json(res, 200, { tickets: engine.tickets.list.map((t) => ({ ...t, live: engine.ticketLive(t) })), handler: engine.ticketHandler({})?.name || null });
      if (url.pathname === '/api/tickets' && req.method === 'POST') {
        const b = await readBody(req), t = engine.tickets.add({ title: b.title, description: b.description, priority: b.priority, assignee: b.assignee || null });
        if (b.run !== false) { const j = await engine.runTicket(t.id).catch((e) => { engine.tickets.comment(t.id, 'Apiary', e.message, 'error'); return null; }); j?.done.catch(() => {}); }
        return json(res, 201, engine.tickets.get(t.id));
      }
      if ((r = m(/^\/api\/tickets\/([\w-]+)$/))) {
        if (req.method === 'PUT') return json(res, 200, engine.tickets.update(r[1], await readBody(req)));
        if (req.method === 'DELETE') { engine.tickets.remove(r[1]); return json(res, 200, { ok: true }); }
      }
      if ((r = m(/^\/api\/tickets\/([\w-]+)\/comment$/)) && req.method === 'POST') {
        const b = await readBody(req); engine.tickets.comment(r[1], 'You', b.text, 'human');
        if (b.run !== false) { const j = await engine.runTicket(r[1], b.text); j.done.catch(() => {}); }
        return json(res, 200, engine.tickets.get(r[1]));
      }
      if ((r = m(/^\/api\/tickets\/([\w-]+)\/status$/)) && req.method === 'POST') return json(res, 200, engine.tickets.setStatus(r[1], (await readBody(req)).status));
      // ----- project stages -----
      if ((r = m(/^\/api\/projects\/([\w-]+)\/owner$/)) && req.method === 'PUT') {
        const approval = engine.requestProjectChange(r[1], { agent: (await readBody(req)).agent });
        return approval ? json(res, 202, { approval }) : json(res, 200, { ownerId: engine.ownerOf(engine.agents[r[1]])?.id });
      }
      if ((r = m(/^\/api\/projects\/([\w-]+)\/stage$/)) && req.method === 'PUT') {
        const b=await readBody(req);
        if(['maintenance','closed'].includes(b.stage)&&engine.managedProjectCompletion(r[1])){
          const verified=await verifiedProject(r[1]);
          if(!verified.ready)return json(res,409,{error:verified.reason||'All project tasks and plan steps must be independently verified before completion',verification:verified});
        }
        if (b.stage === 'maintenance') {
          const approval = engine.requestProjectChange(r[1], { maintenance: true, note: b.note });
          if (approval) return json(res, 202, { approval, stage: engine.stageOf(engine.agents[r[1]]) });
        }
        const root=engine.setStage(r[1],b.stage,b.note);
        return json(res,200,{stage:engine.stageOf(root),stageLog:root.stageLog||[]});
      }
      // The legacy transfer/reset routines only cover files, not PostgreSQL.
      // Reject before reading an upload or issuing a destructive reset challenge.
      if(preview&&['/api/export','/api/import','/api/reset'].includes(url.pathname))return json(res,409,{error:'Developer preview uses PostgreSQL. File-only export, import and factory reset are disabled; use a coordinated offline VM/database backup or the confirmed preview reset script.'});
      // ----- export and import: move everything to another computer -----
      if (url.pathname === '/api/export' && req.method === 'GET') {
        const opt = { vault: url.searchParams.get('vault') !== '0', files: url.searchParams.get('files') !== '0', version: VERSION };
        if (url.searchParams.get('info') === '1') return json(res, 200, transfer.exportInfo(engine.store, opt));
        res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="apiary-export-${new Date().toISOString().slice(0, 10)}.tar.gz"` });
        const { done } = transfer.exportTo(engine, res, opt);
        done.catch((e) => { console.error(e.message); res.destroy(); });
        return;
      }
      if (url.pathname === '/api/import' && req.method === 'POST') {
        let pass = ''; try { pass = decodeURIComponent(req.headers['x-vault-passphrase'] || ''); } catch { /* ignore */ }
        const out = await transfer.importFrom(engine, req, { passphrase: pass });
        json(res, 200, { ...out, restarting: true });
        res.on('finish', () => setTimeout(restart, 600));
        return;
      }
      // ----- factory reset: three checks, enforced here and not just in the page -----
      if (url.pathname === '/api/reset') {
        if (req.method === 'POST') {
          const b = await readBody(req);
          if (b.action === 'start') return json(res, 200, resetGate.start());
          if (b.action === 'cancel') { resetGate.cancel(); return json(res, 200, { ok: true }); }
          const out = resetGate.answer(b.id, b.answer);
          if (!out.done) return json(res, 200, out);
          const r = factoryReset(engine, { keepAccount: b.removeAccount !== true });
          if (b.removeAccount === true) auth.data = null;
          json(res, 200, { done: true, ...r, restarting: true });
          res.on('finish', () => setTimeout(restart, 600));
          return;
        }
      }
      // ----- project plans -----
      if ((r = m(/^\/api\/projects\/([\w-]+)\/plan$/))) {
        const root = engine.agents[r[1]]; if (!root) throw Object.assign(new Error('No such project'), { status: 404 });
        if (req.method === 'GET') return json(res, 200, { plan: root.plan || null, stats: engine.planStats(root.plan) });
        if (req.method === 'PUT') return json(res, 200, { plan: engine.editPlan(r[1], await readBody(req)) });
        if (req.method === 'DELETE') { engine.clearPlan(r[1]); return json(res, 200, { ok: true }); }
      }
      if ((r = m(/^\/api\/projects\/([\w-]+)\/plan\/ask$/)) && req.method === 'POST') return json(res, 202, engine.askPlan(r[1], (await readBody(req)).text));
      // ----- model advice -----
      if (url.pathname === '/api/model-match' && req.method === 'GET') return json(res, 200, { agents: engine.matchPlan() });
      if (url.pathname === '/api/model-match' && req.method === 'POST') { const b = await readBody(req); return json(res, 200, engine.matchApply(b.ids)); }
      if (url.pathname === '/api/provider-failover' && req.method === 'GET') return json(res, 200, engine.providerFailoverStatus());
      if (url.pathname === '/api/provider-failover' && req.method === 'POST') return json(res, 200, engine.changeProviderFailover((await readBody(req)) || {}));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/model-advice$/)) && req.method === 'GET') return json(res, 200, engine.adviseModel(r[1]));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/model$/)) && req.method === 'PUT') return json(res, 200, engine.setModel(r[1], (await readBody(req)).model));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/provider$/)) && req.method === 'PUT') return json(res, 200, engine.setProvider(r[1], String((await readBody(req)).provider || '')));
      if (req.method === 'GET' && url.pathname === '/api/approvals') return json(res, 200, engine.approvals());
      if ((r = m(/^\/api\/approvals\/([\w-]+)\/decide$/)) && req.method === 'POST') {
        const body = await readBody(req);
        const approval = engine.store.data.approvals[r[1]];
        let managedVerified = false;
        if (body.decision === 'approve' && approval?.status === 'pending' && approval.kind === 'project-change' && approval.change.maintenance && engine.managedProjectCompletion(approval.projectId)) {
          const verified = await verifiedProject(approval.projectId);
          if (!verified.ready) return json(res, 409, { error: verified.reason || 'All project tasks and plan steps must be independently verified before completion', verification: verified });
          managedVerified = true;
        }
        return json(res, 200, engine.decide(r[1], body, { managedVerified }));
      }
      if (req.method === 'GET' && url.pathname === '/api/connections') {
        return json(res, 200, await Promise.all(CONNECTION_IDS.map((id) => engine.connections.view(id))));
      }
      if ((r = m(/^\/api\/connections\/(\w+)$/)) && req.method === 'PUT') {
        engine.connections.update(r[1], await readBody(req));
        return json(res, 200, await engine.connections.view(r[1]));
      }
      if ((r = m(/^\/api\/connections\/(\w+)\/test$/)) && req.method === 'POST') {
        if (!CONNECTION_IDS.includes(r[1])) throw Object.assign(new Error('Unknown connection'), { status: 404 });
        return json(res, 200, await engine.connections.test(r[1], providers));
      }
      if ((r = m(/^\/api\/connections\/(\w+)\/models$/)) && req.method === 'GET') return json(res, 200, await engine.connections.models(r[1]));
      if (url.pathname === '/api/service') {
        if(preview){const reason='The isolated developer preview uses its guided installer to configure foreground or systemd startup. The normal Apiary service is not managed here.';return req.method==='GET'?json(res,200,{supported:false,reason}):json(res,409,{error:reason});}
        if (req.method === 'GET') return json(res, 200, await service.status());
        if (req.method === 'POST') {
          const b = await readBody(req);
          const lan = HOST !== '127.0.0.1' && HOST !== 'localhost';
          const st = b.enabled ? await service.install({ lan }) : await service.uninstall();
          json(res, 200, st);
          if (b.enabled && b.startNow && process.env.APIARY_NO_EXIT !== '1') {
            // hand over to the service: restart it shortly, after this process has released the port
            setTimeout(() => { engine.store.flush(); engine.memory.flush(); spawn('sh', ['-c', 'sleep 1; systemctl --user restart apiary'], { detached: true, stdio: 'ignore' }).unref(); process.exit(0); }, 400);
          }
          return;
        }
      }
      const aiRoute = /^\/api\/ai-login\/(claude|codex)(?:\/(code))?$/.exec(url.pathname);
      if (aiRoute) {
        const [, prov, sub] = aiRoute;
        if (sub === 'code' && req.method === 'POST') return json(res, 200, engine.aiLogin.submit(prov, (await readBody(req)).code));
        if (!sub && req.method === 'GET') return json(res, 200, engine.aiLogin.status(prov));
        if (!sub && req.method === 'POST') return json(res, 202, engine.aiLogin.start(prov));
        if (!sub && req.method === 'DELETE') return json(res, 200, engine.aiLogin.cancel(prov));
      }
      if (url.pathname === '/api/github/login') {
        if (req.method === 'GET') return json(res, 200, engine.ghLogin.status);
        if (req.method === 'POST') { const st = engine.ghLogin.start(); engine.connections.update('github', { method: 'cli' }); return json(res, 202, st); }
        if (req.method === 'DELETE') return json(res, 200, engine.ghLogin.cancel());
      }
      if (req.method === 'GET' && url.pathname === '/api/github/repos') {
        return json(res, 200, await github.listRepos(engine.connections.get('github'), url.searchParams.get('q') || ''));
      }
      if (req.method === 'GET' && url.pathname === '/api/repomap') {
        const local = localRepos(engine).map(({ id, name, path: p, uses, projects }) => ({ id, name, path: p, uses, projects }));
        let remote = [], remoteError = '';
        const conn = engine.connections.get('github');
        try { remote = (await github.listRepos(conn)).map((x) => ({ name: x.name, private: x.private, description: x.description, defaultBranch: x.defaultBranch })); } catch (e) { remoteError = e.message; }
        return json(res, 200, { local, remote, remoteError });
      }
      if (req.method === 'GET' && url.pathname === '/api/repomap/local') {
        const found = localRepos(engine).find((x) => x.id === url.searchParams.get('id'));
        if (!found) return json(res, 404, { error: 'That repository is not known to Apiary' });
        return json(res, 200, { name: found.name, uses: found.uses, projects: found.projects, ...(await inspectRepo(engine, found.path)) });
      }
      if (req.method === 'POST' && url.pathname === '/api/repomap/local/action') {
        const b = await readBody(req);
        const found = localRepos(engine).find((x) => x.id === b.id);
        if (!found) return json(res, 404, { error: 'That repository is not known to Apiary' });
        const opId = /^[\w-]{6,40}$/.test(String(b.opId || '')) ? b.opId : 'op' + Date.now();
        try {
          const out = await gitPerform({ dir: found.path, repoId: found.id, opId, action: String(b.action || ''), args: b.args || {}, confirmed: b.confirmed === true,
            authArgs: authArgs(engine.connections.get('github') || {}), emit: (ev) => engine.emit('event', ev) });
          engine.audit.add('commit', { actor: 'You', action: `ran a Git action: ${out.title}`, detail: `${found.name}: ${out.ok ? 'done' : 'did not work'}` });
          return json(res, 200, out);
        } catch (e) { return json(res, e.status || 500, { error: e.message }); }
      }
      if (req.method === 'POST' && url.pathname === '/api/repomap/github/action') {
        const b = await readBody(req), conn = engine.connections.get('github');
        const out = await github.act(conn, String(b.repo || ''), String(b.action || ''), b.args || {}, b.confirmed === true);
        engine.audit.add('commit', { actor: 'You', action: `changed ${b.repo} on GitHub: ${b.action}`, detail: out.message });
        return json(res, 200, out);
      }
      if (req.method === 'GET' && url.pathname === '/api/repomap/github') {
        return json(res, 200, await github.overview(engine.connections.get('github'), url.searchParams.get('repo') || ''));
      }
      if (req.method === 'GET' && url.pathname === '/api/github/branches') {
        return json(res, 200, await github.listBranches(engine.connections.get('github'), url.searchParams.get('repo') || ''));
      }
      if (url.pathname === '/api/defs' || (r = m(/^\/api\/defs\/([\w-]+)$/))) {
        if (!r && req.method === 'GET') return json(res, 200, Object.values(engine.defs));
        if (!r && req.method === 'POST') return json(res, 201, engine.saveDef(await readBody(req)));
        if (r && req.method === 'PUT') { if (!engine.defs[r[1]]) throw Object.assign(new Error('No such saved agent'), { status: 404 }); return json(res, 200, engine.saveDef(await readBody(req), r[1])); }
        if (r && req.method === 'DELETE') { engine.removeDef(r[1]); return json(res, 200, { ok: true }); }
      }
      if (url.pathname === '/api/teams' || (r = m(/^\/api\/teams\/([\w-]+)$/))) {
        if (!r && req.method === 'GET') return json(res, 200, Object.values(engine.teams));
        if (!r && req.method === 'POST') return json(res, 201, engine.saveTeam(await readBody(req)));
        if (r && req.method === 'PUT') { if (!engine.teams[r[1]]) throw Object.assign(new Error('No such team'), { status: 404 }); return json(res, 200, engine.saveTeam(await readBody(req), r[1])); }
        if (r && req.method === 'DELETE') { engine.removeTeam(r[1]); return json(res, 200, { ok: true }); }
      }
      if (url.pathname === '/api/memory' && req.method === 'GET') {
        const q = url.searchParams, mem = engine.memory;
        const items = mem.search(q.get('q') || '', { agent: q.get('agent') || undefined, project: q.get('project') || undefined, kind: q.get('kind') || undefined, limit: 300 });
        const keys = [...new Set(mem.items.filter((i) => i.agent).map((i) => i.agent))].sort();
        return json(res, 200, { enabled: engine.memoryEnabled, total: mem.items.length, items, agents: keys });
      }
      if (url.pathname === '/api/memory' && req.method === 'POST') {
        const b = await readBody(req);
        if (!String(b.text || '').trim()) throw Object.assign(new Error('Write what should be remembered'), { status: 400 });
        const scope = ['global', 'project', 'agent'].includes(b.scope) ? b.scope : 'global';
        const ref = b.agentId ? engine.agents[b.agentId] : null;
        if (scope !== 'global' && !ref) throw Object.assign(new Error('Pick an agent or project for this note'), { status: 400 });
        return json(res, 201, engine.memory.add({ kind: 'note', text: b.text, who: 'You', agent: scope === 'agent' ? engine._mkey(ref) : null, project: scope === 'project' ? engine._pkey(ref) : null }));
      }
      if ((r = m(/^\/api\/memory\/preview\/([\w-]+)$/)) && req.method === 'GET') {
        if (!engine.agents[r[1]]) throw Object.assign(new Error('No such agent'), { status: 404 });
        return json(res, 200, { text: engine.memoryPreview(r[1], url.searchParams.get('q') || '') });
      }
      if ((r = m(/^\/api\/memory\/([\w-]+)$/)) && req.method === 'DELETE') {
        if (!engine.memory.remove(r[1])) throw Object.assign(new Error('No such memory'), { status: 404 });
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/chat') return json(res, 200, await engine.general());
      if ((r = m(/^\/api\/projects\/([\w-]+)\/org$/)) && req.method === 'GET') return json(res, 200, engine.org(r[1]));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/files$/)) && req.method === 'GET') return json(res, 200, engine.files(r[1], url.searchParams.get('path') || ''));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/file$/))) {
        const rel = url.searchParams.get('path') || '';
        if (req.method === 'GET') {
          const f = engine.readFile(r[1], rel);
          const buf = readFileSync(f.full);
          const binary = buf.subarray(0, 8000).includes(0);
          if (url.searchParams.get('raw')) {
            res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename="${f.name.replace(/[^\w.-]/g, '_')}"`, 'x-content-type-options': 'nosniff' });
            return res.end(buf);
          }
          if (binary || f.size > 1_000_000) return json(res, 200, { name: f.name, size: f.size, binary: true });
          return json(res, 200, { name: f.name, size: f.size, content: buf.toString('utf8') });
        }
        if (req.method === 'PUT') { const b = await readBody(req); return json(res, 200, engine.writeFile(r[1], rel, b.content)); }
        if (req.method === 'DELETE') { engine.deleteFile(r[1], rel); return json(res, 200, { ok: true }); }
      }
      if (req.method === 'GET' && url.pathname === '/api/name-themes') return json(res, 200, engine.nameThemes());
      if (req.method === 'POST' && url.pathname === '/api/name-themes') return json(res, 200, await engine.namingRound(await readBody(req)));
      if (req.method === 'POST' && url.pathname === '/api/starter-profiles') return json(res, 200, await engine.starterProfiles(await readBody(req)));
      if (req.method === 'POST' && url.pathname === '/api/names/suggest') return json(res, 200, await engine.suggestNames(await readBody(req)));
      if (req.method === 'POST' && url.pathname === '/api/interview') return json(res, 200, await engine.interview(await readBody(req)));
      if (req.method === 'POST' && url.pathname === '/api/org') return json(res, 201, await engine.createOrg(await readBody(req)));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/profile$/))) {
        if (req.method === 'GET') return json(res, 200, engine.profile(r[1]));
        if (req.method === 'PUT') return json(res, 200, engine.setProfile(r[1], await readBody(req)));
      }
      if (req.method === 'GET' && url.pathname === '/api/meetings') {
        const names = { org: 'Organisation' }; for (const a of Object.values(engine.agents)) if (!a.parentId && a.kind !== 'general') names[a.id] = a.name;
        return json(res, 200, orgfiles.listMinutes().map((x) => ({ ...x, scopeName: names[x.scope] || x.scope })).slice(0, 100));
      }
      if ((r = m(/^\/api\/meetings\/([\w-]+)\/(\d{4}-\d{2}-\d{2})$/)) && req.method === 'GET') { let text; try { text = orgfiles.readMinutes(r[1], r[2]); } catch { throw Object.assign(new Error('No such meeting'), { status: 404 }); } return json(res, 200, { text }); }
      if (req.method === 'POST' && url.pathname === '/api/meetings/run') {
        const b = await readBody(req);
        const root = b.projectId ? engine.agents[b.projectId] : await engine.general();
        if (!root || root.parentId) throw Object.assign(new Error('No such project'), { status: 404 });
        if (engine._roster(root).length < 1) throw Object.assign(new Error('A meeting needs at least two people on the team'), { status: 409 });
        engine.runMeeting(root.id).catch((e) => engine._log(root, `! team meeting failed: ${e.message}`));
        return json(res, 202, { started: true });
      }
      // ----- machine usage (top bar) -----
      if (url.pathname === '/api/system' && req.method === 'GET') return json(res, 200, systemSnapshot(path.dirname(engine.store.file)));
      // ----- automatic backups -----
      if (url.pathname === '/api/runbooks' && req.method === 'GET') return json(res, 200, { items: engine.runbooks.list(), drafts: engine.runbooks.draftCount });
      if (url.pathname === '/api/runbooks' && req.method === 'POST') return json(res, 201, engine.runbooks.create(await readBody(req)));
      if ((r = m(/^\/api\/runbooks\/([\w-]+)$/))) {
        if (req.method === 'PUT') return json(res, 200, engine.runbooks.update(r[1], await readBody(req)));
        if (req.method === 'DELETE') { engine.runbooks.remove(r[1]); return json(res, 200, { ok: true }); }
      }
      if (url.pathname === '/api/policy' && req.method === 'GET') return json(res, 200, { rules: engine.policy.view(), kinds: KINDS, actions: ACTIONS });
      if (url.pathname === '/api/policy' && req.method === 'POST') return json(res, 201, engine.policy.add(await readBody(req)));
      if ((r = m(/^\/api\/policy\/([\w-]+)$/)) && req.method === 'DELETE') { engine.policy.remove(r[1]); return json(res, 200, { ok: true }); }
      if (url.pathname === '/api/reports' && req.method === 'GET') return json(res, 200, { config: engine.reports.config, list: engine.reports.list() });
      if (url.pathname === '/api/reports' && req.method === 'PUT') return json(res, 200, { config: engine.reports.setConfig(await readBody(req)), list: engine.reports.list() });
      if (url.pathname === '/api/reports/run' && req.method === 'POST') { await readBody(req); return json(res, 201, await engine.reports.generate({})); }
      if ((r = m(/^\/api\/reports\/([\w-]+)$/)) && req.method === 'GET') return json(res, 200, engine.reports.get(r[1]));
      if (url.pathname === '/api/search' && req.method === 'GET') return json(res, 200, globalSearch(engine, url.searchParams.get('q') || ''));
      if (url.pathname === '/api/templates' && req.method === 'GET') return json(res, 200, engine.templates.list());
      if (url.pathname === '/api/templates' && req.method === 'POST') { const b = await readBody(req); return json(res, 201, engine.templates.save(b.projectId, b)); }
      if ((r = m(/^\/api\/templates\/([\w-]+)(?:\/(start))?$/))) {
        if (req.method === 'PUT' && !r[2]) return json(res, 200, engine.templates.update(r[1], await readBody(req)));
        if (req.method === 'DELETE' && !r[2]) { engine.templates.remove(r[1]); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && r[2]) { const b = await readBody(req); if (!b.provider) throw Object.assign(new Error('provider is required'), { status: 400 }); return json(res, 201, await engine.templates.start(r[1], b)); }
      }
      if (url.pathname === '/api/brief' && req.method === 'GET') return json(res, 200, { settings: briefSettings(engine.store), latest: (engine.store.data.briefs || [])[0] || null, history: (engine.store.data.briefs || []).slice(1, 8).map((b) => ({ at: b.at, date: b.date, headline: b.headline })) });
      if (url.pathname === '/api/brief' && req.method === 'PUT') { const st = setBrief(engine, await readBody(req)); engine.audit.add('system', { actor: 'You', action: 'changed the morning brief settings', detail: st.enabled ? `on, ${st.time}${st.telegram ? ', Telegram' : ''}` : 'off' }); return json(res, 200, st); }
      if (url.pathname === '/api/brief/run' && req.method === 'POST') { await readBody(req); return json(res, 200, await deliverBrief(engine, Date.now(), false)); }
      if (url.pathname === '/api/telegram' && req.method === 'GET') return json(res, 200, { config: engine.telegram.config, status: engine.telegram.status });
      if (url.pathname === '/api/telegram' && req.method === 'PUT') { const status = engine.telegram.setConfig(await readBody(req)); engine.audit.add('system', { actor: 'You', action: 'changed Telegram alert settings' }); return json(res, 200, { config: engine.telegram.config, status }); }
      if (url.pathname === '/api/telegram/test' && req.method === 'POST') { await readBody(req); return json(res, 200, await engine.telegram.test()); }
      if (url.pathname === '/api/telegram/link' && req.method === 'POST') { await readBody(req); return json(res, 200, engine.telegram.startLink()); }
      if (url.pathname === '/api/telegram/unlink' && req.method === 'POST') { await readBody(req); return json(res, 200, engine.telegram.unlink()); }
      if (url.pathname === '/api/health' && req.method === 'GET') return json(res, 200, { ...engine.health.state, count: engine.health.count, snoozed: engine.health.snoozedCount });
      if (url.pathname === '/api/health/snooze' && req.method === 'POST') { const b = await readBody(req); if (!b.id) return json(res, 400, { error: 'Say which suggestion to hide.' }); engine.health.snooze(b.id, b.days); engine.health.state = { ...engine.health.state, items: engine.health.state.items.filter((i) => i.id !== b.id) }; return json(res, 200, { ...engine.health.state, count: engine.health.count, snoozed: engine.health.snoozedCount }); }
      if (url.pathname === '/api/health/check' && req.method === 'POST') { await readBody(req); const st = await engine.health.run(); return json(res, 200, { ...st, count: engine.health.count }); }
      if (url.pathname === '/api/unifi/security-log' && req.method === 'GET') {
        if (!engine.unifiLog) return json(res, 404, { error: 'UniFi security logging is disabled' });
        const q = url.searchParams;
        const from = Number(q.get('from') ?? 0), to = Number(q.get('to') ?? Date.now());
        const severity = Number(q.get('severity') ?? 0);
        const limit = Number(q.get('limit') ?? 100);
        if (![from, to, severity, limit].every(Number.isSafeInteger) || from < 0 || from > to || severity < 0 || severity > 10 || limit < 1 || limit > 100)
          return json(res, 400, { error: 'Use epoch milliseconds, a minimum severity from 0 to 10 and a limit from 1 to 100' });
        const kind = q.get('kind') || undefined, ip = q.get('ip') || undefined;
        if (kind && !/^(?:threat|threat-blocked|threat-detected|port-scan|connection-blocked|admin-login-failed|unknown-client|activity)$/.test(kind)) return json(res, 400, { error: 'Unknown kind' });
        return json(res, 200, { events: netEvents(engine, { from, to, severity, limit, src: q.get('src') || undefined, dst: q.get('dst') || undefined, ip, kind }) });
      }
      if (url.pathname === '/api/unifi/summary' && req.method === 'GET') return json(res, 200, netSummary(engine));
      if (url.pathname === '/api/unifi/config' && req.method === 'PUT') {
        const b = checkNetSettings(await readBody(req));
        if (netSummary(engine).config.fromEnv) return json(res, 409, { error: 'The receiver is set in Apiary\'s service environment (APIARY_UNIFI_LOG_…). Change it there, or remove those settings to manage it here.' });
        engine.store.data.settings.unifiLog = b; engine.store.save();
        await startNetLog(engine);
        engine.audit?.add?.('settings', { actor: 'You', action: b.enabled ? `switched the UniFi security log on (${b.bind}:${b.port} from ${b.source})` : 'switched the UniFi security log off' });
        return json(res, 200, netSummary(engine));
      }
      if (url.pathname === '/api/audit' && req.method === 'GET') { const q = Object.fromEntries(url.searchParams); return json(res, 200, engine.audit.search({ ...q, from: +q.from || 0, to: +q.to || 0 })); }
      if(preview&&(url.pathname==='/api/backups'||url.pathname.startsWith('/api/backups/')))return json(res,409,{error:'Legacy backups omit PostgreSQL execution records and are disabled in this preview. Back up the stopped VM and any external database together.'});
      if (url.pathname === '/api/backups' && req.method === 'GET') return json(res, 200, { config: engine.backups.config, status: engine.backups.status, files: engine.backups.list(), vaultExists: engine.vault.exists });
      if (url.pathname === '/api/backups' && req.method === 'PUT') { const config = engine.backups.setConfig(await readBody(req)); return json(res, 200, { config, status: engine.backups.status, files: engine.backups.list() }); }
      if (url.pathname === '/api/backups/run' && req.method === 'POST') { await readBody(req); const r = await engine.backups.run('manual'); return json(res, 200, { ...r, files: engine.backups.list(), status: engine.backups.status }); }
      if (req.method === 'GET' && (r = m(/^\/api\/backups\/(apiary-backup-[\d-]+\.tgz)$/))) {
        const f = engine.backups.file(r[1]);
        res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="${r[1]}"`, 'cache-control': 'no-store' });
        return createReadStream(f).pipe(res);
      }
      if ((r = m(/^\/api\/projects\/([\w-]+)\/maintenance$/))) {
        if (req.method === 'GET') return json(res, 200, maintenanceView(engine, r[1]));
        if (req.method === 'PUT') return json(res, 200, saveMaintenance(engine, r[1], await readBody(req)));
      }
      if (url.pathname === '/api/proxmox/vm-requests' && req.method === 'POST') {
        return json(res, 201, newVmRequest(engine));
      }
      if ((r = m(/^\/api\/proxmox\/vm-requests\/([a-f0-9-]+)(?:\/(inventory|submit|recheck))?$/))) {
        const [, id, action] = r;
        if (req.method === 'GET' && !action) return json(res, 200, vmRequestView(engine, id));
        if (req.method === 'GET' && action === 'inventory') return json(res, 200, await vmInventory(engine, id, url.searchParams.get('target')));
        if (req.method === 'POST' && action === 'submit') return json(res, 200, await submitVmRequest(engine, id, await readBody(req)));
        if (req.method === 'POST' && action === 'recheck') return json(res, 200, await recheckVmRequest(engine, id));
      }
      // ----- infrastructure map -----
      if (req.method === 'PUT' && (r = m(/^\/api\/infra\/([\w-]+)\/monitor$/))) {
        const item = engine.infra.get(r[1]);
        if (!item || item.state === 'proposed') return json(res, 404, { error: 'Choose a confirmed device' });
        const monitor = serviceMonitorConfig(item, await readBody(req));
        if (JSON.stringify(item.monitor ?? null) !== JSON.stringify(monitor)) delete item.serviceHealth;
        item.monitor = monitor;
        engine.infra._save();
        engine.emit('event', { type: 'infra' });
        return json(res, 200, { monitor: item.monitor });
      }
      { const cm = /^\/api\/infra\/([\w-]+)\/troubleshoot\/clear$/.exec(url.pathname); if (cm && req.method === 'POST') { await readBody(req); engine.clearTrouble(cm[1]); return json(res, 200, { ok: true }); } }
      { const hm = /^\/api\/infra\/([\w-]+)\/history$/.exec(url.pathname); if (hm && req.method === 'GET') { const it = engine.infra.get(hm[1]); if (!it) throw Object.assign(new Error('No such item'), { status: 404 }); return json(res, 200, historyView(it, Date.now(), Math.min(90, Number(url.searchParams.get('days')) || 14))); } }
      { const tm = /^\/api\/infra\/([\w-]+)\/troubleshoot$/.exec(url.pathname); if (tm && req.method === 'POST') return json(res, 202, await engine.troubleshoot(tm[1])); }
      if (url.pathname === '/api/infra' && req.method === 'GET') { const meta = engine.vault.list(); return json(res, 200, { items: engine.infra.view().map((i) => { const m = i.secret ? meta.find((x) => x.name === i.secret) : null; const ticket = engine.openTicket(i), { history, ...rest } = i, hv = history?.length ? historyView(i) : null; const guide = i.lib && guideFor(i.lib); return { ...rest, ...(guide ? { guide } : {}), ...(m ? { secretKind: typeOf(m) } : {}), ...(ticket ? { ticket } : {}), ...(hv ? { hist: { days: hv.days.map((d) => d.up), last30: hv.last30, since: hv.watchingSince } } : {}) }; }), types: TYPES }); }
      if (url.pathname === '/api/infra' && req.method === 'POST') { const it = engine.infra.add(await readBody(req)); engine.audit.add('infra', { actor: 'You', action: 'added a device', detail: it.name || it.id }); engine.emit('event', { type: 'infra' }); return json(res, 201, it); }
      if ((r = m(/^\/api\/infra\/([\w-]+)(?:\/(test|confirm|answer|discover|cert))?$/))) {
        const [, id, act] = r;
        // Trust this device's own (self-signed) certificate: GET shows what the device presents, POST {trust, fp} saves or removes it.
        if (act === 'cert' && req.method === 'GET') {
          const it = engine.infra.get(id); if (!it) throw Object.assign(new Error('No such item'), { status: 404 });
          const t = certTarget(it); if (!t) throw Object.assign(new Error('Add an https web address or an address first'), { status: 400 });
          const c = await readCertificate(t.host, t.port).catch((e) => { throw Object.assign(new Error(`Could not read the certificate: ${explainFetch(e)}`), { status: 502 }); });
          return json(res, 200, { ...c, host: t.host, port: t.port, trusted: pinOf(it)?.fp === c.fp });
        }
        if (act === 'cert' && req.method === 'POST') {
          const it = engine.infra.get(id); if (!it) throw Object.assign(new Error('No such item'), { status: 404 });
          const b = await readBody(req), pin = await setTrust(it, { trust: !!b.trust, fp: b.fp });
          engine.infra._save();
          engine.audit.add('infra', { actor: 'You', action: pin ? 'trusted a device certificate' : 'stopped trusting a device certificate', detail: `${it.name}${pin ? `: SHA-256 ${pin.fp.slice(0, 23)}…` : ''}` });
          engine.emit('event', { type: 'infra' });
          return json(res, 200, it);
        }
        if (req.method === 'PUT' && !act) { const it = engine.infra.update(id, await readBody(req)); engine.emit('event', { type: 'infra' }); return json(res, 200, it); }
        if (req.method === 'DELETE' && !act) { engine.audit.add('infra', { actor: 'You', action: 'removed a device', detail: id }); engine.infra.remove(id); engine.emit('event', { type: 'infra' }); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && act === 'test') { const it = await engine.testDevice(id); engine.audit.add('infra', { actor: 'You', action: 'tested a connection', detail: `${it.name || id}: ${it.status || ''}` }); engine.emit('event', { type: 'infra' }); return json(res, 200, it); }
        if (req.method === 'POST' && act === 'discover') { await readBody(req); return json(res, 200, await engine.discover(id)); }
        if (req.method === 'POST' && act === 'confirm') { const b = await readBody(req); engine.infra.confirm(id, b.ok !== false); engine.emit('event', { type: 'infra' }); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && act === 'answer') { const it = engine.infra.answer(id, (await readBody(req)).text); engine.emit('event', { type: 'infra' }); return json(res, 200, it); }
      }
      if (url.pathname === '/api/vault' && req.method === 'GET') return json(res, 200, { exists: engine.vault.exists, unlocked: engine.vault.unlocked, auto: engine.vault.auto, autoProblem: engine.vault.autoProblem, secrets: engine.vault.list(), eligible: engine.eligibleAgents() });
      if (url.pathname === '/api/gmail/monitor' && req.method === 'GET') return json(res,200,viewGmailMonitor(engine));
      if (url.pathname === '/api/gmail/monitor' && req.method === 'PUT') return json(res,200,setGmailMonitor(engine,await readBody(req)));
      // Read-only Gmail sign-in (the person's own Google Cloud project). The client secret waits here in memory for ten minutes, then goes into the vault with the sign-in.
      if (req.method === 'POST' && (url.pathname === '/api/gmail/start' || url.pathname === '/api/gmail/finish')) {
        const gb = await readBody(req), v = engine.vault;
        if (!v.exists || !v.unlocked) return json(res, 409, { error: 'Unlock the secrets vault first: the sign-in is kept there.' });
        for (const [k, x] of gmailPending) if (Date.now() - x.at > 600000) gmailPending.delete(k);
        if (url.pathname === '/api/gmail/start') {
          const clientId = String(gb.clientId || '').trim(), clientSecret = String(gb.clientSecret || '').trim();
          if (!/^[\w.-]+\.apps\.googleusercontent\.com$/.test(clientId)) return json(res, 400, { error: 'The client ID ends with .apps.googleusercontent.com. Copy it from the Google Cloud credentials page.' });
          if (clientSecret.length < 10 || /\s/.test(clientSecret)) return json(res, 400, { error: 'Paste the client secret from the same page.' });
          const session = gmail.newSession(), id = randomBytes(12).toString('hex');
          gmailPending.set(id, { clientId, clientSecret, session, at: Date.now() });
          return json(res, 200, { id, url: gmail.authUrl({ clientId, session }) });
        }
        const pend = gmailPending.get(String(gb.id || ''));
        if (!pend) return json(res, 400, { error: 'That sign-in timed out. Start again.' });
        const code = gmail.codeFrom(gb.pasted, pend.session.state);
        const tok = await gmail.exchange({ clientId: pend.clientId, clientSecret: pend.clientSecret, code, verifier: pend.session.verifier });
        const email = await gmail.emailOf(tok.accessToken), name = `Gmail ${email}`.slice(0, 60);
        if (v.byName(name)) return json(res, 409, { error: `${email} is already connected. Remove "${name}" from the vault first to connect it again.` });
        v.add(name, gmail.pack(pend.clientId, pend.clientSecret, tok.refreshToken), `Read-only Gmail (${email}). Read with apiary-gmail "${name}".`, '', { type: 'token' });
        gmailPending.delete(String(gb.id));
        engine.audit.add('vault', { actor: 'You', action: `connected Gmail ${email} (read-only)` });
        return json(res, 201, { email, name });
      }
      if (url.pathname.startsWith('/api/vault/')) {
        const vb = req.method === 'GET' ? {} : await readBody(req), v = engine.vault;
        if (req.method === 'POST' && url.pathname === '/api/vault/init') { v.init(vb.passphrase); return json(res, 201, { ok: true }); }
        if (req.method === 'POST' && url.pathname === '/api/vault/unlock') { await v.unlock(vb.passphrase); engine.telegram.poll(); engine.audit.add('vault', { actor: 'You', action: 'unlocked the vault' }); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && url.pathname === '/api/vault/auto') {
          // turning it on needs the passphrase again, so a borrowed open window cannot do it
          if (vb.enable) v.enableAuto(vb.passphrase); else v.disableAuto();
          engine.audit.add('vault', { actor: 'You', action: vb.enable ? 'turned on auto-unlock' : 'turned off auto-unlock' });
          return json(res, 200, { auto: v.auto });
        }
        if (req.method === 'POST' && url.pathname === '/api/vault/lock') { v.lock(); engine.audit.add('vault', { actor: 'You', action: 'locked the vault' }); return json(res, 200, { ok: true }); }
        if (req.method === 'POST' && url.pathname === '/api/vault/secrets') { const it = v.add(vb.name, vb.value, vb.note, vb.username, { type: vb.type, host: vb.host, port: vb.port, auth: vb.auth }); return json(res, 201, vb.assigned ? v.update(it.id, { assigned: vb.assigned }) : it); }
        if ((r = m(/^\/api\/vault\/secrets\/([\w-]+)$/))) {
          if (req.method === 'PUT') return json(res, 200, v.update(r[1], vb));
          if (req.method === 'DELETE') { v.remove(r[1]); return json(res, 200, { ok: true }); }
        }
      }
      if (url.pathname === '/api/update' && req.method === 'GET') { if (updater?.s.queued) runQueuedUpdate(); } if (url.pathname === '/api/update' && req.method === 'GET') return json(res, 200, updater ? { ...updater.status, busyNow: engine.busy().total } : { state: 'unsupported', error: unavailableUpdate });
      if (url.pathname === '/api/update/check' && req.method === 'POST') { if (!updater) throw Object.assign(new Error(unavailableUpdate), { status: 409 }); engine.markUpdateChecked(); return json(res, 200, await updater.check()); }
      if (url.pathname === '/api/update/install' && req.method === 'POST') {
        if (!updater) throw Object.assign(new Error(unavailableUpdate), { status: 409 });
        await readBody(req);
        if (updater.s.state === 'installing') return json(res, 202, { started: true });
        if (updater.s.state !== 'ready') throw Object.assign(new Error('There is no downloaded update to install. Check for updates first.'), { status: 409 });
        const b = engine.busy();
        if (b.total) {
          // Queue it: nothing new starts, and the update installs by itself once the work in progress has finished.
          updater.s.queued = true; updater.s.busy = b.total; engine.holdNewWork(true);
          return json(res, 202, { queued: true, busy: b.total, runs: b.runs, approvals: b.approvals });
        }
        startUpdate();
        return json(res, 202, { started: true });
      }
      if (url.pathname === '/api/whatsnew' && req.method === 'GET') return json(res, 200, whatsNew(engine));
      if (url.pathname === '/api/whatsnew/seen' && req.method === 'POST') { (engine.store.data.whatsNew ||= {}).seen = VERSION; engine.store.save(); return json(res, 200, { ok: true, version: VERSION }); }
      if (url.pathname === '/api/update/cancel' && req.method === 'POST') {
        if (!updater) throw Object.assign(new Error(unavailableUpdate), { status: 409 });
        if(updater.s.state==='installing')throw Object.assign(new Error('The update is already installing'),{status:409});
        updater.s.queued = false; updater.s.busy = 0; engine.holdNewWork(false);
        return json(res, 200, { ok: true });
      }
      if (req.method === 'GET' && url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write(': hello\n\n');
        clients.add(res);
        req.on('close', () => clients.delete(res));
        return;
      }
      if (req.method === 'POST' && url.pathname === '/api/agents') {
        const b = await readBody(req);
        if (!b.provider) throw Object.assign(new Error('provider is required'), { status: 400 });
        if (!b.goal && !b.name && !b.source) throw Object.assign(new Error('Describe what you want done'), { status: 400 });
        if (b.cwd) {
          let ok = false; try { ok = statSync(b.cwd).isDirectory(); } catch { /* not a dir */ }
          if (!ok) throw Object.assign(new Error(`Folder does not exist: ${b.cwd}`), { status: 400 });
        }
        return json(res, 201, await engine.createLead(b));
      }
      if (req.method === 'GET' && (r = m(/^\/api\/agents\/([\w-]+)\/mentionables$/))) return json(res, 200, engine.mentionables(r[1]));
      if (req.method === 'POST' && url.pathname === '/api/agents/trust-all') return json(res, 200, engine.setTrustAll(await readBody(req)));
      if (req.method === 'POST' && (r = m(/^\/api\/agents\/([\w-]+)\/trust$/))) return json(res, 200, engine.setTrust(r[1], await readBody(req)));
      if ((r = m(/^\/api\/agents\/([\w-]+)\/messages$/))) {
        const id = r[1];
        if (!engine.agents[id]) throw Object.assign(new Error('No such agent'), { status: 404 });
        if (req.method === 'GET') { const p = engine.messagePage(id, { before: Number(url.searchParams.get('before')) || 0, limit: Math.min(1000, Number(url.searchParams.get('limit')) || 300) }); return url.searchParams.get('page') ? json(res, 200, p) : json(res, 200, p.messages); }
        if (req.method === 'POST') {
          const b = await readBody(req);
          const files = engine.images.resolve(b.images);
          if (!b.text?.trim() && !files.length) throw Object.assign(new Error('Empty message'), { status: 400 });
          const text = b.text?.trim() ? b.text : 'Please review the attachments.';
          return json(res, 202, { ok: true, ...engine.tag(id, text, files, { taskId: typeof b.taskId === 'string' ? b.taskId : undefined }) });
        }
      }
      if ((r = m(/^\/api\/agents\/([\w-]+)\/(logs|resume|takeover|pr|diff)$/))) {
        const [, id, what] = r;
        if (!engine.agents[id]) throw Object.assign(new Error('No such agent'), { status: 404 });
        if (what === 'diff' && req.method === 'GET') return json(res, 200, await engine.diff(id));
        if (what === 'logs' && req.method === 'GET') return json(res, 200, engine.logs(id));
        if (what === 'resume' && req.method === 'GET') return json(res, 200, { command: engine.resumeCommand(id) });
        if (what === 'takeover' && req.method === 'POST') return json(res, 200, engine.takeover(id));
        if (what === 'pr' && req.method === 'POST') return json(res, 200, { url: await engine.openPr(id, await readBody(req)) });
      }
      if ((r = m(/^\/api\/agents\/([\w-]+)\/retire$/)) && req.method === 'POST') { const b = await readBody(req); return json(res, 200, engine.retire(r[1], { by: 'You', reason: b.reason }).retired); }
      if ((r = m(/^\/api\/agents\/([\w-]+)\/unretire$/)) && req.method === 'POST') { engine.unretire(r[1], { by: 'You' }); return json(res, 200, { ok: true }); }
      if ((r = m(/^\/api\/agents\/([\w-]+)\/stop$/)) && req.method === 'POST') {
        engine.stop(r[1]);
        return json(res, 200, { ok: true });
      }
      if ((r = m(/^\/api\/agents\/([\w-]+)$/)) && req.method === 'DELETE') {
        if (!engine.agents[r[1]]) throw Object.assign(new Error('No such agent'), { status: 404 });
        await engine.remove(r[1]);
        return json(res, 200, { ok: true });
      }
      json(res, 404, { error: 'Not found' });
    } catch (e) {
      json(res, e.status || 500, { error: e.message, ...(e.needsPassphrase ? { needsPassphrase: true } : {}) });
    }
  });
  let scheduleTimer=null;
  if(preview){
    server.stopManagedExecutions=()=>{
      shuttingDown=true;
      for(const lease of activeLeases)lease.cancel();
      return Promise.allSettled([...activePreviewAgents].map(id=>engine.chains.get(id)));
    };
    server.on('listening',()=>{scheduleTimer=setInterval(()=>void schedulerTick(),2000);scheduleTimer.unref();});
    server.on('close',()=>clearInterval(scheduleTimer));
  }
  let autoStartTimer;
  server.on('listening', () => {
    autoStartTimer = setInterval(() => {
      if (shuttingDown) return;
      engine.applyPendingProviderFailover();
      engine.startReadyTasks(activePreviewAgents);
    }, 1000).unref();
  });
  server.on('close', () => clearInterval(autoStartTimer));
  return server;
}

export async function main(links = []) {
  if(existsSync(path.join(HOME,'upgrade-hold')))throw Error('Upgrade hold is active; leave Apiary stopped');
  if(existsSync(path.join(HOME,'recovery-hold')))throw Error('Recovery hold is active; review the restored installation before enabling Apiary');
  if (!LOOPBACK.has(HOST) && !TOKEN && !new Auth(path.join(HOME, 'auth.json')).exists) {
    console.error('Refusing to listen on a non-local address without APIARY_TOKEN set or a sign-in account (apiary user set <name>).');
    process.exit(1);
  }
  // the AI tools are installed for this user in ~/.local/bin; make sure a service finds them too
  { const bin = path.join(os.homedir(), '.local', 'bin'), parts = (process.env.PATH || '').split(path.delimiter); if (!parts.includes(bin)) process.env.PATH = [...parts, bin].filter(Boolean).join(path.delimiter); }
  if(PREVIEW_ACCESS&&PREVIEW_ACCESS.mode!=='local'&&!new Auth(path.join(HOME,'auth.json')).exists)throw Error('Remote preview requires an active sign-in account');
  const preview = process.env.APIARY_PREVIEW_DATABASE_URL ? await (await import('../db/preview.mjs')).openPreview(process.env.APIARY_PREVIEW_DATABASE_URL) : null;
  const store = new Store();
  if(!preview&&Object.values(store.data.tasks||{}).some(t=>t.postgresLink))
    throw new Error('This installation has PostgreSQL-managed tasks; configure the original preview database before starting');
  const engine = new Engine(store);
  for(const t of engine.tasks.list.filter(t=>t.postgresLink)){
    const state=await preview.dispatch('status',t.postgresLink);
    if(state){engine.tasks.projectPostgres(t.id,state);engine.learnedSkills.reconcile(t,state);}
    else if(t.postgresStatus!=='pending')throw new Error('Managed task database record missing; refusing legacy fallback');
  }
  if (!engine.available.length) console.warn('No AI connected yet. Open the web UI > Connections, or install the `claude` / `codex` CLI.');
  const updater = preview ? null : new Updater({ dir: fileURLToPath(new URL('..', import.meta.url)), current: VERSION, authArgs: () => authArgs(engine.connections.get('github')) });
  const restart = () => {
    store.flush(); engine.memory.flush();
    // INVOCATION_ID is set by systemd for every service it starts
    if (process.env.INVOCATION_ID) {
      // Same as running "systemctl --user restart apiary" by hand: the job belongs to systemd, so it still
      // happens after this process is stopped. (A helper started from in here would be killed with the service.)
      const r = spawnSync('systemctl', ['--user', 'restart', '--no-block', 'apiary'], { stdio: 'ignore' });
      console.log(r.status === 0 ? 'Restarting through systemd…' : 'systemctl failed, exiting so systemd starts Apiary again…');
      if (r.status === 0) setTimeout(() => process.exit(75), 15000);   // systemd normally stops us long before this
      else setTimeout(() => process.exit(75), 300);
      return;
    }
    spawn('sh', ['-c', 'sleep 1; exec "$@"', 'sh', process.execPath, ...process.argv.slice(1)], { detached: true, stdio: 'ignore', env: process.env, cwd: process.cwd() }).unref();
    setTimeout(() => process.exit(0), 200);
  };
  let stopAlertChannels = null;
  try {
    const channels = alertChannelConfig(process.env.APIARY_ALERT_CHANNELS);
    if (channels.length) stopAlertChannels = startAlertChannels(engine, channels);
  } catch (error) {
    engine.alertChannelError = error.message;
    console.error('Alert channels:', error.message);
  }
  // The UniFi gateway's security log: on when set in the service environment or switched on under Infrastructure, Network security.
  try { await startNetLog(engine); } catch (e) { console.error('UniFi security log:', e.message); }
  setInterval(() => engine.unifiLog?.prune(), 3600000).unref();
  const server = createServer(engine, { updater, restart, preview });
  setInterval(() => engine.tickMeetings().catch(() => {}), 60000).unref();
  setInterval(() => briefTick(engine).catch(() => {}), 60000).unref();   // the morning brief, once a day at the chosen time
  setTimeout(() => engine.telegram.poll(), 3000).unref();
  const gmailMonitor = new GmailMonitor(engine);
  setTimeout(() => void gmailMonitor.poll(), 15000).unref();
  setInterval(() => void gmailMonitor.poll(), 5 * 60000).unref();
  setTimeout(() => engine.health.run().catch(() => {}), 15000).unref();
  setInterval(() => engine.health.run().catch(() => {}), 5 * 60000).unref();   // the map turns red by itself
  setInterval(() => engine.audit.prune(), 3600000).unref();
  setInterval(() => engine.reports.tick().catch(() => {}), 60000).unref();
  if(!preview)setInterval(() => engine.backups.tick().catch(() => {}), 60000).unref();
  setTimeout(() => engine.refreshLimits().catch(() => {}), 8000).unref();
  setInterval(() => engine.refreshLimits().catch(() => {}), EVERY).unref();   // once an hour
  if (updater && process.env.APIARY_NO_UPDATE_CHECK !== '1') {
    // the schedule is the person's choice (daily, weekly, monthly or manual); this only asks whether a check is due
    const auto = () => { if (engine.updateDue()) { engine.markUpdateChecked(); updater.check().catch(() => {}); } };
    setTimeout(auto, 20000).unref(); setInterval(auto, 30 * 60000).unref();
  }
  server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is already in use. Set APIARY_PORT to another port.` : e.message); process.exit(1); });
  server.listen(PORT, HOST, () => {
    const bound = server.address();
    const local = bound.address === '0.0.0.0' || bound.address === '::' ? '127.0.0.1' : bound.address;
    engine.baseUrl = `http://${local.includes(':') ? `[${local}]` : local}:${bound.port}`;
    console.log(`Apiary ${VERSION} running at http://${HOST}:${bound.port}${TOKEN ? `/?token=${TOKEN}` : ''}`);
    if (links.length) { console.log('\nOpen it from another device on your network with:'); for (const l of links) console.log('  ' + l); console.log('Keep these links private: anyone who has one can run commands as you.\n'); }
    console.log('Connected:', engine.available.map((p) => `${p.id} (${p.method})`).join(', ') || 'nothing yet');
  });
  let exiting=false;
  const bye = async () => {
    if(exiting)return;
    exiting=true;
    try { engine.netLog?.close?.(); } catch { /* already closed */ }
    stopAlertChannels?.();
    if(server.stopManagedExecutions){
      let timer;
      try{
        await Promise.race([server.stopManagedExecutions(),new Promise(resolve=>{timer=setTimeout(resolve,3000);})]);
      }finally{clearTimeout(timer);}
    }
    store.flush();engine.memory.flush();process.exit(0);
  };
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
