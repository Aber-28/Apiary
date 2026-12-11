// Things you ask in plain words that Apiary can do itself, instantly, without asking any AI (so it costs nothing and works even when
// an AI has run out of credits): "cancel", and "change all agents to Codex". Also the real Cancel for a task.
// Engine methods; engine.js adds them with useMethods().
import { proxmoxChatDraft, vmRequestView } from '../proxmox-vm.js';
const CANCEL_RE = /^\s*(?:ok(?:ay)?[,\s]+)?(?:please\s+)?(?:cancel|stop|abort|never\s?mind|forget\s+it|enough)(?:\s+(?:it|that|this|everything|all|the\s+(?:task|job|work)|now))?\s*[.!]*\s*$/i;
const SWITCH_RE = /^\s*(?:please\s+)?(?:change|switch|set|move|make)\s+(?:all|every|each)(?:\s+of)?(?:\s+the|\s+my)?\s+(?:agents|team|team\s*members|helpers|everyone)\s+(?:to\s+use|to|onto|use)\s+(codex|claude)(?:\s+code)?(?:\s+(?:instead\s+of|rather\s+than|from)\s+(?:codex|claude)(?:\s+code)?)?\s*[.!]*\s*$|^\s*(?:please\s+)?use\s+(codex|claude)(?:\s+code)?\s+for\s+(?:all|every|each)(?:\s+of)?(?:\s+the|\s+my)?\s+(?:agents|team|helpers)\s*[.!]*\s*$/i;
const LABEL = { claude: 'Claude Code', codex: 'Codex' };

export class QuickMethods {
  // Returns the reply text when the message was handled here, or null to let the agent answer as usual.
  _quick(agent, text, opts = {}) {
    const t = String(text || '');
    const say = (reply) => { this._msg(agent, { role: 'user', text: t }); this._msg(agent, { role: 'system', text: reply }); return reply; };
    if (CANCEL_RE.test(t)) {
      const mine = new Set(this.tree(agent.id));
      const open = opts.taskId && this.tasks.all[opts.taskId] ? [this.tasks.all[opts.taskId]]
        : this.tasks.list.filter((x) => x.status !== 'done' && x.status !== 'backburner' && x.assignee && mine.has(x.assignee.id) && (x.status === 'inprogress' || x.status === 'blocked'));
      const running = [...mine].some((id) => this.agents[id] && this.agents[id].status !== 'idle');
      if (!open.length && !running) return say('Nothing is running right now, so there was nothing to cancel.');
      this.stop(agent.id);
      let n = 0; for (const x of open) if (x.status !== 'done') { this.cancelTask(x.id); n++; }
      return say(n ? `Stopped. Cancelled ${n === 1 ? this.tasks.all[open[0].id].code : `${n} tasks`}.` : 'Stopped.');
    }
    const request = !opts.taskId && !opts.images?.length && proxmoxChatDraft(this, t);
    if (request) {
      const vm = vmRequestView(this, request.id);
      const reply = vm.suggested ? 'I found a linked Proxmox connection. Review the VM settings there.'
        : vm.targets.length ? 'Choose the Proxmox connection for this request.'
        : 'No Proxmox API connection is linked. Connect one to continue this request.';
      this._msg(agent, { role: 'user', text: t });
      this._msg(agent, { role: 'system', text: reply, vmRequestId: request.id });
      return reply;
    }
    const m = SWITCH_RE.exec(t);
    if (m && !agent.parentId) {
      const to = (m[1] || m[2]).toLowerCase();
      if (!this.available.some((p) => p.id === to)) return say(`${LABEL[to]} is not connected yet, so nothing was changed. Sign in under Connections first.`);
      const changed = [];
      for (const a of Object.values(this.agents)) {
        if (a.retired || a.provider === to || a.provider === 'mock') continue;
        a.provider = to; a.model = this.defaultModel(to) || ''; a.sessionId = null; a.method = this.resolveMethod(to); changed.push(a.name);
        this.emit('event', { type: 'agent', agent: a });
      }
      this.store.save();
      return say(changed.length ? `Done. ${changed.length === 1 ? changed[0] : `${changed.length} agents`} now ${changed.length === 1 ? 'runs' : 'run'} on ${LABEL[to]}. Nobody else was asked.` : `Everyone already runs on ${LABEL[to]}. Nothing to change.`);
    }
    return null;
  }

  // Cancel a task for real: stop whoever is working on it, cancel its open parts, and close it as cancelled.
  cancelTask(id, depth = 0) {
    this.tasks.assertLegacy(id);
    const t = this.tasks.get(id);
    if (t.status === 'done') return t;
    for (const k of this.tasks.children(t)) if (k.status !== 'done' && depth < 8) this.cancelTask(k.id, depth + 1);
    const a = t.assignee && this.agents[t.assignee.id];
    if (a && this.curTask.get(a.id) === t.id && a.status !== 'idle') this.stop(a.id);
    this.tasks.update(t.id, { status: 'done' }, 'you');
    t.cancelled = true; t.closure = 'Cancelled by you'; t.log.push({ at: Date.now(), text: 'Cancelled by you.' });
    this.audit.add('task', { actor: 'You', project: a ? this._pname(a) : '', action: `cancelled ${t.code}`, detail: String(t.title).slice(0, 100) });
    this.store.save();
    return t;
  }
}
