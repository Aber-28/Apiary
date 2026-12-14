// The engine: agents, chat history, the delegate-and-report loop, and git worktrees.
//
// How sub-agents work (provider-agnostic): an agent that wants help writes a fenced
// ```apiary-spawn {json}``` block in its reply. Apiary creates those sub-agents, runs them
// in parallel, and feeds their reports back to the parent as its next message. This
// works identically for Claude and Codex because it needs nothing but text.
//
// In a git project every agent gets its own worktree + branch (apiary/<project>/lead,
// apiary/<project>/<agent-id>). Children branch from their parent, are auto-committed after
// each turn, and the parent merges them when they report back.
import { EventEmitter } from 'node:events';
import { randomUUID, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readFileSync, mkdirSync, realpathSync, existsSync, statSync, readdirSync, writeFileSync, unlinkSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { providers, which } from './providers.js';
import { HOME } from './store.js';
import { Images, KEEP_CHOICES, DEFAULT_DAYS } from './images.js';
import { Handover } from './handover.js';
import { judge, modelForTier, tierOfModel, WINDOW, COOL_MS, DECLINED_MS } from './modelwatch.js';
import { Connections } from './connections.js';
import { git } from './git.js';
import { github, validateSource } from './github.js';
import { Memory, parseRemember, words } from './memory.js';
import { buildProfile, DEPARTMENTS, pickName, inferDepartment } from './roles.js';
import { Infra } from './infra.js';
import { probe as discoveryProbe, sshRun, explainSsh } from './discovery.js';
import { byId as libraryEntry, view as libraryView, iconFor } from './library.js';
import { UP_MS, gatherFacts, basicAdvice, parseFix, stripFix, isSafeFix, triedFromFacts, parseReport, SYSTEM as TROUBLE_SYSTEM } from './troubleshoot.js';
import { verifyCloudflare, verifyGoogle, verifyApi, apiInfo, parseGoogleKey } from './cloud.js';
import { Audit } from './audit.js';
import { Health, LOGIN_RE } from './health.js';
import { Telegram } from './telegram.js';
import { Templates } from './templates.js';
import { Reports } from './report.js';
import { Runbooks } from './runbooks.js';
import { LearnedSkills, asksToShareSkill, hideSkillBlocks, parseLearnedSkills } from './learned-skills.js';
import { Policy } from './policy.js';
import { parseCommand, isDangerous, levelAllows, TRUST_LEVELS } from './command-rules.js';
import { Backups } from './backup.js';
import { Vault, envName, redactPairs, typeOf } from './vault.js';
import * as orgfiles from './orgfiles.js';
import { Usage, estimateTokens, looksLikeLimit, sectionSizes } from './usage.js';
import { Tasks, STATUS_LABELS, STATUSES as TASK_STATUSES } from './tasks.js';
import { Tickets } from './tickets.js';
import os from 'node:os';
import { Repos } from './repos.js';
import { suggestModel, suggestProvider } from './models.js';
import { Limits } from './limits.js';
import { GhLogin } from './ghlogin.js';
import { AiLogin } from './aiLogin.js';
import { ToolInstaller } from './tools.js';
import { SupportMethods } from './engine/support.js';
import { MeetingMethods } from './engine/meetings.js';
import { SecretMethods } from './engine/secrets.js';
import { NO_ACTIVE_TASK_RUN, UnblockMethods } from './engine/unblock.js';
import { FinishMethods } from './engine/finish.js';
import { netContext } from './netsec.js';
import { NamingMethods } from './engine/naming.js';
import { QuickMethods } from './engine/quick.js';

const ENV_LIMITS = {
  maxDepth: Number(process.env.APIARY_MAX_DEPTH || 2),     // lead = depth 0
  maxAgents: Number(process.env.APIARY_MAX_AGENTS || 12),  // per whole tree
  maxRounds: Number(process.env.APIARY_MAX_ROUNDS || 4),   // delegate/report cycles per turn
  maxPeerMessages: Number(process.env.APIARY_MAX_PEER_MESSAGES || 30), // agent-to-agent messages per project
  maxRetries: Number(process.env.APIARY_MAX_RETRIES || 2),  // retries of a stuck or briefly failing run
  unblockTries: Number(process.env.APIARY_UNBLOCK_TRIES ?? 1), // extra rounds that ask for a different approach with the most capable model
};
const PROVIDER_LABEL = { claude: 'Claude', codex: 'Codex', mock: 'The test agent' };
const abortError = () => Object.assign(new Error('stopped'), { name: 'AbortError' });
const LIMIT_RANGE = { maxDepth: [0, 4], maxAgents: [1, 40], maxRounds: [0, 10], maxPeerMessages: [0, 200], maxRetries: [0, 5], unblockTries: [0, 3] };
const STOP_WORDS = new Set(['this', 'that', 'with', 'from', 'task', 'agent', 'helper', 'work', 'check', 'does', 'make', 'into', 'your', 'their', 'good', 'what', 'when', 'will', 'have', 'been', 'about', 'only', 'the', 'and']);
const SPAWN_RE = /```apiary-spawn\s*([\s\S]*?)```/g;
const SEND_RE = /```apiary-send\s*([\s\S]*?)```/g;
const RETIRE_RE = /```apiary-retire\s*([\s\S]*?)```/g;
const HIRE_RE = /```apiary-hire\s*([\s\S]*?)```/g;
export const TYPE_LABEL = { login: 'login', ssh: 'SSH login', token: 'API key or token' };
const SECRET_RE = /```apiary-secret\s*([\s\S]*?)```/g;
const NEWSECRET_RE = /```apiary-newsecret\s*([\s\S]*?)```/g;
const PLAN_RE = /```apiary-plan\s*([\s\S]*?)```/g;
const PROGRESS_RE = /```apiary-progress\s*([\s\S]*?)```/g;
const INFRA_RE = /```apiary-infra\s*([\s\S]*?)```/g;
const RUNBOOK_RE = /```apiary-runbook\s*([\s\S]*?)```/g;
const TASK_APPROVAL_RE = /```apiary-approval\s*([\s\S]*?)```/g;
const STATUS_RE = /```apiary-status\s*([\s\S]*?)```/g;
export const STATUS_STATES = ['done', 'working', 'blocked', 'needs-you'];
// The AI telling us the model itself is unknown, retired or not allowed for this account.
export const MODEL_GONE_RE = /(?:unknown|invalid|unsupported|unrecognized|retired|deprecated|discontinued) model|model[^.\n]{0,60}(?:not found|does not exist|doesn't exist|is not available|not supported|no longer (?:available|supported)|has been (?:retired|deprecated)|does not have access|not allowed)|model_not_found|you do not have access to (?:the )?model/i;
// Words that mean a teammate's objection is about safety, so the work really should stop and ask.
const RISKY_RE = /\b(delet\w*|destroy\w*|wipe\w*|erase\w*|drop (?:table|database)|irreversib\w*|data loss|production|prod\b|secrets?|credentials?|passwords?|private key|unsafe|dangerous|security|malware|illegal|force[- ]push|rm -rf|format(?:ting)? (?:the )?(?:disk|drive))\b/i;
const clean4000 = (t) => String(t ?? '').trim().slice(0, 4000);
// A reply that says the work is stuck is not a finished job.
export const looksBlocked = (text) => /^\W*(blocked|stuck|not started|failed|cannot|can't|can not|unable to|waiting (?:for|on))\b/i.test(String(text || ''));
const TASK_RE = /```apiary-task\s*([\s\S]*?)```/g;
const BOARD_TASK_REQUEST = /^\s*(?:please\s+)?(?:add|create|open|make|log)\s+(?:(?:a|one|new|separate|\d+|two|three|four|five)\s+)*(?:board\s+)?tasks?\b(?!\s+(?:list|checklist|plan|summary|breakdown)\b)/i;
const PROJECT_PLAN_REQUEST = /^\s*(?:please\s+)?(?:draft|create|make|write|revise|update|prepare|propose|give me)\s+(?:(?:a|the|our|my|new|phased|updated)\s+)*(?:project plan\b|plan for (?:this|the|my) project\b)/i;
const ASSIGN_RE = /```apiary-assign\s*([\s\S]*?)```/g;
// Shortens a name to a maximum length, at a word boundary where possible. Reports whether it changed.
function fitName(raw, max) {
  const s = String(raw || '').trim();
  if (s.length <= max) return { name: s, cut: false };
  let cut = s.slice(0, max);
  const sp = cut.lastIndexOf(' ');
  if (sp > 10) cut = cut.slice(0, sp);
  return { name: cut.trim(), cut: true };
}
const MAX_LOG = 1000;
const MSG_KEEP = 1000, MSG_ARCHIVE_ABOVE = 1500;   // per chat: above 1500 messages, all but the newest 1000 move to the archive
const id8 = () => randomUUID().slice(0, 8);
export const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 30) || 'agent';
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

export const STAGES = { building: { label: 'Building', hint: 'Being made for the first time' }, maintenance: { label: 'Maintenance', hint: 'Finished. Fixes, security updates and small changes' }, closed: { label: 'Closed', hint: 'Finished for good. Kept, but not worked on' } };
const plabel = (id) => PROVIDER_LABEL[id] || id;
export class Engine extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.connections = new Connections(store);
    this.handover = new Handover(path.join(HOME, 'handover')); this.handover.prune(); setInterval(() => this.handover.prune(), 6 * 3600e3).unref?.();
    this.images = new Images(path.join(HOME, 'images')); this.pruneImages(); setInterval(() => this.pruneImages(), 6 * 3600e3).unref?.();
    this.ctls = new Map();     // agentId -> AbortController of the running provider call
    this.chains = new Map();   // agentId -> promise chain (one turn at a time per agent)
    this.managedWorkerReservations = new Set(); // database claims can outlive a provider turn
    this.stopped = new Set();  // agents asked to stop mid-delegation
    this.locks = new Map();    // repo dir -> promise chain (git worktree operations are serialised)
    this.pending = new Map();  // approvalId -> { resolve, reject }
    this.approvalRuns = new Map(); // one-time token -> { agent, signal } for each safe-mode run's approval bridge
    this.baseUrl = '';         // where this Apiary is reachable on this machine (set by the server when it starts)
    this.waitingOn = new Map();// agentId -> Set of agentIds it is waiting for (deadlock check)
    this.peerLog = new Map();   // project id -> times of agent-to-agent messages (only the last hour counts)
    this.replyTurns = new Set(); // agents whose current turn was started by a teammate's reply (they cannot start new replies)
    this.memory = new Memory(path.join(path.dirname(store.file), 'memory.json'));
    this.backups = new Backups(this);
    this.infra = new Infra(path.join(path.dirname(store.file), 'infra.json'));
    this.infra.onChange = (it, wasOk) => this._deviceChanged(it, wasOk);
    this.discovering = new Set();
    this._workStart = new Map();
    this.health = new Health(this);
    this.audit = new Audit(path.join(path.dirname(store.file), 'audit.jsonl'), (t) => this._redact(t));
    this.telegram = new Telegram(this);
    this.templates = new Templates(this);
    this.reports = new Reports(this);
    this.runbooks = new Runbooks(this);
    this.learnedSkills = new LearnedSkills(this);
    this.policy = new Policy(this);
    this.vault = new Vault(path.join(path.dirname(store.file), 'vault.json'), process.env.APIARY_KEYFILE || path.join(os.homedir(), '.config', 'apiary', 'vault.key'));
    this.usage = new Usage(store);
    this.providerLimits = new Limits();
    this.toolInstaller = new ToolInstaller({ onDone: () => { this.connections._cache.clear(); this.emit('event', { type: 'tools' }); } });
    this.ghLogin = new GhLogin({ onChange: (st) => { if (st.state === 'done') this.connections._cache.clear(); this.emit('event', { type: 'github-login' }); } });
    this.aiLogin = new AiLogin({ onChange: (st) => { if (st.state === 'done') this.connections._cache.clear(); this.emit('event', { type: 'ai-login', provider: st.provider }); } });
    this.tasks = new Tasks(store);
    this.tasks.backfill();
    this.tasks.onBlocked = (t) => { if (!this._fixBlocked(t)) this._explainBlocked(t); };
    this.finishAsking = new Set();
    this.curTask = new Map();   // agent id -> the task it is working on right now
    this.taskRuns = new Map();  // task id -> queued or running turns and delegated work
    this.tickets = new Tickets(store);
    this.repos = new Repos(store, () => this.connections.get('github'), path.join(path.dirname(store.file), 'repos'));
    this.userLeases = new Map(); // agentId -> Map(secret name -> username), same lifetime as leases
    this.lazyWork = new Map(); // agentId -> a chat message that has not become a task (yet)
    this.turnStatus = new Map(); // agentId -> the apiary-status the agent gave in its current turn
    this.workCmds = new Map();   // agentId -> commands run in the current turn (evidence that work happened)
    this.oneTurnModel = new Map(); // agentId -> a model for the next run only (the fix-it specialist)
    this.msgRoom = new Map();  // agentId -> 'task:<id>' or 'ticket:<id>' while it works in that room
    this.projectFor = new Map(); // agentId -> project id, while a specialist is working on a project from another folder
    this.metaLeases = new Map(); // agentId -> { ENV_NAME: value } for the non-secret details of a lease (host, port, how to log in)
    this.leases = new Map();   // agentId -> Map(secret name -> value), only for the turn that was approved
    for (const a of Object.values(store.data.agents)) if (a.status !== 'idle') a.status = 'idle'; // interrupted by a restart
    for (const a of Object.values(store.data.agents)) if (!a.parentId && a.role === 'Lead agent') a.role = `Leads the ${a.name} project`; // older projects get the clearer wording
    this.seedTeams();
    const expired = []; for (const r of Object.values(store.data.approvals)) if (r.status === 'pending') { r.status = 'expired'; expired.push(r); } // nobody is waiting any more
    // ...so their Telegram messages lose the buttons too (shortly, once the vault and Telegram are ready)
    for (const r of expired) this.telegram?.settleLater(r);
    this._afterRestart();
    if (!process.env.APIARY_NO_RESUME) this._resumeStranded();
    try { this.archiveMessages(); } catch { /* best effort */ }
    setInterval(() => { try { this.archiveMessages(); } catch { /* best effort */ } }, 6 * 3600e3).unref?.();
  }

  get agents() { return this.store.data.agents; }
  get defs() { return this.store.data.defs; }
  messages(id) { return (this.store.data.messages[id] ||= []); }
  // Chat history is kept forever, but only the recent part lives in the main data file (which is rewritten on every change).
  // Older messages move to archive/<agent>.jsonl, one per line, and the page loads them when you scroll back.
  archiveMessages(keep = MSG_KEEP, over = MSG_ARCHIVE_ABOVE) {
    let moved = 0;
    for (const [id, list] of Object.entries(this.store.data.messages)) {
      if (list.length <= over) continue;
      const old = list.splice(0, list.length - keep);
      try { mkdirSync(path.join(HOME, 'archive'), { recursive: true, mode: 0o700 }); appendFileSync(path.join(HOME, 'archive', `${id.replace(/[^\w-]/g, '')}.jsonl`), old.map((m) => JSON.stringify(m)).join('\n') + '\n', { mode: 0o600 }); moved += old.length; }
      catch (e) { list.unshift(...old); console.error('Could not archive old messages:', e.message); }
    }
    if (moved) this.store.save();
    return moved;
  }
  // A page of chat: the newest `limit` messages (outside any task or ticket room), or the ones before `before` (a timestamp), reaching into the archive.
  messagePage(id, { before = 0, limit = 300, room = null } = {}) {
    const keepIt = (m) => (room ? m.room === room : !m.room);
    let list = this.messages(id).filter(keepIt);
    if (before) list = list.filter((m) => m.ts < before);
    if (list.length < limit && (before || !this.messages(id).length || list.length === this.messages(id).filter(keepIt).length)) {
      try {
        const f = path.join(HOME, 'archive', `${id.replace(/[^\w-]/g, '')}.jsonl`);
        if (existsSync(f)) { const arch = readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((m) => m && keepIt(m) && (!before || m.ts < before)); list = [...arch, ...list]; }
      } catch { /* archive is best effort */ }
    }
    const page = list.slice(-limit);
    return { messages: page, more: list.length > page.length };
  }
  logs(id) { return (this.store.data.logs[id] ||= []); }
  tree(rootId) {
    const out = [];
    const walk = (id) => { out.push(id); for (const a of Object.values(this.agents)) if (a.parentId === id) walk(a.id); };
    walk(rootId);
    return out;
  }
  rootOf(a) { while (a.parentId) a = this.agents[a.parentId]; return a; }

  // ---------- settings ----------
  get limits() { return { ...ENV_LIMITS, ...(this.store.data.settings.limits || {}) }; }
  setLimits(patch) {
    const cur = { ...(this.store.data.settings.limits || {}) };
    for (const [k, [lo, hi]] of Object.entries(LIMIT_RANGE)) {
      if (patch[k] === undefined) continue;
      const n = Number(patch[k]);
      if (!Number.isInteger(n) || n < lo || n > hi) throw httpErr(400, `${k} must be a whole number from ${lo} to ${hi}`);
      cur[k] = n;
    }
    this.store.data.settings.limits = cur;
    this.store.save();
    return this.limits;
  }

  // Finished team work is checked by another teammate before it counts as done. On by default.
  get reviewWork() { return this.store.data.settings.reviewWork !== false; }
  setReviewWork(v) { this.store.data.settings.reviewWork = !!v; this.store.save(); return this.reviewWork; }
  get approvalsDefault() { return this.store.data.settings.approvalsDefault !== false; }
  setApprovalsDefault(v) { this.store.data.settings.approvalsDefault = !!v; this.store.save(); return this.approvalsDefault; }

  // ---------- approvals ----------
  // Decisions stay in view for 3 hours, then count as archived.
  // Every approval gets a short ID (AP-0001), counted up and never reused. Older ones are numbered oldest first.
  _approvalNo(rec) { if (!rec.num) { const n = (this.store.data.approvalSeq = (this.store.data.approvalSeq || 0) + 1); rec.num = n; } return rec; }
  _stampApprovals() { for (const r of Object.values(this.store.data.approvals).filter((x) => !x.num).sort((a, b) => a.createdAt - b.createdAt)) this._approvalNo(r); }
  approvals() {
    this._stampApprovals();
    const cut = Date.now() - 3600000;
    return Object.values(this.store.data.approvals).sort((a, b) => b.createdAt - a.createdAt).map((r) => ({ ...r, archived: r.status !== 'pending' && (r.decidedAt || r.createdAt) < cut }));
  }
  _needsApproval(agent) { return this.rootOf(agent).approvals !== false; }
  // The support ticket an agent's current work belongs to, if any: its task, or a task above it, came from a ticket.
  _ticketOfWork(agent) {
    let t = this.tasks.list.find((x) => x.id === this.curTask.get(agent.id));
    for (let n = 0; t && n < 8; n++) { if (String(t.ref || '').startsWith('ticket:')) return t.ref.slice(7); t = t.parent ? this.tasks.list.find((x) => x.id === t.parent) : null; }
    return null;
  }
  _approvalScope(agent) {
    const task = this.tasks.all[this.curTask.get(agent.id)];
    return {
      projectId: task?.project || this.projectFor.get(agent.id) || this.rootOf(agent).id,
      ...(task ? { taskId: task.id, taskCode: task.code } : {}),
    };
  }
  _ask(agent, fields, ctx = {}) {
    const { signal, manual } = ctx;
    signal?.throwIfAborted();
    const id = id8();
    const tkt = fields.ticketId ? null : this._ticketOfWork(agent);
    const rec = this._approvalNo({ id, agentId: agent.id, agentName: agent.name, ...this._approvalScope(agent), status: 'pending', createdAt: Date.now(), ...(tkt ? { ticketId: tkt } : {}), ...fields });
    const rule = manual ? null : this.policy.match({ kind: fields.kind, title: fields.title, secret: fields.secret, project: rec.projectId, agent: agent.id, owner: ctx.owner, command: ctx.command });
    if (rule) {   // one of your rules decides, so nobody is asked
      const allow = rule.action === 'allow';
      Object.assign(rec, { status: allow ? 'approved' : 'denied', decidedAt: Date.now(), auto: true, rule: rule.id, note: allow ? `Allowed automatically by your rule. ${this.policy.describe(rule)}` : `Blocked by your rule. ${this.policy.describe(rule)}`, ...(allow && fields.kind === 'secret' ? { mode: 'once' } : {}) });
      this.store.data.approvals[id] = rec;
      this.audit.add('approval', { actor: 'Rule', project: this._pname(agent), action: `${rec.status} automatically: ${rec.title}`, detail: this.policy.describe(rule) });
      this.emit('event', { type: 'approval', approval: rec });
      this._log(agent, `${allow ? '✔' : '!'} ${allow ? 'allowed' : 'blocked'} by your rule: ${rec.title}`);
      this._msg(agent, { role: 'system', text: `${allow ? 'Allowed' : 'Blocked'} automatically by your rule: ${rec.title}` });
      this.store.save();
      return Promise.resolve({ decision: allow ? 'approve' : 'deny', note: rec.note, only: undefined, names: undefined, mode: rec.mode, models: undefined });
    }
    this.store.data.approvals[id] = rec;
    const decided = Object.values(this.store.data.approvals).filter((r) => r.status !== 'pending').sort((a, b) => b.createdAt - a.createdAt);
    for (const r of decided.slice(500)) delete this.store.data.approvals[r.id];
    this.emit('event', { type: 'approval', approval: rec });
    this.audit.add('approval', { actor: agent.name, project: this._pname(agent), action: `asked: ${rec.title}`, detail: rec.kind || '' });
    this._log(agent, `? waiting for your approval: ${rec.title}`);
    this.store.save();
    let cancel;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      cancel = () => {
        if (!this.pending.delete(id)) return;
        rec.status = 'cancelled';
        this.store.save();
        this.emit('event', { type: 'approval', approval: rec });
        reject(signal.reason);
      };
      signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) cancel();
    }).finally(() => signal?.removeEventListener('abort', cancel));
  }
  decide(id, { decision, note, only, names, mode, models, secret, phases, pick } = {}, { managedVerified = false } = {}) {
    const rec = this.store.data.approvals[id];
    if (!rec) throw httpErr(404, 'No such approval');
    if (rec.status !== 'pending' || !this.pending.has(id)) throw httpErr(409, 'This request was already answered or has expired');
    if (!['approve', 'deny'].includes(decision)) throw httpErr(400, 'decision must be approve or deny');
    if (decision === 'approve' && rec.kind === 'pickSecret' && !(rec.choices || []).some((c) => c.id === pick)) throw httpErr(400, 'Choose which secret it means');
    let editedPhases = null;   // you may edit a plan while approving it; checked before anything changes
    if (decision === 'approve' && rec.kind === 'plan' && Array.isArray(phases)) { editedPhases = cleanPhases(phases); if (!editedPhases.length) throw httpErr(400, 'The plan needs at least one phase with a title'); }
    if (only !== undefined && (!Array.isArray(only) || only.some((i) => !Number.isInteger(i) || i < 0 || i >= (rec.items?.length || 0)))) throw httpErr(400, 'Bad selection');
    let hireNames;
    if (decision === 'approve' && rec.kind === 'hire') {
      const owner = this.agents[rec.agentId];
      const team = rec.teamId ? this.agents[rec.teamId] : owner && this._teamRoot(owner);
      if (!team) throw httpErr(409, 'The hiring team is no longer available.');
      const taken = this._takenMemberNames(team);
      hireNames = {};
      for (const i of new Set(only ?? rec.items.map((_, i) => i))) {
        const value = names?.[i] ?? rec.items[i].name;
        const name = typeof value === 'string' ? value.trim() : '';
        if (!name || name.length > 40) throw httpErr(400, 'Enter a name of 1 to 40 characters for each selected hire.');
        const key = name.toLowerCase();
        if (taken.has(key)) throw httpErr(409, `The name "${name}" is already in use on this team or in this approval. Choose a different name.`);
        taken.add(key);
        hireNames[i] = name;
      }
    }
    if (decision === 'approve' && rec.kind === 'newsecret') {
      // Saved first: if this fails the request stays pending. The value is not kept on the request or in the chat.
      const sv = secret && typeof secret === 'object' ? secret : {};
      const name = String(sv.name || rec.secretName || '').trim().slice(0, 80);
      const type = ['login', 'token', 'ssh'].includes(sv.type) ? sv.type : (rec.secretType || 'login');
      const meta = type === 'ssh' ? { type, host: String(sv.host || rec.host || ''), port: sv.port, auth: sv.auth === 'key' ? 'key' : 'password' } : { type };
      this.vault.add(name, String(sv.value || ''), `Saved for ${rec.agentName || 'an agent'}`, type === 'token' ? '' : String(sv.username || rec.username || ''), meta);
      rec.secretName = name;
      note = `Saved to the vault as "${name}".`;
    }
    if (decision === 'approve' && rec.kind === 'project-change') {
      if (rec.change.maintenance && this.managedProjectCompletion(rec.projectId) && !managedVerified) {
        throw httpErr(400, 'Approve in Apiary after PostgreSQL verification.');
      }
      this._applyProjectChange(rec);
    }
    if (decision === 'approve' && rec.kind === 'complete') {
      const root = this.agents[rec.projectId];
      if (!root || this.stageOf(root) !== 'building' || (this.ownerOf(root)?.id || null) !== rec.finishOwner || this.managedProjectCompletion(root.id)) {
        throw httpErr(409, 'The project changed. Deny this request and review its current stage and owner.');
      }
    }
    rec.status = decision === 'approve' ? 'approved' : 'denied';
    rec.note = String(note || '').slice(0, 1000);
    if (decision === 'approve' && only) rec.only = only;
    if (decision === 'approve' && (rec.kind === 'secret' || rec.kind === 'pickSecret')) rec.mode = mode === 'always' ? 'always' : 'once';
    if (decision === 'approve' && rec.kind === 'pickSecret') rec.pick = pick;
    if (decision === 'approve' && rec.kind === 'command') rec.mode = ['exact', 'program', 'readonly', 'agent'].includes(mode) ? mode : 'once';
    if (hireNames) rec.names = hireNames;
    if (decision === 'approve' && rec.kind === 'hire' && models && typeof models === 'object') {
      rec.models = {};
      for (const [i, m] of Object.entries(models)) if (rec.items?.[Number(i)]) rec.models[Number(i)] = String(m || '').trim().slice(0, 80);
    }
    if (editedPhases) { rec.edited = JSON.stringify(editedPhases) !== JSON.stringify(cleanPhases(rec.phases)); rec.phases = editedPhases; }
    rec.decidedAt = Date.now();
    const p = this.pending.get(id); this.pending.delete(id);
    this.audit.add('approval', { actor: 'You', project: this.agents[rec.agentId] ? this._pname(this.agents[rec.agentId]) : '', action: `${rec.status}: ${rec.title}`, detail: `${rec.agentName || ''}${rec.mode === 'always' ? ' (always)' : ''}`.trim() });
    this.emit('event', { type: 'approval', approval: rec });
    if (rec.kind === 'project-change') this.store.flush(); else this.store.save();
    if (decision === 'deny' && ['plan', 'merge', 'spawn', 'hire'].includes(rec.kind) && this.agents[rec.agentId]) this.noteRun(this.agents[rec.agentId], false);
    p.resolve({ decision, pick: rec.pick, note: rec.note, only: rec.only, names: rec.names, mode: rec.mode, models: rec.models, phases: rec.kind === 'plan' ? rec.phases : undefined, edited: rec.edited });
    return rec;
  }

  get defaultProvider() { const p = this.store.data.settings.defaultProvider; return this.available.some((x) => x.id === p) ? p : ''; }
  get onboardingDone() { return !!this.store.data.settings.onboardingDone; }
  get orgDone() { return !!this.store.data.settings.orgDone; }
  // How often Apiary looks for a new version: daily, weekly, monthly, or never by itself (manual).
  get updateCheck() { const v = this.store.data.settings.updateCheck; return ['daily', 'weekly', 'monthly', 'manual'].includes(v) ? v : (this.store.data.settings.autoUpdate === false ? 'manual' : 'daily'); }
  get autoUpdate() { return this.updateCheck !== 'manual'; }
  updateDue(now = Date.now()) {
    const every = { daily: 86400000, weekly: 7 * 86400000, monthly: 30 * 86400000 }[this.updateCheck];
    return !!every && now - (this.store.data.settings.lastUpdateCheck || 0) >= every - 60000;
  }
  markUpdateChecked() { this.store.data.settings.lastUpdateCheck = Date.now(); this.store.save(); }
  get meeting() { return { frequency: 'off', time: '00:00', weekday: 0, last: 0, ...(this.store.data.settings.meeting || {}) }; }
  setMeeting(p = {}) {
    const m = { ...this.meeting };
    if (p.frequency !== undefined) { if (!['off', 'daily', 'weekly'].includes(p.frequency)) throw httpErr(400, 'frequency must be off, daily or weekly'); m.frequency = p.frequency; }
    if (p.time !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time)) throw httpErr(400, 'time must look like 00:00'); m.time = p.time; }
    if (p.weekday !== undefined) { const d = Number(p.weekday); if (!Number.isInteger(d) || d < 0 || d > 6) throw httpErr(400, 'weekday must be 0 (Sunday) to 6'); m.weekday = d; }
    if (p.frequency !== undefined && p.frequency !== 'off' && !m.last) m.last = Date.now();   // first meeting at the next scheduled time, not immediately
    this.store.data.settings.meeting = m; this.store.save();
    return this.meeting;
  }
  get modelAutoOn() { return this.store.data.settings.modelAuto === true; }
  get handoverOn() { return this.store.data.settings.handover !== false; }
  get plainEnglish() { return this.store.data.settings.plainEnglish !== false; }
  setSettings({ defaultProvider, onboardingDone, autoUpdate, updateCheck, meeting, plainEnglish, usageLimits, handover, modelAuto, modelAutoAck, recur }) {
    if (modelAuto !== undefined) {
      if (modelAuto && modelAutoAck !== true) throw httpErr(400, 'Please confirm that you understand Apiary may change models without asking, which can use more or fewer tokens');
      this.store.data.settings.modelAuto = !!modelAuto; this.audit.add('settings', { actor: 'You', action: `automatic model changes ${modelAuto ? 'turned on' : 'turned off'}`, detail: '' }); this.store.save();
    }
    if (handover !== undefined) { this.store.data.settings.handover = !!handover; this.store.save(); }
    if (autoUpdate !== undefined) { this.store.data.settings.autoUpdate = !!autoUpdate; if (updateCheck === undefined) this.store.data.settings.updateCheck = autoUpdate ? 'daily' : 'manual'; }
    if (updateCheck !== undefined) { if (!['daily', 'weekly', 'monthly', 'manual'].includes(updateCheck)) throw httpErr(400, 'updateCheck must be daily, weekly, monthly or manual'); this.store.data.settings.updateCheck = updateCheck; this.store.data.settings.autoUpdate = updateCheck !== 'manual'; }
    if (plainEnglish !== undefined) this.store.data.settings.plainEnglish = !!plainEnglish;
    if (usageLimits) this.usage.setLimits(usageLimits);
    if (recur) this.setRecur(recur);
    if (meeting) this.setMeeting(meeting);
    const st = this.store.data.settings;
    if (defaultProvider !== undefined) { if (defaultProvider && !['claude', 'codex'].includes(defaultProvider)) throw httpErr(400, 'Unknown provider'); st.defaultProvider = defaultProvider; }
    if (onboardingDone !== undefined) st.onboardingDone = !!onboardingDone;
    this.store.save();
  }
  // A problem that keeps coming back is not a problem that was fixed: after it has been fixed `after` times in `days` days,
  // the troubleshooter stops replaying the quick fix and digs for the cause with the most capable model. after 0 = off.
  get recur() { const r = this.store.data.settings.recur || {}; return { after: Number.isInteger(r.after) ? r.after : 2, days: Number.isInteger(r.days) ? r.days : 30 }; }   // the third time by default
  setRecur({ after, days } = {}) {
    const cur = this.recur;
    if (after !== undefined) { const n = Number(after); if (!Number.isInteger(n) || n < 0 || n > 10) throw httpErr(400, 'How many earlier fixes must be between 0 and 10 (0 turns it off)'); cur.after = n; }
    if (days !== undefined) { const n = Number(days); if (!Number.isInteger(n) || n < 1 || n > 365) throw httpErr(400, 'The number of days must be between 1 and 365'); cur.days = n; }
    this.store.data.settings.recur = cur; this.audit.add('settings', { actor: 'You', action: cur.after ? `problems that come back: dig deeper after ${cur.after} earlier fix${cur.after > 1 ? 'es' : ''} within ${cur.days} days` : 'digging deeper into problems that come back turned off', detail: '' }); this.store.save(); return cur;
  }
  // How long attached pictures stay on this machine (days; 0 = never delete). Checked at start and every few hours.
  get imageKeepDays() { const v = this.store.data.settings.imageKeepDays; return KEEP_CHOICES.includes(v) ? v : DEFAULT_DAYS; }
  setImageKeepDays(v) { v = Number(v); if (!KEEP_CHOICES.includes(v)) throw httpErr(400, `Choose ${KEEP_CHOICES.filter(Boolean).join(', ')} days or never delete`); this.store.data.settings.imageKeepDays = v; this.store.save(); this.pruneImages(); return v; }
  pruneImages() { try { return this.images.prune(this.imageKeepDays); } catch { return 0; } }
  get memoryEnabled() { return this.store.data.settings.memory !== false; }
  setMemoryEnabled(v) { this.store.data.settings.memory = !!v; this.store.save(); return this.memoryEnabled; }
  // A project has no agent of its own. Whoever is responsible for it (the CEO unless you chose another agent) does the work,
  // using their own name, instructions, secrets, memory and team. The project keeps its folder, plan and chat history.
  _isProject(a) { return !a.parentId && !a.kind && !a.member; }
  _persona(a) { if (!this._isProject(a)) return a; const o = this.ownerOf(a); return o && o.id !== a.id ? o : a; }
  // Whose team is it: for a project led by the CEO, the CEO's team of specialists.
  _teamRoot(a) { const r = this.rootOf(a); if (!this._isProject(r)) return r; const p = this._persona(r); return p.kind === 'general' ? p : r; }
  _mkey(a) { const p = this._persona(a); return p.memKey || slug(p.name); }
  _pname(a) { const r = this.rootOf(a); return r.kind === 'general' ? '' : r.name; }
  _pkey(a) { const r = this.rootOf(a); return r.git?.repo || r.cwd || r.id; }
  _skillProject(agent) {
    const task = this.tasks.all[this.curTask.get(agent.id)];
    if (task) return task.project || null;
    const root = this.rootOf(agent);
    return this.projectFor.get(agent.id) || (this._isProject(root) ? root.id : null);
  }
  // The room an agent is working in: the general chat, one project, or one standalone task. Each room has its own memory.
  _room(a) {
    const r = this.rootOf(a); if (r.kind !== 'general') return this._pkey(a);
    return this.msgRoom.get(a.id) || this._roomOfTask(this.tasks.all[this.curTask.get(a.id)]) || this._pkey(a);
  }
  // A standalone task (made by you, not in a project) and a support ticket are rooms of their own. Subtasks belong to the room of the task above them.
  _roomOfTask(t) {
    for (let n = 0; t && n < 10; n++) {
      if (String(t.ref || '').startsWith('ticket:')) return `ticket:${t.ref.slice(7)}`;
      if (!t.parent) return !t.project && t.source === 'human' ? `task:${t.id}` : null;
      t = this.tasks.all[t.parent];
    }
    return null;
  }
  // The chat for one room: every message any agent wrote while working in it, oldest first.
  roomMessages(room) { const out = []; for (const list of Object.values(this.store.data.messages)) for (const m of list) if (m.room === room) out.push(m); return out.sort((a, b) => a.ts - b.ts); }
  _roomName(key) {
    if (String(key).startsWith('task:')) return this.tasks.list.find((x) => x.id === key.slice(5))?.title || 'a task';
    const r = Object.values(this.agents).find((x) => !x.parentId && x.kind !== 'general' && this._pkey(x) === key); return r ? `project ${r.name}` : 'another room';
  }
  // Who worked on something in another room, by name only. Nothing from the other room's chat or memory is shown.
  _whoKnows(agent, prompt) {
    if (!this.memoryEnabled) return '';
    const qw = words(prompt); if (!qw.length) return '';
    const room = this._room(agent), need = Math.min(2, qw.length), seen = new Map();
    for (const m of this.memory.items) {
      if (m.kind !== 'episode' || !m.project || m.project === room || !m.who || m.who === 'Team meeting' || this.memory.score(m, qw) < need) continue;
      const k = `${m.who}|${m.project}`; if (!seen.has(k)) seen.set(k, { who: m.who, room: m.project });
    }
    const list = [...seen.values()].slice(0, 3); if (!list.length) return '';
    return `\n\nWHO MAY KNOW (from other rooms, which are kept apart from this one): ${list.map((x) => `${x.who} (${this._roomName(x.room)})`).join('; ')}. You can ask them directly with an apiary-send block, without asking for approval. Do not guess what is in their rooms.\n`;
  }
  // Remember one finished task for this agent, its project, and (through the project) its teammates.
  _record(agent, userText, from, final) {
    if (!this.memoryEnabled || !final || !String(final).trim() || from?.id === 'meeting') return;
    const asked = from ? `${from.name} asked` : 'Task';
    this.memory.add({ kind: 'episode', agent: this._mkey(agent), project: this._room(agent), who: agent.name, text: this._redact(`${asked}: ${userText.replace(/\s+/g, ' ').slice(0, 500)} → ${String(final).replace(/\s+/g, ' ').slice(0, 800)}`) });
  }
  memoryPreview(agentId, q = '') {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    return this.memory.context(this._mkey(a), this._room(a), q, { budget: 6000 });
  }

  defaultModel(provider) { return provider === 'mock' ? '' : this.connections.get(provider).model || ''; }

  // ---------- providers ----------
  // Which way each AI is reached right now: its chosen method, falling back to the other if that one is unusable.
  resolveMethod(provider) {
    if (provider === 'mock') return process.env.APIARY_MOCK === '1' ? 'cli' : null;
    const c = this.connections.get(provider);
    const cliOk = !!which(provider), apiOk = !!c.apiKey;
    if (c.method === 'api') return apiOk ? 'api' : cliOk ? 'cli' : null;
    return cliOk ? 'cli' : apiOk ? 'api' : null;
  }
  get available() {
    return ['claude', 'codex', 'mock']
      .map((id) => ({ id, method: this.resolveMethod(id) }))
      .filter((p) => p.method)
      .map((p) => ({ ...p, label: p.id === 'claude' ? 'Claude' : p.id === 'codex' ? 'Codex' : 'Mock (test)' }));
  }

  // ---------- saved agents ----------
  saveDef(fields, id = null) {
    const name = String(fields.name || '').trim().slice(0, 40);
    if (!name) throw httpErr(400, 'Give the agent a name');
    if (fields.provider && !['claude', 'codex', 'mock'].includes(fields.provider)) throw httpErr(400, 'Unknown provider');
    const dup = Object.values(this.defs).find((d) => d.name.toLowerCase() === name.toLowerCase() && d.id !== id);
    if (dup) throw httpErr(409, `You already have an agent called "${name}"`);
    const def = {
      id: id || id8(), name,
      role: String(fields.role || '').slice(0, 200),
      provider: fields.provider || '',
      model: String(fields.model || '').slice(0, 100),
      instructions: String(fields.instructions || '').slice(0, 4000),
    };
    this.defs[def.id] = def;
    this.store.save();
    return def;
  }
  removeDef(id) {
    if (!this.defs[id]) throw httpErr(404, 'No such saved agent');
    delete this.defs[id];
    this.store.save();
  }

  // ---------- the general chat (not part of any project) ----------
  async general() {
    let a = Object.values(this.agents).find((x) => x.kind === 'general');
    if (a) return a;
    const provider = this.defaultProvider || this.available.find((p) => p.id !== 'mock')?.id || this.available[0]?.id;
    if (!provider) throw httpErr(400, 'Connect an AI first (Connections).');
    const cwd = path.join(HOME, 'workspaces', 'general');
    mkdirSync(cwd, { recursive: true });
    a = this._add({ id: id8(), name: 'Assistant', role: 'General assistant', provider, method: this.resolveMethod(provider), model: this.defaultModel(provider), cwd, access: 'safe', parentId: null, depth: 0, approvals: true, kind: 'general', memKey: 'assistant' });
    return a;
  }

  // ---------- organisation chart ----------
  org(rootId) {
    const root = this.agents[rootId];
    if (!root) throw httpErr(404, 'No such project');
    const node = (a) => ({ id: a.id, name: a.name, title: a.title || '', role: a.role, department: a.department || null, departmentLabel: a.department ? DEPARTMENTS[a.department]?.label : null, status: a.status, hired: !!a.hiredAt, reason: a.profile?.reason || '', reports: [] });
    const members = this._roster(root), byId = new Map([[root.id, node(root)], ...members.map((m) => [m.id, node(m)])]);
    for (const m of members) { const up = byId.get(m.reportsTo) || byId.get(root.id); up.reports.push(byId.get(m.id)); }
    byId.get(root.id).helpers = Object.values(this.agents).filter((a) => a.parentId && !a.member && this.rootOf(a).id === root.id).length;
    return byId.get(root.id);
  }

  // ---------- project files ----------
  _fileRoot(agentId) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    return realpathSync(this.rootOf(a).cwd);
  }
  _safePath(agentId, rel = '') {
    const root = this._fileRoot(agentId);
    const full = path.resolve(root, String(rel).replace(/^\/+/, ''));
    if (full !== root && !full.startsWith(root + path.sep)) throw httpErr(400, 'That path is outside the project');
    const parts = path.relative(root, full).split(path.sep);
    if (parts.includes('.git')) throw httpErr(400, 'The .git folder is managed by Apiary');
    // resolve symlinks on the part that exists so a link cannot lead outside
    let probe = full; while (!existsSync(probe) && probe !== root) probe = path.dirname(probe);
    const real = realpathSync(probe);
    if (real !== root && !real.startsWith(root + path.sep)) throw httpErr(400, 'That path is outside the project');
    return { root, full };
  }
  files(agentId, rel = '') {
    const { root, full } = this._safePath(agentId, rel);
    let st; try { st = statSync(full); } catch { throw httpErr(404, 'No such folder'); }
    if (!st.isDirectory()) throw httpErr(400, 'Not a folder');
    const items = readdirSync(full, { withFileTypes: true }).filter((e) => !['.git', 'node_modules'].includes(e.name)).map((e) => {
      const s = statSync(path.join(full, e.name));
      return { name: e.name, type: e.isDirectory() || s.isDirectory() ? 'dir' : 'file', size: s.size, mtime: s.mtimeMs };
    }).sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1));
    return { path: path.relative(root, full), items };
  }
  readFile(agentId, rel) {
    const { full } = this._safePath(agentId, rel);
    let st; try { st = statSync(full); } catch { throw httpErr(404, 'No such file'); }
    if (!st.isFile()) throw httpErr(400, 'Not a file');
    return { full, size: st.size, name: path.basename(full) };
  }
  writeFile(agentId, rel, content) {
    if (typeof content !== 'string') throw httpErr(400, 'content must be text');
    if (Buffer.byteLength(content) > 2_000_000) throw httpErr(413, 'Files up to 2 MB can be saved here');
    const { full, root } = this._safePath(agentId, rel);
    if (full === root) throw httpErr(400, 'Give the file a name');
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content);
    return { path: path.relative(root, full) };
  }
  deleteFile(agentId, rel) {
    const { full, root } = this._safePath(agentId, rel);
    if (full === root) throw httpErr(400, 'Cannot delete the project folder');
    let st; try { st = statSync(full); } catch { throw httpErr(404, 'No such file'); }
    if (st.isDirectory()) throw httpErr(400, 'Only files can be deleted here');
    unlinkSync(full);
  }

  // ---------- hiring ----------
  _scope(root) { return root.kind === 'general' ? 'org' : root.id; }
  _standing(agent) { const p = this._persona(agent); return (p.mdFile && orgfiles.readStanding(p.mdFile)) || p.instructions || ''; }

  _takenMemberNames(root) {
    const active = this.tree(root.id).map((id) => this.agents[id]?.name);
    const claimed = this._claimedNames?.get(root.id) || [];
    return new Set([...active, ...claimed].filter(Boolean).map((name) => name.toLowerCase()));
  }

  // Create a permanent team member: name (comic-book style unless given), full profile, Markdown file.
  async _makeMember(root, spec) {
    // Names being handed out right now count as taken too: two hires at the same moment must not pick the same codename.
    const claimed = (this._claimedNames ||= new Map()); if (!claimed.has(root.id)) claimed.set(root.id, new Set());
    const mine = claimed.get(root.id);
    const taken = this._takenMemberNames(root);
    const title = String(spec.title || spec.name || 'Specialist').trim().slice(0, 60);
    const dept = DEPARTMENTS[spec.department] ? spec.department : inferDepartment(title, spec.role);
    let name = String(spec.name || '').trim().slice(0, 40) || pickName(dept, taken);
    if (taken.has(name.toLowerCase())) {
      if (spec.exactName) throw httpErr(409, `The name "${name}" is already in use on this team.`);
      let i = 2;
      while (taken.has(`${name} ${i}`.toLowerCase())) i++;
      name = `${name} ${i}`;
    }
    mine.add(name);
    try {
    const profile = buildProfile({ name, title, role: spec.role, department: dept, reason: spec.reason, instructions: spec.instructions, guardrails: spec.guardrails });
    const boss = this.agents[spec.reportsTo] || root;
    const child = await this._makeChild(root, { name, title, role: profile.role, instructions: profile.instructions, provider: spec.provider || root.provider, model: spec.model, member: true, consult: spec.consult !== false, memKey: slug(title), department: profile.department, profile, reportsTo: boss.id, hiredAt: Date.now() });
    child.mdFile = orgfiles.writeAgent(this._scope(root), child.memKey, { name, title, department: profile.departmentLabel, reportsTo: boss.name, reason: spec.reason, instructions: profile.instructions, hired: child.hiredAt });
    this.store.save();
    return child;
    } finally { mine.delete(name); }
  }

  // A proposal is turned into complete profiles (instructions + guardrails), shown for approval, then the agents join the team.
  // Discovery: read what a host runs (VMs, containers) over SSH and offer each new find as an "Is this right?" card.
  // Read-only on the host. The person pressing the button is the approval; the login comes from the vault.
  // ---------- the Library ----------
  icon(id) { return iconFor(path.join(path.dirname(this.store.file), 'icons'), id, this.iconFetch || fetch); }
  library() { return { entries: libraryView(), vault: { exists: this.vault.exists, unlocked: this.vault.unlocked } }; }
  // Makes the login in the vault and the device on the map, already linked. The password is never kept on the map.
  addFromLibrary(libId, b = {}) {
    const bad = (status, message) => Object.assign(new Error(message), { status });
    const e = libraryEntry(libId); if (!e) throw bad(404, 'No such library entry');
    const m = e.methods.find((x) => x.id === b.method) || e.methods[0];
    const name = String(b.name || e.name).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 60);
    if (!name) throw bad(400, 'Give it a name');
    const address = e.fixed ? e.fixed.address : String(b.address || '').trim();
    if (!address) throw bad(400, e.id === 'website' ? 'Enter the web address' : 'Enter its address (a name or IP like 10.0.0.5)');
    if (this.infra.byName(name)) throw bad(409, `You already have "${name}"`);
    const port = b.port === undefined || b.port === '' ? m.port : Number(b.port);
    let url = '', host = address;
    if (e.id === 'website') { if (!/^https?:\/\/[^\s]+$/i.test(address)) throw bad(400, 'The web address must start with http:// or https://'); url = address; host = ''; }
    else if (e.fixed) { url = e.fixed.url; host = ''; }
    else if (e.web && m.id !== 'ssh') url = `${e.web.scheme}://${address}:${port || e.web.port}`;
    let secret = '';
    if (m.secret) {
      const value = String(b.secret || ''); if (!value) throw bad(400, m.secret === 'ssh' && b.auth === 'key' ? 'Paste the private key' : `Enter the ${m.secret === 'token' ? 'token' : 'password'}`);
      let user = String(b.username || m.user || '').trim();
      if (e.id === 'google') { const gk = parseGoogleKey(value); if (!gk) throw bad(400, 'That is not a Google service-account key. Paste the whole JSON file from the Google Cloud console.'); user = gk.client_email; }
      if (m.secret !== 'token' && !user) throw bad(400, 'Enter the username');
      let n = `${name} login`, k = 2; while (this.vault.byName(n)) n = `${name} login ${k++}`;
      this.vault.add(n, value, `Made from the Library (${e.name})`, user, m.secret === 'ssh' ? { type: 'ssh', host, port: port || 22, auth: b.auth === 'key' ? 'key' : 'password' } : { type: m.secret });
      secret = n;
    }
    const it = this.infra.add({ name, type: e.type, address: host, port: Number.isInteger(port) ? port : 0, url, secret, lib: e.id, via: m.id, notes: `${e.name}, connected with ${m.label.toLowerCase()}.` });
    this.audit.add('infra', { actor: 'You', action: 'added a device from the Library', detail: `${it.name} (${e.name})` });
    this.emit('event', { type: 'infra' });
    return it;
  }
  // Reachability, and for an SSH login also a real sign-in with a harmless command, so "works" means it works.
  async testDevice(id) {
    const wasOk = this.infra.get(id)?.status?.ok;
    const it = await this.infra.test(id, { notify: false }), rawOk = it.status?.ok;
    if (it.status?.ok && it.secret && this.vault.unlocked && (it.lib === 'cloudflare' || it.lib === 'google')) {
      try {
        const sec = this.vault.byName(it.secret), value = sec && this.vault.value(sec.id);
        if (value) {
          const r = await (it.lib === 'cloudflare' ? verifyCloudflare : verifyGoogle)(value, this.cloudFetch || fetch);
          it.status = { ...it.status, ok: r.ok, detail: this.vault.redact(r.detail) }; this.infra._save();
        }
      } catch { /* leave the plain result */ }
    } else if (it.status?.ok && it.secret && this.vault.unlocked && apiInfo(it.lib) && this.vault.list().find((x) => x.name === it.secret)?.type === 'token') {
      try {
        const sec = this.vault.byName(it.secret), value = sec && this.vault.value(sec.id);
        const scheme = (it.url || '').startsWith('http://') ? 'http' : 'https';
        if (value) { const r = await verifyApi(it.lib, { host: it.address, port: it.port, scheme }, value, this.apiGet); if (r) { it.status = { ...it.status, ok: r.ok, detail: this.vault.redact(r.detail) }; this.infra._save(); } }
      } catch { /* leave the plain result */ }
    } else if (it.status?.ok && it.secret && this.vault.unlocked) {
      try {
        const sec = this.vault.byName(it.secret), meta = sec && this.vault.list().find((x) => x.id === sec.id);
        if (meta && meta.type === 'ssh') {
          const EV = envName(sec.name), user = this.vault.user(sec.id), value = this.vault.value(sec.id);
          const env = { [EV]: value, [`${EV}_USER`]: user, [`${EV}_HOST`]: meta.host || it.address, [`${EV}_PORT`]: String(meta.port || 22), [`${EV}_AUTH`]: meta.auth || 'password' };
          const r = await (this.discoveryRun || sshRun)({ name: sec.name, env, shell: 'sh', script: 'echo apiary-ok\n', timeoutMs: 20000 });
          const ok = r.code === 0 && /apiary-ok/.test(r.stdout || '');
          it.status = { ...it.status, ok, detail: ok ? `${it.status.detail}, and the login works` : `${it.status.detail}, but the login was refused: ${this.vault.redact(explainSsh(r.stderr, r.code))}` };
          this.infra._save();
        }
      } catch { /* leave the plain result */ }
    }
    if (it.status && it.status.ok !== rawOk) this.infra.record(it);   // the login check changed the answer
    if (it.status && wasOk !== undefined && wasOk !== it.status.ok) try { this.infra.onChange?.(it, wasOk); } catch { /* listeners must not break a test */ }
    return it;
  }
  async discover(id) {
    const host = this.infra.get(id), bad = (status, message) => Object.assign(new Error(message), { status });
    if (!host) throw bad(404, 'No such device');
    if (!host.secret) throw bad(400, 'Link an SSH login to this device first (press Update and choose its login).');
    if (!this.vault.unlocked) throw bad(423, 'The vault is locked. Unlock it first (Secrets page).');
    const sec = this.vault.byName(host.secret); if (!sec) throw bad(400, `The login "${host.secret}" is not in the vault.`);
    const meta = this.vault.list().find((x) => x.id === sec.id) || {}, type = typeOf(meta), user = this.vault.user(sec.id), value = this.vault.value(sec.id);
    if (type === 'token' || value === null) throw bad(400, `Discover needs an SSH login or a username and password, and "${host.secret}" is an API token. The token is used for the official API only, so there is nothing to discover over SSH here. To also list its machines, press Update and add an SSH login.`);
    if (!user) throw bad(400, `The login "${host.secret}" needs a username.`);
    const addr = type === 'ssh' ? meta.host : host.address; if (!addr) throw bad(400, 'Give the device an address first.');
    if (this.discovering.has(id)) throw bad(409, 'Discovery is already running for this device.');
    this.discovering.add(id);
    try {
      const EV = envName(sec.name), env = { [EV]: value, [`${EV}_USER`]: user, [`${EV}_HOST`]: addr, [`${EV}_PORT`]: String(type === 'ssh' ? meta.port || 22 : 22), [`${EV}_AUTH`]: type === 'ssh' ? meta.auth || 'password' : 'password' };
      const redact = (t) => this.vault.redact(String(t));
      const { detected, found } = await discoveryProbe((shell, script) => (this.discoveryRun || sshRun)({ name: sec.name, env, shell, script }), redact);
      const now = Date.now(), added = [], waiting = [], known = [], seen = new Set(found.map((f) => f.key)), notes = [];
      const under = this.infra.items.filter((i) => i.parentId === host.id);
      for (const f of found) {
        const alt = `${f.name} (${host.name})`.slice(0, 60);
        const ex = under.find((i) => i.found?.key === f.key) || under.find((i) => [f.name, alt].some((n) => n.toLowerCase() === i.name.toLowerCase()));
        if (ex) { ex.found = { ...(ex.found || {}), key: f.key, status: f.status, at: now }; (ex.state === 'proposed' ? waiting : known).push(ex.name); continue; }
        if (added.length >= 200) { notes.push('More than 200 new items were found. Confirm these first, then press Discover again for the rest.'); break; }
        const name = this.infra.byName(f.name) ? alt : f.name;
        if (this.infra.byName(name)) { notes.push(`"${f.name}" was skipped because the name is already used elsewhere on the map.`); continue; }
        try {
          const it = this.infra.add({ name, type: f.kind, address: f.address || undefined, parentId: host.id, notes: `Found by Discovery on ${host.name}.`, why: `Found on ${host.name} (${f.label}). It was ${f.status} when found.` }, { proposed: true, by: 'Discovery' });
          it.found = { key: f.key, tag: f.tag, status: f.status, at: now }; added.push(it.name);
        } catch (e) { notes.push(`Could not add "${f.name}": ${e.message}`); }
      }
      const okTags = new Set(detected.filter((d) => d.ok).map((d) => d.tag));
      const missing = under.filter((i) => i.state !== 'proposed' && i.found?.key && okTags.has(i.found.tag || i.found.key.split(':')[0]) && !seen.has(i.found.key)).map((i) => i.name);
      this.infra._save();
      this.audit.add('infra', { actor: 'You', action: `ran Discovery on "${host.name}"`, detail: `${added.length} new, ${known.length + waiting.length} already known${missing.length ? `, ${missing.length} not found` : ''}` });
      if (added.length) this.emit('event', { type: 'infra' });
      return { host: host.name, detected, added, waiting, known: known.length, missing, notes, at: now, nothing: !detected.length };
    } finally { this.discovering.delete(id); }
  }

  // An agent suggests devices, links or a question about the person's infrastructure. They appear as "Is this right?" cards.
  _infra(agent, list) {
    const who = this._persona(agent);
    const r = this.infra.propose(who.name, list);
    if (r.added.length) this.emit('event', { type: 'infra' });
    if (r.added.length) this._msg(agent, { role: 'system', text: `Added ${r.added.length} suggestion${r.added.length > 1 ? 's' : ''} to the Infrastructure page for you to confirm: ${r.added.map((i) => i.name).join(', ')}.` });
    for (const n of r.notes) this._msg(agent, { role: 'system', text: n, error: true });
    return r;
  }
  async _hire(proposer, hires, notes) {
    const root = this._teamRoot(proposer);
    const roster = this._roster(root);
    const titles = new Set(roster.map((m) => (m.title || m.name).toLowerCase()));
    const taken = this._takenMemberNames(root);
    const ok = [];
    // Every hire that is not made says why, in the chat and the activity log, so nothing is dropped silently.
    const drop = (text) => { notes.push(text); this._log(proposer, `! ${text}`); this._msg(proposer, { role: 'system', text }); };
    this._log(proposer, `? hire proposal received: ${hires.map((h) => h.title || h.name).join(', ')}`);
    for (const h of hires.slice(0, 8)) {
      const title = String(h.title || h.name).trim().slice(0, 60);
      if (titles.has(title.toLowerCase())) { drop(`Not hired: there is already a ${title} on the team. Use apiary-assign to give them work.`); continue; }
      if (this.tree(root.id).length + ok.length >= this.limits.maxAgents) { drop(`Not hired: the team is at its size limit, so a ${title} cannot be added.`); continue; }
      titles.add(title.toLowerCase());
      const dept = DEPARTMENTS[h.department] ? h.department : inferDepartment(title, h.role);
      const fit = h.name ? fitName(h.name, 40) : { name: '', cut: false };
      if (fit.cut) this._msg(proposer, { role: 'system', text: `The name "${h.name}" is longer than 40 characters, so it was shortened to "${fit.name}". Ask for a shorter name if you prefer.` });
      const name = fit.name || pickName(dept, taken);
      taken.add(name.toLowerCase());
      const provider = this.available.some((p) => p.id === h.provider) ? h.provider : root.provider;
      const want = String(h.reportsTo || '').toLowerCase();
      const same = (m) => m.name.toLowerCase() === want || (m.title || '').toLowerCase() === want;
      const up = [root, ...roster].find(same) || ok.find((o) => o.name.toLowerCase() === want || o.title.toLowerCase() === want) || (proposer.member ? proposer : root);
      const advice = suggestModel({ provider, department: dept, role: h.role, complexity: h.complexity, models: this._modelList(provider) });
      ok.push({ title, name, provider, advice, spec: { ...h, title, department: dept }, named: !!fit.name, reportsTo: up.id || null, reportsToName: up.name, profile: buildProfile({ name, title, role: h.role, department: dept, reason: h.reason, instructions: h.instructions, guardrails: h.guardrails }) });
    }
    if (!ok.length) return;
    let chosen = ok.map((x, i) => ({ x, i })), names = {}, models = {};
    if (this._needsApproval(proposer)) {
      this._setStatus(proposer, 'waiting');
      this.emit('event', { type: 'activity', agentId: proposer.id, text: 'Waiting for your approval to hire' });
      this._msg(proposer, { role: 'system', text: `Proposed hire waiting for your approval on the Approvals page: ${ok.map((x) => x.title).join(', ')}.` });
      const r = await this._ask(proposer, {
        kind: 'hire', teamId: root.id, title: `${proposer.name} suggests hiring ${ok.length} ${ok.length > 1 ? 'people' : 'person'}`,
        items: ok.map((x) => ({ name: x.name, title: x.title, role: x.profile.role, department: x.profile.department, departmentLabel: x.profile.departmentLabel, reason: x.profile.reason, provider: x.provider, reportsTo: x.reportsToName, instructions: x.profile.instructions, guardrails: x.profile.guardrails, suggestedModel: x.advice.model, modelWhy: x.advice.why, modelOptions: this._modelList(x.provider).map((m) => m.id) })),
      });
      if (r.decision === 'deny') { notes.push(`The human did not approve these hires${r.note ? ': ' + r.note : ''}. Carry on without them or propose something different.`); return; }
      if (r.only) { const skipped = ok.length - r.only.length; chosen = chosen.filter(({ i }) => r.only.includes(i)); if (skipped) notes.push(`The human approved only some hires; ${skipped} were not hired.`); }
      names = r.names || {}; models = r.models || {};
      if (r.note) notes.push(`Human note: ${r.note}`);
    }
    const hired = [], made = new Map();
    for (const { x, i } of chosen) {
      // a manager proposed in the same batch only counts if they were actually hired
      const boss = x.reportsTo || made.get(x.reportsToName) || root.id;
      const pickedModel = i in models ? models[i] : x.advice.model;
      let child;
      try {
        child = await this._makeMember(root, { ...x.spec, name: names[i] || x.name, exactName: x.named || Object.hasOwn(names, i), provider: x.provider, model: x.provider === 'mock' ? '' : pickedModel, reportsTo: boss });
      } catch (e) {
        if (e.status !== 409) throw e;
        drop(`Could not hire the ${x.title}. ${e.message} Propose the hire again with a different name.`);
        continue;
      }
      made.set(x.name, child.id);
      this._msg(root, { role: 'system', text: `Hired ${child.name}, ${x.title} (${x.profile.departmentLabel}), reporting to ${this.agents[child.reportsTo]?.name || root.name}`, agentId: child.id });
      hired.push(`${child.name} (${x.title})`);
    }
    if (hired.length) notes.push(`Hired: ${hired.join(', ')}. They are now permanent team members: hand them work with apiary-assign.`);
  }

  // The standing organisation, offered as a team for new projects.
  _orgTeamDef() {
    const g = Object.values(this.agents).find((x) => x.kind === 'general');
    const members = g ? this._roster(g) : [];
    if (!members.length) return null;
    return { id: 'org', name: 'My organisation', lead: { name: g.name, role: g.role, instructions: this._standing(g) },
      members: members.map((m) => ({ name: m.name, title: m.title || m.name, role: m.role, department: m.department, instructions: m.profile?.custom || '', provider: m.provider, model: m.model, consult: m.consult !== false })) };
  }

  // ---------- organisation: the CEO and the standing team ----------
  // One short question at a time, written by the AI, until it knows enough to propose a team.
  async interview({ answers = [], ceoName = '', finish = false, workforce = null } = {}) {
    answers = (Array.isArray(answers) ? answers : []).map((a) => ({ q: String(a.q || '').slice(0, 400), a: String(a.a || '').slice(0, 1500) }));
    const transcript = answers.map((a, i) => `Q${i + 1}: ${a.q}\nA${i + 1}: ${a.a}`).join('\n\n');
    const system = `ONBOARDING INTERVIEW. You are helping a person set up their personal organisation of AI agents: a CEO and a few specialists. Interview them to learn their setup and goals. Ask ONE short question at a time (the person can pick several of your choices and add their own words, so offer choices that can be combined and say so when they cannot), each building on earlier answers (their infrastructure and network, servers and hosting, websites, tools they use, what they want help with, how much the agents may change without asking, how they like to be kept informed). Offer 2 to 5 short quick-answer choices. Never ask for passwords, keys or tokens: those go in an encrypted vault later. Ask only questions that resolve material uncertainty. No minimum or maximum number of questions. Do not repeat answered questions. Finish as soon as the goals, constraints and responsibilities are clear. ${finish ? 'The user chose to finish: summarise now, do not ask another question.' : ''}\n` +
      'Reply with JSON only, no other text. To ask: {"question":"...","choices":["..."]}. When you know enough: {"done":true,"overview":"markdown summary of their setup and goals, no secrets","team":[{"title":"Job title","department":"engineering|marketing|design|security|networking|research|data|product|operations|finance|legal","role":"what they do","reason":"why this person needs them","instructions":"specifics for this setup"}]} with only specialists that fit what they said and no one they do not need. If the user already selected a workforce, respect that selection, including CEO-only; do not propose additional hires.';
    let out;
    try { out = await this._oneShot(system, `CEO: ${String(ceoName).slice(0, 40)}\nSelected workforce: ${Array.isArray(workforce) ? JSON.stringify(workforce.map(t => ({title: String(t.title || '').slice(0, 60), name: String(t.name || '').slice(0, 40)}))) : 'not selected'}\nInterview so far:\n${transcript}\n${finish ? 'Finish now.' : 'Continue.'}`); }
    catch (e) { out = null; this._lastInterviewError = e.message; }
    let j = null;
    try { const m = /\{[\s\S]*\}/.exec(out || ''); if (m) j = JSON.parse(m[0]); } catch { j = null; }
    if (!j || (!j.done && !j.question) || (finish && !j.done)) j = fallbackInterview(answers, finish);
    if (!j.done && answers.some(a => a.q.trim().toLowerCase() === String(j.question).trim().toLowerCase())) j = fallbackInterview(answers, true);
    if (!j.done) return { question: String(j.question).slice(0, 400), choices: [].concat(j.choices || []).map(String).slice(0, 5).map((c) => c.slice(0, 80)), asked: answers.length + 1 };
    const taken = new Set([ceoName].filter(Boolean));
    const team = (Array.isArray(workforce) ? workforce : Array.isArray(j.team) ? j.team : []).slice(0, 8).filter((t) => t && String(t.title || '').trim()).map((t) => {
      const title = String(t.title).trim().slice(0, 60), dept = DEPARTMENTS[t.department] ? t.department : inferDepartment(title, t.role);
      const name = (Array.isArray(workforce) ? String(t.name || '').trim().slice(0,40) : '') || pickName(dept, taken); taken.add(name.toLowerCase());
      const profile = buildProfile({ name, title, role: t.role, department: dept, reason: t.reason, instructions: t.instructions });
      return { name, title, department: dept, departmentLabel: profile.departmentLabel, role: String(t.role || '').slice(0, 300), reason: String(t.reason || '').slice(0, 400), custom: String(t.instructions || '').slice(0, 2000), instructions: profile.instructions, guardrails: profile.guardrails };
    });
    return { done: true, overview: String(j.overview || '').slice(0, 5000), team, suggestedCeoName: ceoName || pickName('leadership', taken) };
  }
  // A single question to the AI with no project, tools or memory. Used for the interview.
  async _oneShot(system, prompt) {
    const provider = this.defaultProvider || this.available.find((p) => p.id !== 'mock')?.id || this.available[0]?.id;
    if (!provider) throw httpErr(400, 'Connect an AI first (Connections).');
    const cwd = path.join(HOME, 'workspaces', 'interview');
    mkdirSync(cwd, { recursive: true });
    const agent = { id: 'interview', name: 'Interviewer', role: '', provider, method: this.resolveMethod(provider), model: this.defaultModel(provider), cwd, access: 'safe', depth: 0 };
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 180000);
    try {
      const res = await providers.pick(agent).run({ agent, prompt, system, signal: ctl.signal, history: [], conn: agent.method === 'api' ? this.connections.get(provider) : null, onText() {}, onActivity() {}, onLog() {} });
      this._usage(agent, res, system, prompt);
      return res.text;
    } finally { clearTimeout(timer); }
  }

  // Turn the interview into the CEO (the main chat agent) and its team. Safe to run again: it only adds.
  async createOrg({ ceoName, ceoProfile = '', overview, team = [] } = {}) {
    const g = await this.general();
    const name = String(ceoName || '').trim().slice(0, 40) || pickName('leadership', new Set());
    if (this.store.data.settings.orgDone && g.name !== name && Object.values(this.agents).some((a) => a.id !== g.id && a.name.toLowerCase() === name.toLowerCase())) throw httpErr(409, `Someone is already called ${name}`);
    Object.assign(g, { name, title: 'CEO', role: 'Chief executive: understands what you need, hands each job to the right specialist, and reports back', department: 'leadership', team: { id: 'org', name: 'My organisation', leadName: name }, org: true, memKey: 'ceo' });
    const ov = String(overview || '').trim();
    if (ov) orgfiles.writeCompany(`# About my setup\n\n${ov}\n`);
    g.mdFile = orgfiles.writeAgent('org', 'ceo', { name, title: 'CEO', department: 'Leadership', reportsTo: 'you', reason: '', instructions: 'You are the CEO of this person\'s organisation. Decide who should do each job, hand it over, and give the human a short, clear summary when it is done. Do not do specialist work yourself when a team member can. Use the overview of their setup (shown below as "About the human\'s setup") to make good decisions.' + (ceoProfile ? '\n\nSpecific responsibilities and skills:\n' + String(ceoProfile).slice(0, 2000) : ''), hired: g.createdAt });
    this.emit('event', { type: 'agent', agent: g });
    const made = [];
    for (const t of (Array.isArray(team) ? team : []).slice(0, 8)) {
      if (!t || !String(t.title || '').trim()) continue;
      if (this._roster(g).some((m) => (m.title || m.name).toLowerCase() === String(t.title).trim().toLowerCase())) continue;
      made.push(await this._makeMember(g, { title: t.title, name: t.name, role: t.role, department: t.department, reason: t.reason, instructions: t.custom ?? t.instructions, provider: g.provider, reportsTo: g.id }));
    }
    this.store.data.settings.orgDone = true; this.store.save();
    return { ceo: g, hired: made.length, org: this.org(g.id) };
  }

  // ----- profiles (the Markdown file behind each agent) -----
  profile(agentId) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    let text = ''; try { if (a.mdFile) text = readFileSync(a.mdFile, 'utf8'); } catch { /* none yet */ }
    return { id: a.id, name: a.name, title: a.title || '', role: a.role, department: a.department || '', file: a.mdFile || null, text };
  }
  setProfile(agentId, { name, text } = {}) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    if (name !== undefined) {
      const n = String(name).trim().slice(0, 40);
      if (!n) throw httpErr(400, 'Give the agent a name');
      const root = this.rootOf(a);
      if (this.tree(root.id).some((i) => i !== a.id && this.agents[i]?.name.toLowerCase() === n.toLowerCase())) throw httpErr(409, `Someone on this team is already called ${n}`);
      if (n !== a.name) {
        a.name = n;
        if (a.mdFile) { try { const t = readFileSync(a.mdFile, 'utf8').replace(/^name:.*$/m, `name: ${n}`).replace(/^# .*?( — .*)?$/m, (_, r) => `# ${n}${r || ''}`); orgfiles.writeRaw(a.mdFile, t); } catch { /* file missing */ } }
        this.emit('event', { type: 'agent', agent: a });
      }
    }
    if (text !== undefined) {
      if (!a.mdFile) throw httpErr(409, 'This agent has no profile file');
      if (String(text).length > 20000) throw httpErr(413, 'That profile is too long');
      orgfiles.writeRaw(a.mdFile, String(text));
    }
    this.store.save();
    return this.profile(agentId);
  }


  _clearLease(id) { this.leases.delete(id); this.userLeases.delete(id); this.metaLeases.delete(id); }
  // Who can be given a secret: the CEO, project leads and standing team members, by role (so renaming does not break access).
  _agentLabel(a) {
    const t = a.title && a.title !== a.name ? a.title : '';
    if (a.kind === 'general') return a.name === 'CEO' ? 'CEO' : `${a.name} (CEO)`;
    if (a.member) return t ? `${a.name} (${t})` : a.name;
    // A sub-agent works inside a project; only the project's own root agent leads it.
    if (a.parentId) return `${a.name} (sub-agent)`;
    return `${a.name} (project lead)`;
  }
  eligibleAgents() {
    const seen = new Map();
    for (const a of Object.values(this.agents)) if (a.member || (!a.parentId && !this._isProject(a))) { const k = this._mkey(a); if (!seen.has(k)) seen.set(k, { key: k, label: this._agentLabel(a) }); }
    return [...seen.values()].sort((x, y) => x.label.localeCompare(y.label));
  }

  // ---------- teams ----------
  get teams() { return this.store.data.teams; }
  seedTeams() {
    if (this.store.data.settings.teamsSeeded) return;
    this.store.data.settings.teamsSeeded = true;
    this.saveTeam({
      name: 'Operations team', description: 'A CEO who hands work to the right specialist, who first checks with the others.',
      lead: { name: 'CEO', role: 'Chief executive: understands the request, picks the right specialist, and reports back', instructions: 'You decide who should do the work and never do specialist work yourself. When a report comes back, give the human a short, clear summary.' },
      members: [
        { name: 'Networking', role: 'Network engineer: firewalls, DNS, VPN, routing, reverse proxies', instructions: 'Make careful, reversible network changes and say how to roll back.', consult: true },
        { name: 'Security', role: 'Security engineer: reviews risk, hardening, access, secrets, exposure', instructions: 'Review changes for security risk. If something must be fixed or checked before a change goes ahead, list it as a prerequisite. Block only changes that should not happen at all.', consult: true },
        { name: 'Research', role: 'Researcher: finds facts, compares options, reads documentation', instructions: 'Find reliable facts and say how sure you are.', consult: true },
      ],
    });
  }
  saveTeam(f, id = null) {
    const name = String(f.name || '').trim().slice(0, 40);
    if (!name) throw httpErr(400, 'Give the team a name');
    const dup = Object.values(this.teams).find((t) => t.name.toLowerCase() === name.toLowerCase() && t.id !== id);
    if (dup) throw httpErr(409, `You already have a team called "${name}"`);
    const person = (x, what) => {
      const n = String(x?.name || '').trim().slice(0, 40);
      if (!n) throw httpErr(400, `Every ${what} needs a name`);
      if (x.provider && !['claude', 'codex', 'mock'].includes(x.provider)) throw httpErr(400, 'Unknown provider');
      return { name: n, role: String(x.role || '').slice(0, 300), instructions: String(x.instructions || '').slice(0, 4000), provider: x.provider || '', model: String(x.model || '').slice(0, 100), consult: x.consult !== false };
    };
    const lead = person(f.lead, 'lead');
    const members = (Array.isArray(f.members) ? f.members : []).map((m) => person(m, 'member'));
    if (!members.length) throw httpErr(400, 'Add at least one team member');
    if (members.length > 8) throw httpErr(400, 'A team can have up to 8 members');
    const names = [lead.name, ...members.map((m) => m.name)].map((n) => n.toLowerCase());
    if (new Set(names).size !== names.length) throw httpErr(400, 'Names within a team must be different');
    const t = { id: id || id8(), name, description: String(f.description || '').slice(0, 300), lead, members };
    this.teams[t.id] = t; this.store.save();
    return t;
  }
  removeTeam(id) { if (!this.teams[id]) throw httpErr(404, 'No such team'); delete this.teams[id]; this.store.save(); }
  _roster(lead) { return Object.values(this.agents).filter((a) => a.parentId === lead.id && a.member && !a.retired); }

  // ---------- public API ----------
  async createLead({ name, provider, model, cwd, access, goal, source, base, approvals, team, draftPlan }) {
    const tdef = team === 'org' ? this._orgTeamDef() : team ? this.teams[team] : null;
    if (team && !tdef) throw httpErr(400, 'That team no longer exists');
    if (!this.available.some((p) => p.id === provider)) throw httpErr(400, `Provider "${provider}" is not available. Connect it first.`);
    const method = this.resolveMethod(provider);
    const id = id8();
    const title = (name || goal || 'New project').trim().split('\n')[0].slice(0, 48);
    const pslug = slug(title);
    const fields = { id, name: title, role: `Leads the ${title} project`, provider, method, model: model || this.defaultModel(provider), access: access === 'full' ? 'full' : 'safe', parentId: null, depth: 0, ownerId: this.orgDone ? this._ceo()?.id : undefined, approvals: approvals === undefined ? this.approvalsDefault : !!approvals };

    // Where does the work happen?
    let repo = null;
    if (source) {
      const src = validateSource(source);
      if (src.kind === 'path') {
        if (await git.isRepo(src.spec)) repo = await git.toplevel(src.spec);
        else fields.cwd = src.spec;
      } else {
        const dest = path.join(HOME, 'repos', `${slug(src.spec.replace(/^https?:\/\//, ''))}-${id}`);
        mkdirSync(path.dirname(dest), { recursive: true });
        await github.clone(this.connections.get('github'), src.spec, dest);
        repo = dest;
      }
    } else if (cwd && (await git.isRepo(cwd))) repo = await git.toplevel(cwd);
    else if (cwd) fields.cwd = cwd;

    if (repo) {
      if (method === 'api') throw httpErr(400, 'Web (API key) agents cannot edit files. Use the terminal connection for repository projects.');
      const baseBranch = base || (await git.currentBranch(repo));
      const start = await git.startRef(repo, baseBranch);
      if (!(await git.refExists(repo, start))) throw httpErr(400, `Branch "${baseBranch}" was not found in that repository`);
      const branch = `apiary/${pslug}-${id}/lead`;
      const wt = path.join(HOME, 'worktrees', id, 'lead');
      mkdirSync(path.dirname(wt), { recursive: true });
      await this._lock(repo, () => git.worktreeAdd(repo, wt, branch, start)).catch((e) => { throw httpErr(400, e.message); });
      fields.cwd = wt;
      fields.git = { repo, base: baseBranch, branch, slug: `${pslug}-${id}`, source: source || repo, prUrl: null };
    } else if (!fields.cwd) {
      fields.cwd = path.join(HOME, 'workspaces', `${pslug}-${id}`);
      fields.own = true;   // a folder Apiary made for this project
    }
    mkdirSync(fields.cwd, { recursive: true });
    if (fields.own) for (const d of ['documents', 'data']) mkdirSync(path.join(fields.cwd, d), { recursive: true });
    if (tdef) Object.assign(fields, { role: tdef.lead.role || 'Team lead', instructions: tdef.lead.instructions, department: 'leadership', memKey: slug(tdef.lead.name), team: { id: tdef.id, name: tdef.name, leadName: tdef.lead.name } });
    const agent = this._add(fields);
    if (tdef) {
      for (const m of tdef.members) {
        const prov = this.available.some((p) => p.id === m.provider) ? m.provider : provider;
        await this._makeMember(agent, { title: m.title || m.name, name: m.title ? m.name : undefined, role: m.role, department: m.department, instructions: m.instructions, reason: `${tdef.name} needs a ${(m.title || m.name).toLowerCase()} specialist`, provider: prov, model: m.model || undefined, consult: m.consult !== false, reportsTo: agent.id });
      }
    }
    if (draftPlan === true) {
      const brief = (goal || '').trim() || title;
      this.send(agent.id, `Draft a phased plan for this project. Propose it with apiary-plan. Ask in chat if essential information is missing. Do not start implementation or delegate work.\n\nProject goal:\n${brief}`, null, { draftPlan: true, noQuick: true, noTask: true }).catch(() => {});
    } else if (goal) this.send(agent.id, goal).catch(() => {});
    return agent;
  }

  // Work that is running or waiting on the person. An update waits for this to reach zero.
  busy() {
    const ids = new Set([...this.chains.keys(), ...this.ctls.keys(), ...Object.values(this.agents).filter((a) => a.status === 'working' || a.status === 'waiting').map((a) => a.id)]);
    const pend = Object.values(this.store.data.approvals).filter((r) => r.status === 'pending');
    // An agent that is waiting for its own approval is one piece of work, not two.
    const extra = pend.filter((r) => !ids.has(r.agentId)).length;
    return { runs: ids.size, approvals: pend.length, total: ids.size + extra };
  }
  // While an update is queued, no new work starts: messages are refused with a clear reason until it is cancelled or installed.
  holdNewWork(on) { this.updateHold = !!on; }
  send(agentId, text, from = null, opts = {}) {
    const task = opts.taskId && this.tasks.assertLegacy(opts.taskId);
    const agent = this.agents[agentId];
    if (!agent) throw httpErr(404, 'No such agent');
    if (agent.retired) throw httpErr(409, `${agent.name} is retired. Bring them back first (Restore on their page) to give them work. Their record is kept.`);
    if (this.updateHold) throw httpErr(409, 'An update is waiting for the current work to finish, so new messages are held. Send it again after the update has installed.');
    // Plain-word commands that need no AI (cancel, switch everyone to another AI) are done right here, ahead of any queued work.
    if (!from && !opts.noQuick) { const q = this._quick(agent, text, opts); if (q !== null) return Promise.resolve(q); }
    const rt = this.rootOf(agent);
    if (rt.kind !== 'general' && this.stageOf(rt) === 'closed') throw httpErr(409, 'This project is closed. Reopen it (Projects page) to continue. Nothing has been deleted.');
    const project = this.agents[task?.project || this.tasks.all[opts.managedTaskId]?.project || this.projectFor.get(agent.id)] || rt;
    if (this._isProject(project) && project.ownerId && !this.ownerOf(project)) {
      const replacement = this._ceo();
      if (replacement && !this._pendingProjectChange(project.id)) this.requestProjectChange(project.id, { agent: replacement.id });
      throw httpErr(409, 'The project owner is unavailable. Approve a new owner before starting work.');
    }
    if (task?.status === 'done' && opts.reopenTask) {
      this.tasks.update(task.id, { status: 'inprogress', reason: 'Reopened by a follow-up message' });
      this.emit('event', { type: 'task', taskId: task.id });
    }
    this.applyPendingProviderFailover();
    const finishTaskRun = this._beginTaskRun(opts.taskId);
    const prev = this.chains.get(agentId) || Promise.resolve();
    const run = prev.catch(() => {}).then(() => this._converse(agent, text, from, opts));
    this.chains.set(agentId, run);
    const clear = () => {
      if (this.chains.get(agentId) === run) this.chains.delete(agentId);
      finishTaskRun();
    };
    run.then(clear,clear);
    return run;
  }

  stop(agentId) {
    const ids = new Set(this.tree(agentId));
    for (const id of ids) {
      this.stopped.add(id);
      this.ctls.get(id)?.abort();
    }
    for (const r of Object.values(this.store.data.approvals)) {
      const p = this.pending.get(r.id);
      if (r.status === 'pending' && p && ids.has(r.agentId)) {
        r.status = 'cancelled'; this.pending.delete(r.id);
        this.emit('event', { type: 'approval', approval: r });
        p.reject(Object.assign(new Error('stopped'), { name: 'AbortError' }));
      }
    }
  }

  // Review screen data: what this agent's branch adds on top of its parent's (or the base branch).
  async diff(agentId) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    const g = a.git;
    if (!g) throw httpErr(409, 'This agent is not working in a git repository');
    const parent = a.parentId ? this.agents[a.parentId] : null;
    const from = parent?.git ? parent.git.branch : await git.startRef(g.repo, g.base);
    return { from, to: g.branch, ...(await git.diff(g.repo, from, g.branch)) };
  }

  // The command that continues this agent's own CLI session in a real terminal.
  resumeCommand(agentId) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    if (a.method === 'api') throw httpErr(409, 'Web agents have no terminal session');
    if (a.provider === 'mock') return `cd ${shq(a.cwd)}`;
    if (!a.sessionId) throw httpErr(409, 'This agent has not started a session yet');
    const cmd = a.provider === 'claude' ? `claude --resume ${shq(a.sessionId)}` : `codex resume ${shq(a.sessionId)}`;
    return `cd ${shq(a.cwd)} && ${cmd}`;
  }
  // "Take over": stop the agent so the person can continue in their own terminal without two writers.
  takeover(agentId) {
    const cmd = this.resumeCommand(agentId);
    this.stop(agentId);
    return { command: cmd };
  }

  async openPr(agentId, { title, body } = {}) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    if (!a.git || a.parentId) throw httpErr(400, 'Pull requests are opened from the lead agent of a repository project');
    if (a.status !== 'idle') throw httpErr(409, 'Wait for the agent to finish first');
    await git.commitAll(a.cwd, `${a.name}: final changes`);
    const t = String(title || a.name).slice(0, 200);
    const url = await github.openPr(this.connections.get('github'), {
      dir: a.cwd, branch: a.git.branch, base: a.git.base, title: t,
      body: String(body || `Work by Apiary agents on "${a.name}".`).slice(0, 8000),
    });
    a.git.prUrl = url;
    this._msg(a, { role: 'system', text: `Opened pull request: ${url}` });
    this.emit('event', { type: 'agent', agent: a });
    this.store.save();
    return url;
  }

  async remove(agentId) {
    if (this.agents[agentId]?.kind === 'general') throw httpErr(400, 'The main chat cannot be deleted');
    if(this.tasks.list.some(t=>t.postgresLink&&t.project===agentId))throw httpErr(409,'Cannot delete a project with PostgreSQL-managed tasks; close the project instead');
    this.stop(agentId);
    const ids = this.tree(agentId);
    for (const id of ids) {
      const a = this.agents[id];
      if (a?.git?.repo && a.cwd) await this._lock(a.git.repo, () => git.worktreeRemove(a.git.repo, a.cwd)).catch(() => {});
      delete this.agents[id];
      delete this.store.data.messages[id];
      delete this.store.data.logs[id];
      this.chains.delete(id);
      this.emit('event', { type: 'removed', id });
    }
    this.store.save();
  }

  // ---------- internals ----------
  _lock(key, fn) {
    const prev = this.locks.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    this.locks.set(key, next);
    return next;
  }
  _add(fields) {
    const agent = { status: 'idle', sessionId: null, createdAt: Date.now(), ...fields };
    this.agents[agent.id] = agent;
    this.emit('event', { type: 'agent', agent });
    this.store.save();
    return agent;
  }
  _setStatus(agent, status) {
    const was = agent.status;
    if (status === 'working' && was !== 'working' && was !== 'waiting') this._workStart.set(agent.id, Date.now());
    else if ((status === 'idle' || status === 'error') && (was === 'working' || was === 'waiting') && this._workStart.has(agent.id)) {
      const ms = Date.now() - this._workStart.get(agent.id); this._workStart.delete(agent.id);
      this.emit('task-done', { agent, ms, failed: status === 'error' });
    }
    agent.status = status;
    this.emit('event', { type: 'agent', agent });
    this.store.save();
  }
  _redact(text) {
    const extra = [...this.leases].flatMap(([, mp]) => [...mp]);
    return this.vault.exists ? this.vault.redact(text, extra) : redactPairs(text, extra);
  }
  _msg(agent, m) {
    if (typeof m.text === 'string') m = { ...m, text: this._redact(m.text) };
    const room = m.room === undefined ? this.msgRoom.get(agent.id) : m.room;
    const msg = { id: id8(), ts: Date.now(), ...m, ...(room ? { room } : {}) };
    this.messages(agent.id).push(msg);
    this.emit('event', { type: 'message', agentId: agent.id, message: msg });
    this.store.save();
    return msg;
  }
  _log(agent, line) {
    line = this._redact(line);
    try { this.audit.fromLog(agent.name, this._pname(agent), line); } catch {}
    const l = this.logs(agent.id);
    l.push(line);
    if (l.length > MAX_LOG) l.splice(0, l.length - MAX_LOG);
    this.emit('event', { type: 'log', agentId: agent.id, line });
    this.store.save();
  }

  _canSpawn(agent) {
    const L = this.limits;
    return agent.depth < L.maxDepth && this.tree(this.rootOf(agent).id).length < L.maxAgents;
  }

  _system(agent, { managedExecution = false } = {}) {
    const names = this.available.filter((p) => p.id !== 'mock').map((p) => p.id).join(', ') || agent.provider;
    const who = this._persona(agent), proj = this._isProject(agent) ? agent : null;
    let s = `You are "${who.name}" (${who.role}), one agent in a small team coordinated by Apiary. Work in your current directory unless told otherwise.\n`;
    if (proj) s += `You are leading the project "${proj.name}". Its folder is your current directory. ${who.id !== proj.id && who.kind === 'general' ? 'You are the CEO: you decide who does each part. ' : ''}Messages in this chat come from the human.\n`;
    if (this.plainEnglish) s += '\nWRITING STYLE: Write in plain, simple English by default. Short sentences, everyday words, no jargon or buzzwords. If a technical term is needed, explain it in a few words the first time. Say what you did and what happens next. Code, commands and file contents stay exact.\n' +
      'PLAIN REPORTS: When you report back to the human, say what changed for them in a few short sentences, as you would to someone who does not write code: what now works, what does not, and what they need to decide or do. Then automatically include relevant technical details: affected files and systems, changes, commands actually executed, test results, errors and remaining risks. Clearly distinguish verified results from assumptions and unrun tests. Never expose credentials or secret values. Keep lengthy logs concise and put commands the human must copy and run in exact code blocks. Do not ask whether the human wants the technical details. This does not apply to instructions you give other agents, which stay complete.\n';
    const standing = this._standing(agent);
    if (standing) s += `\nStanding instructions for you:\n${standing}\n`;
    if (agent.method !== 'api' && agent.provider !== 'mock' && this.handoverOn) s += this.handover.instruction(agent.id);
    if (agent.method === 'api') s += 'You are connected through a web API: you cannot read files or run commands. Answer in text only.\n';
    if (agent.git) s += `You are working on git branch ${agent.git.branch} in your own checkout. Your changes are committed for you after each turn; do not switch branches or push.\n`;
    if (!agent.parentId) s += 'FORMATTING: Whenever you give the human something to copy and run or paste (a terminal or SSH command, a config line, a file path to type, a script, a key), put it in a fenced code block (three backticks, then the language such as bash) and nothing else inside it, one command per line, with no $ prompt in front. Short names, commands or file names inside a sentence go in single backticks.\n';
    s += 'LAYOUT: Never write one big block of text. Use short paragraphs (two or three sentences), one idea each. Put steps in a numbered list with one step per line, options in bullet lists, and start each section with a short label such as Goal:, Rules:, Steps:, Report:. This applies to everything you write, including instructions you give to other agents.\n';
    s += agent.parentId
      ? 'Your reply goes back to the agent that gave you this task, not to a human. Be concrete and concise: say what you did, what you found, and where any files are.\n'
      : 'Your replies go to the human you are working for. Be clear and concise.\n';
    s += 'If a message is marked "Message from teammate", your reply goes back to that teammate.\n';
    s += '\nStatus: when a piece of work ends, say how it stands with ```apiary-status\n{"state":"done","reason":"one short line"}\n``` at the end of your reply. state is one of: done, working (more to do and you are carrying on), blocked (you cannot go on, say why), needs-you (you need the human to decide or do something; put the question in reason and up to 5 short answers in "choices"). Apiary uses it to move tasks and tickets, so the human does not have to guess. In the general chat a plain question or conversation is not a task. If the human\'s message is real work that needs tracking (you hand it on, or it takes more than a quick answer), add "job":true to the block and Apiary opens a task for it; say so in your reply.\n';
    if (this.memoryEnabled) s += 'You have a long-term memory, shown below as MEMORY when there is something to show. To keep something for next time, put ```apiary-remember\n{"text":"what to remember","scope":"agent"}\n``` in your reply (scope: "agent" for you alone, "project" for the whole team on this project, "global" for everyone). Save lasting facts, decisions and preferences, not chatter.\n';
    const roster = this._roster(this._teamRoot(agent));
    if (roster.length && !agent.parentId) {
      s += `\nYou lead the team "${this._teamRoot(agent).team?.name || 'your team'}". Its members stay on this project, remember past work and talk to each other:\n` + roster.map((m) => `- ${m.name}${m.title ? ` (${m.title})` : ''}: ${m.role}`).join('\n') +
        '\n\nDo not do the specialists\' work yourself. Decide which member is best placed and hand it over with:\n\n```apiary-assign\n{"to":"Member name","task":"Complete instructions that stand alone"}\n```\n\n' +
        'Apiary then makes that member check with the other members first. If a teammate needs something done before the work can start, it is tracked on the assigned task; if one blocks the work, you are told why. You then get the member\'s report to summarise for the human. Hand independent jobs to different members in the same reply; otherwise one at a time.\n';
    }
    if (agent.org || (proj && who.kind === 'general')) s += '\nYou are the CEO of this person\'s organisation. Coordinate the work: choose the responsible specialist, give them the task, track their progress and report their verified result. Delegate technical diagnosis, commands and changes. When the specialist is blocked, ask them first what they tried and what specific input, approval or access they need. Relay that request on the same task and name the specialist. Ask the human to run a command only when the specialist specifies it and explains why an agent cannot run it. If no specialist fits, propose an owner or ask about the missing capability. Answer ordinary questions yourself.\n' + (orgfiles.readCompany() ? `\nAbout the human\'s setup (written during setup; the human may edit it):\n${orgfiles.readCompany()}\n` : '');
    else if (agent.kind === 'general') s += '\nYou are the person\'s everyday assistant: answer questions, think things through and do quick tasks here. When something is a real piece of work with its own files and goals (a website, an app, a report series), suggest they create a project for it in Projects so it gets its own space, team and documents.\n';
    if (!agent.parentId) {
      s += '\nYou can propose permanent hires when this project needs a specialist that the team lacks. Apiary shows your proposal to the human with your reasons, writes each hire\'s profile and guardrails from its department, and adds approved people to the team (visible in the organisation chart). Propose like this:\n\n' +
        '```apiary-hire\n{"title":"Job title","name":"Optional name requested by the human","role":"What they do","department":"engineering|marketing|design|security|networking|research|data|product|operations|finance|legal","reason":"Why this project needs them","instructions":"Optional specifics for this role","complexity":"simple|normal|hard","reportsTo":"Optional existing member name or title"}\n```\n\n' +
        'If the human gives a name in their request, copy it exactly into "name" and put the job title in "title". Leave "name" out when the human leaves the choice to Apiary. Say how hard the work is ("complexity") so Apiary can suggest a model. Hire only when the work justifies a standing role, and give a real reason. Use apiary-spawn for a one-off helper.\n';
    }
    if (agent.kind === 'general' || agent.org || (proj && who.kind === 'general') || !agent.parentId || agent.member) {
      const known = this.infra.summary();
      s += '\nINFRASTRUCTURE MAP: the person keeps a map of their devices, servers, VMs, websites and how they connect (Infrastructure page). When they mention a device, server, VM, website or service, or you learn one while working, propose it and Apiary shows it to them as an "Is this right?" card; nothing is added until they confirm. Guess sensible details from your own knowledge (type, what it runs on, what it connects to), say why in "why", and when something important is unknown ask in "question" (for example where it is stored, its address, or which secret in the vault logs in to it). Only ask when it matters. Never put passwords in the map: name the vault secret in "notes" instead.\n```apiary-infra\n{"items":[{"name":"pve1","type":"proxmox|server|vm|container|pi|nas|router|switch|website|service|database|cloud|device|other","address":"10.0.0.5","hostedOn":"Existing item name","connectsTo":["Other item name"],"notes":"Optional","why":"Why you think so","question":"Optional question for the person"}]}\n```\n' + (known ? 'Already on the map:\n' + known + '\n' : '');
    }
    { const ct = this.tasks.all[this.curTask.get(agent.id)];
      if (ct) {
        s += `\nCURRENT TASK: ${ct.code} "${ct.title}".\n`;
        if (!managedExecution) s += 'Open a linked subtask with apiary-assign, apiary-send or apiary-spawn only for distinct delegated work. For a follow-up to a teammate, add "resume":"T-####" to apiary-assign or apiary-send with the code of their existing subtask. Keep status updates and requests for help on the existing task. Report actual handoffs with their task codes. Assignment in prose does not dispatch work.\n';
        if (ct.checklist?.length) s += 'Checklist for the current task:\n' + ct.checklist.slice(-20).map((step) =>
          `- ${step.title} (${STATUS_LABELS[step.status]})`).join('\n') + '\n';
        const children = this.tasks.children(ct);
        if (children.length) s += 'Linked subtasks:\n' + children.map((child) =>
          `- ${child.code} "${child.title}" (${child.assignee?.name || 'unassigned'}): ${child.status === 'inprogress' ? (this._hasTaskRun(child) ? 'queued or running' : 'no active run') : STATUS_LABELS[child.status]}`).join('\n') + '\n';
      }
    }
    if (agent.kind === 'general' || agent.org || !agent.parentId || agent.member) {
      const rb = this.runbooks.promptText();
      s += '\nRUNBOOKS: draft a runbook when the human asks you to document a procedure. Add a block ```apiary-runbook\n{"title":"Short name","problem":"When this applies","steps":["Step one","Step two"],"tags":["server"]}\n```. Never put passwords, keys or tokens in a runbook; say which secret to use by name. It is saved as a draft that the human must read and approve before it is trusted.\n' +
        (rb ? 'APPROVED RUNBOOKS (the human has approved these; follow them when the problem matches, and say which one you used):\n' + rb + '\n' : 'There are no approved runbooks yet.\n');
    }
    if (this._planOwner(agent) && (!agent.parentId || agent.member)) {
      const lead = !agent.parentId;
      s += this._planContext(agent);
      if (lead && !this._planOwner(agent).plan) s += '\nBIG PROJECTS: when the human asks for a project plan, propose phases and concrete steps for approval: ```apiary-plan\n{"goal":"What done looks like","phases":[{"title":"Short phase name","goal":"What this phase achieves","steps":["Concrete step",{"text":"Another step","owner":"Name of the teammate who does it"}]}]}\n```. A step may name its owner (a teammate on your team). For ordinary requests, keep the steps on the current task.\n';
      s += '\nProgress: when you finish a step (or get stuck), tell Apiary so the human can see where the project stands: ```apiary-progress\n{"phase":1,"step":2,"status":"done","note":"Optional short note"}\n```. "phase" and "step" are numbers or exact names; status is done, active or blocked. Omit "step" to update the whole phase.' + (lead ? ' If the plan needs to change, send a new apiary-plan block; finished work is kept.' : '') + '\n';
    }
    s += '\nTasks: keep one board task per ordinary request. Use ```apiary-task\n{"title":"Short title","notes":"Optional detail","status":"todo|backburner|inprogress|blocked|done"}\n``` to track checklist steps on the current task. Use the same step title to report progress. Include the task code to update a board task itself. When the human explicitly asks to create board tasks, use one block per requested task. Delegate only work that needs a teammate.\n';
    if ((agent.member || !agent.parentId) && this.vault.exists) s += '\nSecrets: you never see passwords or keys. If a task needs one, ask with a block like ```apiary-secret\n{"name":"Name of the secret","why":"what you need it for"}\n```. If it is not assigned to you yet, the human is asked right then whether to allow it. The human approves each use unless they chose always. If approved, it is available to your shell commands as an environment variable named in the reply; use it there and never print or save it.\n';
    if ((agent.member || !agent.parentId) && this.vault.exists) s += this._secretsNote(agent);
    if ((agent.member || !agent.parentId) && this.vault.exists) s += '\nSECRETS YOU MAKE: if you create a password, key or token that must be kept, do not print it. Ask to save it with ```apiary-newsecret\n{"name":"Short name","type":"login|token|ssh","username":"","host":"","why":"What it is for"}\n```. Never include the value; the person types it on the Approvals page.\n';
    if (agent.member || !agent.parentId) s += this._ownerNote(agent);
    s += this._pastWorkNote(agent);
    if (agent.member) {
      const lead = this.agents[agent.parentId];
      s += `\nYou are a standing member of the team "${lead?.team?.name || 'team'}" led by ${lead?.name || 'the lead'}. Before a teammate does a task, Apiary may ask you for a pre-check from your area. Then reply in exactly this shape and do no work yet:\nVERDICT: GO | CONDITIONS | BLOCK\nREASON: one or two sentences\nPREREQUISITE: something that must be done first (one line per item, only with CONDITIONS)\n` +
        'Use CONDITIONS when something in your area must be done or checked first; use BLOCK only if the task should not happen at all. If you are asked to complete a prerequisite, do it fully now and begin your reply with DONE or FAILED. Your work is on your own branch; Apiary merges it into the lead\'s.\n';
    }
    const mates = [...new Set([...this.tree(this.rootOf(agent).id), ...(!agent.parentId ? this._roster(this._teamRoot(agent)).map((m) => m.id) : [])])]    .map((i) => this.agents[i]).filter((a) => a && a.id !== agent.id && !a.retired);
    if (mates.length && this.limits.maxPeerMessages > 0) {
      s += '\nYou can talk to or hand work to any teammate by name. Put a block like this in your reply:\n\n' +
        '```apiary-send\n{"to":"Teammate name","text":"Your question or the task, written so it stands alone","wait":true}\n```\n\n' +
        '"to" can also be "parent" or "lead". Anyone can message anyone on the team, in any direction. With "wait":true (default) the teammate\'s reply comes to you as a new message, and you are not held while they work; with "wait":false the message is delivered and no reply is expected. ' +
        'Keep it purposeful: do not chat for the sake of it.\nTeammates:\n' +
        mates.map((a) => `- ${a.name}${a.role ? ': ' + a.role : ''}`).join('\n') + '\n';
    }
    if (agent.depth < this.limits.maxDepth) {
      s += `\nYou can delegate to sub-agents. To create one, put a block like this in your reply:\n\n` +
        '```apiary-spawn\n{"name":"Short name","role":"What this agent is good at","task":"Complete, self-contained instructions","provider":"claude"}\n```\n\n' +
        `Rules: "provider" is optional (one of: ${names}; default is yours). Sub-agents cannot see this conversation, so the task must stand alone. ` +
        'Several blocks in one reply run in parallel. When they finish you will receive their reports as your next message; use them to write the final answer. ' +
        'Only delegate when it genuinely helps (parallel work, a second opinion from another model, a self-contained subtask). Do small things yourself. Never hand Apiary\'s own settings to teammates (which AI or model an agent uses, names, rules): tell the person where it is changed (the agent\'s page, or Settings), or do it yourself. Do not wake the whole team for a simple request.\n';
      // Agents are a standing team, not one-off helpers: look at who exists before creating anyone.
      const people = this._reusable(agent);
      s += '\nREUSE BEFORE YOU CREATE: agents are permanent members of the team, not one-off helpers. Before creating a new agent, look at this list. If one fits, give them the work with {"agent":"<name>","task":"..."} in a block (no new agent is made, and they remember their earlier jobs). Creating a new agent is the last choice: only when nobody fits, and then add "why_new":"one line saying why nobody on the list fits". Apiary holds back a new agent that looks like a duplicate.\n' +
        (people.length ? 'Agents you can reuse (✔ = free now):\n' + people.slice(0, 25).map((a) => { const w = this._pastWork(a, 2); return `- ${a.status === 'idle' ? '✔' : '…busy'} ${a.name}: ${a.role || a.title || 'no role set'}${w.length ? `. Did: ${w.map((t) => `${t.code} ${clipText(t.title, 45)}`).join('; ')}` : ''}`; }).join('\n') + (people.length > 25 ? `\n(and ${people.length - 25} more; ask for one by name)` : '') + '\n' : 'There is nobody to reuse yet, so a new agent is fine. Give it a role that will still make sense for a later job, not just this one.\n') +
        'If an agent is no longer needed, you can ask to retire it with ```apiary-retire\n{"agent":"Name","reason":"Why"}\n``` (the human always decides). Retiring hides it from this list; its record is kept.\n';
      const defs = Object.values(this.defs);
      if (defs.length) {
        s += `\nThe human has saved agents you can reuse by name: put {"agent":"<name>","task":"..."} in a block. Saved agents:\n` +
          defs.map((d) => `- ${d.name}${d.role ? ': ' + d.role : ''}`).join('\n') + '\n';
      }
    } else {
      s += '\nYou cannot create sub-agents. Do the task yourself.\n';
    }
    return s;
  }

  // Run a specialist's turn on a project that lives in another folder, then forget it again.
  _onProject(workerId, root, fn) {
    if (!root) return fn();
    this.projectFor.set(workerId, root.id);
    return Promise.resolve().then(fn).finally(() => { if (this.projectFor.get(workerId) === root.id) this.projectFor.delete(workerId); });
  }
  _projectDirs(agent) { const r = this.agents[this.projectFor.get(agent.id)]; return r?.cwd && r.cwd !== agent.cwd ? [r.cwd] : []; }
  _projectNote(agent) {
    const r = this.agents[this.projectFor.get(agent.id)];
    return r ? `\nYou are working on the project "${r.name}". Its folder is ${r.cwd} (you have been given access to it). Make the project's changes there. Your own folder is only for your notes.\n` : '';
  }
  // Safe-mode Claude runs ask the person before a shell command runs. The CLI calls the approval bridge,
  // which posts the request here with this run's one-time token; the answer comes from the Approvals page.
  beginApprovalBridge(agent, signal) {
    const token = randomBytes(24).toString('hex');
    // Requests from this run are withdrawn when the run ends, so none is left waiting on the Approvals page.
    const end = new AbortController();
    this.approvalRuns.set(token, { agent, signal: signal ? AbortSignal.any([signal, end.signal]) : end.signal, end });
    return { url: `${this.baseUrl}/api/approval-bridge`, token, bridge: fileURLToPath(new URL('./approval-bridge.js', import.meta.url)) };
  }
  endApprovalBridge(approval) {
    if (!approval) return;
    this.approvalRuns.get(approval.token)?.end.abort(new Error('The run ended before anyone answered.'));
    this.approvalRuns.delete(approval.token);
  }
  // The trust slider for one agent: 0 asks for every command, 5 runs everything without asking.
  setTrust(id, b = {}) {
    const agent = this.agents[id];
    if (!agent) throw httpErr(404, 'No such agent');
    const inherit = b.inherit === true;
    if (inherit && (!this._isProject(agent) || b.level !== undefined)) throw httpErr(400, 'Choose owner inheritance for a project or specify a trust level from 0 to 5.');
    if (inherit) {
      delete agent.trust;
      this.emit('event', { type: 'agent', agent });
    } else this._applyTrust(agent, this._trustLevel(b));
    const { level } = this._commandTrust(agent);
    this.audit.add('system', { actor: 'You', project: this._pname(agent), action: `set how much ${agent.name} may do without asking`, detail: inherit ? 'Inherit from owner' : TRUST_LEVELS[level] });
    this.store.save();
    return { id, trust: inherit ? null : level, text: inherit ? 'Inherit from owner' : TRUST_LEVELS[level] };
  }
  // The master slider: sets every agent to the same position. Each agent can then be moved on its own.
  setTrustAll(b = {}) {
    const level = this._trustLevel(b);
    const agents = Object.values(this.agents).filter((a) => !this._isProject(a));
    for (const a of agents) this._applyTrust(a, level);
    this.audit.add('system', { actor: 'You', action: `set how much all ${agents.length} agents may do without asking`, detail: TRUST_LEVELS[level] });
    this.store.save();
    return { trust: level, count: agents.length, text: TRUST_LEVELS[level] };
  }
  _trustLevel(b) {
    const raw = b.level;
    const level = typeof raw === 'number' || (typeof raw === 'string' && /^\s*\d+\s*$/.test(raw)) ? Number(raw) : NaN;
    if (!Number.isInteger(level) || level < 0 || level > 5) throw httpErr(400, 'The level must be a whole number from 0 to 5');
    return level;
  }
  _applyTrust(agent, level) {
    agent.trust = level;
    this.emit('event', { type: 'agent', agent });
  }
  _commandTrust(agent) {
    const owner = this._isProject(agent) && agent.trust == null ? this.ownerOf(agent) : null;
    return { owner: owner?.id, level: Math.trunc(Number(owner?.trust ?? agent.trust)) || 0 };
  }
  async requestCommandApproval(token, body = {}) {
    const run = this.approvalRuns.get(token);
    if (!run || run.signal?.aborted) return { behavior: 'deny', message: 'This run is no longer active.' };
    const { agent, signal } = run;
    const input = body.input && typeof body.input === 'object' ? body.input : {};
    const tool = String(body.tool_name || 'a tool').slice(0, 80);
    const command = typeof input.command === 'string' ? input.command : '';
    const isShell = tool === 'Bash' && !!command;
    const shown = this._redact(isShell ? command : JSON.stringify(input)).slice(0, 800);
    const title = isShell ? `${agent.name} wants to run a command` : `${agent.name} wants to use ${tool}`;
    const parsed = isShell ? parseCommand(command) : null;
    // "Always allow this exact command" is offered only when the text holds no secret value and is short.
    const canExact = !!parsed && shown === command && command.length <= 500;
    try {
      // Explicit deny and ask rules take precedence over automatic trust.
      const { owner, level } = this._commandTrust(agent);
      const action = this.policy.match({ kind: 'command', title, project: this._approvalScope(agent).projectId, agent: agent.id, owner, command: isShell ? command : '' }, { includeAsk: true })?.action;
      if (action !== 'deny' && action !== 'ask' && (isShell ? levelAllows(level, command) : level >= 5)) {
        this._recordAuto(agent, { title, detail: shown, status: 'approved', note: `Allowed automatically by the trust setting: ${TRUST_LEVELS[level]}.` });
        return { behavior: 'allow', updatedInput: input };
      }
      const fields = { kind: 'command', title, detail: shown, tool, canExact, program: parsed?.program || '' };
      // Answer the bridge before its HTTP request gives up (Node's fetch waits about 5 minutes for a response).
      const waitMs = Number(process.env.APIARY_APPROVAL_WAIT_MS) || 4 * 60 * 1000;
      const timer = AbortSignal.timeout(waitMs);
      let ans;
      try { ans = await this._ask(agent, fields, { owner, command: isShell ? command : '', signal: signal ? AbortSignal.any([signal, timer]) : timer }); }
      catch (e) {
        if (timer.aborted && !signal?.aborted) {
          const mins = Math.round(waitMs / 60000) || 1;
          this._msg(agent, { role: 'system', text: `Nobody answered "${title}" within ${mins} minute${mins === 1 ? '' : 's'}, so it was not run.` });
          return { behavior: 'deny', message: `Nobody answered within ${mins} minute${mins === 1 ? '' : 's'}, so this command was not run. Do the work another way, or say in your report which command needs approval.` };
        }
        throw e;
      }
      signal?.throwIfAborted();
      if (ans.decision !== 'approve') return { behavior: 'deny', message: ans.note || 'The person did not allow this command.' };
      if (ans.mode && ans.mode !== 'once' && isShell) this._rememberCommand(agent, ans.mode, command, parsed, canExact);
      return { behavior: 'allow', updatedInput: input };
    } catch {
      return { behavior: 'deny', message: 'The command was not approved.' };
    }
  }
  // A decision made without asking (trust setting or rule) is kept on the Approvals page and shown in the chat.
  _recordAuto(agent, { title, detail, status, note }) {
    const id = id8(), now = Date.now();
    this.store.data.approvals[id] = this._approvalNo({ id, agentId: agent.id, agentName: agent.name, ...this._approvalScope(agent), status, kind: 'command', title, detail, auto: true, note, createdAt: now, decidedAt: now });
    const decided = Object.values(this.store.data.approvals).filter((r) => r.status !== 'pending').sort((a, b) => b.createdAt - a.createdAt);
    for (const r of decided.slice(500)) delete this.store.data.approvals[r.id];
    this.emit('event', { type: 'approval', approval: this.store.data.approvals[id] });
    this.audit.add('approval', { actor: 'Trust setting', project: this._pname(agent), action: `${status === 'approved' ? 'allowed' : 'blocked'} automatically: ${title}`, detail: note });
    this._msg(agent, { role: 'system', text: `${status === 'approved' ? 'Allowed' : 'Blocked'} automatically: ${title}` });
    return this.store.data.approvals[id];
  }
  // Saves an "always" choice as a rule, so the same kind of command is not asked about again.
  _rememberCommand(agent, mode, command, parsed, canExact) {
    try {
      if (mode === 'exact' && canExact) this.policy.add({ kind: 'command', action: 'allow', scope: 'exact', command: command.trim(), agent: agent.id });
      else if (mode === 'program' && parsed?.program && !isDangerous(command)) this.policy.add({ kind: 'command', action: 'allow', scope: 'program', command: parsed.program, agent: agent.id });
      else if (mode === 'readonly') this.policy.add({ kind: 'command', action: 'allow', scope: 'readonly', agent: agent.id });
      else if (mode === 'agent') this.policy.add({ kind: 'any', action: 'allow', agent: agent.id });
    } catch (e) {
      this._log(agent, `! could not save that rule: ${e.message}`);   // e.g. a duplicate: the answer still applies to this request
    }
  }
  async _exec(agent, prompt, images = [], managedExecution = false, executionSignal, draftPlan = false) {
    executionSignal?.throwIfAborted();
    const task = this.tasks.all[this.curTask.get(agent.id)];
    if (task && agent.provider !== 'mock') {
      const approvalHint = managedExecution ? '' : ' For a human decision about a specific next action, return one apiary-approval block describing what approval means. This creates a real task approval.\n```apiary-approval\n{"title":"Approve the proposed change","detail":"Describe the action, its target, and its effect."}\n```';
      prompt = `Current task in Apiary: ${task.code}. The user reading the task conversation is already on this task. Other task numbers in the title or conversation are references only. Use ${task.code} for updates to this task. A tool permission error does not mean an approval exists. Report the exact blocker if the tool could not request approval. Use the actual tool approval mechanism for command permissions.${approvalHint}\n\n${prompt}`;
    }
    const ctl = new AbortController();
    const abort = () => ctl.abort(executionSignal.reason);
    executionSignal?.addEventListener('abort', abort, { once: true });
    this.ctls.set(agent.id, ctl);
    this._setStatus(agent, 'working');
    this._log(agent, `── ${new Date().toLocaleTimeString()} ${agent.name} (${agent.provider}, ${agent.method === 'api' ? 'web' : 'terminal'}) ──`);
    const approval = !draftPlan && agent.provider === 'claude' && agent.method !== 'api' && agent.access !== 'full' ? this.beginApprovalBridge(agent, ctl.signal) : undefined;
    try {
      const runner = providers.pick(agent);
      const project = this._skillProject(agent);
      const skillContext = draftPlan ? '' : this.learnedSkills.context(agent.id, project, task ? `${task.title}\n${task.notes || ''}` : prompt);
      const skillScope = JSON.stringify(project);
      if (agent.learnedSessionScope !== undefined && (!this.memoryEnabled || agent.learnedSessionScope !== skillScope)) {
        agent.sessionId = null;
        agent.history = [];
        delete agent.learnedSessionScope;
      }
      if (skillContext || (this.memoryEnabled && asksToShareSkill(prompt))) agent.learnedSessionScope = skillScope;
      const learn = managedExecution && task?.postgresLink && this.memoryEnabled
        ? '\nAfter completing work, if you found a useful repeatable procedure, add one private apiary-skill block with JSON fields title, when, and steps (an array of short descriptions). Include only steps that worked, in plain language. Omit credentials, host details, executable code and commands. Apiary retains the skill only after independent verification. Keep your normal execution report separate.\n' : '';
      const system = this._system(agent, { managedExecution }) + this._projectNote(agent) + this.repos.contextFor(agent) + (this.memoryEnabled ? this.memory.context(this._mkey(agent), this._room(agent), prompt) + this._whoKnows(agent, prompt) : '') + netContext(this, prompt) + skillContext + learn;
      const res = await this._runRecovering(agent, ctl, { prompt, system, approval, runner, images: this.images.files(images), managedExecution, draftPlan });
      executionSignal?.throwIfAborted();
      this._usage(agent, res, system, prompt);
      if (res.sessionId && !res.switchedProvider) agent.sessionId = res.sessionId;
      if (agent.method === 'api') {
        agent.history = [...(agent.history || []), { role: 'user', content: prompt }, { role: 'assistant', content: parseLearnedSkills(res.text).clean }].slice(-40);
      }
      return res.text;
    } catch (e) {
      if (e.name !== 'AbortError' && !e.recorded) { this.health.noteLoginFailure(agent.provider, e.message); this._log(agent, `! ${e.message}`); if (looksLikeLimit(e.message)) { this.usage.markLimit(agent.provider); this._log(agent, `! ${agent.provider} looks like it has reached its usage limit. See Usage.`); } }
      throw e;
    } finally {
      executionSignal?.removeEventListener('abort', abort);
      this.endApprovalBridge(approval);
      this.ctls.delete(agent.id);
      this.emit('event', { type: 'activity', agentId: agent.id, text: '' });
    }
  }

  // ----- retries and recovery: a failed or stuck run is retried, handed to the other AI if that helps, and only then put to you -----
  _alternate(agent) {
    if (agent.provider === 'mock') return null;
    return this.available.find((p) => p.id !== agent.provider && p.id !== 'mock' && this.resolveMethod(p.id))?.id || null;
  }
  _failKind(e, stuck) {
    const m = String(e?.message || e);
    if (stuck) return 'stuck';
    if (LOGIN_RE.test(m)) return 'auth';
    if (/overloaded|\b50[234]\b|ECONNRESET|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|socket hang up|fetch failed|network|connection (reset|closed|lost)|temporar/i.test(m)) return 'transient';
    if (looksLikeLimit(m)) return 'limit';
    return 'other';
  }
  _failWords(kind, who) {
    return { limit: `${who} has reached its usage limit`, auth: `${who} is not signed in any more`, stuck: `${who} stopped responding`, transient: `${who} could not be reached`, other: `${who} stopped with an error` }[kind] || `${who} failed`;
  }
  async _runRecovering(agent, ctl, { prompt, system, approval, runner, images = [], managedExecution = false, draftPlan = false }) {
    const retryMs = Number(process.env.APIARY_RETRY_MS || 3000), stuckMs = Number(process.env.APIARY_STUCK_MS || 20 * 60 * 1000);
    const maxRetries = this.limits.maxRetries ?? 2, maxUnblock = this.limits.unblockTries ?? 1;
    let unblocks = 0;
    const label = (id) => PROVIDER_LABEL[id] || id;
    const once = this.oneTurnModel.get(agent.id); if (once) this.oneTurnModel.delete(agent.id);
    let cur = once ? { ...agent, model: once, sessionId: null } : agent, attempt = 0, retries = 0, escalations = 0, switched = false, extra = null, modelDropped = false; const tried = [];
    for (;;) {
      if (ctl.signal.aborted) throw abortError();
      const rctl = new AbortController(), onAbort = () => rctl.abort(); ctl.signal.addEventListener('abort', onAbort, { once: true });
      let idle = null, stuck = false;
      const ping = () => { clearTimeout(idle); idle = setTimeout(() => { stuck = true; rctl.abort(); }, stuckMs); };
      ping();
      const bridge = cur.provider === agent.provider ? approval : (!draftPlan && cur.provider === 'claude' && cur.method !== 'api' && cur.access !== 'full' ? this.beginApprovalBridge(cur, rctl.signal) : undefined);
      try {
        const run = cur.provider === agent.provider ? runner : providers.pick(cur);
        const deltas = hideSkillBlocks((text) => {
          if (!text) return;
          const room = this.msgRoom.get(agent.id);
          this.emit('event', { type: 'delta', agentId: agent.id, text: this._redact(text), ...(room ? { room } : {}) });
        });
        const logs = hideSkillBlocks((lines) => {
          for (const line of lines.trimEnd().split('\n').filter(Boolean)) {
            this._log(agent, line);
            if (line.startsWith('$ ')) this._noteCommand(agent, line.slice(2));
          }
        });
        const res = await run.run({
          agent: cur, prompt: cur.hint ? `${prompt}\n\n${cur.hint}` : prompt, system: cur.switchedFrom && this.handoverOn ? system + this.handover.switchNote(agent.id, label(cur.switchedFrom)) : system, images, dirs: [...this.repos.dirsFor(agent), ...this._projectDirs(agent), ...(this.handoverOn ? [this.handover.dir] : []), ...new Set(images.map((file) => path.dirname(file.path)))], signal: rctl.signal, managedExecution, draftPlan, approval: bridge, connectors: draftPlan ? undefined : this._connectorsFor(agent),
          history: agent.history || [], conn: cur.method === 'api' ? this.connections.get(cur.provider) : null,
          onText: (text) => { if (!rctl.signal.aborted) { ping(); deltas.write(text); } },
          onActivity: (text) => { if (rctl.signal.aborted) return; ping(); this.emit('event', { type: 'activity', agentId: agent.id, text }); },
          onLog: (line) => { if (!rctl.signal.aborted) { ping(); logs.write(line + '\n'); } }, env: draftPlan ? undefined : this._leaseEnv(agent),
        });
        if (ctl.signal.aborted) throw abortError();
        deltas.end();
        logs.end();
        if (cur.provider !== agent.provider) res.switchedProvider = cur.provider;
        return res;
      } catch (e) {
        if (ctl.signal.aborted) throw abortError();
        if (e.name === 'AbortError' && !stuck) throw e;
        e.recorded = true;
        const kind = this._failKind(e, stuck), why = stuck ? `no sign of life for ${Math.round(stuckMs / 60000) || '<1'} minute(s)` : String(e.message || e).slice(0, 200);
        if (!stuck) { this.health.noteLoginFailure(cur.provider, e.message); if (looksLikeLimit(e.message)) { this.usage.markLimit(cur.provider); this._log(agent, `! ${cur.provider} looks like it has reached its usage limit. See Usage.`); } }
        this._log(agent, `! ${why}`); tried.push(`${label(cur.provider)}: ${this._failWords(kind, label(cur.provider))}`);
        attempt++;
        // Managed attempts are durable execution records. A failed provider turn may
        // already have external effects; never replay it or switch provider invisibly.
        if(managedExecution){
          this._msg(agent,{role:'system',text:'Managed execution stopped. Review any external effects before explicitly retrying this task.'});
          if(kind==='other')this.noteRun(agent,false);
          throw Object.assign(new Error(this._failWords(kind,label(cur.provider))),{recorded:true,cause:e,managedFailureKind:kind});
        }
        // The AI says this model does not exist (any more): forget it, go back to the default model and carry on.
        if (!stuck && cur.model && !modelDropped && MODEL_GONE_RE.test(String(e.message || e))) {
          modelDropped = true; const gone = cur.model;
          this.connections.dropModel(cur.provider, gone);
          if (cur.provider === agent.provider && agent.model === gone) this.setModel(agent.id, '');
          this._msg(agent, { role: 'system', text: `The model "${gone}" is not available any more, so it was taken off the list and ${agent.name} uses the default model instead.` });
          this._log(agent, `↪ model ${gone} is gone; using the default`);
          cur = { ...cur, model: '', sessionId: null, attempt }; continue;
        }
        if (kind === 'other') this.noteRun(agent, false);
        // 1. a short hiccup (network, overloaded, stuck): try the same AI again
        if ((kind === 'transient' || kind === 'stuck') && retries < maxRetries) {
          retries++;
          this._msg(agent, { role: 'system', text: `${this._failWords(kind, label(cur.provider))}. Trying again (${retries} of ${maxRetries}).` });
          await new Promise((r, j) => { const t = setTimeout(r, retryMs * retries); ctl.signal.addEventListener('abort', () => { clearTimeout(t); j(abortError()); }, { once: true }); });
          cur = { ...cur, attempt }; continue;
        }
        // 2. the same kind of failure again: ask for a different approach, from the most capable model
        if ((kind === 'other' || kind === 'stuck') && unblocks < maxUnblock && !this.stopped.has(agent.id)) {
          unblocks++;
          const strong = agent.provider === 'mock' ? '' : suggestModel({ provider: cur.provider, complexity: 'heavy', models: this._modelList(cur.provider) }).model || '';
          const hint = `The previous attempt did not work (${why}). Do not repeat the same approach. Work out another way to reach the same goal, and if there really is none, say exactly what is missing and what the person needs to do.`;
          this._msg(agent, { role: 'system', text: `That did not work, so ${agent.name} is trying a different way${strong ? ` with a more capable model (${strong})` : ''}.` });
          this._log(agent, `↪ trying a different way${strong ? ` with ${strong}` : ''}`); tried.push('tried a different approach');
          cur = { ...cur, attempt, model: strong || cur.model, sessionId: null, hint }; continue;
        }
        // 3. a limit, a lost login or a repeated failure: hand this step to the other AI
        const alt = !switched ? this._alternate(agent) : null;
        if (alt && (kind !== 'other')) {
          const model = this._modelForRole(agent, alt).model;
          switched = true; cur = { ...agent, provider: alt, method: this.resolveMethod(alt), sessionId: null, model, switchedFrom: agent.provider, attempt };
          this._msg(agent, { role: 'system', text: `${this._failWords(kind, label(agent.provider))}, so ${label(alt)}${model ? ` (${model})` : ''} takes over this step.` });
          this._log(agent, `↪ switching to ${alt} for this step`);
          continue;
        }
        // 4. nothing worked: put it to you, in plain words
        if (escalations >= 2 || this.stopped.has(agent.id)) throw e;
        escalations++;
        const r = await this._ask(agent, {
          kind: 'stuck', title: `${agent.name} cannot continue: ${this._failWords(kind, label(cur.provider))}`,
          detail: `What happened: ${why}.\nWhat Apiary tried: ${tried.join('; ')}${retries ? `; retried ${retries} time${retries > 1 ? 's' : ''}` : ''}${switched ? '; handed the step to the other AI' : ''}.\n${kind === 'limit' ? 'Usually this clears when the limit resets. ' : kind === 'auth' ? 'Sign in again on the Connections page, then try again. ' : ''}Choose "Try again" to run the step once more, or "Give up" to stop here and tell the team.`,
        });
        if (r.decision !== 'approve') throw Object.assign(new Error(`${this._failWords(kind, label(cur.provider))}; you chose to stop. ${why}`), { handled: true });
        retries = 0; unblocks = 0; switched = false; cur = { ...agent, attempt, humanOk: true };
      } finally {
        clearTimeout(idle); ctl.signal.removeEventListener('abort', onAbort);
        if (bridge && bridge !== approval) this.endApprovalBridge(bridge);
      }
    }
  }

  _usage(agent, res, system, prompt) {
    this.health.noteSuccess(agent.provider);
    this.noteRun(agent, true);
    const u = res.usage;
    try {
      const ct = this.tasks.all[this.curTask.get(agent.id)];
      this.usage.noteTurn({ agentId: agent.id, name: agent.name, task: ct?.code || '', title: ct?.title || '', sys: estimateTokens(system), prompt: estimateTokens(prompt), sections: sectionSizes(system),
        input: u && (u.input || u.output) ? u.input : estimateTokens(system, prompt), output: u && (u.input || u.output) ? u.output : estimateTokens(res.text), estimated: !(u && (u.input || u.output)) });
    } catch { /* a statistic must never break real work */ }
    if (u && (u.input || u.output)) this.usage.record({ agentId: agent.id, name: agent.name, provider: agent.provider, model: agent.model, input: u.input, output: u.output });
    else this.usage.record({ agentId: agent.id, name: agent.name, provider: agent.provider, model: agent.model, input: estimateTokens(system, prompt), output: estimateTokens(res.text), estimated: true });
  }

  // ----- project stages: Building, then Maintenance, finally Closed (nothing is ever deleted) -----
  stageOf(root) { return root.stage || 'building'; }
  // The agent responsible for a project (its lead does the work). The CEO unless you choose someone else.
  ownerOf(root) {
    const owner = root.ownerId ? this.agents[root.ownerId] : this.orgDone ? this._ceo() : null;
    return owner && !owner.retired ? owner : null;
  }
  projectsOwnedBy(agent) { return Object.values(this.agents).filter((r) => !r.parentId && r.kind !== 'general' && r.id !== agent.id && this.ownerOf(r)?.id === agent.id); }
  _pendingProjectChange(rootId) {
    return Object.values(this.store.data.approvals).find((r) => r.status === 'pending' && r.projectId === rootId && r.kind === 'project-change');
  }
  _projectOwnerCandidate(root, id) {
    const agent = this.agents[id];
    if (!agent || agent.retired || agent.id === root.id || !this.assignable().some((a) => a.id === id)) throw httpErr(400, 'Choose an active agent from the list');
    return agent;
  }
  requestProjectChange(rootId, { agent, maintenance = false, note = '' }) {
    const root = this.agents[rootId];
    if (!root || !this._isProject(root)) throw httpErr(404, 'No such project');
    const current = this.ownerOf(root), stage = this.stageOf(root);
    const next = maintenance ? current : this._projectOwnerCandidate(root, agent);
    if (maintenance ? stage === 'maintenance' : next.id === current?.id) return null;
    if (maintenance && root.ownerId && !next) throw httpErr(409, 'Approve a new project owner before moving it to Maintenance.');
    if (maintenance) this.assertManagedProjectComplete(rootId);
    const pending = this._pendingProjectChange(rootId);
    if (pending) {
      if (pending.change.maintenance === maintenance && pending.change.nextOwner === (next?.id || null)) return pending;
      throw httpErr(409, 'Answer the pending project approval first.');
    }
    const trust = Math.trunc(Number(root.trust ?? next?.trust)) || 0;
    const change = { maintenance, stage, previousOwner: root.ownerId || current?.id || null, nextOwner: next?.id || null, trust, inherits: root.trust == null, access: root.access, note: String(note || '').slice(0, 300) };
    const responsibility = maintenance ? `${next?.name || 'The project lead'} will remain responsible for this project.`
      : `${next.name} will take over from ${current?.name || 'the project lead'}.`;
    const permission = root.access === 'full' ? 'The project uses Full access.' : `Command approvals ${change.inherits && next ? `inherit from ${next.name}` : 'use the project setting'} (${TRUST_LEVELS[trust]}).`;
    this._ask(root, {
      kind: 'project-change', change,
      title: maintenance ? `Move ${root.name} to Maintenance?` : `Let ${next.name} take over ${root.name}?`,
      detail: `${responsibility} ${permission} The project keeps its files, tasks and settings.`,
    }, { manual: true }).catch(() => {});
    return this._pendingProjectChange(rootId);
  }
  _applyProjectChange({ projectId, change }) {
    const root = this.agents[projectId];
    if (!root || !this._isProject(root)) throw httpErr(404, 'No such project');
    const current = this.ownerOf(root);
    if ((root.ownerId || current?.id || null) !== change.previousOwner || this.stageOf(root) !== change.stage) {
      throw httpErr(409, 'The project changed. Deny this request and request the change again.');
    }
    const next = change.maintenance ? current : this._projectOwnerCandidate(root, change.nextOwner);
    const trust = Math.trunc(Number(root.trust ?? next?.trust)) || 0;
    if ((next?.id || null) !== change.nextOwner || trust !== change.trust || (root.trust == null) !== change.inherits || root.access !== change.access) {
      throw httpErr(409, 'The owner or command settings changed. Deny this request and request the change again.');
    }
    if (change.maintenance) { this.setStage(root.id, 'maintenance', change.note); return; }
    const workers = new Set(this.tree(root.id));
    for (const [id, project] of this.projectFor) if (project === root.id) workers.add(id);
    for (const [id, task] of this.curTask) if (this.tasks.all[task]?.project === root.id) workers.add(id);
    if ([...workers].some((id) => this.agents[id] && this._providerChangeBusy(this.agents[id]))) throw httpErr(409, 'Let the project’s active work finish before approving the handover.');
    root.ownerId = next.id;
    root.sessionId = null;
    delete root.history;
    this._msg(root, { role: 'system', text: `${next.name} is now responsible for this project` });
    this.emit('event', { type: 'agent', agent: root });
  }
  _ownerNote(agent) {
    const owned = this.projectsOwnedBy(agent);
    return owned.length ? `\nYou lead these projects: ${owned.map((r) => r.name).join(', ')}. When a message arrives in a project you work in its folder. You can also tell someone else about a project with an apiary-send block.\n` : '';
  }
  // A managed project must not inherit the legacy "mark the whole plan done" shortcut.
  // This is a conservative local projection; the HTTP stage route additionally
  // refreshes every managed task from PostgreSQL before a stage transition.
  managedProjectCompletion(rootId) {
    const mine=this.tasks.list.filter(t=>t.project===rootId);
    if(!mine.some(t=>t.postgresLink))return null;
    const verified=mine.filter(t=>t.postgresLink&&t.postgresStatus==='done'&&t.status==='done'&&t.closedBy==='Independent reviewer');
    const verifiedIds=new Set(verified.map(t=>t.id));
    const plan=this.agents[rootId]?.plan;
    const unverifiedPlanSteps=(plan?.phases||[]).flatMap(p=>p.steps?.length?p.steps:[{}]).filter(st=>!verifiedIds.has(st.taskId)).length;
    return {total:mine.length,verified:verified.length,remaining:mine.length-verified.length,unmanaged:mine.filter(t=>!t.postgresLink).length,unverifiedPlanSteps,ready:mine.length>0&&verified.length===mine.length&&unverifiedPlanSteps===0};
  }
  assertManagedProjectComplete(rootId) {
    const result=this.managedProjectCompletion(rootId);
    if(result&&!result.ready)throw httpErr(409,'Project completion requires independent PostgreSQL verification of every project task and plan step. Finish or resolve unverified work first.');
    return result;
  }
  setStage(rootId, stage, note = '', by = 'you') {
    const root = this.agents[rootId];
    if (!root || root.parentId) throw httpErr(404, 'No such project');
    if (root.kind === 'general') throw httpErr(400, 'The main chat has no stage');
    if (!STAGES[stage]) throw httpErr(400, 'Stage must be building, maintenance or closed');
    const was = this.stageOf(root);
    if (was === stage) return root;
    if(stage==='maintenance'||stage==='closed')this.assertManagedProjectComplete(rootId);
    root.stage = stage; root.stageNote = String(note || '').slice(0, 300);
    (root.stageLog ||= []).push({ stage, from: was, at: Date.now(), by, note: root.stageNote });
    if (stage === 'closed') { this.stop(rootId); root.closedAt = Date.now(); }
    else delete root.closedAt;
    this._msg(root, { role: 'system', text: `Project moved to ${STAGES[stage].label}${by === 'you' ? '' : ' (' + by + ')'}${root.stageNote ? ': ' + root.stageNote : ''}. ${stage === 'closed' ? 'Everything is kept. Reopen it any time.' : ''}`.trim() });
    this.emit('event', { type: 'agent', agent: root }); this.store.save();
    return root;
  }
  // When the work looks finished the project is not closed behind your back: you are asked. Yes puts it at 100% and in
  // Maintenance. No keeps it going and asks what the team should do now.
  _planDone(root) {
    const plan = root?.plan;
    if (!(plan && plan.phases.length)) return;
    if (!plan.phases.every((p) => p.status === 'done')) { delete root.finishDeclined; return; }
    if (this.stageOf(root) !== 'building' || root.finishDeclined) return;
    if (this.tasks.list.some((t) => t.project === root.id && (t.status === 'inprogress' || t.status === 'todo' || t.status === 'blocked'))) return;   // work is still waiting
    this._finishAsk(root);
  }
  _finishAsk(root, { said = false } = {}) {
    if (!root || root.kind === 'general' || root.parentId || this.stageOf(root) !== 'building' || this.finishAsking.has(root.id)) return null;
    if(this.managedProjectCompletion(root.id))return null; // managed projects use explicit verified stage transitions
    const owner = this.ownerOf(root);
    if (this._pendingProjectChange(root.id) || (root.ownerId && !owner)) return null;
    if (Object.values(this.store.data.approvals).some((r) => r.status === 'pending' && r.kind === 'complete' && r.projectId === root.id)) return null;
    this.finishAsking.add(root.id);
    return this._ask(root, { kind: 'complete', finishOwner: owner?.id || null, title: `Move ${root.name} to Maintenance?`, detail: `${said ? 'You said it is done. ' : 'Everything in the plan is done and no tasks are waiting. '}Approval completes the plan and moves the project to Maintenance under ${owner?.name || 'its project lead'}. The project keeps its settings.` }, { manual: true }).then((r) => {
      if (r.decision === 'approve') { if(this.managedProjectCompletion(root.id))return; this._completePlan(root); this.setStage(root.id, 'maintenance', 'You confirmed it is finished.', 'you'); }
      else { root.finishDeclined = true; this._msg(root, { role: 'system', text: 'Okay, it stays in progress. What does the team need to do now? Tell the lead below.' }); this.store.save(); }
    }).catch(() => {}).finally(() => this.finishAsking.delete(root.id));
  }
  // 100%: every phase and step done, and the tasks that came from them closed.
  _completePlan(root) {
    if(this.managedProjectCompletion(root.id))throw httpErr(409,'Managed project plans cannot be force-completed');
    const plan = root.plan; if (!plan) return;
    for (const ph of plan.phases) { ph.status = 'done'; for (const st of ph.steps) st.done = true; }
    try { this._syncPlanTasks(plan); } catch { /* the plan is still complete */ }
    plan.updatedAt = Date.now(); this.store.save();
  }
  // You said a task or the project is done: close the task you are on, or ask to close the project, instead of only noting it.
  _doneIntent(agentId, text, taskId) {
    const t = String(text || '');
    const task = taskId && this.tasks.all[taskId];
    if (task) {
      const prefix = `About task ${task.code} "${task.title}": `;
      const reply = (t.startsWith(prefix) ? t.slice(prefix.length) : t).trim();
      const closurePhrases = [
        /^(?:please\s+)?close\s+(?:(?:this|the|that)\s+task|it|this)[.!]*$/i,
        /^(?:please\s+)?(?:mark|consider|treat|call)\s+(?:it|(?:this|the|that)(?:\s+task)?)\s+(?:as\s+)?(?:done|complete|completed|finished|closed)[.!]*$/i,
        /^(?:this|the|that)\s+(?:task|work|job)\s+(?:is|was|has been)\s+(?:now\s+)?(?:done|complete|completed|finished|closed)[.!]*$/i,
        /^(?:it'?s\s+|all\s+|we'?re\s+)?(?:done|finished)[.!]*$/i,
      ];
      const closes = reply.split(/\s*,\s*/).every((part) => closurePhrases.some((pattern) => pattern.test(part)));
      if (!closes) return false;
      this._msg(this.agents[agentId], { role: 'user', text: t, room: this._roomOfTask(task) });
      if (task.status !== 'done') {
        this.tasks.update(task.id, { status: 'done' }, 'you');
        this._msg(this.agents[agentId], { role: 'system', text: `${task.code} is closed, because you said it is done.`, room: this._roomOfTask(task) });
        this.emit('event', { type: 'task', taskId: task.id });
      }
      return true;
    }
    const says = /\b(?:this|the|that)\s+(?:task|project|work|job|ticket)\s+(?:is|was|has been)\s+(?:now\s+)?(?:all\s+)?(?:done|complete|completed|finished|closed)\b|\b(?:mark|consider|treat|call)\s+(?:it|this|that|the\s+(?:task|project))\s+(?:as\s+)?(?:done|complete|completed|finished|closed)\b|\bclose\s+(?:this|the|it)(?:\s+(?:task|project))?\b|^\W*(?:it'?s\s+|all\s+|we'?re\s+)?(?:done|finished)\W*$/i.test(t);
    if (!says) return;
    const root = this.agents[agentId] && this.rootOf(this.agents[agentId]);
    if (root && root.kind !== 'general' && /\bproject\b|^\W*(?:it'?s\s+|all\s+|we'?re\s+)?(?:done|finished)\W*$/i.test(t)) this._finishAsk(root, { said: true });
  }
  // ----- project plans: big projects are done in phases, and the human can see where they stand -----
  _planOwner(agent) { const r = this.rootOf(agent); return r.kind === 'general' ? null : r; }
  // Each plan step becomes a task with its own ID, given to the teammate named as its owner (or to the lead).
  _planTasks(root) {
    const plan = root.plan; if (!plan) return;
    const members = Object.values(this.agents).filter((a) => this.rootOf(a).id === root.id);
    plan.phases.forEach((ph, i) => ph.steps.forEach((st) => {
      if (st.taskId && this.tasks.all[st.taskId]) return;
      const who = members.find((a) => st.owner && a.name.toLowerCase() === st.owner.toLowerCase()) || root;
      const t = this.tasks.add({ title: st.text, notes: `Phase ${i + 1}: ${ph.title}`, status: st.done ? 'done' : 'todo', labels: ['plan'], assignee: { id: who.id, name: who.name }, project: root.id, source: 'plan', ref: `plan:${root.id}` });
      st.task = t.code; st.taskId = t.id; if (st.owner && who === root && who.name.toLowerCase() !== st.owner.toLowerCase()) st.owner = '';
    }));
  }
  // A step that is done closes its task.
  _syncPlanTasks(plan) {
    for (const ph of plan.phases || []) for (const st of ph.steps) {
      const t = st.taskId && this.tasks.all[st.taskId];
      if (t && st.done && t.status !== 'done') { try { this.tasks.update(t.id, { status: 'done' }, 'Apiary'); } catch { /* task changed meanwhile */ } }
    }
  }
  _planFix(plan) {
    this._syncPlanTasks(plan);
    // finished phases stay finished; exactly one unfinished phase is current
    for (const p of plan.phases) {
      const all = p.steps.length > 0 && p.steps.every((x) => x.done);
      if (all && p.status !== 'done') { p.status = 'done'; p.doneAt = Date.now(); }
      if (!all && p.status === 'done' && p.steps.length) { p.status = 'pending'; delete p.doneAt; }
    }
    if (!plan.phases.some((p) => p.status === 'active' || p.status === 'blocked')) { const next = plan.phases.find((p) => p.status !== 'done'); if (next) { next.status = 'active'; next.startedAt ||= Date.now(); } }
    plan.updatedAt = Date.now();
  }
  planStats(plan) {
    if (!plan) return null;
    const total = plan.phases.reduce((n, p) => n + p.steps.length, 0) || plan.phases.length, done = plan.phases.reduce((n, p) => n + (p.steps.length ? p.steps.filter((x) => x.done).length : p.status === 'done' ? 1 : 0), 0);
    const cur = plan.phases.find((p) => p.status === 'active' || p.status === 'blocked');
    return { total, done, pct: total ? Math.round((done / total) * 100) : 0, current: cur?.title || null, phasesDone: plan.phases.filter((p) => p.status === 'done').length, phases: plan.phases.length };
  }
  async _plan(agent, np0, notes, manual = false) {
    let np = np0;
    const root = this._planOwner(agent);
    if (!root) { notes.push('Plans belong to projects. For something big, suggest the human creates a project for it.'); return; }
    if (agent.id !== root.id) { notes.push('Only the project lead makes the plan. Tell the lead what you think the plan should include.'); return; }
    let phases = np.phases;
    if (manual || this._needsApproval(agent)) {
      this._setStatus(agent, 'waiting');
      this.emit('event', { type: 'activity', agentId: agent.id, text: 'Waiting for your approval of the plan' });
      const r = await this._ask(agent, { kind: 'plan', title: `${agent.name} proposes a plan with ${np.phases.length} phase${np.phases.length > 1 ? 's' : ''}`, detail: np.goal, phases: np.phases }, { manual });
      if (r.decision === 'deny') { notes.push(`The human did not approve the plan${r.note ? ': ' + r.note : ''}. Change it and propose it again.`); return; }
      if (r.phases) phases = r.phases;
      if (r.edited) notes.push('The human edited the plan before approving it. Follow the approved version, not your draft.');
      if (r.note) notes.push(`Human note on the plan: ${r.note}`);
    }
    np = { ...np, phases };
    const old = root.plan, now = Date.now();
    root.plan = { goal: np.goal, createdAt: old?.createdAt || now, updatedAt: now, phases: np.phases.map((p, i) => { const prev = old?.phases.find((o) => o.title.toLowerCase() === p.title.toLowerCase()); return { id: i + 1, title: p.title, goal: p.goal, status: prev?.status || 'pending', startedAt: prev?.startedAt, doneAt: prev?.doneAt, steps: p.steps.map((t, k) => { const ps = prev?.steps.find((x) => x.text.toLowerCase() === t.toLowerCase()); return { text: t, done: !!ps?.done, owner: p.owners?.[k] || ps?.owner || '', task: ps?.task, taskId: ps?.taskId }; }) }; }) };
    this._planTasks(root);
    this._planFix(root.plan); this._planDone(root);
    this._msg(root, { role: 'system', text: `Project plan ${old ? 'updated' : 'created'}: ${root.plan.phases.map((p) => p.title).join(' → ')}` });
    this.emit('event', { type: 'agent', agent: root }); this.store.save();
    notes.push('The plan is saved and the human can see it. Every step is now a task with its own ID, shown in the plan. Work phase by phase, give each step to its owner, and report progress with apiary-progress (that closes the step\'s task).');
  }
  _progress(agent, list, notes) {
    const root = this._planOwner(agent), plan = root?.plan;
    if (!plan) { notes.push('There is no plan yet, so progress was not recorded. Make a plan with apiary-plan first.'); return; }
    for (const x of list.slice(0, 20)) {
      const key = String(x.phase).trim().toLowerCase(), ph = /^\d+$/.test(key) ? plan.phases[Number(key) - 1] : plan.phases.find((p) => p.title.toLowerCase() === key);
      if (!ph) { notes.push(`There is no phase "${x.phase}" in the plan.`); continue; }
      const status = ['pending', 'active', 'done', 'blocked'].includes(x.status) ? x.status : (x.step != null ? 'done' : 'active');
      if (x.step != null) {
        const k = String(x.step).trim().toLowerCase(), st = /^\d+$/.test(k) ? ph.steps[Number(k) - 1] : ph.steps.find((t) => t.text.toLowerCase() === k);
        if (!st) { notes.push(`There is no step "${x.step}" in phase "${ph.title}".`); continue; }
        st.done = status === 'done';
        if (status === 'blocked') ph.status = 'blocked';
      } else if (status === 'done') { ph.steps.forEach((t) => (t.done = true)); ph.status = 'done'; ph.doneAt = Date.now(); }
      else { ph.status = status; if (status === 'active') ph.startedAt ||= Date.now(); }
      if (x.note) ph.note = x.note;
      if (status === 'blocked') ph.status = 'blocked'; else if (ph.status === 'blocked' && status !== 'blocked') ph.status = 'active';
    }
    this._planFix(plan); this._planDone(root);
    this.emit('event', { type: 'agent', agent: root }); this.store.save();
  }
  // The human can tick steps and set phases by hand; the plan is theirs too.
  editPlan(rootId, { phase, step, done, status, note } = {}) {
    const root = this.agents[rootId], plan = root?.plan;
    if (!plan) throw httpErr(404, 'This project has no plan yet');
    const ph = plan.phases[Number(phase) - 1];
    if (!ph) throw httpErr(400, 'No such phase');
    if (step != null) { const st = ph.steps[Number(step) - 1]; if (!st) throw httpErr(400, 'No such step'); st.done = !!done; }
    if (status !== undefined) { if (!['pending', 'active', 'done', 'blocked'].includes(status)) throw httpErr(400, 'Unknown status'); ph.status = status; if (status === 'done') { ph.steps.forEach((t) => (t.done = true)); ph.doneAt = Date.now(); } }
    if (note !== undefined) ph.note = String(note).slice(0, 300);
    this._planFix(plan); this._planDone(root);
    this.emit('event', { type: 'agent', agent: root }); this.store.save();
    return plan;
  }
  clearPlan(rootId) { const root = this.agents[rootId]; if (!root) throw httpErr(404, 'No such project'); delete root.plan; this.emit('event', { type: 'agent', agent: root }); this.store.save(); }
  askPlan(rootId, text = '') {
    const root = this.agents[rootId];
    if (!root || root.parentId) throw httpErr(404, 'No such project');
    if (root.kind === 'general') throw httpErr(400, 'Plans belong to projects');
    this.send(root.id, `Please make a phased plan for this project${text ? `: ${text}` : ''}. Propose it with apiary-plan (clear phases, concrete steps), then start on the first phase.`).catch(() => {});
    return { started: true };
  }
  _planContext(agent) {
    const root = this._planOwner(agent), plan = root?.plan;
    const stage = root && this.stageOf(root) === 'maintenance' ? '\nPROJECT STAGE: Maintenance. The project is built. Only do fixes, security updates and small changes. Do not start big new work without telling the human.\n' : '';
    if (!plan) return stage;
    const st = this.planStats(plan);
    return stage + `\nPROJECT PLAN (where the project stands: ${st.pct}% done${st.current ? `, now in "${st.current}"` : ''}):\n${plan.goal ? 'Goal: ' + plan.goal + '\n' : ''}` + plan.phases.map((p, i) => `${i + 1}. ${p.title} [${p.status}]${p.note ? ' (' + p.note + ')' : ''}${p.steps.length ? '\n' + p.steps.map((t, j) => `   ${j + 1}. [${t.done ? 'x' : ' '}] ${t.text}${t.task ? ` (${t.task}${t.owner ? ', ' + t.owner : ''})` : ''}`).join('\n') : ''}`).join('\n') + '\nStay inside the current phase. When you finish a step, record it with apiary-progress.\n';
  }

  // What the AI providers themselves report about subscription usage (cached; refreshed hourly or on request).
  async refreshLimits(only = null, force = false) {
    const out = {};
    for (const p of this.available) {
      if (p.id === 'mock' || (only && p.id !== only) || !['claude', 'codex'].includes(p.id)) continue;
      if (p.method === 'api') { this.providerLimits.cache.set(p.id, { id: p.id, ok: false, reason: 'api-key', error: 'This uses a pay-per-use key, which has no subscription limit. Usage shown is counted by Apiary only.', windows: [], fetchedAt: Date.now() }); continue; }
      out[p.id] = await this.providerLimits.refresh(p.id, { force });
    }
    return out;
  }
  limitsView() {
    const now = Object.fromEntries(this.available.filter((p) => ['claude', 'codex'].includes(p.id)).map((p) => [p.id, this.providerLimits.cached(p.id)]));
    return { limits: Object.fromEntries(Object.entries(now).filter(([, v]) => v)), pending: Object.entries(now).filter(([, v]) => !v).map(([k]) => k) };
  }

  // ----- task board, tickets, model advice -----
  _modelList(provider) { return this.connections.known(provider); }
  _modelForRole(agent, provider) {
    const department = agent.department || inferDepartment(agent.title || agent.name, agent.role);
    const adv = suggestModel({ provider, department, role: agent.role, models: this._modelList(provider) });
    return { ...adv, model: adv.model || this.defaultModel(provider) || '' };
  }
  // ----- model nudges: too weak, or stronger than needed -----
  _watch(agent) { return ((this.store.data.modelWatch ||= {})[agent.id] ||= { runs: '', coolUntil: 0 }); }
  noteRun(agent, ok) {
    if (!agent || agent.provider === 'mock') return;
    const w = this._watch(agent); w.runs = (w.runs + (ok ? 'o' : 'b')).slice(-WINDOW);
    this.store.save();
    try { this._modelCheck(agent); } catch { /* a nudge must never break real work */ }
  }
  _roleTier(agent) { return suggestModel({ provider: agent.provider, department: agent.department || '', role: agent.role, models: this._modelList(agent.provider) }).tier; }
  _modelCheck(agent) {
    const w = this._watch(agent), models = this._modelList(agent.provider);
    const j = judge({ runs: w.runs, model: agent.model || '', roleTier: this._roleTier(agent), coolUntil: w.coolUntil || 0 });
    if (!j) return;
    const alreadyAsking = Object.values(this.store.data.approvals).some((r) => r.status === 'pending' && r.kind === 'model' && r.agentId === agent.id);
    if (alreadyAsking) return;
    const name = agent.name, now = agent.model ? agent.model : 'its default model';
    let change, title, detail;
    if (j.direction === 'other-ai') {
      const alt = this._alternate(agent); if (!alt) { w.coolUntil = Date.now() + COOL_MS; this.store.save(); return; }
      change = { provider: alt }; title = `${name} keeps struggling. Try ${plabel(alt)} instead of ${plabel(agent.provider)}?`;
      detail = `${name} has had trouble with several recent jobs, even on the most capable ${plabel(agent.provider)} model. A different AI sometimes does better. It would carry on from the handover note, in a fresh conversation.`;
    } else {
      const to = modelForTier(j.to, agent.provider, models); if (!to || to === agent.model) { w.coolUntil = Date.now() + COOL_MS; this.store.save(); return; }
      change = { model: to };
      if (j.direction === 'up') { title = `${name} may need a stronger model`; detail = `${name} has had trouble with several recent jobs on ${now}. Switching to ${to} usually helps, but it uses more of your ${plabel(agent.provider)} allowance.`; }
      else { title = `${name} can use a cheaper model`; detail = `${name} has done its last 10 jobs smoothly on ${now}, which is more powerful than this kind of work needs. Switching to ${to} would save usage. If the work gets harder, Apiary will suggest going back up.`; }
    }
    w.coolUntil = Date.now() + COOL_MS;
    if (this.modelAutoOn) { this._applyModelChange(agent, change, title, true); return; }
    this._ask(agent, { kind: 'model', title, detail: `${detail}\n\nNothing changes unless you approve. You can let Apiary do this automatically under Settings, Appearance.` })
      .then((r) => { if (r.decision === 'approve') this._applyModelChange(agent, change, title, false); else { this._watch(agent).coolUntil = Date.now() + DECLINED_MS; this.store.save(); } })
      .catch(() => {});
  }
  _applyModelChange(agent, change, title, auto) {
    const w = this._watch(agent);
    if (change.provider) this.setProvider(agent.id, change.provider); else this.setModel(agent.id, change.model);
    w.runs = ''; w.coolUntil = Date.now() + COOL_MS;
    const what = change.provider ? `${plabel(change.provider)}` : change.model;
    this._msg(agent, { role: 'system', text: auto ? `Apiary switched ${agent.name} to ${what} automatically (${title.replace(/\?$/, '')}). Automatic model changes are on, so this can use more or fewer tokens. You can turn it off under Settings, Appearance.` : `${agent.name} now uses ${what}.` });
    this.audit.add('agent', { actor: auto ? 'Apiary (automatic)' : 'You', project: this._pname(agent), action: `${agent.name} now uses ${what}`, detail: title });
    this.store.save();
  }
  setProvider(agentId, provider) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    const connection = this.available.find((p) => p.id === provider);
    if (!connection) throw httpErr(400, 'That AI is not connected');
    const model = a.provider === provider ? this.defaultModel(provider) || '' : this._modelForRole(a, provider).model;
    return this._assignProvider(a, connection, model, 'You changed this by hand.', 'provider changed by hand');
  }
  _assignProvider(a, connection, model, reason, logAction) {
    const from = a.provider, provider = connection.id;
    Object.assign(a, { provider, model, sessionId: null, method: connection.method });
    if (from !== provider) {
      this._msg(a, { role: 'system', text: `${a.name} now runs on ${plabel(provider)} instead of ${plabel(from)}. ${reason}` });
      this._log(a, `↪ ${logAction}: ${from} → ${provider}`);
    }
    this.emit('event', { type: 'agent', agent: a }); this.store.save();
    return a;
  }
  _providerChangeBusy(a) { return a.status === 'working' || a.status === 'waiting' || this.chains.has(a.id) || this.ctls.has(a.id) || this.managedWorkerReservations.has(a.id); }
  _failoverCandidates(from) {
    return Object.values(this.agents).filter((a) => a.provider === from && !a.retired);
  }
  providerFailoverStatus() {
    const active = this.store.data.providerFailover;
    const pending = active?.pending;
    const describe = (agents) => agents.map((a) => ({ name: a.name, busy: this._providerChangeBusy(a) }));
    return {
      connected: this.available.filter((p) => p.id === 'claude' || p.id === 'codex').map((p) => p.id),
      candidates: Object.fromEntries(['claude', 'codex'].map((from) => [from, describe(this._failoverCandidates(from))])),
      active: active ? { id: active.id, from: active.from, to: active.to, agents: describe(this._failoverCandidates(active.to)) } : null,
      pending: pending ? { to: pending.to, names: pending.ids.map((id) => this.agents[id]?.name).filter(Boolean) } : null,
    };
  }
  changeProviderFailover({ to, restore, continuation }) {
    const active = this.store.data.providerFailover, returning = typeof restore === 'string';
    const expected = returning ? restore : continuation;
    if (active?.id !== expected) throw httpErr(409, 'The failover has changed. Check its current status and try again.');
    if (!returning && to !== 'claude' && to !== 'codex') throw httpErr(400, 'Choose Claude or Codex for failover');
    if (active && !returning && to !== active.to) throw httpErr(409, 'Use failback to switch in the other direction.');
    const destination = returning ? active.from : to;
    const from = returning ? active.to : (to === 'claude' ? 'codex' : 'claude');
    const candidates = this._failoverCandidates(from);
    if ((!returning || candidates.length) && !this.available.some((p) => p.id === destination)) throw httpErr(400, `${plabel(destination)} is not connected`);
    if (!active && !candidates.length) return { ...this.providerFailoverStatus(), changed: [], skipped: [] };
    const state = active || { id: randomUUID(), from, to, previous: {} };
    // Choosing a direction replaces any outstanding switch in the other direction.
    state.pending = { to: destination, ids: candidates.map((a) => a.id) };
    this.store.data.providerFailover = state;
    const changed = this.applyPendingProviderFailover();
    this.store.flush();
    if (!changed.length && state.pending) this.emit('event', { type: 'provider-failover' });
    const status = this.providerFailoverStatus();
    return { ...status, changed, skipped: status.pending?.names || [] };
  }
  applyPendingProviderFailover() {
    const active = this.store.data.providerFailover, pending = active?.pending;
    if (!pending) return [];
    const returning = pending.to === active.from;
    const from = returning ? active.to : active.from;
    const candidates = pending.ids.map((id) => this.agents[id]).filter((a) => a?.provider === from && !a.retired);
    const idle = candidates.filter((a) => !this._providerChangeBusy(a));
    const connection = idle.length && this.available.find((p) => p.id === pending.to);
    const ready = connection ? idle : [];
    const readyIds = new Set(ready.map((a) => a.id));
    const remaining = candidates.filter((a) => !readyIds.has(a.id)).map((a) => a.id);
    if (remaining.length && remaining.length === pending.ids.length) return [];
    if (remaining.length) pending.ids = remaining;
    else {
      delete active.pending;
      if (returning) delete this.store.data.providerFailover;
    }
    const action = returning ? 'Failback' : 'Failover';
    for (const agent of ready) {
      const model = returning && Object.hasOwn(active.previous, agent.id) ? active.previous[agent.id] : this._modelForRole(agent, pending.to).model;
      if (returning) delete active.previous[agent.id];
      else active.previous[agent.id] = agent.model || '';
      this._assignProvider(agent, connection, model, `You triggered team ${action.toLowerCase()}.`, action.toLowerCase());
      this.audit.add('agent', { actor: 'You', project: this._pname(agent), action: `${action} moved ${agent.name} to ${plabel(pending.to)}`, detail: model || 'Default model' });
    }
    this.store.save();
    this.emit('event', { type: 'provider-failover' });
    return ready.map((a) => a.name);
  }
  adviseModel(agentId) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    const adv = suggestModel({ provider: a.provider, department: a.department || '', role: a.role, models: this._modelList(a.provider) });
    return { ...adv, current: a.model || '', differs: !!adv.model && adv.model !== (a.model || '') && a.provider !== 'mock', options: this._modelList(a.provider) };
  }
  // "Best AI for each role": for every agent, the AI (Claude or Codex) and model that suit its job. Nothing changes until it is applied,
  // and the person can leave any agent out. Agents that are busy right now are left alone so their work is not cut off.
  matchPlan() {
    const have = this.available.map((p) => p.id);
    return Object.values(this.agents).filter((a) => a.provider !== 'mock').map((a) => {
      const department = a.department || inferDepartment(a.title || a.name, a.role);
      const pv = suggestProvider({ department, role: a.role, available: have }), provider = pv.provider || a.provider;
      const adv = this._modelForRole(a, provider), model = adv.model;
      const other = provider === 'claude' ? 'codex' : 'claude';
      const keepsModel = provider === a.provider && (!model || model === (a.model || ''));
      return { id: a.id, name: a.name, role: a.role, department, departmentLabel: DEPARTMENTS[department]?.label || '', busy: a.status === 'working' || a.status === 'waiting' || this.chains.has(a.id),
        from: { provider: a.provider, model: a.model || '' }, to: { provider, model }, alternate: { provider: other, model: this._modelForRole(a, other).model, connected: have.includes(other) },
        tier: adv.tier, why: `${pv.why} ${adv.why}`, changes: !keepsModel };
    });
  }
  matchApply(ids) {
    const plan = new Map(this.matchPlan().map((x) => [x.id, x])), done = [], skipped = [];
    for (const id of [].concat(ids || [])) {
      const x = plan.get(id); if (!x) continue;
      if (!x.changes) { skipped.push({ name: x.name, why: 'already the best match' }); continue; }
      if (x.busy) { skipped.push({ name: x.name, why: 'busy right now, try again when it is idle' }); continue; }
      const a = this.agents[id];
      if (x.to.provider !== a.provider) this.setProvider(id, x.to.provider);
      if (x.to.model && x.to.model !== (a.model || '')) this.setModel(id, x.to.model);
      const what = `${plabel(a.provider)}${a.model ? ` (${a.model})` : ''}`;
      this._msg(a, { role: 'system', text: `You matched the team to its roles: ${a.name} now uses ${what}. Its conversation with the AI starts fresh, and what it remembers is kept.` });
      this.audit.add('agent', { actor: 'You', project: this._pname(a), action: `${a.name} matched to ${what} for its role`, detail: x.why });
      done.push({ name: a.name, to: what });
    }
    this.store.save();
    return { done, skipped };
  }
  setModel(agentId, model) {
    const a = this.agents[agentId];
    if (!a) throw httpErr(404, 'No such agent');
    a.model = String(model || '').trim().slice(0, 80); a.sessionId = null; // a different model starts a fresh conversation
    this._watch(a).runs = '';
    this.emit('event', { type: 'agent', agent: a }); this.store.save();
    return a;
  }
  // Finds the task an agent means. A code or ID is exact. Otherwise a title matches within the agent's project:
  // the task it is working on wins, then open tasks over finished ones, then the one assigned to it, then the newest.
  _matchTask(agent, t, project) {
    const byCode = t.code && (this.tasks.byCode(t.code) || this.tasks.all[t.code]);
    if (byCode) return byCode;
    const title = t.title.trim().toLowerCase(), cur = this.curTask.get(agent.id);
    const hits = this.tasks.list.filter((x) => x.title.toLowerCase() === title && (x.project === project || x.project == null));
    if (hits.length <= 1) return hits[0] || null;
    const mine = hits.find((x) => x.id === cur); if (mine) return mine;
    const open = hits.filter((x) => x.status !== 'done'), pool = open.length ? open : hits;
    return pool.find((x) => x.assignee?.id === agent.id) || pool[0];   // list is newest first
  }
  _agentTasks(agent, list, { createSeparate = true } = {}) {
    const project = this.rootOf(agent).id;
    const current = this.tasks.all[this.curTask.get(agent.id)];
    const checklist = [];
    for (const t of list.slice(0, 10)) {
      const status = TASK_STATUSES.includes(t.status) ? t.status : null;
      const currentTitle = current?.title.trim().toLowerCase() === t.title.trim().toLowerCase();
      const same = t.code || createSeparate ? this._matchTask(agent, t, project) : currentTitle ? current : null;
      try {
        if (same) this.tasks.update(same.id, { ...(status ? { status } : {}), ...(t.notes ? { notes: t.notes } : {}) }, agent.name);
        else if (!t.code && createSeparate) this.tasks.add({ title: t.title, notes: t.notes, status: status || 'todo', assignee: { id: agent.id, name: agent.name }, project, source: agent.name });
        else if (!t.code && current) checklist.push({ title: t.title, status, notes: t.notes });
      } catch { /* ignore a bad task from an agent */ }
    }
    if (checklist.length) this._recordTaskChecklist(current, checklist);
  }
  _recordTaskChecklist(task, steps) {
    if (!task || !steps.length) return false;
    try { this.tasks.recordChecklist(task.id, steps); }
    catch (e) { if (e.status === 404 || e.status === 409) return false; throw e; }
    this.emit('event', { type: 'task', taskId: task.id });
    return true;
  }
  // Every task has an agent. Without a choice it is the CEO, who can hand it to a specialist.
  _ceo() { return Object.values(this.agents).find((a) => a.kind === 'general'); }
  assignable() {
    const ok = (a) => a.kind === 'general' || (a.member && this.rootOf(a).kind === 'general');
    return Object.values(this.agents).filter(ok).map((a) => ({ id: a.id, label: this._agentLabel(a), ceo: a.kind === 'general' }))
      .sort((x, y) => Number(y.ceo) - Number(x.ceo) || x.label.localeCompare(y.label));
  }
  _assignee(id) {
    const a = (id && this.agents[id]) || this._ceo();
    return a ? { id: a.id, name: a.name } : null;
  }
  createTask(b = {}) {
    if (b.autoStart !== undefined && typeof b.autoStart !== 'boolean') throw httpErr(400, 'Automatic start must be on or off.');
    const parent=b.parent?this.tasks.get(b.parent):null;
    const project=parent?parent.project:b.project||null;
    const key=b.delegationRequestId;
    let fingerprint=null, requests=null;
    if(key!==undefined){
      if(!parent||typeof key!=='string'||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key)||b.images?.length)
        throw httpErr(400,'A planned subtask requires a valid delegation request ID and no attachments');
      if (b.autoStart) throw httpErr(400, 'Planned managed subtasks use the PostgreSQL scheduler.');
      fingerprint=JSON.stringify([parent.id,project,String(b.title??'').trim(),String(b.notes??'').trim(),b.assignee||null,b.status||'todo',b.labels||[]]);
      requests=this.store.data.delegationRequests||=(Object.create(null));
      const prior=requests[key];
      if(prior){
        if(prior.fingerprint!==fingerprint)throw httpErr(409,'Delegation request ID was already used with different instructions');
        const existing=this.tasks.all[prior.taskId];
        if(!existing)throw httpErr(409,'The original delegated task was removed; use a new request ID');
        this.store.flush();return existing;
      }
    }
    if(parent&&b.project&&b.project!==project)throw httpErr(400,'Subtask must belong to its parent project');
    if(parent?.postgresLink)throw httpErr(409,'Managed task structure is locked; create subtasks before activation');
    const root=project?this.agents[project]:null;
    if(parent&&project&&(!root||root.parentId||root.kind==='general'||root.retired||this.stageOf(root)==='closed'))throw httpErr(400,'Choose an open project');
    if(parent&&project&&b.assignee&&(!this.agents[b.assignee]||this.agents[b.assignee].retired||this.rootOf(this.agents[b.assignee]).id!==project))throw httpErr(400,'Choose an active worker in the parent project');
    // A top-level task placed in a project must name an open project and, if it names a worker, one of that project's own.
    if(!parent&&project&&(!root||root.parentId||root.kind==='general'||root.retired||this.stageOf(root)==='closed'))throw httpErr(400,'Choose an open project');
    if(!parent&&project&&b.assignee&&(!this.agents[b.assignee]||this.agents[b.assignee].retired||this.rootOf(this.agents[b.assignee]).id!==project))throw httpErr(400,'Choose an active worker in that project');
    if(key!==undefined){
      const seen=new Set();let ancestor=parent;
      while(ancestor){
        if(seen.has(ancestor.id)||ancestor.postgresLink||!['todo','backburner'].includes(ancestor.status)||ancestor.project!==project)
          throw httpErr(409,'Plan delegated work before any ancestor starts or becomes managed');
        seen.add(ancestor.id);ancestor=ancestor.parent?this.tasks.get(ancestor.parent):null;
      }
    }
    const task=this.tasks.add({ title: b.title, notes: b.notes, status: ['todo', 'backburner'].includes(b.status) ? b.status : 'todo', labels: b.labels, project, parent:parent?.id||null, assignee: this._assignee(b.assignee||((parent||b.autoStart)&&project?project:null)), images: this.images.resolve(b.images), autoStart: b.autoStart });
    if(requests){requests[key]={fingerprint,taskId:task.id};this.store.flush();}
    return task;
  }
  updateTask(id, b = {}) {
    const patch = { ...b };
    if (patch.autoStart !== undefined && typeof patch.autoStart !== 'boolean') throw httpErr(400, 'Automatic start must be on or off.');
    if (patch.images !== undefined) patch.images = this.images.resolve(patch.images);
    if (patch.assignee !== undefined) patch.assignee = this._assignee(patch.assignee);
    return this.tasks.update(id, patch);
  }
  startReadyTasks(reservedWorkers) {
    if (this.updateHold) return;
    const queued = Object.values(this.tasks.all).filter((t) => t.autoStart && t.status === 'todo' && !t.postgresLink).sort((a, b) => a.num - b.num);
    if (!queued.length) return;
    const waiting = Object.values(this.store.data.approvals).filter((a) => a.status === 'pending');
    for (const t of queued) {
      if (this.tasks.hasManagedDescendant(t)) continue;
      const who = this.agents[t.assignee?.id];
      if (!who || who.retired || who.status !== 'idle' || reservedWorkers?.has(who.id) || this.chains.has(who.id) || this.ctls.has(who.id) || waiting.some((a) => a.agentId === who.id) || !this.resolveMethod(who.provider)) continue;
      const root = this.rootOf(who);
      if (root.retired || this.stageOf(root) === 'closed' || (t.project && root.id !== t.project)) continue;
      if (this._hasTaskRun(t) || this.tasks.waitsFor(t).some((id) => this.tasks.all[id]?.status !== 'done')) continue;
      try { this.startTask(t.id, { automatic: true }); }
      catch (e) { this._log(who, `! Could not start ${t.code} automatically: ${e.message}`); }
    }
  }
  // Hand the task to its agent now.
  startTask(id, { automatic = false } = {}) {
    const t = this.tasks.assertLegacy(id), who = (t.assignee && this.agents[t.assignee.id]) || this._ceo();
    if (!who) throw httpErr(409, 'There is no agent to do this yet. Set up your CEO first.');
    if (t.status === 'done') throw httpErr(409, 'This task is already done. Move it back to To do first.');
    if (this._hasTaskRun(t)) throw httpErr(409, 'This task or one of its subtasks is already queued or running.');
    const needsReview = t.status === 'blocked' && t.reason === NO_ACTIVE_TASK_RUN;
    if (needsReview) {
      const open = this.tasks.children(t).filter((child) => child.status !== 'done');
      if (open.length) throw httpErr(409, `Review ${open.map((child) => child.code).join(', ')} before restarting this task.`);
    }
    if (t.status !== 'inprogress') this.tasks.update(id, { status: 'inprogress', assignee: { id: who.id, name: who.name } }, automatic ? 'Automatic start' : 'you');
    if (automatic) {
      t.autoStartedAt = Date.now();
      this.store.flush();
      this.emit('event', { type: 'task', taskId: t.id });
    }
    const review = needsReview ? '\n\nStart by checking the history and verifying what changed. Carry on only with work that remains. If you cannot verify prior changes, ask the human before repeating any action.' : '';
    const prompt = `Task from the board: ${t.title}\n\nTask code: ${t.code}\n\n${t.notes || '(no more detail given)'}\n\nDo it, or hand it to the right teammate. Keep ${t.code} up to date with an apiary-task block that includes \"code\":\"${t.code}\".${review}${t.images?.length ? `\n\n(${t.images.length === 1 ? 'An attachment is' : `${t.images.length} attachments are`} attached to this task.)` : ''}`;
    try {
      const run = this.send(who.id, prompt, null, { taskId: t.id, automaticTask: automatic, ...(t.images?.length ? { images: t.images } : {}) });
      if (automatic) run.then(() => this.emit('event', { type: 'task', taskId: t.id }), () => this.emit('event', { type: 'task', taskId: t.id }));
      else run.catch(() => {});
    }
    catch (e) { this._reviewIdleTask(t.id); throw e; }
    return { started: true, agent: who.name };
  }
  // Everything that has a short ID, so the page can show each one as a small status chip. Secrets give their name only, never a value.
  // Internal IP address -> the box on the map, so chat can show the name and link to it. Names only.
  infraIps() {
    const out = {};
    for (const i of this.infra.items) if (i.state !== 'proposed' && /^\d{1,3}(\.\d{1,3}){3}$/.test(i.address || '')) out[i.address] = { id: i.id, name: i.name };
    return out;
  }
  refs() {
    const pad = (p, n) => `${p}-${String(n).padStart(4, '0')}`, out = {};
    for (const t of this.tasksView()) {
      const waiting = t.status === 'inprogress' && t.waitingFor?.length;
      out[t.code] = { kind: 'task', id: t.id, title: t.title, state: waiting ? 'waiting' : { done: 'done', blocked: 'blocked', inprogress: 'progress', todo: 'todo', backburner: 'later' }[t.status] || 'todo', label: waiting ? `Waiting for ${t.waitingFor.join(', ')}` : STATUS_LABELS[t.status] || t.status, href: `#/task/${t.id}` };
    }
    for (const t of Object.values(this.tickets.all || {})) {
      out[pad('TK', t.num)] = { kind: 'ticket', id: t.id, title: t.title, state: { open: 'todo', working: 'progress', resolved: 'done', closed: 'done' }[t.status] || 'todo', label: `${t.status[0].toUpperCase()}${t.status.slice(1)}`, href: '#/tickets' };
    }
    this._stampApprovals();
    for (const r of Object.values(this.store.data.approvals)) {
      out[pad('AP', r.num)] = { kind: 'approval', id: r.id, title: r.title || 'Approval', state: { pending: 'waiting', approved: 'done', denied: 'blocked', expired: 'cancelled' }[r.status] || 'todo', label: { pending: 'Waiting for you', approved: 'Approved', denied: 'Blocked', expired: 'Expired' }[r.status] || r.status, href: '#/approvals' };
    }
    if (this.vault.exists) for (const i of this.vault.list()) out[i.code] = { kind: 'secret', id: i.id, title: i.name, state: 'secret', label: 'Secret', href: '#/secrets' };
    return out;
  }
  // Everything the Dashboard page shows, in one call. Names and short titles only; never secrets or command output.
  dashboard() {
    const now = Date.now(), all = this.tasks.list, DAYS = 28 * 864e5;
    const finished = all.filter((t) => t.status === 'done' && t.doneAt && now - t.doneAt < DAYS).map((t) => t.doneAt);
    const helpers = Object.values(this.agents).filter((a) => !this._isProject(a));
    const who = (t) => t.closedBy || t.assignee?.name || '';
    const recent = all.filter((t) => ['done', 'blocked', 'inprogress'].includes(t.status)).sort((a, b) => (b.doneAt || b.updatedAt) - (a.doneAt || a.updatedAt)).slice(0, 8)
      .map((t) => ({ id: t.id, code: t.code, title: t.title, status: t.status, who: who(t), at: t.doneAt || t.updatedAt, project: t.project ? this.agents[t.project]?.name || '' : '', reason: t.status === 'blocked' ? t.reason || '' : '', pics: (t.images || []).length }));
    const projects = Object.values(this.agents).filter((a) => this._isProject(a) && a.kind !== 'general' && this.stageOf(a) !== 'closed').map((p) => {
      // The same number the project page shows: the plan's steps when there is a plan, otherwise the project's tasks.
      const mine = all.filter((t) => t.project === p.id), ps = this.planStats(p.plan), td = mine.filter((t) => t.status === 'done').length;
      return { id: p.id, name: p.name, total: ps ? ps.total : mine.length, done: ps ? ps.done : td, pct: ps ? ps.pct : (mine.length ? Math.round((td / mine.length) * 100) : 0), basis: ps ? 'steps' : 'tasks', working: this.tree(p.id).some((id) => this.agents[id]?.status === 'working') };
    }).filter((p) => p.total || p.working).slice(0, 8);
    const offline = this.infra.items.filter((i) => i.state !== 'proposed' && i.status && i.status.ok === false).map((i) => ({ id: i.id, name: i.name, since: i.status.since || i.status.at, detail: i.status.detail || '', ticket: this.openTicket(i) }));
    const u = this.usage.summary(7);
    return { now, finished, counts: this.tasks.counts(), agents: { working: helpers.filter((a) => a.status === 'working').length, total: helpers.length }, offline, recent, projects,
      usage: u.providers.filter((p) => p.id !== 'mock').map((p) => ({ id: p.id, today: p.today, week: p.week, daily: p.daily, weekly: p.weekly, pctDay: p.pctDay, pctWeek: p.pctWeek, hitAt: p.hitAt })) };
  }
  // Who is working on what right now, for the "Work in progress" button at the top of every page.
  workNow() {
    const out = [];
    for (const a of Object.values(this.agents)) {
      if (a.status !== 'working' && a.status !== 'waiting') continue;
      const root = this.rootOf(a), general = root.kind === 'general' || !this._isProject(root);
      const t = this.tasks.list.filter((x) => x.status === 'inprogress' && x.assignee?.id === a.id).sort((p, q) => q.updatedAt - p.updatedAt)[0];
      out.push({ agentId: a.id, agent: a.name, role: a.role || '', waiting: a.status === 'waiting', project: general ? '' : root.name, rootId: root.id, general,
        activity: this.activity?.[a.id] || '', task: t ? { id: t.id, code: t.code, title: t.title } : null });
    }
    return out.sort((x, y) => (x.task ? 0 : 1) - (y.task ? 0 : 1) || x.agent.localeCompare(y.agent));
  }
  dependencyGraph() { const help = new Map(this.tasks.list.filter((t) => t.status === 'blocked').map((t) => [t.id, this.stuckHelp(t)])); return this.tasks.graph((t) => (help.has(t.id) ? { help: help.get(t.id) } : {})); }
  tasksView() { return this.tasks.list.map((t) => ({ ...this.tasks.view(t), projectName: t.project ? this.agents[t.project]?.name || '' : '', ...(t.status === 'blocked' ? { help: this.stuckHelp(t) } : {}) })); }
  // Why a blocked task is stuck, and what to do about it, in plain words. Built from what Apiary knows; no AI call.
  stuckHelp(t) {
    const who = t.assignee && this.agents[t.assignee.id], name = who?.name || t.assignee?.name || 'Nobody';
    const last = (t.log || []).at(-1)?.text || '', reason = (/to Blocked:\s*([\s\S]*)$/.exec(last)?.[1] || t.reason || '').trim();
    const kids = this.tasks.children(t).filter((k) => k.status !== 'done');
    const approval = Object.values(this.store.data.approvals).find((r) => r.status === 'pending' && r.taskId === t.id);
    // what Apiary already tried on its own, from the task's own history
    const tried = (t.log || []).map((l) => l.text).filter((x) => /Trying again|different way|takes over|carrying on|restarted|Went ahead despite/i.test(x)).slice(-4);
    const carry = 'Then press "Start work on this task" to retry.';
    const ask = (why, steps, known = true) => ({ why, steps, tried, known });
    if (t.reason === NO_ACTIVE_TASK_RUN) return ask(NO_ACTIVE_TASK_RUN, [
      'Read the conversation and check what changes were already made before doing more work.',
      kids.length ? `Review ${kids.map((k) => k.code).join(', ')} first.` : 'If work remains, open this task and press "Start work on this task".',
    ]);
    if (!who) return ask('Nobody is assigned to this task, so nobody can work on it.', ['Open the task and choose who does it (the "Responsible" list).', 'Press "Start work on this task".']);
    if (approval) return ask(`${name} is waiting for your answer to "${approval.title}".`, ['Review the request in Waiting for you on this task.', 'Choose an answer to continue.']);
    const KNOWN = [
      [/usage limit|credit|quota|rate.?limit|too many requests/i, `The AI behind ${name} has run out of credits or reached its limit.`, [`Use the "AI" dropdown in ${name}'s chat header to switch to the other AI (Claude or Codex).`, 'Or wait until the limit clears, or add credits with your AI provider.', carry]],
      [/not signed in|log ?in|unauthori[sz]ed|authenticat|401\b/i, `The AI behind ${name} is signed out.`, ['Open Connections and sign in to that AI again.', carry]],
      [/vault.*locked|locked.*vault/i, 'The secrets vault is locked, and this task needs a secret.', ['Open Secrets and unlock the vault.', carry]],
      [/approval request failed|could not reach.*approval|approval queue in time/i, 'The command approval request failed. There is no pending approval for this task.', ['Check the agent’s last reply for the exact error.', 'Retry from this task once the approval service is available.']],
      [/update is waiting|new messages are held/i, 'An Apiary update was waiting for work to finish, so the request was held.', ['Let the update install (Settings, Updates).', 'Then open this task and press "Start work on this task".']],
      [/^stopped$/i, 'The work was stopped (by you, an update or a restart).', ['Open this task and press "Ask the agent to carry on" to continue it.']],
      [/restarted/i, 'Apiary was restarted while this was being worked on, and carrying on by itself did not finish it.', ['Open this task and read the history to see how far it got.', carry]],
      [/no AI is signed in/i, 'Apiary restarted and no AI is signed in, so nothing can work on this.', ['Open Connections and sign in to Claude or Codex.', 'Then open this task and press "Start work on this task".']],
      [/ENOSPC|no space left|disk (?:is )?full/i, 'The computer ran out of disk space.', ['Free some space (for example empty old backups under Settings, Backups).', carry]],
      [/EACCES|permission denied|EPERM/i, `${name} was not allowed to change a file or folder.`, ['Check that the project folder belongs to the user that runs Apiary.', 'Or give the helper more access on its page (Access).', carry]],
      [/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|network|fetch failed|could not be reached/i, 'The computer could not reach the internet or the service the task needs.', ['Check that the machine is online.', 'If it is a website or service of yours, check that it is running.', carry]],
      [/overloaded|\b50[234]\b/i, 'The AI service is overloaded right now.', ['Wait a few minutes.', carry]],
      [/not a git repo|git repository|merge conflict|conflict/i, 'The work could not be combined with the rest of the project (a file was changed in two places).', ['Open the project page and look at the Changes section.', 'Ask the agent to carry on: it will try to resolve the conflict.']],
      [/model.*(?:not found|not available|does not exist)|unknown model/i, 'The AI model this helper uses is not available any more.', [`Open ${name}'s page and pick another model (or "Default").`, carry]],
      [/timed? ?out|no sign of life|stopped responding/i, `${name} stopped responding for a long time.`, ['Open this task and press "Ask the agent to carry on".', 'If it happens again, ask in chat for a smaller first step.']],
      [/without evidence|not there/i, `${name} said it was finished, but there was nothing to show for it (no changed file, no command, or a file it named is missing), even after being asked once.`, ['Open the task and read the last reply and the Evidence line in the history.', `If it is really done, move it to Done yourself. If not, tell ${name} what is missing in the box on the task page.`, carry]],
      [/needs you/i, `${name} needs something only you can give.`, ['Read the agent’s last message below.', 'Reply here with the information it asked for.']],
    ];
    for (const [re, why, steps] of KNOWN) if (re.test(reason)) return ask(why, steps);
    if (kids.length) return ask(`It is waiting for ${kids.map((k) => k.code).join(', ')} to finish first.`, ['Open the waiting task(s) and see what they need.', 'This task continues by itself when they are done.']);
    // not a cause we know: use the plain-words explanation written when the task got stuck, if there is one
    if (t.plain?.why) return { why: t.plain.why, steps: t.plain.steps?.length ? t.plain.steps : ['Open this task and read the history.', `Tell ${name} what to do next in the box on the task page.`], tried, known: false };
    return ask(reason ? `${name} stopped: ${reason}` : `${name} stopped and did not say why.`, ['Open this task and read the conversation to see what happened.', `Tell ${name} what to do next in the box on the task page, or press "Ask the agent to carry on".`, 'If the work is no longer needed, move the task to Done or delete it.'], false);
  }
  // When a task gets stuck for a reason Apiary does not know, one short AI call turns the technical message into plain words and steps.
  async _explainBlocked(t) {
    if (process.env.APIARY_NO_EXPLAIN || this.stuckHelp(t).known || !this.available.some((p) => p.id !== 'mock')) return;
    const reason = String(t.reason || '').slice(0, 600), stamp = t.updatedAt;
    try {
      const out = await this._oneShot('You explain to a non-technical person why a piece of computer work stopped. Reply with JSON only: {"why":"one or two short plain sentences","steps":["3 to 5 short numbered actions the person can do, in order"]}. No jargon, no code, no file paths, no error codes. If you are not sure of the cause, say so honestly and make the steps about finding out.', `Task: ${t.title}\nWhat the helper reported when it stopped:\n${reason}`);
      const m = /\{[\s\S]*\}/.exec(out || ''); if (!m) return;
      const j = JSON.parse(m[0]); const why = String(j.why || '').trim().slice(0, 400), steps = (Array.isArray(j.steps) ? j.steps : []).map((x) => String(x).trim().slice(0, 200)).filter(Boolean).slice(0, 6);
      const cur = this.tasks.all[t.id]; if (!why || !cur || cur.status !== 'blocked' || cur.updatedAt !== stamp) return;
      cur.plain = { why: this._redact(why), steps: steps.map((x) => this._redact(x)) }; this.store.save();
    } catch { /* the plain message is a bonus; the standard one still shows */ }
  }


  async _commit(agent, label) {
    if (!agent.git && !agent.branch) return;
    try {
      const made = await git.commitAll(agent.cwd, `${agent.name}: ${String(label).replace(/\s+/g, ' ').slice(0, 60)}`);
      if (made) this._log(agent, `✔ committed changes on ${agent.git?.branch || agent.branch}`);
    } catch (e) { this._log(agent, `! commit failed: ${e.message}`); }
  }

  // Every piece of work gets a task with its own code. Work handed over by another agent becomes a subtask of
  // the sender's task; when the receiver is done it closes the subtask ("Closed by X. Refer to T-0004") and the
  // sender carries on with the result.
  _openWork(agent, text, from, opts) {
    if (opts.taskId) {
      const t = this.tasks.assertLegacy(opts.taskId);
      if (t.status === 'done') throw httpErr(409, 'This task was closed before the agent could start.');
      this.curTask.set(agent.id, t.id); opts.onTask?.(t);
      if (t.status === 'todo' || t.status === 'blocked') this.tasks.update(t.id, { status: 'inprogress' }, opts.evidenceRetry ? 'Apiary' : 'you');   // a follow-up carries the same task on; it never opens another
      return { task: t, own: !!(opts.evidenceRetry || opts.automaticTask || opts.continueHandoff), startedAt: Date.now() };
    }
    if (opts.noTask || (from && from.id === 'meeting')) return null;
    const sender = from && this.agents[from.id] ? this.agents[from.id] : null, root = this.rootOf(agent);
    // A plain message to the CEO in the general chat (web or Telegram) is a conversation, not a task. A task is opened only once it
    // turns out to be work: the CEO says so ("job":true in its status) or hands it to someone.
    if (!sender && !opts.parent && root.kind === 'general' && !agent.parentId) return { task: null, own: true, lazy: { text, opts } };
    const parent = opts.parent !== undefined ? opts.parent : (sender ? this.curTask.get(sender.id) : null) || null;
    return this._newChatTask(agent, text, sender, parent, root, opts);
  }
  _newChatTask(agent, text, sender, parent, root, opts) {
    const text0 = this._redact(String(text)), line = text0.replace(/^Task from [^:\n]+:\s*/i, '').split('\n').map((x) => x.trim()).find(Boolean) || 'Request';
    const task = this.tasks.add({ title: clipText(line, 100), notes: text0.slice(0, 4000), status: 'inprogress', assignee: { id: agent.id, name: agent.name }, project: root.kind === 'general' ? null : root.id, source: sender ? sender.name : 'chat', labels: [sender ? 'handover' : 'chat'], parent });
    this.curTask.set(agent.id, task.id); opts.onTask?.(task);
    this.audit.add('task', { actor: sender ? sender.name : 'You', project: this._pname(agent), action: `opened ${task.code} for ${agent.name}`, detail: clipText(line, 100) });
    return { task, own: true, startedAt: Date.now() };
  }
  // The chat message turned out to be work: open its task now (once), so what is handed on hangs under it.
  _materialize(agent) {
    const w = this.lazyWork.get(agent.id); if (!w || !w.lazy) return null;
    const { text, opts } = w.lazy, made = this._newChatTask(agent, text, null, null, this.rootOf(agent), opts);
    w.task = made.task; w.lazy = null; this._msg(agent, { role: 'system', text: `Opened ${made.task.code} for this.` });
    return made.task;
  }
  // How a piece of work ends. A chat request or delegated job closes its own task when the agent finishes, unless the
  // reply says it is stuck or the task still has unfinished subtasks. A task that already existed (Start, carry on,
  // a message on the task page, a reply) is never closed just because the agent answered: the agent or you do that.
  _closeWork(w, agent, ok, e, text = '') {
    if (!w || !w.task) return;
    if (this.curTask.get(agent.id) === w.task.id) this.curTask.delete(agent.id);
    if (!w.own) return;
    const t = this.tasks.all[w.task.id]; if (!t || t.status === 'done' || t.status === 'blocked') return;
    const stopped = this.stopped.has(agent.id);
    if (ok && !stopped) {
      const open = this.tasks.children(t).filter((k) => k.status !== 'done');
      const st = this.turnStatus.get(agent.id);
      if (st ? st.state === 'blocked' || st.state === 'needs-you' : looksBlocked(text)) { this.tasks.update(t.id, { status: 'blocked', reason: clipText(st?.reason || String(text).replace(/\s+/g, ' ').trim(), 160) }, agent.name); return; }
      if (st?.state === 'working') { this._taskNote(t, `${agent.name} reported unfinished work${st.reason ? ': ' + clipText(st.reason, 120) : ''}`); return; }
      if (open.length || (this.taskRuns.get(t.id) || 0) > Number(!!w.tracked)) return;
      if (!this._evidenceGate(w, agent, t, text)) return;   // nothing to show for it yet: asked once, then blocked
      delete t.evidenceAsked; delete t.workCommands; delete t.workStartedAt;
      this.tasks.update(t.id, { status: 'done' }, agent.name); this.audit.add('task', { actor: agent.name, project: this._pname(agent), action: `closed ${t.code}`, detail: this.tasks.all[t.id].closure });
    }
    else this.tasks.update(t.id, { status: 'blocked', reason: stopped ? 'Stopped' : clipText(e?.message || 'It did not finish', 160) }, 'Apiary');
  }
  async _converse(agent, userText, from, opts = {}) {
    opts.signal?.throwIfAborted();
    const managedTask = this.tasks.all[opts.managedTaskId];
    const w = managedTask ? { task: managedTask, own: false } : this._openWork(agent, userText, from, opts);
    if (managedTask) this.curTask.set(agent.id, managedTask.id);
    if (w) w.tracked = !!opts.taskId;
    if (opts.replyTo) this.replyTurns.add(agent.id);
    // Work for a standalone task or a ticket is kept in that room: it does not show in the agent's chat (the general chat for the CEO).
    const room = opts.room || this._roomOfTask(w?.task) || (from && this.msgRoom.get(from.id)) || null;
    const prevRoom = this.msgRoom.get(agent.id); if (room) this.msgRoom.set(agent.id, room); else this.msgRoom.delete(agent.id);
    this.turnStatus.delete(agent.id); this.workCmds.delete(agent.id); if (w?.lazy) this.lazyWork.set(agent.id, w);
    try { const r = await this._converseRun(agent, userText, from, opts.images, opts.via, opts.managedExecution === true, opts.signal, opts.draftPlan === true, opts.taskPrerequisite === true, managedTask ? opts : null); opts.status = this.turnStatus.get(agent.id) || null; this._closeWork(w, agent, true, null, r); return r; }
    catch (e) { this._closeWork(w, agent, false, e); throw e; }
    finally {
      this.lazyWork.delete(agent.id); this.replyTurns.delete(agent.id);
      if (prevRoom) this.msgRoom.set(agent.id, prevRoom); else this.msgRoom.delete(agent.id);
      if (w?.task && !opts.taskId && !managedTask) this._reviewIdleTask(w.task.id);
    }
  }
  async _converseRun(agent, userText, from, images = [], via = '', managedExecution = false, signal, draftPlan = false, taskPrerequisite = false, skillTurn = null) {
    const createSeparate = !from && BOARD_TASK_REQUEST.test(userText);
    const requestedPlan = !from && PROJECT_PLAN_REQUEST.test(userText);
    const requestedRunbook = !from && /\b(?:write|draft|create|make|save|document|update)\b[^.!?\n]{0,80}\brunbook\b/i.test(userText);
    this.stopped.delete(agent.id);
    this._msg(agent, { role: 'user', text: userText, from: from ? { id: from.id, name: from.name } : null, ...(images?.length ? { images } : {}), ...(via ? { via } : {}) });
    // A message from a teammate (not the parent handing over a task) is labelled so the agent knows who is asking.
    let prompt = from && from.id !== agent.parentId && from.id !== 'meeting' ? `Message from teammate ${from.name}:\n\n${userText}` : userText, final = '';
    let decisionRequested = false;
    const canShare = !from && !managedExecution && !draftPlan && !taskPrerequisite && this.memoryEnabled && asksToShareSkill(userText);
    if (canShare) {
      const names = this.learnedSkills.owned(agent.id, this._skillProject(agent)).map((skill) => skill.title);
      prompt += '\n\nPrivate skill titles you own here: ' + JSON.stringify(names) +
        '\nIf the user identifies one skill and one teammate, return an apiary-skill-share fenced block with JSON fields title and to. Ask for clarification if needed. Apiary will collect approval.';
    }
    let lastRound = this.limits.maxRounds;
    try {
      for (let round = 0; round <= lastRound; round++) {
        const raw = await this._exec(agent, prompt, round === 0 ? images : [], managedExecution, signal, draftPlan);
        signal?.throwIfAborted();
        const skill = parseLearnedSkills(raw);
        if (skillTurn) skillTurn.learnedDraft = skill.draft;
        const mem = parseRemember(skill.clean);
        const { clean, spawns, sends, assigns, hires, retires, secrets, newSecrets, tasks, plans, progress, infra, runbooks, taskApprovals, errors, status } = parseSpawns(mem.clean);
        if (draftPlan) {
          final = clean;
          if (clean) this._msg(agent, { role: 'agent', text: clean });
          const notes = [];
          if (plans.length) await this._plan(agent, plans.at(-1), notes, true);
          else if (errors.length || !clean) this._msg(agent, { role: 'system', text: 'The lead did not return a usable plan. Ask for a plan again when ready.' });
          break;
        }
        // Managed execution cannot create untracked legacy jobs or alter the
        // approved task graph. Subtasks are declared and activated separately.
        if(managedExecution&&(spawns.length||sends.length||assigns.length||hires.length||retires.length||tasks.length||plans.length||progress.length))
          throw httpErr(409,'Managed execution cannot dispatch legacy work or change the task graph. Declare and activate subtasks separately.');
        if (taskPrerequisite && (spawns.length || sends.length || assigns.length || hires.length || plans.length || progress.length)) {
          final = ['FAILED: This prerequisite needs a separate action.', clean].filter(Boolean).join('\n\n');
          this._msg(agent, { role: 'agent', text: final });
          break;
        }
        if (taskApprovals.length) {
          const task = this.tasks.all[this.curTask.get(agent.id)];
          if (managedExecution || !task || task.status === 'done' || decisionRequested || taskApprovals.length !== 1) {
            const reason = managedExecution ? 'Use the managed review controls for this task.' : 'Request one decision at a time from an open task.';
            this.turnStatus.set(agent.id, { state: 'needs-you', reason });
            final = reason;
            this._msg(agent, { role: 'agent', text: reason, status: this.turnStatus.get(agent.id) });
            break;
          }
          decisionRequested = true;
          const { title, detail } = taskApprovals[0];
          this._setStatus(agent, 'waiting');
          const answer = await this._ask(agent, { kind: 'task-decision', title: this._redact(title), detail: this._redact(detail) }, { signal, manual: true });
          if (this.stopped.has(agent.id)) throw abortError();
          signal?.throwIfAborted();
          final = '';
          this.turnStatus.delete(agent.id);
          const approved = answer.decision === 'approve';
          const subject = this._redact(title);
          const resolution = `Decision for ${task.code}: the user ${approved ? 'approved' : 'denied'} "${subject}".`;
          this._msg(agent, { role: 'system', text: resolution });
          if (round === lastRound) lastRound++;
          prompt = `${resolution}\nAction reviewed: ${this._redact(detail)}\n${answer.note ? `User note: ${answer.note}\n` : ''}${approved ? 'Continue with the approved action within existing permissions.' : 'Leave the declined action alone and continue with any other work you can do.'}`;
          continue;
        }
        if (this.memoryEnabled) for (const n of mem.notes) this.memory.add({ kind: 'note', text: this._redact(n.text), who: agent.name, agent: n.scope === 'agent' ? this._mkey(agent) : null, project: n.scope === 'project' ? this._room(agent) : null });
        final = clean || final;
        if (status) this.turnStatus.set(agent.id, status);
        if (status?.job || (!createSeparate && tasks.length) || sends.length || assigns.length || spawns.length || hires.length || plans.length) this._materialize(agent);
        if (clean) this._msg(agent, { role: 'agent', text: clean, ...(status ? { status } : {}) });
        if (round === 0 && canShare && skill.share) {
          final = await this._shareLearnedSkill(agent, skill.share, signal);
          this._msg(agent, { role: 'system', text: final });
          break;
        }
        if (tasks.length && !taskPrerequisite) this._agentTasks(agent, tasks, { createSeparate });
        if (infra.length) this._infra(agent, infra);
        if (requestedRunbook) for (const rb of runbooks) { try { const r = this.runbooks.propose(agent.name, this._pname(agent), rb); this._msg(agent, { role: 'system', text: `Saved the runbook "${r.title}" as a draft for you to review (Runbooks page).` }); } catch (e) { this._msg(agent, { role: 'system', text: `Runbook not saved: ${e.message}`, error: true }); } }
        const planNotes = [];
        if (plans.length) {
          const proposed = plans.at(-1);
          if (requestedPlan) await this._plan(agent, proposed, planNotes);
          else {
            const task = this.tasks.all[this.curTask.get(agent.id)];
            const steps = proposed.phases.flatMap((phase) => phase.steps.map((title) => ({ title })));
            if (this._recordTaskChecklist(task, steps)) planNotes.push(`The steps are on the checklist for ${task.code}. Continue on this task and use apiary-task with the same step titles to record progress.`);
          }
        }
        if (progress.length) this._progress(agent, progress, planNotes);
        if ((!spawns.length && !sends.length && !assigns.length && !hires.length && !secrets.length && !newSecrets.length && !errors.length && !plans.length) || round === lastRound) break;

        const notes = [...errors, ...planNotes];
        let runnable = [];
        const reuses = [];
        for (const s of spawns) {
          const label = s.agent || s.name;
          // Look at the people who already exist before creating anyone.
          const found = this._reuseFor(agent, s);
          if (found.agent) { reuses.push({ s, target: found.agent, why: found.why }); continue; }
          if (found.hold) { notes.push(found.hold); continue; }
          if (s.agent && !this._findDef(s.agent)) { notes.push(`No agent or saved agent called "${s.agent}".${this._reusable(agent).length ? ` Agents you can reuse: ${this._reusable(agent).map((a) => a.name).join(', ')}.` : ''}`); continue; }
          if (!this._canSpawn(agent)) { notes.push(`Could not create "${label}": team size or depth limit reached. Do it yourself.`); continue; }
          runnable.push(s);
        }
        // Human approval before new agents appear.
        if (runnable.length && this._needsApproval(agent)) {
          this._setStatus(agent, 'waiting');
          this.emit('event', { type: 'activity', agentId: agent.id, text: 'Waiting for your approval' });
          const r = await this._ask(agent, {
            kind: 'spawn', title: `${agent.name} wants to create ${runnable.length} sub-agent${runnable.length > 1 ? 's' : ''}`,
            items: runnable.map((s) => { const def = s.agent ? this._findDef(s.agent) : null; const p = [s.provider, def?.provider].find((x) => this.available.some((v) => v.id === x)) || agent.provider; return { name: def?.name || s.name, role: def?.role || s.role, provider: p, task: s.task, ...(s.whyNew ? { whyNew: s.whyNew } : {}) }; }),
          });
          if (r.decision === 'deny') { notes.push(`The human declined to create these sub-agents${r.note ? ': ' + r.note : ''}. Continue without them.`); runnable = []; }
          else {
            if (r.only) { const skipped = runnable.length - r.only.length; runnable = runnable.filter((_, i) => r.only.includes(i)); if (skipped) notes.push(`The human approved only some sub-agents; ${skipped} were not created.`); }
            if (r.note) notes.push(`Human note: ${r.note}`);
          }
        }
        if (hires.length) await this._hire(agent, hires, notes);
        if (retires.length) await this._retireAsk(agent, retires, notes);
        if (secrets.length) await this._secrets(agent, secrets, notes, signal);
        if (newSecrets.length) await this._newSecret(agent, newSecrets, notes, signal);
        signal?.throwIfAborted();
        if (agent.git) await this._commit(agent, 'work before delegating');
        this._setStatus(agent, 'waiting');

        // Messages to teammates run alongside the sub-agents.
        const jobs = runnable.map((s) => this._runChild(agent, s).then((r) => ({ kind: 'report', ...r })));
        for (const r of reuses) { const job = this._reuseJob(agent, r, notes); if (job) jobs.push(job); }
        for (const m of sends) {
          const job = await this._peerJob(agent, m, notes);
          if (job) jobs.push(job);
        }
        for (const a of assigns) {
          const job = this._assignJob(agent, a, notes);
          if (job) jobs.push(job);
        }
        const results = (await Promise.all(jobs)).filter(Boolean);
        this.waitingOn.delete(agent.id);
        if (this.stopped.has(agent.id)) throw Object.assign(new Error('stopped'), { name: 'AbortError' });

        const reports = results.filter((r) => r.kind === 'report'), replies = results.filter((r) => r.kind === 'reply');
        for (const r of reports) if (r.child?.branch) r.text += await this._mergeChild(agent, r.child);

        let body = '';
        if (reports.length) body += 'Reports from your sub-agents:\n\n' + reports.map((r) => `### ${r.name}${this._codeNote(r.code)}\n${r.text}`).join('\n\n');
        if (replies.length) body += (body ? '\n\n' : '') + 'Replies from teammates:\n\n' + replies.map((r) => `### ${r.name}${this._codeNote(r.code)}\n${r.text}`).join('\n\n');
        if (!body) body = 'Nothing was run this round.';
        if (notes.length) body += '\n\nNotes from Apiary:\n- ' + notes.join('\n- ');
        body += '\n\nContinue: use these to complete the task and give your final answer.';
        this._msg(agent, { role: 'report', text: body });
        prompt = body;
      }
      this._clearLease(agent.id);   // a secret lasts for one task only
      signal?.throwIfAborted();
      if (!draftPlan) await this._commit(agent, userText);
      signal?.throwIfAborted();
      this._record(agent, userText, from, final);
      this._setStatus(agent, 'idle');
      return final;
    } catch (e) {
      this._clearLease(agent.id);
      this.waitingOn.delete(agent.id);
      if (signal?.aborted) {
        this._msg(agent, { role: 'system', text: 'Execution stopped because its database lease could not be confirmed. Review the workspace before retrying.' });
        this._setStatus(agent, 'idle');
        throw signal.reason;
      }
      if (e.name === 'AbortError') {
        if (!draftPlan) await this._commit(agent, 'stopped');
        this._msg(agent, { role: 'system', text: 'Stopped.' });
        this._setStatus(agent, 'idle');
        return final || '(stopped)';
      }
      this._msg(agent, { role: 'system', text: `Error: ${e.message}`, error: true });
      this._setStatus(agent, 'error');
      throw e;
    }
  }

  // ----- @mentions: the person tags an agent in a chat to call it -----
  async _shareLearnedSkill(agent, request, signal) {
    const skill = this.learnedSkills.owned(agent.id, this._skillProject(agent)).find((item) => item.title === request.title);
    if (!skill || typeof request.to !== 'string' || !request.to.trim()) return 'Choose a learned skill you own and an active teammate from your team.';
    const { peer } = await this._findPeer(agent, request.to);
    if (!peer || peer.retired || peer.id === agent.id || this._teamRoot(peer).id !== this._teamRoot(agent).id)
      return 'Choose a learned skill you own and an active teammate from your team.';
    this._setStatus(agent, 'waiting');
    const title = `Share "${skill.title}" with ${peer.name}`;
    const answer = await this._ask(agent, { kind: 'task-decision', title, detail: 'Allow this teammate to use this version of the procedure on matching tasks in the same scope.' }, { manual: true, signal });
    if (answer.decision !== 'approve') return 'The learned skill was kept private.';
    if (peer.retired || this.agents[peer.id] !== peer || this._teamRoot(peer).id !== this._teamRoot(agent).id ||
        !this.learnedSkills.share(skill, peer.id)) return 'The skill or teammate changed. Request sharing again.';
    return `Shared "${skill.title}" with ${peer.name}.`;
  }
  // Who can be tagged from this chat: its own team, the CEO and the lead of every open project.
  mentionables(agentId) {
    const me = this.agents[agentId];
    if (!me) throw httpErr(404, 'No such agent');
    const root = this.rootOf(me), out = new Map();
    const add = (a) => { if (a && a.id !== me.id && !out.has(a.id)) out.set(a.id, { id: a.id, name: a.name, title: a.title || (a.kind === 'general' ? 'CEO' : a.role || '') }); };
    for (const id of this.tree(root.id)) add(this.agents[id]);
    for (const a of Object.values(this.agents)) if (!a.parentId && (a.kind === 'general' || this.stageOf(a) !== 'closed')) add(a);
    if (root.kind !== 'general') for (const a of Object.values(this.agents)) if (a.kind === 'general') add(a);
    return [...out.values()].filter((c) => { const r = this.rootOf(this.agents[c.id]); return r.kind === 'general' || this.stageOf(r) !== 'closed' || r.id === root.id; });
  }

  // Finds "@Name" (names may have spaces, so the longest match wins). Titles work too (@CTO).
  findMentions(text, cands) {
    const found = [], problems = [], re = /(^|[\s(,;:])@/g;
    const keys = cands.flatMap((c) => [[c.name, c], ...(c.title ? [[c.title, c]] : [])]).filter(([k]) => k).sort((a, b) => b[0].length - a[0].length);
    let m, clean = '', rest = '', last = 0;
    while ((m = re.exec(text))) {
      const start = m.index + m[1].length + 1, low = text.slice(start).toLowerCase();
      const hit = keys.find(([k]) => low.startsWith(k.toLowerCase()) && !/[\w]/.test(text[start + k.length] || ' '));
      if (!hit) continue;
      const same = cands.filter((c) => c.name.toLowerCase() === hit[0].toLowerCase() || (c.title || '').toLowerCase() === hit[0].toLowerCase());
      if (same.length > 1) { problems.push(`More than one agent is called "${hit[0]}". Use a more specific name.`); continue; }
      if (!found.some((f) => f.id === hit[1].id)) found.push(hit[1]);
      const gap = text.slice(last, m.index + m[1].length); clean += gap + hit[0]; rest += gap; last = start + hit[0].length;
    }
    return { found, problems, clean: clean + text.slice(last), rest: rest + text.slice(last) };
  }

  // The person's message in a chat. With no @tag it goes to this chat's agent as usual.
  // With tags, the tagged agents get it (in their own chats) and each answer is also shown here.
  tag(agentId, text, images = [], opts = {}) {
    const task = opts.taskId && this.tasks.assertLegacy(opts.taskId);
    const me = this.agents[agentId];
    if (!me) throw httpErr(404, 'No such agent');
    const { found, problems, clean, rest } = this.findMentions(String(text), this.mentionables(agentId));
    if (problems.length) throw httpErr(400, problems[0]);
    const work = { ...(images.length ? { images } : {}), ...(task ? { taskId: task.id, reopenTask: true } : {}) };
    if (!found.length) {
      if (images.length || !this._doneIntent(agentId, text, task?.id)) this.send(agentId, text, null, work).catch(() => {});
      return { tagged: [] };
    }
    if (!rest.replace(/[\s,;:.!?-]/g, '')) throw httpErr(400, `Say what ${found.map((f) => f.name).join(' and ')} should do, for example "@${found[0].name} please look at this".`);
    for (const t of found) {
      const peer = this.agents[t.id], rt = this.rootOf(peer);
      if (rt.kind !== 'general' && this.stageOf(rt) === 'closed') throw httpErr(409, `${peer.name}'s project is closed. Reopen it (Projects page) first.`);
    }
    const room = this._roomOfTask(task);
    if (!room) this._msg(me, { role: 'user', text: String(text), ...(images.length ? { images } : {}) });
    const also = found.length > 1 ? `\n\n(The same message was sent to: ${found.map((f) => f.name).join(', ')}.)` : '';
    for (const t of found) {
      this._msg(me, { role: 'system', text: `Sent to ${t.name}`, agentId: t.id, room: room || undefined });
      this.send(t.id, clean + also, null, work).then(
        (reply) => { if (!room) this._msg(me, { role: 'agent', text: reply || '(no reply)', by: { id: t.id, name: t.name } }); },
        (e) => this._msg(me, { role: 'system', text: `${t.name} could not finish: ${e.message}`, error: true, room: room || undefined }),
      );
    }
    return { tagged: found.map((f) => f.name) };
  }

  // ----- agent-to-agent messages -----
  async _findPeer(agent, to) {
    const root = this.rootOf(agent);
    const t = String(to || '').trim().toLowerCase();
    for (let tries = 0; tries < 10; tries++) {   // a just-spawned teammate may not exist yet
      if (t === 'parent' && agent.parentId) return { peer: this.agents[agent.parentId] };
      if (t === 'lead') return { peer: root };
      const pool = [...new Set([...this.tree(root.id), ...this._roster(this._teamRoot(agent)).map((m) => m.id), ...this.projectsOwnedBy(agent).map((r) => r.id)])];
      const hits = pool.map((i) => this.agents[i]).filter((a) => a && a.id !== agent.id && (a.id === to || a.name.toLowerCase() === t || (a.title || '').toLowerCase() === t));
      if (hits.length === 1) return { peer: hits[0] };
      if (hits.length > 1) return { error: `More than one teammate is called "${to}". Use a more specific name.` };
      await new Promise((r) => setTimeout(r, 100));
    }
    return { error: `No teammate called "${to}" in this project.` };
  }
  // Would `from` waiting on `to` close a circle of agents waiting on each other?
  _wouldDeadlock(from, to) {
    const seen = new Set(), stack = [to];
    while (stack.length) {
      const x = stack.pop();
      if (x === from) return true;
      if (seen.has(x)) continue;
      seen.add(x);
      for (const y of this.waitingOn.get(x) || []) stack.push(y);
    }
    return false;
  }
  // A message to a teammate. Nobody's turn waits for anybody: the message is delivered, and a reply (when asked for)
  // comes back to the sender as a new message in its own chat, so people can talk freely in any direction.
  // Agent-to-agent messages are limited per project per hour, so agents can keep talking but cannot run away.
  _peerAllowed(root) {
    const now = Date.now(), recent = (this.peerLog.get(root) || []).filter((t) => now - t < 3600000);
    this.peerLog.set(root, recent);
    return recent.length < this.limits.maxPeerMessages;
  }
  _peerCounted(root) { this.peerLog.set(root, [...(this.peerLog.get(root) || []), Date.now()]); }
  _peerLimitNote(agent) {
    const text = `This project has reached its limit of ${this.limits.maxPeerMessages} agent-to-agent messages in the last hour, so agents cannot message each other until it clears. You can still message agents yourself.`;
    const last = this.messages(agent.id).at(-1);
    if (!last || last.text !== text) this._msg(agent, { role: 'system', text });
    return text;
  }
  _handoffDestination(agent, worker, { text, resume }, notes) {
    const current = this.tasks.all[this.curTask.get(agent.id)];
    const ancestors = new Set();
    for (let task = current; task && !ancestors.has(task.id); task = this.tasks.all[task.parent]) ancestors.add(task.id);
    const reference = /^\s*(?:(?:resume|continue|retry)\s+(?:task\s+)?(T-\d+)\b|(T-\d+)[.:]\s)/i.exec(text);
    const code = resume || reference?.[1] || reference?.[2];
    const related = (task) => {
      const seen = new Set();
      for (let t = task; t && !seen.has(t.id); t = this.tasks.all[t.parent]) {
        if (ancestors.has(t.id)) return true;
        seen.add(t.id);
      }
      return false;
    };
    const workerHandoff = (task) => task.assignee?.id === worker.id && task.labels?.includes('handover') &&
      !['done', 'backburner'].includes(task.status) && !ancestors.has(task.id) && !task.postgresLink;
    let parent = current?.id || null, prior;
    if (code) {
      const referenced = this.tasks.byCode(code);
      if (referenced && workerHandoff(referenced) && related(referenced)) prior = referenced;
      else if (!resume && referenced && ancestors.has(referenced.id)) {
        parent = referenced.id;
        const children = this.tasks.children(referenced);
        const matches = children.filter(workerHandoff);
        if (matches.length > 1) {
          notes.push(`More than one open handoff for ${worker.name} under ${referenced.code}. Use its exact subtask code: ${matches.map((t) => t.code).join(', ')}.`);
          return null;
        }
        prior = matches[0];
        if (!prior) {
          const previous = children.find((t) => t.assignee?.id === worker.id && t.labels?.includes('handover'));
          if (previous) { notes.push(`${worker.name}'s previous handoff was ${previous.code}. Review it before starting more work.`); return null; }
        }
      } else {
        notes.push(`Use the code of an open handoff to ${worker.name} from this task's conversation (${code} could not be resumed).`);
        return null;
      }
    } else if (current) {
      const detail = clean4000(this._redact(text));
      prior = this.tasks.children(current).find((t) => workerHandoff(t) && t.notes === detail);
    }
    if (prior) {
      if (this._hasTaskRun(prior)) { notes.push(`${prior.code} is already queued or running for ${worker.name}.`); return null; }
      if (prior.reason === NO_ACTIVE_TASK_RUN) { notes.push(`${prior.code} needs human review. Ask what finished before trying it again.`); return null; }
      if (this.tasks.waitsFor(prior).some((id) => this.tasks.all[id]?.status !== 'done')) {
        notes.push(`${prior.code} is waiting on unfinished work. Resolve the blocker on that task before continuing.`);
        return null;
      }
    }
    return { parent, prior };
  }
  async _peerJob(agent, m, notes) {
    const root = this.rootOf(agent).id;
    if (!this._peerAllowed(root)) { notes.push(`Message to "${m.to}" not sent. ${this._peerLimitNote(agent)}`); return null; }
    const { peer, error } = await this._findPeer(agent, m.to);
    if (error) { notes.push(error); return null; }
    if (peer.id === agent.id) { notes.push('You cannot message yourself.'); return null; }
    // Escalations to the task owner belong to the existing task, even when the owner is waiting for this specialist.
    const current = this.tasks.all[this.curTask.get(agent.id)];
    let ownerTask = this.tasks.all[current?.parent];
    while (ownerTask && ownerTask.assignee?.id !== peer.id) ownerTask = this.tasks.all[ownerTask.parent];
    if (ownerTask?.status === 'done' || ownerTask?.postgresLink || (m.resume && ownerTask?.code !== m.resume.trim().toUpperCase())) ownerTask = null;
    const destination = ownerTask ? {} : this._handoffDestination(agent, peer, m, notes);
    if (!destination) return null;
    const proj = this._isProject(this.rootOf(agent)) && this.rootOf(peer).id !== this.rootOf(agent).id ? this.rootOf(agent) : null;
    // A reply cannot start another reply: a turn that began with a teammate's reply sends without waiting for an answer.
    const asked = this.curTask.get(agent.id) || null;
    const wait = m.wait && !ownerTask && !this.replyTurns.has(agent.id);
    const finishTaskRun = this._beginTaskRun(asked);
    let delivery;
    const opts = ownerTask ? { taskId: ownerTask.id, replyTo: true }
      : destination.prior ? { taskId: destination.prior.id, continueHandoff: true } : { parent: destination.parent };
    try { delivery = this._onProject(peer.id, proj, () => this.send(peer.id, m.text, agent, opts)); }
    catch (e) { finishTaskRun(); notes.push(`Message to ${peer.name} could not be sent: ${e.message}`); return null; }
    this._peerCounted(root);
    this._msg(agent, { role: 'system', text: `${m.wait ? 'Asked' : 'Told'} ${peer.name}: ${m.text.slice(0, 160)}${m.text.length > 160 ? '…' : ''}`, agentId: peer.id });
    if (ownerTask) notes.push(`Sent the update to ${peer.name} on ${ownerTask.code}.`);
    else if (m.wait && !wait) notes.push(`Sent to ${peer.name} without waiting: a reply from a teammate cannot start another reply. Ask the person if you need an answer.`);
    const sent = delivery.then((text) => text || '(no reply)', (e) => `(no reply: ${e.message})`);
    if (wait) {
      notes.push(`Sent to ${peer.name}. Their reply will come to you as a new message, so carry on with other work meanwhile.`);
      sent.then((text) => {
        try { return this._replyBack(agent, peer, text, asked); }
        finally { finishTaskRun(); }
      }).catch(() => {});
    } else {
      if (!ownerTask) notes.push(`Message delivered to ${peer.name} (no reply awaited).`);
      sent.then(finishTaskRun);
    }
    return null;
  }
  // Puts a teammate's reply into the asker's chat as a new message, so the asker picks it up on its next turn.
  _replyBack(asker, peer, text, taskId = null) {
    // The reply belongs to the task the asker was on when it asked. With no such task it opens none.
    const opts = taskId && this.tasks.all[taskId] ? { replyTo: true, taskId } : { replyTo: true, noTask: true };
    return this.send(asker.id, `Reply from ${peer.name} to your message:\n\n${text}`, peer, opts).catch(() => {});
  }
  _codeNote(code) { if (!code) return ''; const t = this.tasks.byCode(code); return ` (${code}${t?.status === 'done' ? ', closed' : t?.status === 'blocked' ? ', blocked' : ''})`; }
  _edge(a, b) { (this.waitingOn.get(a) || this.waitingOn.set(a, new Set()).get(a)).add(b); }

  // ----- a standing team: lifecycle -----
  // A reused agent starts each job with a fresh conversation (no old task leaking into the new one, and fewer tokens),
  // while its record stays: its memory, its messages and logs, and its past jobs, which it is shown in its instructions.
  _freshJob(a) { a.reused = true; a.sessionId = null; a.history = []; }
  // What an agent is told about its own earlier jobs.
  _pastWorkNote(a) {
    if (!a.reused) return '';
    const w = this._pastWork(a, 6); if (!w.length) return '';
    return `\nYOUR PAST WORK (you are a standing member of the team, reused for new jobs; each job starts a fresh conversation, so rely on this list and your memory for what you did before):\n${w.map((t) => `- ${t.code} ${clipText(t.title, 90)} (${t.status})`).join('\n')}\n`;
  }
  // Retired agents leave routing (nobody can give them work and they are not listed to the CEO). Their record, messages, logs and audit trail stay.
  retire(id, { by = 'You', reason = '' } = {}) {
    const a = this.agents[id]; if (!a) throw httpErr(404, 'No such agent');
    if (!a.parentId || a.kind) throw httpErr(400, 'Only team members and helpers can be retired, not the CEO or a project lead');
    if (a.retired) return a;
    if (a.status !== 'idle') throw httpErr(409, `${a.name} is working. Wait until they have finished, or stop them first.`);
    if (this.tree(a.id).some((x) => x !== a.id && this.agents[x]?.status !== 'idle')) throw httpErr(409, `${a.name} has helpers that are still working.`);
    a.retired = { at: Date.now(), by, reason: String(reason || '').slice(0, 300) };
    this.audit.add('agent', { actor: by, project: this._pname(a), action: `retired ${a.name}`, detail: a.retired.reason || 'no reason given' });
    this._msg(a, { role: 'system', text: `Retired by ${by}${a.retired.reason ? `: ${a.retired.reason}` : ''}. Their record is kept.` });
    this.emit('event', { type: 'agent', agent: a }); this.store.save(); return a;
  }
  unretire(id, { by = 'You' } = {}) {
    const a = this.agents[id]; if (!a) throw httpErr(404, 'No such agent');
    if (!a.retired) return a;
    delete a.retired;
    this.audit.add('agent', { actor: by, project: this._pname(a), action: `restored ${a.name}`, detail: 'back in routing' });
    this._msg(a, { role: 'system', text: `Restored by ${by}. Available for work again.` });
    this.emit('event', { type: 'agent', agent: a }); this.store.save(); return a;
  }
  // The CEO asks to retire someone: always your decision, whatever the rules say.
  async _retireAsk(agent, retires, notes) {
    const all = this._reusable(agent), targets = [];
    for (const r of retires) {
      const t = all.find((a) => a.name.toLowerCase() === r.agent.toLowerCase());
      if (!t) { notes.push(`Cannot retire "${r.agent}": no active agent with that name.${all.length ? ` Active agents: ${all.map((a) => a.name).join(', ')}.` : ''}`); continue; }
      if (t.status !== 'idle') { notes.push(`Cannot retire ${t.name} now: they are working.`); continue; }
      targets.push({ t, reason: r.reason });
    }
    if (!targets.length) return;
    this._setStatus(agent, 'waiting');
    const d = await this._ask(agent, { kind: 'retire', title: `${agent.name} wants to retire ${targets.map((x) => x.t.name).join(', ')}`, items: targets.map(({ t, reason }) => ({ name: t.name, role: t.role, reason })) });
    if (d.decision === 'deny') { notes.push(`The human did not approve retiring ${targets.map((x) => x.t.name).join(', ')}${d.note ? ': ' + d.note : ''}.`); return; }
    for (const { t, reason } of targets) { try { this.retire(t.id, { by: agent.name, reason }); notes.push(`${t.name} was retired.`); } catch (e) { notes.push(`Could not retire ${t.name}: ${e.message}`); } }
  }

  // ----- a standing team: look at who already exists before creating anyone -----
  // The agents this agent may give work to instead of creating a new one: everyone under the same lead, plus agents the CEO
  // (the team owner) created in any chat or project. Never the agent itself, anyone above it, or a retired agent.
  _reusable(agent) {
    const tr = this._teamRoot(agent), root = this.rootOf(agent), above = new Set();
    for (let a = agent, n = 0; a && n < 10; a = this.agents[a.parentId], n++) above.add(a.id);
    const ids = new Set([...Object.values(this.agents).filter((a) => a.parentId === tr.id).map((a) => a.id), ...this.tree(root.id)]);
    return [...ids].map((i) => this.agents[i]).filter((a) => a && !above.has(a.id) && a.id !== root.id && a.parentId && !a.kind && !a.retired && a.id !== 'interview' && a.provider);
  }
  // The last few jobs an agent did (newest first), from the task board.
  _pastWork(a, n = 3) { return this.tasks.list.filter((t) => t.assignee?.id === a.id).sort((x, y) => (y.createdAt || 0) - (x.createdAt || 0)).slice(0, n).map((t) => ({ code: t.code, title: t.title, status: t.status })); }
  _words(...texts) { return new Set(String(texts.join(' ')).toLowerCase().match(/[a-z][a-z0-9]{3,}/g)?.filter((w) => !STOP_WORDS.has(w)) || []); }
  // An agent that looks like a fit for a spawn request: by name, then by role and past work. Idle agents only, since a busy one is not free to take it.
  _fits(agent, s) {
    const want = this._words(s.name, s.role);
    return this._reusable(agent).filter((a) => a.status === 'idle').map((a) => {
      const have = this._words(a.name, a.title, a.role, ...this._pastWork(a, 5).map((t) => t.title));
      let hit = 0; for (const w of want) if (have.has(w)) hit++;
      return { a, hit, score: want.size ? hit / want.size : 0 };
    }).filter((x) => x.hit >= 2 || x.score >= 0.33).sort((x, y) => y.score - x.score || y.hit - x.hit).slice(0, 3).map((x) => x.a);
  }
  // What to do with one spawn request: reuse an agent by name, hold it back when an idle agent looks like a fit, or let it through.
  _reuseFor(agent, s) {
    const all = this._reusable(agent), by = (n) => all.find((a) => a.name.toLowerCase() === String(n).trim().toLowerCase());
    const named = s.agent ? by(s.agent) : by(s.name);
    if (named) return { agent: named, why: s.agent ? 'asked for by name' : 'a new agent with the same name was requested' };
    if (s.agent || s.whyNew) return {};   // a saved agent, or the delegator said why nobody fits
    const fit = this._fits(agent, s);
    if (!fit.length) return {};
    return { hold: `Not created: "${s.name}". ${fit.length > 1 ? 'These agents' : 'This agent'} already exist${fit.length > 1 ? '' : 's'} and look${fit.length > 1 ? '' : 's'} like a fit:\n` + fit.map((a) => { const w = this._pastWork(a, 2); return `- ${a.name}: ${a.role || a.title || 'no role set'}${w.length ? `. Did: ${w.map((t) => `${t.code} ${clipText(t.title, 50)}`).join('; ')}` : ''}`; }).join('\n') + `\nGive the work to one of them with {"agent":"<name>","task":"..."}. If none really fits, send the spawn block again with a "why_new" line that says why.` };
  }
  // A new agent joins the standing team the first time it is reused: it gets its own place in the CEO's roster, so it can be given work from any project.
  _adopt(a, by) {
    if (a.member) return a;
    const owner = this._teamRoot(a), key = slug(a.name);
    Object.assign(a, { member: true, adopted: true, consult: false, memKey: a.memKey || key, title: a.title || clipText(a.role || a.name, 60), department: a.department || '', profile: a.profile || { role: a.role }, reportsTo: a.reportsTo || owner.id, hiredAt: a.hiredAt || Date.now() });
    this.audit.add('agent', { actor: by.name, project: this._pname(by), action: `${a.name} joined the standing team`, detail: 'first time it was given a second job' });
    this.emit('event', { type: 'agent', agent: a }); this.store.save();
    return a;
  }
  // Give work to an agent that already exists. Agents owned by the CEO go through the team's normal hand-over (a linked task, in any project);
  // agents that belong to one project are asked directly, inside that project.
  _reuseJob(parent, { s, target, why }, notes) {
    this.audit.add('agent', { actor: parent.name, project: this._pname(parent), action: `reused ${target.name} instead of creating a new agent`, detail: `${why}. ${clipText(s.task, 100)}` });
    if (target.parentId === this._teamRoot(parent).id) {
      this._adopt(target, parent);
      return this._assignJob(parent, { to: target.id, task: s.task }, notes);
    }
    return this._runExisting(parent, target, s);
  }
  async _runExisting(parent, child, spec) {
    this._freshJob(child);
    this._edge(parent.id, child.id);
    this._msg(parent, { role: 'system', text: `Reusing ${child.name}`, agentId: child.id });
    this._say(parent, child, `Hi ${parent.name}, I'll take this: ${clipText(spec.task, 140)}`);
    let code = '';
    try { const text = await this.send(child.id, spec.task, parent, { onTask: (t) => { code = t.code; } }); this._say(parent, child, `Done${code ? ` with ${code}` : ''}. Handing it back to ${parent.name}.`); return { kind: 'report', name: child.name, code, text: text || '(no output)', child }; }
    catch (e) { this._say(parent, child, `I could not finish this, ${parent.name}: ${clipText(e.message, 120)}`); return { kind: 'report', name: child.name, code, text: `FAILED: ${e.message}`, child }; }
    finally { this.waitingOn.get(parent.id)?.delete(child.id); }
  }
  _findDef(name) {
    return Object.values(this.defs).find((d) => d.name.toLowerCase() === String(name).toLowerCase());
  }

  // Create an agent under `parent` (own checkout in git projects) without giving it work yet.
  async _makeChild(parent, spec) {
    const def = spec.agent ? this._findDef(spec.agent) : null;
    const wanted = spec.provider || def?.provider;
    const provider = this.available.some((p) => p.id === wanted) ? wanted : parent.provider;
    const method = this.resolveMethod(provider);
    const fields = {
      id: id8(), name: def?.name || spec.name, role: def?.role || spec.role, instructions: def?.instructions || spec.instructions || '',
      provider, method, model: def?.model || spec.model || (provider === parent.provider ? parent.model : this.defaultModel(provider)),
      cwd: parent.cwd, access: parent.access, parentId: parent.id, depth: parent.depth + 1,
    };
    if (spec.member) Object.assign(fields, { title: spec.title, member: true, consult: spec.consult !== false, memKey: spec.memKey, department: spec.department, profile: spec.profile, reportsTo: spec.reportsTo || parent.id, hiredAt: spec.hiredAt });
    // Each CLI agent in a git project gets its own checkout, branched from its parent.
    if (parent.git && method === 'cli') {
      const g = parent.git;
      const branch = `apiary/${g.slug}/${fields.id}`;
      const wt = path.join(HOME, 'worktrees', this.rootOf(parent).id, fields.id);
      try {
        await this._lock(g.repo, () => git.worktreeAdd(g.repo, wt, branch, g.branch === parent.git.branch && !parent.parentId ? g.branch : parent.branch || g.branch));
        fields.cwd = wt; fields.branch = branch; fields.git = { repo: g.repo, base: g.base, branch, slug: g.slug };
      } catch (e) { this._log(parent, `! could not create a checkout for ${fields.name}: ${e.message}`); }
    }
    const made = this._add(fields);
    this.audit.add('agent', { actor: parent.name, project: this._pname(parent), action: `created ${made.name}${made.member ? ' (standing team member)' : ' (sub-agent)'}`, detail: `${made.provider}${made.role ? '. ' + clipText(made.role, 120) : ''}` });
    return made;
  }

  // The team talks in plain words in the chat, like a group chat: who takes the job, and who hands it back. No AI call, so no tokens.
  _say(host, speaker, text) { this._msg(host, { role: 'agent', by: { id: speaker.id, name: speaker.name }, text, narration: true }); }
  async _runChild(parent, spec) {
    const child = await this._makeChild(parent, spec);
    this._edge(parent.id, child.id);
    this._msg(parent, { role: 'system', text: `Created sub-agent ${child.name} (${child.provider})`, agentId: child.id });
    this._say(parent, child, `Hi ${parent.name}, I'll take this: ${clipText(spec.task, 140)}`);
    try {
      let code = '';
      try { const text = await this.send(child.id, spec.task, parent, { onTask: (t) => { code = t.code; } }); this._say(parent, child, `Done${code ? ` with ${code}` : ''}. Handing it back to ${parent.name}.`); return { name: child.name, code, text: text || '(no output)', child }; }
      catch (e) { this._say(parent, child, `I could not finish this, ${parent.name}: ${clipText(e.message, 120)}`); return { name: child.name, code, text: `FAILED: ${e.message}`, child }; }
    } catch (e) {
      return { name: child.name, text: `FAILED: ${e.message}`, child };
    } finally { this.waitingOn.get(parent.id)?.delete(child.id); }
  }

  // ----- team workflow: assign -> pre-check by the others -> prerequisites -> the job -----
  async _assignJob(lead, a, notes) {
    const roster = this._roster(this._teamRoot(lead));
    const projRoot = this._isProject(this.rootOf(lead)) ? this.rootOf(lead) : null;
    const want = String(a.to).trim().toLowerCase();
    const worker = roster.find((m) => m.id === a.to || m.name.toLowerCase() === want || (m.title || '').toLowerCase() === want);
    if (!worker) { notes.push(roster.length ? `No team member called "${a.to}". Your team: ${roster.map((m) => `${m.name} (${m.title || m.role})`).join(', ')}.` : 'You have no team members to assign work to.'); return null; }
    if (this._wouldDeadlock(lead.id, worker.id)) { notes.push(`Cannot assign work to ${worker.name} while they are waiting for you.`); return null; }
    // The same job given again to the same person under the same task (a retry, a repeated delivery) carries on its task.
    // A finished task is not reused: asking again after it closed is a new job.
    const destination = this._handoffDestination(lead, worker, { text: a.task, resume: a.resume }, notes);
    if (!destination) return null;
    const { parent: parentId, prior } = destination;
    if (worker.adopted && !this.chains.has(worker.id)) this._freshJob(worker);
    let task = prior;
    if (prior) { if (prior.status !== 'inprogress') this.tasks.update(prior.id, { status: 'inprogress' }, 'Apiary'); this.audit.add('task', { actor: lead.name, project: this._pname(lead), action: `gave ${prior.code} to ${worker.name} again`, detail: 'same job, so the same task' }); }
    else {
      task = this.tasks.add({ title: clipText(a.task, 100), notes: a.task, status: 'inprogress', assignee: { id: worker.id, name: worker.name }, project: this.rootOf(lead).id, source: 'system', labels: [worker.department || 'team', 'handover'], parent: parentId });
      this.audit.add('task', { actor: lead.name, project: this._pname(lead), action: `handed ${task.code} to ${worker.name}`, detail: clipText(a.task, 100) });
    }
    this._edge(lead.id, worker.id);
    const finishTaskRun = this._beginTaskRun(task.id);
    this._msg(lead, { role: 'system', text: `Assigned to ${worker.name}: ${a.task.slice(0, 160)}${a.task.length > 160 ? '…' : ''}`, agentId: worker.id });
    this._say(lead, worker, `Got it, ${lead.name}. I'll take ${task.code}: ${clipText(a.task, 120)}`);
    const finish = (text, st = null) => {
      this.waitingOn.get(lead.id)?.delete(worker.id);
      // what the helper said about its own state is trusted over guessing from the first words of the reply
      const ok = st ? !(st.state === 'blocked' || st.state === 'needs-you') : !looksBlocked(text);
      if (!ok && st?.reason) text = `${st.state === 'needs-you' ? 'Needs you' : 'Blocked'}: ${st.reason}\n\n${text || ''}`.trim();
      this._say(lead, worker, ok ? `Done with ${task.code}. Handing it back to ${lead.name}.` : `I am stuck on ${task.code}, ${lead.name}: ${clipText(String(text || '').replace(/\s+/g, ' '), 140)}`);
      try { this.tasks.update(task.id, { status: ok ? 'done' : 'blocked', reason: ok ? '' : clipText(text, 160) }, ok ? worker.name : 'Apiary'); if (ok) this.audit.add('task', { actor: worker.name, project: this._pname(lead), action: `closed ${task.code}`, detail: this.tasks.all[task.id]?.closure || '' }); } catch { /* task removed meanwhile */ }
      return { kind: 'report', name: worker.name, code: task.code, text };
    };
    try {
      // 1. The assignee checks with everyone else before it starts.
      const advisers = roster.filter((m) => m.id !== worker.id && m.consult !== false);
      const checks = await Promise.all(advisers.map((adv) => this._consult(worker, adv, a.task)));
      if (this.stopped.has(lead.id)) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      const summary = checks.map((c) => `- ${c.adviser.name} (${c.adviser.title || c.adviser.role}): ${c.verdict}${c.reason ? ' — ' + c.reason : ''}${c.prerequisites.length ? ` (prerequisites: ${c.prerequisites.join('; ')})` : ''}`);
      this._msg(lead, { role: 'system', text: `Pre-check for ${worker.name}'s task:\n${summary.join('\n') || '(no one to consult)'}` });
      // A teammate's objection stops the work only when it is about safety. Anything else is passed to the worker as a concern to keep in mind.
      const objections = checks.filter((c) => c.verdict === 'BLOCK');
      const blockers = objections.filter((c) => RISKY_RE.test(`${c.reason || ''} ${a.task}`)), concerns = objections.filter((c) => !blockers.includes(c));
      if (concerns.length) this._taskNote(task, `Went ahead despite concerns: ${concerns.map((c) => `${c.adviser.name}: ${clipText(c.reason || 'no reason given', 100)}`).join('; ')}`);
      if (blockers.length) return finish(`NOT STARTED. ${blockers.map((c) => `${c.adviser.name} blocked it: ${c.reason || 'no reason given'}`).join(' ')}\nNothing was changed. Pre-check results:\n${summary.join('\n')}\nDecide whether to change the plan or ask the human.`);

      // 2. Whatever the others need done first happens now, by them, and is brought into the lead's branch.
      const done = [];
      for (const c of checks.filter((x) => x.prerequisites.length)) {
        const adv = c.adviser;
        const step = `Prerequisite check by ${adv.name}`;
        const requirements = c.prerequisites.map((p) => '- ' + p).join('\n');
        this._recordTaskChecklist(task, [{ title: step, status: 'inprogress', notes: this._redact(requirements) }]);
        this._edge(worker.id, adv.id);
        this._msg(worker, { role: 'system', text: `Waiting for ${adv.name} to finish prerequisites first`, agentId: adv.id });
        let r;
        const checkOptions = { taskId: task.id, taskPrerequisite: true };
        try { r = await this._onProject(adv.id, projRoot, () => this.send(adv.id, `Prerequisite for ${worker.name}'s task ${task.code} (do this now, before ${worker.name} starts):\n${requirements}\n\nThe task is:\n${a.task}\n\nIf you need another person or approval, describe exactly what you need on this task. When finished, begin your reply with DONE or FAILED.`, worker, checkOptions)); }
        catch (e) { r = `FAILED: ${e.message}`; }
        finally { this.waitingOn.get(worker.id)?.delete(adv.id); }
        if (!/^\W*DONE\b/i.test(r || '') || ['working', 'blocked', 'needs-you'].includes(checkOptions.status?.state)) {
          this._recordTaskChecklist(task, [{ title: step, status: 'blocked', notes: this._redact(`${requirements}\n\n${clipText(r, 500)}`) }]);
          return finish(`NOT STARTED. ${adv.name} could not complete a prerequisite: ${clipText(r, 300)}\nNothing further was done. Pre-check results:\n${summary.join('\n')}`);
        }
        this._recordTaskChecklist(task, [{ title: step, status: 'done' }]);
        const note = lead.git && adv.branch ? await this._mergeChild(lead, adv, true) : '';
        done.push(`- ${adv.name}: ${clipText(r.replace(/^\W*DONE:?\s*/i, ''), 300)}${note ? ' ' + note.trim() : ''}`);
      }

      // 3. The assignee does the job, with the prerequisites in its checkout.
      if (lead.git && worker.branch) await this._sync(lead, worker);
      const prompt = `Task from ${lead.name}:\n\n${a.task}\n\n` +
        (summary.length ? `Pre-check by your teammates (already done):\n${summary.join('\n')}\n\n` : '') +
        (concerns.length ? `Some teammates raised concerns. Go ahead, but take them into account and mention in your report how you handled them:\n${concerns.map((c) => `- ${c.adviser.name}: ${c.reason || 'no reason given'}`).join('\n')}\n\n` : '') +
        (done.length ? `Prerequisites already completed${lead.git ? ' and merged into your branch' : ''}:\n${done.join('\n')}\n\n` : '') +
        'Now carry out the task. Respect any conditions above.';
      const wopts = { taskId: task.id };
      const text = await this._onProject(worker.id, projRoot, () => this.send(worker.id, prompt, lead, wopts));
      const st = wopts.status || null;
      if (st?.state === 'working' || (!['blocked', 'needs-you'].includes(st?.state) && this.tasks.children(task).some((child) => child.status !== 'done'))) {
        return { kind: 'report', name: worker.name, code: task.code, text: `${task.code} is unfinished. Review its task status before assigning it again.\n\n${text || '(no output)'}` };
      }
      let note = '';
      if (lead.git && worker.branch) { note = (await this._mergeResolving(lead, worker, projRoot, task)).note; await this._sync(lead, worker); }
      let final = text, reviewTxt = '';
      if (this.reviewWork && !/^\W*(NOT STARTED|FAILED)/i.test(text || '')) {
        const rv = await this._reviewLoop({ lead, worker, roster, task, a, projRoot, text });
        final = rv.text; reviewTxt = rv.summary ? `\n\nReview:\n${rv.summary}` : '';
        // The work exists, so a reviewer who is still not happy is a note on the task, not a reason to throw it away.
        if (rv.failed) { this._taskNote(task, `Done, but ${rv.reviewer.name} still has concerns after two rounds: ${clipText(rv.notes, 200)}`); return finish(`DONE WITH CONCERNS. ${rv.reviewer.name} still asks for changes after two rounds: ${clipText(rv.notes, 300)}\n\nThe work:\n${final || '(no output)'}${note}${reviewTxt}\nDecide whether the concerns matter, or ask for another pass.`); }
      }
      return finish(`${final || '(no output)'}${note}${reviewTxt}\n\nPre-check results:\n${summary.join('\n') || '(none)'}${done.length ? '\nPrerequisites done first:\n' + done.join('\n') : ''}`, st);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return finish(`FAILED: ${e.message}`);
    } finally {
      this.waitingOn.get(lead.id)?.delete(worker.id);
      finishTaskRun();
    }
  }

  // The assignee asks one teammate for a verdict on the task. Unclear or missing replies are reported as such, never silently approved.
  // ----- review: another teammate checks finished work; changes are sent back to the worker with notes, twice at most -----
  _pickReviewer(roster, worker) {
    const others = roster.filter((m) => m.id !== worker.id && m.consult !== false);
    return others.find((m) => /review|qa\b|quality|test|editor|audit|check/i.test(`${m.title || ''} ${m.role || ''} ${m.department || ''}`)) || others[0] || null;
  }
  _taskNote(task, text) { const t = this.tasks.all[task.id]; if (!t) return; t.log.push({ at: Date.now(), text }); t.updatedAt = Date.now(); this.store.save(); }
  async _reviewLoop({ lead, worker, roster, task, a, projRoot, text }) {
    const reviewer = this._pickReviewer(roster, worker); if (!reviewer) return { text, summary: '', failed: false };
    const root = this.rootOf(worker).id, lines = [];
    for (let round = 1; round <= 2; round++) {
      if (this.stopped.has(lead.id)) throw Object.assign(new Error('stopped'), { name: 'AbortError' });
      if (!this._peerAllowed(root)) { lines.push('Review skipped: the project reached its limit of agent-to-agent messages this hour.'); this._peerLimitNote(worker); return { text, summary: lines.join('\n'), failed: false }; }
      if (this._wouldDeadlock(worker.id, reviewer.id)) { lines.push(`Review skipped: ${reviewer.name} is waiting on ${worker.name}.`); return { text, summary: lines.join('\n'), failed: false }; }
      this._peerCounted(root); this._edge(worker.id, reviewer.id);
      this._msg(lead, { role: 'system', text: `${reviewer.name} is reviewing ${worker.name}'s work on ${task.code}${round > 1 ? ' (round 2)' : ''}`, agentId: reviewer.id });
      if (lead.git && reviewer.branch) await this._sync(lead, reviewer);
      const prompt = `Review requested by ${lead.name} for ${worker.name}'s work on ${task.code}${round > 1 ? ` (this is round ${round}: ${worker.name} changed things after your notes)` : ''}.\n\nThe task was:\n${a.task}\n\n${worker.name}'s report:\n${clipText(text, 3000)}\n\nCheck the actual work, not only the report. Do not change anything yourself. Reply in this shape:\nVERDICT: PASS or CHANGES NEEDED\nNOTES: what is good, or exactly what must change (short and specific)`;
      let out;
      try { out = await this._onProject(reviewer.id, projRoot, () => this.send(reviewer.id, prompt, lead)); }
      catch (e) { if (e.name === 'AbortError') throw e; lines.push(`Review could not be done (${e.message}).`); return { text, summary: lines.join('\n'), failed: false }; }
      finally { this.waitingOn.get(worker.id)?.delete(reviewer.id); }
      const r = parseReview(out);
      this._taskNote(task, `Review round ${round} by ${reviewer.name}: ${r.verdict === 'PASS' ? 'passed' : r.verdict === 'CHANGES' ? 'changes needed' : 'no clear verdict'}${r.notes ? ' - ' + clipText(r.notes, 200) : ''}`);
      lines.push(`Round ${round}, ${reviewer.name}: ${r.verdict === 'PASS' ? 'passed' : r.verdict === 'CHANGES' ? 'changes needed: ' + r.notes : 'no clear verdict, so it was accepted'}`);
      if (r.verdict === 'CHANGES') this.noteRun(worker, false);
      if (r.verdict !== 'CHANGES') return { text, summary: lines.join('\n'), failed: false, reviewer };
      if (round === 2) return { text, summary: lines.join('\n'), failed: true, notes: r.notes, reviewer };
      this._msg(lead, { role: 'system', text: `${reviewer.name} asked ${worker.name} for changes on ${task.code}: ${clipText(r.notes, 200)}`, agentId: worker.id });
      text = await this._onProject(worker.id, projRoot, () => this.send(worker.id, `${reviewer.name} reviewed your work on ${task.code} and asked for changes:\n\n${r.notes}\n\nMake these changes now. Reply with what you changed.`, lead, { taskId: task.id }));
      if (lead.git && worker.branch) { await this._mergeChild(lead, worker, true); await this._sync(lead, worker); }
    }
    return { text, summary: lines.join('\n'), failed: false };
  }
  async _consult(worker, adv, task) {
    const root = this.rootOf(worker).id;
    const res = { adviser: adv, verdict: 'NO ANSWER', reason: '', prerequisites: [] };
    if (!this._peerAllowed(root)) { res.reason = 'not consulted: the project reached its limit of agent-to-agent messages this hour'; this._peerLimitNote(worker); return res; }
    if (this._wouldDeadlock(worker.id, adv.id)) { res.reason = `not consulted: ${adv.name} is waiting on ${worker.name}`; return res; }
    this._peerCounted(root);
    this._edge(worker.id, adv.id);
    this._msg(worker, { role: 'system', text: `Asked ${adv.name} for a pre-check`, agentId: adv.id });
    try {
      const text = await this.send(adv.id, `Pre-check requested by ${worker.name} before they start this task:\n\n${task}\n\nLook at it from your area (${adv.role || adv.name}). Do no work yet. Reply in this shape:\nVERDICT: GO | CONDITIONS | BLOCK\nREASON: one or two sentences\nPREREQUISITE: something that must be done first, before ${worker.name} starts (one line per item, only with CONDITIONS)`, worker, { noTask: true });
      Object.assign(res, parseVerdict(text));
    } catch (e) { res.reason = `could not be consulted (${e.message})`; }
    finally { this.waitingOn.get(worker.id)?.delete(adv.id); }
    return res;
  }

  // Bring the lead's latest work into a member's checkout (best effort; a conflict is aborted and logged).
  _sync(lead, member) { return this._lock(`merge:${lead.id}`, () => this._syncNow(lead, member)); }
  async _syncNow(lead, member) {
    try {
      const r = await git.merge(member.cwd, lead.git.branch);
      if (!r.ok) this._log(member, `! could not bring in the lead's latest work (conflicts in ${r.conflicts.join(', ') || 'some files'})`);
    } catch (e) { this._log(member, `! sync failed: ${e.message}`); }
  }

  // Bring a child's branch into its parent's. A conflict is aborted and reported, never left half-done.
  async _mergeChild(parent, child, keep = false) { return (await this._mergeChildR(parent, child, keep)).note; }
  // Merges into one lead's branch go through a queue, one at a time in the order they finish, so parallel workers never collide.
  _mergeChildR(parent, child, keep = false) { return this._lock(`merge:${parent.id}`, () => this._mergeChildNow(parent, child, keep)); }
  // Merge a worker's branch; if it conflicts, ask the worker to bring the lead's latest work in and fix the clash, then merge once more.
  async _mergeResolving(lead, worker, projRoot, task) {
    let r = await this._mergeChildR(lead, worker, true);
    if (r.ok || !r.conflicts?.length || this.stopped.has(lead.id)) return r;
    const files = r.conflicts.join(', ');
    this._taskNote(task, `Merge conflict in ${files}: ${worker.name} is asked to resolve it`);
    this._msg(lead, { role: 'system', text: `${worker.name}'s work clashes with the lead's branch (${files}). ${worker.name} is resolving it.`, agentId: worker.id });
    try {
      await this._onProject(worker.id, projRoot, () => this.send(worker.id, `Your work on ${task.code} conflicts with the lead's latest work (branch ${lead.git.branch}) in: ${files}.\n\nBring the lead's work into your checkout (git merge ${lead.git.branch}), resolve the conflicts so both pieces of work are kept, and commit. Reply with what you did.`, lead, { taskId: task.id }));
    } catch (e) { if (e.name === 'AbortError') throw e; }
    const again = await this._mergeChildR(lead, worker, true);
    this._taskNote(task, again.ok ? `Conflict in ${files} resolved and merged` : `Conflict in ${files} was not resolved`);
    return { ...again, note: (r.note || '') + again.note };
  }
  async _mergeChildNow(parent, child, keep = false) {
    const parentBranch = parent.git.branch;
    let note, merge = true, mergeOk = false, conflicts = [];
    if (this._needsApproval(parent)) {
      let d = { stat: '', patch: '', truncated: false };
      try { d = await git.diff(parent.cwd, parentBranch, child.branch); } catch (e) { d.stat = `(could not read the changes: ${e.message})`; }
      if (d.stat.trim()) {
        this.emit('event', { type: 'activity', agentId: parent.id, text: 'Waiting for your review' });
        const r = await this._ask(parent, { kind: 'merge', title: `Merge ${child.name}'s changes into ${parentBranch}?`, detail: `${child.name} worked on branch ${child.branch}.`, diff: d, childId: child.id });
        if (r.decision === 'deny') {
          merge = false;
          note = `\n\n(The human did NOT approve merging ${child.name}'s changes${r.note ? ': ' + r.note : ''}. The branch ${child.branch} is kept. Revise the plan or ask the human.)`;
        } else if (r.note) note = `\n\n(Human note about ${child.name}'s changes: ${r.note})`;
      }
    }
    if (merge) {
      const res = await git.merge(parent.cwd, child.branch); mergeOk = !!res.ok; conflicts = res.conflicts || [];
      if (res.ok) note = (note || '') + `\n\n(Apiary merged ${child.name}'s changes into your branch.)`;
      else note = (note || '') + `\n\n(Apiary could NOT merge ${child.name}'s branch ${child.branch} into yours${res.conflicts.length ? `: conflicts in ${res.conflicts.join(', ')}` : ''}. Nothing was merged; the branch is kept. Resolve this yourself or ask the human.)`;
      this._log(parent, res.ok ? `✔ merged ${child.branch} into ${parentBranch}` : `! merge conflict with ${child.branch}`);
    } else this._log(parent, `✘ merge of ${child.branch} declined`);
    if (!keep) await this._lock(parent.git.repo, () => git.worktreeRemove(parent.git.repo, child.cwd)).catch(() => {});
    return { note, ok: mergeOk, conflicts };
  }
}

