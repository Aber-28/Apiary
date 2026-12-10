// Troubleshooting devices and support tickets: one part of the Engine, kept in its own file so it is easier to read and change.
// These are Engine methods (they use `this` the same way); engine.js adds them to the Engine with useMethods().
import { UP_MS, gatherFacts, basicAdvice, parseFix, stripFix, isSafeFix, triedFromFacts, parseReport, SYSTEM as TROUBLE_SYSTEM } from '../troubleshoot.js';
import { sshRun } from '../discovery.js';
import { dependencyChain } from '../webchain.js';
import { suggestModel } from '../models.js';
import { envName } from '../vault.js';

const httpErr = (status, message) => Object.assign(new Error(message), { status });

// The message for a problem that keeps coming back: how often, what only helped for a while, the real cause, and the lasting fix.
export function rootCauseText(it, r, lead = false) {
  const rc = r.recurring || {}, fix = r.permanentFix || rc.fix || [], cause = r.rootCause || rc.cause || '';
  return [
    lead && rc.count ? `${it.name} has had this problem ${rc.count} times in ${rc.days} days.${rc.quick?.length ? ` Each time it was only patched (${rc.quick.join('; ')}), which helps for a while.` : ' Restarting only helps for a while.'}` : 'Root cause:',
    cause ? `Real cause: ${cause}` : '',
    fix.length ? `To fix it for good:\n${fix.map((x, i) => `${i + 1}. ${x}`).join('\n')}` : '',
    lead ? 'The ticket stays open until you have made the change and closed it.' : '',
  ].filter(Boolean).join('\n\n');
}