// A plan as phases of steps. Each step has a text and, optionally, the name of the teammate who does it.
export function cleanPhases(list) {
  const out = [];
  for (const p of [].concat(list || []).slice(0, 12)) {
    const title = String(p?.title || '').trim().slice(0, 80); if (!title) continue;
    const raw = [].concat(p.steps || []).map((x, i) => ({ text: String(typeof x === 'string' ? x : x?.text || '').trim().slice(0, 160), owner: String(typeof x === 'string' ? (p.owners || [])[i] || '' : x?.owner || (p.owners || [])[i] || '').trim().slice(0, 40) })).filter((x) => x.text).slice(0, 15);
    out.push({ title, goal: String(p.goal || '').slice(0, 300), steps: raw.map((x) => x.text), owners: raw.map((x) => x.owner) });
  }
  return out;
}
export function parseSpawns(reply) {
  const newSecrets = [], spawns = [], sends = [], assigns = [], hires = [], retires = [], secrets = [], tasks = [], plans = [], progress = [], infra = [], runbooks = [], taskApprovals = [], errors = [], statuses = [];
  reply = reply.replace(TASK_APPROVAL_RE, (_, body) => {
    try {
      const request = JSON.parse(body);
      if (typeof request?.title !== 'string' || typeof request.detail !== 'string' || !request.title.trim() || !request.detail.trim()) {
        errors.push('An apiary-approval needs a title and a description of the specific action to be approved.');
      } else taskApprovals.push({ title: request.title.trim().slice(0, 120), detail: request.detail.trim().slice(0, 1000) });
    } catch { errors.push('An apiary-approval block must contain a valid JSON object.'); }
    return '';
  });
  // How the work stands, said plainly instead of guessed from the wording: {"state":"done|working|blocked|needs-you","reason":"...","choices":["..."]}
  reply = reply.replace(STATUS_RE, (_, body) => {
    try { const o = JSON.parse(body.trim()); const state = String(o.state || o.status || '').toLowerCase(); if (!STATUS_STATES.includes(state)) errors.push(`An apiary-status block needs "state": one of ${STATUS_STATES.join(', ')}.`); else statuses.push({ state, ...(o.job === true ? { job: true } : {}), reason: String(o.reason || '').slice(0, 300), choices: [].concat(o.choices || []).map((c) => String(c).slice(0, 60)).filter(Boolean).slice(0, 5) }); }
    catch (err) { errors.push(`An apiary-status block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(PLAN_RE, (_, body) => {
    try {
      const o = JSON.parse(body.trim()), ph = cleanPhases(o.phases);
      if (!ph.length) errors.push('An apiary-plan block needs "phases", each with a "title".');
      else plans.push({ goal: String(o.goal || '').slice(0, 400), phases: ph });
    } catch (err) { errors.push(`An apiary-plan block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(PROGRESS_RE, (_, body) => {
    try { for (const x of [].concat(JSON.parse(body.trim()))) { if (!x || x.phase == null) { errors.push('An apiary-progress block needs a "phase".'); continue; } progress.push({ phase: x.phase, step: x.step, status: x.status, note: String(x.note || '').slice(0, 300) }); } }
    catch (err) { errors.push(`An apiary-progress block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(RUNBOOK_RE, (_, body) => {
    try { for (const x of [].concat(JSON.parse(body.trim()))) runbooks.push(x); }
    catch (err) { errors.push(`An apiary-runbook block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(INFRA_RE, (_, body) => {
    try { const o = JSON.parse(body.trim()); for (const x of [].concat(Array.isArray(o) ? o : o.items || o)) infra.push(x); }
    catch (err) { errors.push(`An apiary-infra block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(TASK_RE, (_, body) => {
    try { for (const x of [].concat(JSON.parse(body.trim()))) { if (!x || !String(x.title || '').trim()) { errors.push('An apiary-task block needs a "title".'); continue; } tasks.push({ title: String(x.title), notes: String(x.notes || ''), status: x.status, code: String(x.code || x.id || '').trim() }); } }
    catch (err) { errors.push(`An apiary-task block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(NEWSECRET_RE, (_, body) => {
    try {
      for (const x of [].concat(JSON.parse(body.trim()))) {
        if (!x || !String(x.name || '').trim()) { errors.push('An apiary-newsecret block needs a "name".'); continue; }
        if (['value', 'password', 'token', 'key', 'secret'].some((k) => k in x)) { errors.push(`Never put the value in an apiary-newsecret block. Ask to save "${x.name}" without it: the person types the value on the Approvals page.`); continue; }
        newSecrets.push({ name: String(x.name).trim().slice(0, 80), type: ['login', 'token', 'ssh'].includes(x.type) ? x.type : 'login', username: String(x.username || '').slice(0, 200), host: String(x.host || '').slice(0, 200), port: x.port, auth: x.auth === 'key' ? 'key' : 'password', why: String(x.why || '').slice(0, 300) });
      }
    } catch (err) { errors.push(`An apiary-newsecret block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(SECRET_RE, (_, body) => {
    try { for (const x of [].concat(JSON.parse(body.trim()))) { if (!x || !String(x.name || '').trim()) { errors.push('An apiary-secret block needs a "name".'); continue; } secrets.push({ name: String(x.name), why: String(x.why || '').slice(0, 300) }); } }
    catch (err) { errors.push(`An apiary-secret block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(RETIRE_RE, (_, body) => {
    try {
      for (const x of [].concat(JSON.parse(body.trim()))) {
        if (!x || !String(x.agent || x.name || '').trim()) { errors.push('An apiary-retire block needs an "agent" name.'); continue; }
        retires.push({ agent: String(x.agent || x.name).slice(0, 60), reason: String(x.reason || '').slice(0, 300) });
      }
    } catch (err) { errors.push(`An apiary-retire block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(HIRE_RE, (_, body) => {
    try {
      for (const h of [].concat(JSON.parse(body.trim()))) {
        if (!h || !String(h.title || h.name || '').trim()) { errors.push('An apiary-hire block needs a "title".'); continue; }
        hires.push({ name: h.name ? String(h.name) : '', title: h.title, role: h.role, department: h.department, reason: h.reason, instructions: h.instructions, guardrails: h.guardrails, provider: h.provider, reportsTo: h.reportsTo, complexity: h.complexity });
      }
    } catch (err) { errors.push(`An apiary-hire block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(ASSIGN_RE, (_, body) => {
    try {
      for (const s of [].concat(JSON.parse(body.trim()))) {
        if (!s || !s.to || typeof s.task !== 'string' || !s.task.trim()) { errors.push('An apiary-assign block needs "to" and "task".'); continue; }
        assigns.push({ to: String(s.to), task: s.task, ...(s.resume ? { resume: String(s.resume) } : {}) });
      }
    } catch (err) { errors.push(`An apiary-assign block was not valid JSON (${err.message}).`); }
    return '';
  });
  reply = reply.replace(SEND_RE, (_, body) => {
    try {
      for (const s of [].concat(JSON.parse(body.trim()))) {
        const text = s && (s.text ?? s.message ?? s.task);
        if (!s || !s.to || typeof text !== 'string' || !text.trim()) { errors.push('An apiary-send block needs "to" and "text".'); continue; }
        sends.push({ to: String(s.to), text, wait: s.wait !== false, ...(s.resume ? { resume: String(s.resume) } : {}) });
      }
    } catch (err) { errors.push(`An apiary-send block was not valid JSON (${err.message}).`); }
    return '';
  });
  const clean = reply.replace(SPAWN_RE, (_, body) => {
    try {
      const parsed = JSON.parse(body.trim());
      for (const s of Array.isArray(parsed) ? parsed : [parsed]) {
        if (!s || typeof s.task !== 'string' || !s.task.trim()) { errors.push('A apiary-spawn block was missing a "task".'); continue; }
        spawns.push({
          name: String(s.name || s.agent || 'Helper').slice(0, 40),
          role: String(s.role || 'Helper').slice(0, 200),
          task: s.task,
          provider: s.provider,
          agent: s.agent ? String(s.agent) : undefined,
          whyNew: s.why_new ? String(s.why_new).slice(0, 300) : undefined,
        });
      }
    } catch (e) {
      errors.push(`A apiary-spawn block was not valid JSON (${e.message}).`);
    }
    return '';
  }).replace(/\n{3,}/g, '\n\n').trim();
  return { clean, spawns, sends, assigns, hires, retires, secrets, newSecrets, tasks, plans, progress, infra, runbooks, taskApprovals, errors, status: statuses.at(-1) || null };
}

const clipText = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

// Reads the VERDICT / REASON / PREREQUISITE lines of a pre-check reply.
// A reviewer answers "VERDICT: PASS" or "VERDICT: CHANGES NEEDED" with NOTES saying what must change.
export function parseReview(text) {
  const t = String(text || '');
  const v = /^\W*VERDICT\W*(PASS(?:ED)?|CHANGES(?:\s+NEEDED)?)\b/im.exec(t);
  const m = /^\W*NOTES?\W*([\s\S]+)$/im.exec(t), notes = (m ? m[1] : '').trim().slice(0, 1200);
  if (!v) return { verdict: 'UNCLEAR', notes: clipText(t, 300) };
  return { verdict: /^PASS/i.test(v[1]) ? 'PASS' : 'CHANGES', notes };
}
export function parseVerdict(text) {
  const t = String(text || '');
  const v = /^\W*VERDICT\W*(GO|CONDITIONS?|BLOCK)\b/im.exec(t);
  const reason = /^\W*REASON\W*(.+)$/im.exec(t)?.[1]?.trim() || '';
  const prerequisites = [...t.matchAll(/^\W*PREREQUISITES?\W*(.+)$/gim)].map((m) => m[1].trim()).filter(Boolean);
  if (!v) return { verdict: 'UNCLEAR', reason: clipText(t, 200) || 'no reply', prerequisites: [] };
  let verdict = v[1].toUpperCase().replace('CONDITIONS', 'CONDITIONS');
  if (verdict === 'CONDITION') verdict = 'CONDITIONS';
  if (verdict === 'CONDITIONS' && !prerequisites.length) verdict = 'GO';
  return { verdict, reason, prerequisites: verdict === 'GO' ? [] : prerequisites };
}

export function httpErr(status, message) { return Object.assign(new Error(message), { status }); }

// Used when the AI cannot be reached or answers unusably: fixed questions and a team picked by keywords.
const FALLBACK_QS = [
  ['What do you mainly want help with?', ['My home network and servers', 'Websites and content', 'Software projects', 'Research and planning']],
  ['What does your infrastructure look like (network, servers, hosting)?', ['Home lab / self-hosted', 'Cloud servers', 'Mostly laptops and cloud apps', 'Not much yet']],
  ['Which tools and services do you already use?', ['Proxmox or Docker', 'WordPress', 'GitHub', 'Home automation']],
  ['How much may the agents change without asking you?', ['Nothing: always ask', 'Small, reversible things', 'Most things, tell me after']],
  ['How would you like to be kept informed?', ['A daily summary', 'Only when something needs me', 'Everything as it happens']],
];
export function fallbackInterview(answers, force = false) {
  if (!force && answers.length < FALLBACK_QS.length) return { question: FALLBACK_QS[answers.length][0], choices: FALLBACK_QS[answers.length][1] };
  const text = answers.map((a) => a.a).join(' ').toLowerCase();
  const team = [];
  const add = (title, department, role, reason) => team.push({ title, department, role, reason, instructions: '' });
  if (/network|server|proxmox|docker|home ?lab|infra|hosting|vpn|firewall|dns/.test(text)) { add('Network Engineer', 'networking', 'Looks after the network, DNS, VPN and reverse proxies', 'You run your own network and servers'); add('Security Engineer', 'security', 'Reviews every change for risk before it happens', 'Infrastructure changes need a second pair of eyes'); }
  if (/website|wordpress|content|blog|marketing/.test(text)) { add('Web Developer', 'engineering', 'Builds and maintains websites', 'You maintain websites'); add('Content Writer', 'marketing', 'Writes and edits content', 'Your sites need regular content'); }
  if (/software|code|github|app|programming/.test(text)) add('Software Engineer', 'engineering', 'Writes, tests and reviews code', 'You work on software');
  if (!team.length || /research|plan/.test(text)) add('Researcher', 'research', 'Finds facts and compares options', 'Good decisions need good information');
  const overview = answers.map((a) => `**${a.q}** ${a.a}`).join('\n\n');
  return { done: true, overview, team: team.slice(0, 6) };
}

// Parts of the Engine that live in their own files (src/engine/*.js): their methods become Engine methods.
function useMethods(target, ...sources) {
  for (const src of sources) for (const k of Object.getOwnPropertyNames(src.prototype)) if (k !== 'constructor') {
    if (Object.prototype.hasOwnProperty.call(target.prototype, k)) throw new Error(`Engine already has ${k}`);
    Object.defineProperty(target.prototype, k, Object.getOwnPropertyDescriptor(src.prototype, k));
  }
}
useMethods(Engine, SupportMethods, MeetingMethods, SecretMethods, UnblockMethods, NamingMethods, QuickMethods, FinishMethods);