export class SupportMethods {
  // ---- troubleshooting a device that is down ----
  // One "case" per outage. You approve repairs once for the case; it closes after the device has been back up for 15 minutes.
  _sshTarget(it) {
    if (!this.vault.unlocked) return null;
    for (const x of [it, it.parentId && this.infra.get(it.parentId), ...dependencyChain(this.infra, it).map((d) => this.infra.get(d.id))]) {
      if (!x?.secret) continue;
      const sec = this.vault.byName(x.secret), meta = sec && this.vault.list().find((m) => m.id === sec.id);
      if (meta?.type === 'ssh') { const EV = envName(sec.name); return { item: x, name: sec.name, env: { [EV]: this.vault.value(sec.id), [`${EV}_USER`]: this.vault.user(sec.id), [`${EV}_HOST`]: meta.host || x.address, [`${EV}_PORT`]: String(meta.port || 22), [`${EV}_AUTH`]: meta.auth || 'password' } }; }
    }
    return null;
  }
  // ---- a support ticket for every outage you press Troubleshoot on: all the work is logged in it, and when it is solved it is kept as reference ----
  // Work that was cut off by a restart is put back to a state you can act on, and the ticket says what happened.
  _afterRestart() {
    for (const tk of Object.values(this.store.data.tickets || {})) if (tk.status === 'working') {
      tk.status = 'open'; tk.updatedAt = Date.now();
      (tk.comments ||= []).push({ id: Math.random().toString(36).slice(2, 10), who: 'Apiary', text: 'Apiary restarted while this was being worked on, so the work stopped. Reply to carry on, or press Troubleshoot on the device again.', kind: 'note', at: Date.now() });
    }
    let changed = false;
    for (const it of this.infra.items) if (it.trouble?.state === 'working') {
      it.trouble.state = 'done'; changed = true;
      const r = (it.trouble.report ||= { at: Date.now(), basic: { summary: '', checks: [] }, ai: '', manual: [], tried: [], couldnt: [], needYou: [] });
      (r.couldnt ||= []).push('Apiary restarted in the middle of this, so it stopped. Press Troubleshoot to start again.');
    }
    if (changed) this.infra._save();
  }
  // The support ticket for this device while it is still being worked on, so the page can link to it instead of offering Troubleshoot again.
  openTicket(it) { const tk = it?.trouble?.ticketId && this.tickets.all[it.trouble.ticketId]; return tk && (tk.status === 'open' || tk.status === 'working') ? { id: tk.id, num: tk.num } : null; }
  _ticketOpen(it) {
    const t = it.trouble; if (!t) return null;
    let tk = t.ticketId && this.tickets.all[t.ticketId];
    if (!tk) {
      const refs = this._referenceFor(it);
      tk = this.tickets.add({ title: `${it.name} is not reachable`, priority: 'high', description: `Opened automatically when you pressed Troubleshoot on ${it.name} (${it.type}${it.address ? ', ' + it.address : ''}). It was not answering${it.status?.detail ? `: ${it.status.detail}` : ''}. Everything the troubleshooter checks and does is logged below.${refs.length ? `\n\nSimilar problems solved before: ${refs.map((r) => `TK-${String(r.num).padStart(4, '0')}`).join(', ')}. They are tried first, to save time.` : ''}` });
      t.ticketId = tk.id; t.ticketNum = tk.num; t.tlog = { tried: 0, couldnt: 0, cmds: 0, ai: false, need: false, outcome: false };
      this.audit.add('ticket', { actor: 'Troubleshooter', action: `opened ticket TK-${String(tk.num).padStart(4, '0')} for ${it.name}` });
    }
    if (['resolved', 'closed'].includes(tk.status)) this.tickets.setStatus(tk.id, 'working');
    else if (tk.status === 'open') this.tickets.setStatus(tk.id, 'working');
    return tk;
  }
  // Writes whatever is new in the case into its ticket, so the ticket is the full record.
  _ticketSync(it) {
    const t = it.trouble, tk = t?.ticketId && this.tickets.all[t.ticketId]; if (!tk) return;
    const L = (t.tlog ||= { tried: 0, couldnt: 0, cmds: 0, ai: false, need: false, outcome: false }), r = t.report || {}, post = (txt, kind = 'note') => this.tickets.comment(tk.id, r.by || 'Troubleshooter', this.vault.redact(txt), kind);
    const tried = (r.tried || []).slice(L.tried); if (tried.length) { post(`Checked and tried:\n${tried.map((x) => '• ' + x).join('\n')}`); L.tried = r.tried.length; }
    const cmds = (t.log || []).slice(L.cmds); if (cmds.length) { post(cmds.map((l) => `Ran: ${l.cmd} → ${l.code === 0 ? 'worked' : `failed (code ${l.code})`}${l.out ? `\n${l.out}` : ''}`).join('\n\n')); L.cmds = t.log.length; }
    const couldnt = (r.couldnt || []).slice(L.couldnt); if (couldnt.length) { post(`Could not do:\n${couldnt.map((x) => '• ' + x).join('\n')}`); L.couldnt = r.couldnt.length; }
    if (r.ai && !L.ai) { post(`Findings: ${r.ai}`); L.ai = true; }
    if (r.needYou?.length && !L.need) { post(`Needs you:\n${r.needYou.map((x, i) => `${i + 1}. ${x}`).join('\n')}`); L.need = true; }
    if (r.outcome && !L.outcome) { post(`Result: ${r.outcome}`); L.outcome = true; }
    if ((r.rootCause || r.permanentFix?.length) && !L.root) { post(rootCauseText(it, r), 'note'); L.root = true; }
  }
  // Solved: the ticket is resolved and what worked is kept on it, so the same problem next time starts from the answer.
  _ticketResolve(it, how, { keepOpen = false } = {}) {
    const t = it.trouble, tk = t?.ticketId && this.tickets.all[t.ticketId]; if (!tk || tk.status === 'resolved' || tk.status === 'closed') return;
    if (tk.awaitingFix && !keepOpen) return;   // the root cause still waits for the person, so being back up again is not solved
    this._ticketSync(it);
    const r = t.report || {}, ran = (t.log || []).filter((l) => l.code === 0 && l.cmd).map((l) => l.cmd);
    tk.reference = { deviceId: it.id, deviceName: it.name, type: it.type, kind: t.kind || r.basic?.kind || 'other', symptom: String(r.basic?.summary || tk.title).slice(0, 300), found: String(r.ai || '').slice(0, 800), how: String(how).slice(0, 300), commands: ran.slice(0, 8), on: t.fixOn || 'device', deep: !!t.deep, at: Date.now() };
    if (keepOpen) { tk.awaitingFix = true; this.tickets.setStatus(tk.id, 'open'); return; }
    this.tickets.comment(tk.id, 'Troubleshooter', this.vault.redact(`Solved. ${how}${ran.length ? ` What worked: ${ran.join('; ')}.` : ''} Kept as reference, so if this happens again the fix is tried first.`), 'note');
    this.tickets.setStatus(tk.id, 'resolved');
    this.emit('ticket', { ticket: tk, kind: 'solved', text: how, by: 'Troubleshooter' });
  }
  // Solved tickets about this device (or the same kind of device) with what worked, newest first.
  _referenceFor(it) {
    return Object.values(this.tickets.all).filter((x) => x.reference && x.status !== 'closed-ignore' && (x.reference.deviceId === it.id || x.reference.type === it.type)).sort((a, b) => b.reference.at - a.reference.at).slice(0, 3).map((x) => ({ num: x.num, ...x.reference }));
  }
  // Has this same problem been fixed before, recently? Same device and the same sort of problem (or nearly the same words).
  // Returns how many times, which tickets, and what was done each time, so the next look can go for the cause instead of repeating the fix.
  _recurrence(it, kind = it.trouble?.kind) {
    const { after, days } = this.recur, since = Date.now() - days * 86400000;
    const words = (x) => new Set(String(x || '').toLowerCase().match(/[a-z0-9]{4,}/g) || []);
    const mine = words(it.trouble?.report?.basic?.summary || '');
    const similar = (a) => { const b = words(a); if (!mine.size || !b.size) return false; let n = 0; for (const w of mine) if (b.has(w)) n++; return n / Math.min(mine.size, b.size) >= 0.6; };
    const past = Object.values(this.tickets.all).filter((x) => x.reference?.deviceId === it.id && x.reference.at >= since && x.id !== it.trouble?.ticketId && ((!kind || !x.reference.kind || x.reference.kind === kind) || similar(x.reference.symptom)))
      .sort((a, b) => b.reference.at - a.reference.at);
    const nums = past.map((x) => `TK-${String(x.num).padStart(4, '0')}`);
    return { on: after > 0 && past.length >= after, after, days, count: past.length, nums, how: [...new Set(past.map((x) => x.reference.how).filter(Boolean))].slice(0, 4), commands: [...new Set(past.flatMap((x) => x.reference.commands || []))] };
  }
  // A saved fix is replayed only on the same device and for the same sort of problem (nothing listening, no answer at all, name not found...).
  _knownFix(it, kind = it.trouble?.kind || it.trouble?.report?.basic?.kind) {
    const r = this._referenceFor(it).find((x) => x.deviceId === it.id && x.commands?.length && x.commands.every(isSafeFix) && (!kind || !x.kind || x.kind === kind));
    return r ? { commands: r.commands, why: `This fixed the same problem on ${new Date(r.at).toLocaleDateString()} (ticket TK-${String(r.num).padStart(4, '0')}).`, on: r.on === 'host' ? 'host' : 'device', num: r.num } : null;
  }
  // A device changed between working and not working (from the regular check or a test). Others can listen ('device'),
  // and a device with "Troubleshoot by itself" on gets looked at automatically once the outage is confirmed by a second check.
  _deviceChanged(it, wasOk) {
    this.emit('device', { item: it, wasOk, ok: !!it.status?.ok });
    const timers = (this._autoT ||= new Map());
    if (it.status?.ok) { clearTimeout(timers.get(it.id)); timers.delete(it.id); return; }
    if (!it.autoTrouble || it.state === 'proposed' || this.troubling?.has(it.id) || timers.has(it.id)) return;
    const t = setTimeout(async () => {
      timers.delete(it.id);
      try {
        const cur = this.infra.get(it.id); if (!cur || !cur.autoTrouble) return;
        await this.testDevice(cur.id);
        if (cur.status?.ok) return;   // it was a blip
        this.audit.add('infra', { actor: 'Apiary', action: `started troubleshooting ${cur.name} by itself`, detail: cur.status?.detail || '' });
        await this.troubleshoot(cur.id, { auto: true });
      } catch (e) { console.error('Automatic troubleshooting failed:', e.message); }
    }, Number(process.env.APIARY_AUTO_CONFIRM_MS ?? 60000));
    t.unref?.(); timers.set(it.id, t);
  }
  async troubleshoot(id, { auto = false } = {}) {
    const it = this.infra.get(id), bad = (status, message) => Object.assign(new Error(message), { status });
    if (!it) throw bad(404, 'No such device');
    if (this.troubling?.has(id)) return it;
    await this.testDevice(id);
    const now = Date.now(), up = !!it.status?.ok;
    if (it.trouble && up && now - (it.status.since || now) >= UP_MS) { try { this._ticketResolve(it, `${it.name} has been reachable again for ${Math.round(UP_MS / 60000)} minutes.`); } catch { /* the ticket is only a record */ } delete it.trouble; }   // stable again: the case is over
    if (up && !it.trouble) { it.trouble = { openedAt: now, state: 'done', healthy: true, report: { basic: { summary: `${it.name} is reachable and has been for ${Math.max(1, Math.round((now - (it.status.since || now)) / 60000))} minute(s). Nothing to fix.`, checks: [] } }, log: [] }; this.infra._save(); this.emit('event', { type: 'infra' }); return it; }
    const t = (it.trouble ||= { openedAt: now, approved: false, log: [] });
    t.healthy = false; t.state = 'working'; t.report = null;
    if (!up) {
      try {
        this._ticketOpen(it);
        if (auto && t.ticketId && this.tickets.all[t.ticketId]) this.emit('ticket', { ticket: this.tickets.all[t.ticketId], kind: 'opened', text: `${it.name} stopped answering${it.status?.detail ? ` (${it.status.detail})` : ''}. Apiary started troubleshooting by itself.`, by: 'Apiary' });
        if (auto && t.ticketId && this.tickets.all[t.ticketId]) this.tickets.comment(t.ticketId, 'Apiary', `Started automatically: ${it.name} stopped answering${it.status?.since ? ' at ' + new Date(it.status.since).toLocaleString() : ''} and was still down a minute later. You turned on "Troubleshoot by itself" for it.`, 'note');
      } catch { /* a ticket problem must not stop the repair */ }
    }
    if (auto) t.auto = true;
    this.infra._save(); this.emit('event', { type: 'infra' });
    (this.troubling ||= new Set()).add(id);
    this._troubleRun(it).catch((e) => { t.state = 'done'; t.report = { ...(t.report || {}), error: this.vault.redact(String(e.message)) }; }).finally(() => { this.troubling.delete(id); try { this._troubleClose(it); } catch { /* record only */ } this.infra._save(); this.emit('event', { type: 'infra' }); });
    return it;
  }
  // The case run is over: log the rest, then resolve the ticket when the device is back, or leave it open for you with what is needed.
  _troubleClose(it) {
    const t = it.trouble; if (!t) return;
    const why = t.report?.rootCause || t.report?.basic?.summary;   // the reason goes on the outage, so the history says why it was down
    if (why && !t.healthy) { const last = [...(it.history || [])].reverse().find((x) => !x.ok); if (last) last.cause = this.vault.redact(String(why)).slice(0, 300); }
    if (!t.ticketId) return;
    this._ticketSync(it);
    const tk = this.tickets.all[t.ticketId]; if (!tk) return;
    const rc = t.report?.recurring;
    if (rc && (rc.cause || rc.fix?.length)) {
      if (it.status?.ok) this._ticketResolve(it, t.report?.outcome || `${it.name} is reachable again for now.`, { keepOpen: true });
      else { tk.awaitingFix = true; if (tk.status === 'working') this.tickets.setStatus(tk.id, 'open'); }
      this.emit('ticket', { ticket: tk, kind: 'needs-you', text: rootCauseText(it, t.report, true), by: t.report.by || 'Troubleshooter' });
      return;
    }
    if (it.status?.ok) this._ticketResolve(it, t.report?.outcome || t.report?.basic?.summary || `${it.name} is reachable again.`);
    else {
      if (tk.status === 'working') this.tickets.setStatus(tk.id, 'open');
      const r = t.report || {}, need = [...(r.needYou || []), ...(r.manual || []).map((c) => `Run: ${c}`)];
      this.emit('ticket', { ticket: tk, kind: 'needs-you', text: [r.basic?.summary, need.length ? 'What you need to do:\n' + need.map((x) => `- ${x}`).join('\n') : r.outcome].filter(Boolean).join('\n\n'), by: r.by || 'Troubleshooter' });
    }
  }
  // Wipes the steps and report so the device is clean again. Not while it is being looked at.
  clearTrouble(id) {
    const it = this.infra.get(id); if (!it) throw Object.assign(new Error('No such device'), { status: 404 });
    if (this.troubling?.has(id)) throw Object.assign(new Error('It is still being looked at. Clear it when it has finished.'), { status: 409 });
    delete it.trouble; this.infra._save(); this.emit('event', { type: 'infra' }); return it;
  }
  // Asks the machine this one runs on (the hypervisor or Docker host) what state it is in, using its saved login, and starts it if it is simply stopped.
  async _hostCheck(it, report, t) {
    const red = (x) => this.vault.redact(String(x)), ref = String(it.found?.key || ''), [tag, id] = [ref.split(':')[0], ref.slice(ref.indexOf(':') + 1)];
    const cmds = { 'proxmox-vm': [`qm status ${id}`, `qm start ${id}`], 'proxmox-ct': [`pct status ${id}`, `pct start ${id}`], docker: [`docker ps -a`, `docker start ${id}`] }[tag];
    const parent = it.parentId && this.infra.get(it.parentId);
    if (!parent) { report.couldnt.push('This device is not placed inside a host on the map, so I could only check it from the network.'); return false; }
    if (!cmds || !isSafeFix(cmds[0]) || !isSafeFix(cmds[1])) { report.couldnt.push(`I do not know how to ask ${parent.name} about this kind of machine, so I could only check it from the network.`); return false; }
    const target = this._sshTarget(parent);
    if (!target) { report.couldnt.push(this.vault.unlocked ? `I have no saved login for ${parent.name}, so I could not ask it what state ${it.name} is in.` : `The secrets vault is locked, so I could not use the saved login for ${parent.name}. Unlock it and press Troubleshoot again.`); return false; }
    const run = (cmd) => (this.discoveryRun || sshRun)({ name: target.name, env: target.env, shell: 'sh', script: cmd + '\n', timeoutMs: 60000 });
    const r = await run(cmds[0]), out = red((r.stdout || r.stderr || '').trim());
    t.log.push({ at: Date.now(), cmd: cmds[0], code: r.code, out: out.slice(0, 600) });
    const mine = tag === 'docker' ? out.split('\n').find((l) => new RegExp(`\\b${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(l)) || '' : out;
    report.tried.push(`Asked ${parent.name} what state ${it.name} is in ("${cmds[0]}"): ${r.code === 0 ? (mine.split('\n')[0].slice(0, 120) || 'no answer') : 'that did not work'}.`);
    if (r.code !== 0) { report.couldnt.push(`${parent.name} would not answer: ${out.split('\n')[0].slice(0, 140) || 'no reason given'}.`); return false; }
    if (!/\b(stopped|exited|created|shut ?off)\b/i.test(mine)) return false;
    // A machine that is simply stopped is started again straight away: starting never takes anything away.
    this.audit.add('infra', { actor: 'Troubleshooter', action: `started ${it.name} (it was stopped)`, detail: cmds[1] });
    const s = await run(cmds[1]);
    t.log.push({ at: Date.now(), cmd: cmds[1], code: s.code, out: red((s.stdout || s.stderr || '').trim().slice(0, 600)) });
    report.tried.push(`It was stopped, so I started it ("${cmds[1]}"): ${s.code === 0 ? 'done' : 'that did not work'}.`);
    if (s.code !== 0) { report.couldnt.push(`Starting it failed: ${red((s.stderr || s.stdout || '').trim().split('\n')[0].slice(0, 140))}.`); return false; }
    await new Promise((x) => setTimeout(x, Number(process.env.APIARY_FIX_WAIT_MS ?? 20000)));
    await this.testDevice(it.id);
    return !!it.status?.ok;
  }
  // Who investigates: the agent that mapped the device (it knows it best), else an infrastructure specialist, else the CEO.
  async _troubleAgent(it) {
    const live = Object.values(this.agents).filter((a) => !this._isProject(a) && !a.removed && !a.retired && a.provider && a.id !== 'interview');
    const proposer = it.by && live.find((a) => a.name.toLowerCase() === String(it.by).toLowerCase());
    if (proposer) return { agent: proposer, why: `${proposer.name} mapped this device and knows it best.` };
    const re = /infra|devops|sysadmin|sre\b|network|systems|platform|server|home ?lab|operations|\bops\b/i;
    const word = `${it.name} ${it.type} ${it.lib || ''}`.toLowerCase();
    const spec = live.filter((a) => re.test(`${a.title || ''} ${a.role || ''}`)).sort((a, b) => (word.includes('network') || ['router', 'switch'].includes(it.type) ? /network/i.test(`${b.title} ${b.role}`) - /network/i.test(`${a.title} ${a.role}`) : 0))[0];
    if (spec) return { agent: spec, why: `${spec.name} is the infrastructure specialist.` };
    try { const g = await this.general(); return g ? { agent: g, why: 'No infrastructure specialist yet, so the CEO took it.' } : null; } catch { return null; }
  }
  async _troubleRun(it) {
    const t = it.trouble, red = (x) => this.vault.redact(String(x));
    const facts = await gatherFacts(this.infra, it, this.troubleProbe || {});
    if (this.unifiLog && it.lib === 'unifi') {
      facts.unifiSecurityEvents = this.unifiLog.search({ from: Date.now() - 3600000, limit: 20 });
    }
    const report = t.report = { at: Date.now(), basic: basicAdvice(facts), ai: '', manual: [], tried: triedFromFacts(facts), couldnt: [], needYou: [] };
    t.kind = report.basic.kind;   // kept: later steps rewrite the summary
    this.infra._save(); this.emit('event', { type: 'infra' });
    try {
      if (await this._hostCheck(it, report, t)) { report.outcome = `${it.name} is reachable again after I started it.`; report.basic = { summary: `${it.name} had simply stopped. I started it and it is back.`, checks: [] }; t.state = 'done'; return; }
    } catch (e) { report.couldnt.push(`Checking the host failed: ${red(e.message).slice(0, 140)}.`); }
    this.infra._save(); this.emit('event', { type: 'infra' });
    const sync = () => { try { this._ticketSync(it); } catch { /* the ticket is only a record */ } };
    sync();
    const tryFix = async (fix) => {
      const safe = fix.commands.filter(isSafeFix); report.manual = fix.commands.filter((c) => !isSafeFix(c)).map(red);
      const target = fix.on === 'host' && it.parentId ? this._sshTarget(this.infra.get(it.parentId)) : this._sshTarget(it);
      if (!safe.length || !target) { if (safe.length) report.manual.push(...safe.map(red)); report.note = safe.length ? 'Apiary has no SSH login it can use for these, so they are listed for you to run.' : ''; return 'skipped'; }
      if (t.approved === undefined || t.approved === false) {
        if (t.denied) { report.manual.push(...safe.map(red)); report.note = 'You declined repairs for this problem, so they are listed for you to run.'; return 'skipped'; }
        const d = await this._ask(await this.general(), { kind: 'troubleshoot', ticketId: t.ticketId || undefined, title: `Let the troubleshooter try to fix ${it.name}`, detail: `It would run on ${target.item.name} (through its saved login):\n${safe.map((c) => '• ' + c).join('\n')}\n\nWhy: ${fix.why || 'to bring it back'}.\nOnly restarting or starting things, rebooting and read-only checks are ever allowed. You are asked once for this problem; it ends after ${it.name} has been back up for 15 minutes.` });
        if (d.decision === 'deny') { t.denied = true; report.manual.push(...safe.map(red)); report.note = 'You declined, so the repairs are listed for you to run.'; return 'skipped'; }
        t.approved = true; t.approvedAt = Date.now();
      }
      if (fix.on === 'host') t.fixOn = 'host';
      this.audit.add('infra', { actor: 'Troubleshooter', action: `tried to repair ${it.name}`, detail: safe.join('; ') });
      for (const cmd of safe) {
        const r = await (this.discoveryRun || sshRun)({ name: target.name, env: target.env, shell: 'sh', script: cmd + '\n', timeoutMs: 60000 });
        t.log.push({ at: Date.now(), cmd, code: r.code, out: red((r.stdout || r.stderr || '').trim().slice(0, 600)) });
        this.infra._save(); this.emit('event', { type: 'infra' }); sync();
      }
      await new Promise((r) => setTimeout(r, Number(process.env.APIARY_FIX_WAIT_MS ?? 20000)));
      await this.testDevice(it.id);
      report.outcome = it.status?.ok ? `${it.name} is reachable again.` : `${it.name} is still not reachable after the repair. Follow the checks above.`;
      return it.status?.ok ? 'up' : 'down';
    };
    // The same problem again? Then the quick fix only treats the symptom: bring it back up if that works, but go on to find the cause.
    const rec = this._recurrence(it, t.kind), deep = rec.on;
    if (deep) {
      t.deep = { count: rec.count + 1, tickets: rec.nums, at: Date.now() };
      report.tried.push(`This is the ${rec.count + 1}${['st', 'nd', 'rd'][rec.count] || 'th'} time in ${rec.days} days (earlier: ${rec.nums.join(', ')}). Fixing the symptom is not enough, so I am looking for the cause.`);
      try { this.tickets.comment(t.ticketId, 'Apiary', `Recurring problem: ${it.name} has had this ${rec.count + 1} times in ${rec.days} days (${rec.nums.join(', ')}). Earlier it was handled with: ${rec.how.join('; ') || 'no recorded fix'}. This time the most capable model looks for the root cause instead of just repeating that.`, 'note'); } catch { /* record only */ }
      sync();
    }
    // A fix that already worked for this device is tried first, with no AI call at all.
    const known = this._knownFix(it);
    if (known) {
      report.tried.push(`Found a fix from an earlier ticket (TK-${String(known.num).padStart(4, '0')}) and tried it first, without asking the AI.`); sync();
      const r = await tryFix(known); sync();
      if (r === 'up') { report.outcome = `${it.name} is reachable again, using the fix from ticket TK-${String(known.num).padStart(4, '0')}.`; report.basic = { summary: `${it.name} had the same problem as before and the earlier fix worked.`, checks: [] }; if (!deep) return finish(); report.tried.push('The earlier fix brought it back, so the service is up again. Now looking for why it keeps happening.'); sync(); }
      else {
      report.tried.push('That earlier fix did not work this time, so I looked into it from scratch.'); report.manual = []; report.note = ''; delete report.outcome; if (t.tlog) t.tlog.outcome = false; sync(); }
    }
    let fix = null;
    try {
      // The agent that knows this device investigates it: it has the device's notes, login and what it runs on.
      const who = await this._troubleAgent(it);
      report.by = who ? who.agent.name : ''; report.byWhy = who?.why || ''; this.infra._save(); this.emit('event', { type: 'infra' });
      const facts2 = `Facts (read-only checks made from the Apiary computer just now):\n${JSON.stringify(facts)}`;
      let text;
      if (who && this.troubleViaAgent !== false) {
        const refList = this._referenceFor(it).length ? `PAST SOLUTIONS (from earlier support tickets, so you do not start from zero):\n${this._referenceFor(it).map((r) => `- TK-${String(r.num).padStart(4, '0')} on ${r.deviceName}: ${r.symptom} Fix: ${r.how}${r.commands?.length ? ` (ran: ${r.commands.join('; ')})` : ''}`).join('\n')}\n\n` : '';
        const brief = refList + `TROUBLESHOOTING REQUEST. The person pressed Troubleshoot on "${it.name}" (${it.type}${it.address ? ', ' + it.address : ''}) because it is ${it.status?.ok ? 'reported healthy but they want it checked' : 'not reachable or has a problem'}.\n\nYou know this device best, so investigate it properly like an engineer would, then report back. Look at: the service or VM itself (status, recent logs, disk, memory), the machine it runs on if it is a VM, container or service, and neighbouring devices on the Infrastructure map it depends on (network, DNS, storage). Use your saved logins for READ-ONLY checks only (status, logs, listings); change nothing yourself. Do the checking yourself: never ask the person to look at something you can look at with a login you have. Only list a step for the person when you genuinely cannot do it (no login, physical access, a power cable).\n\n${facts2}\n\n${TROUBLE_SYSTEM}\n\nAnswer in plain words for a non-expert, under exactly these four headings, each on its own line:\nTRIED: what you checked, one line each, with what you saw.\nFOUND: what is wrong and the evidence, plain explanation first.\nCOULD NOT: what you could not check and why (for example, no login for it). Write None if nothing.\nYOU NEED TO: only the steps a person must do. Write None if nothing.`;
        // A problem that keeps coming back gets the most capable model and a different question: why, not just how to bring it back.
        let deepBrief = '', prevModel = who.agent.model, strong = '';
        if (deep) {
          strong = suggestModel({ provider: who.agent.provider, complexity: 'heavy', models: this._modelList(who.agent.provider) }).model || '';
          deepBrief = `RECURRING PROBLEM. This is the ${rec.count + 1}${['st', 'nd', 'rd'][rec.count] || 'th'} time in ${rec.days} days that this happened on this device (earlier tickets: ${rec.nums.join(', ')}). Each time it was only treated with: ${rec.how.join('; ') || 'a quick fix'}${rec.commands.length ? ` (commands: ${rec.commands.join('; ')})` : ''}. That treats the symptom and the problem returns. Do NOT offer the same restart or quick fix as your answer. Find the ROOT CAUSE: read the logs around the time of each outage and what happened just before it, look at trends (memory, disk, CPU, temperature, connections), scheduled jobs, updates, expired certificates or leases, and the devices it depends on. In FOUND, state the cause with the evidence you saw. Then add two more sections for the person, in plain everyday words:\nROOT CAUSE: one or two sentences on why this keeps happening (for example: the VM runs out of memory every few days because it has 2 GB and its services need about 3 GB).\nPERMANENT FIX: numbered steps that stop it for good (for example: give the VM 4 GB of memory in Proxmox, then restart it once). Never a restart or another quick fix as the permanent fix. If you are not sure of the cause, say what to measure next and for how long.\nIf the permanent fix needs a change you cannot make with a read-only check, it goes under PERMANENT FIX for the person to do or approve.\n\n`;
          report.deepModel = strong || '(its usual model)'; this.infra._save();
          try { this.tickets.comment(t.ticketId, 'Apiary', `Digging deeper: ${who.agent.name} is investigating with ${strong || 'its usual model'} for the root cause.`, 'note'); } catch { /* record only */ }
        }
        if (deep && strong) who.agent.model = strong;
        try { text = await this.send(who.agent.id, deepBrief + brief, null, {}); } finally { if (deep && strong) who.agent.model = prevModel; }
        if (!text || /^\(stopped\)/.test(text)) throw new Error('The agent gave no answer');
      } else {
        text = await this._oneShot(TROUBLE_SYSTEM, `${facts2}\n\nExplain what is probably wrong and what to check.`);
      }
      const pr = parseReport(stripFix(text));
      if (pr) { report.tried.push(...pr.tried.map(red)); report.couldnt.push(...pr.couldnt.map(red)); report.needYou = pr.needYou.map(red); report.ai = red(pr.found); report.structured = true; if (pr.rootCause) report.rootCause = red(pr.rootCause); if (pr.permanentFix?.length) report.permanentFix = pr.permanentFix.map(red); } else report.ai = red(stripFix(text));
      fix = parseFix(text);
    } catch (e) { report.aiNote = 'No agent could investigate, so this is the built-in analysis only.'; }
    this.infra._save(); this.emit('event', { type: 'infra' });
    this.infra._save(); this.emit('event', { type: 'infra' }); sync();
    if (deep && fix) { fix.commands = (fix.commands || []).filter((c) => !rec.commands.includes(c)); if (!fix.commands.length) fix = null; }   // not the same quick fix again
    if (deep) report.recurring = { count: rec.count + 1, days: rec.days, tickets: rec.nums, quick: rec.how, cause: report.rootCause || '', fix: report.permanentFix || [] };
    if (!fix) return finish();
    await tryFix(fix); sync();
    return finish();
    function finish() { t.state = 'done'; }
  }

  // A ticket goes to the chosen agent, or to the CEO (who can pass it to the right specialist).
  // Who is working on a ticket right now (by name) and which approvals are waiting for you because of it.
  ticketLive(t) {
    const ids = new Map(), add = (a, doing) => { if (a && !ids.has(a.id)) ids.set(a.id, { id: a.id, name: a.name, doing: doing || '' }); };
    if (t.status === 'working') {
      const root = this.tasks.byRef(`ticket:${t.id}`);
      if (root) {
        const walk = (task, depth) => { if (task.status === 'inprogress' && task.assignee) add(this.agents[task.assignee.id], task.title.replace(/^Ticket #\d+:\s*/, '').slice(0, 80)); if (depth < 6) this.tasks.list.filter((x) => x.parent === task.id).forEach((c) => walk(c, depth + 1)); };
        walk(root, 0);
      }
      const dev = this.infra.items.find((i) => i.trouble?.ticketId === t.id && i.trouble.state === 'working');
      if (dev) { const by = dev.trouble.report?.by, ag = by && Object.values(this.agents).find((a) => a.name.toLowerCase() === String(by).toLowerCase()); if (ag) add(ag, `checking ${dev.name}`); else ids.set('troubleshooter', { id: 'troubleshooter', name: 'The troubleshooter', doing: `checking ${dev.name}` }); }
      if (!ids.size) add(this.ticketHandler(t), '');
    }
    const approvals = Object.values(this.store.data.approvals || {}).filter((a) => a.status === 'pending' && a.ticketId === t.id).map((a) => a.id);
    return { workers: [...ids.values()], approvals };
  }
  ticketHandler(t) {
    const given = t.assignee && this.agents[t.assignee];
    if (given) return given;
    return Object.values(this.agents).find((a) => a.kind === 'general');
  }
  async runTicket(id, extra = '') {
    const t = this.tickets.get(id);
    const agent = this.ticketHandler(t);
    if (!agent) throw httpErr(409, 'There is no agent to handle this yet. Set up your CEO first.');
    if (t.status === 'working') throw httpErr(409, 'An agent is already working on this ticket');
    this.tickets.setStatus(id, 'working');
    let task = this.tasks.byRef(`ticket:${id}`);
    if (!task) task = this.tasks.add({ title: `Ticket #${t.num}: ${t.title}`, notes: t.description, status: 'inprogress', assignee: { id: agent.id, name: agent.name }, source: 'ticket', ref: `ticket:${id}`, labels: ['ticket'] });
    else this.tasks.update(task.id, { status: 'inprogress' }, 'Apiary');
    const thread = t.comments.map((c) => `${c.who}: ${c.text}`).join('\n\n');
    const prompt = `Support ticket #${t.num} (priority ${t.priority}): ${t.title}\n\n${t.description || '(no more detail given)'}\n${thread ? `\nConversation so far:\n${thread}\n` : ''}${extra ? `\nNew message from the human:\n${extra}\n` : ''}\nWork on this now. Fix what you can yourself, or hand it to the right team member. Reply in plain, simple English. Say what you did and what the human should check, or the one thing you need from them. End with an apiary-status block: "done" if it is fixed, "needs-you" if you need the human (put the question in \"reason\"), "blocked" if you cannot go on.`;
    const opts = { taskId: task.id };
    const done = this.send(agent.id, prompt, null, opts).then((text) => {
      const resolved = opts.status ? opts.status.state === 'done' : /^\W*RESOLVED/i.test(text || '');   // the old wording still works
      this.emit('ticket', { ticket: this.tickets.all[id], kind: resolved ? 'solved' : 'needs-you', text: String(text || '').replace(/^\W*(RESOLVED|NEEDS HUMAN):?\s*/i, ''), by: agent.name });
      this.tickets.comment(id, agent.name, String(text || '(no reply)').replace(/^\W*(RESOLVED|NEEDS HUMAN):?\s*/i, ''), resolved ? 'resolution' : 'question');
      this.tickets.setStatus(id, resolved ? 'resolved' : 'open');
      this.tasks.update(task.id, { status: resolved ? 'done' : 'blocked', reason: resolved ? '' : 'Waiting for your answer' }, agent.name);
    }).catch((e) => {
      this.tickets.comment(id, 'Apiary', `The agent could not finish: ${e.message}`, 'error');
      this.tickets.setStatus(id, 'open');
      this.tasks.update(task.id, { status: 'blocked', reason: e.message }, 'Apiary');
    });
    return { started: true, agent: agent.name, done };
  }
}
