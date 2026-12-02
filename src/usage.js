// Token usage: how much each agent and each AI has used, per day.
// Real numbers are used when the AI reports them; otherwise a rough estimate (about 4 characters per token).
const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (t = Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const estimateTokens = (...texts) => Math.max(1, Math.round(texts.map((t) => String(t || '')).join('').length / 4));
const LIMIT_RE = /usage limit|rate.?limit|quota|too many requests|limit (?:reached|exceeded)|\b429\b|credit balance|credits?\b.{0,30}(?:low|exhaust|run out|ran out|depleted|insufficient)|out of credits?|insufficient[_ ](?:quota|credits?|funds)|billing|payment required|\b402\b|exceeded your (?:current )?(?:quota|plan)|usage cap|hit your (?:limit|usage)|purchase more|upgrade your plan|overloaded/i;
// Split the instructions Apiary adds into their labelled sections (INFRASTRUCTURE MAP:, RUNBOOKS:, ...) and size each one.
const SECTION_RE = /^([A-Z][A-Z0-9 &'\/-]{3,40}):/;
export function sectionSizes(system) {
  const out = {}; let name = 'Base role and rules';
  for (const line of String(system || '').split('\n')) {
    const m = SECTION_RE.exec(line); if (m) name = m[1].toLowerCase().replace(/^./, (c) => c.toUpperCase());
    out[name] = (out[name] || 0) + line.length + 1;
  }
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] / 4);   // characters to tokens (estimate)
  return out;
}
export const looksLikeLimit = (text) => LIMIT_RE.test(String(text || ''));

export class Usage {
  constructor(store) { this.store = store; }
  get d() { return (this.store.data.usage ||= { days: {}, hits: {} }); }
  get limits() { return (this.store.data.settings.usageLimits ||= {}); }

  record({ agentId, name, provider, model, input = 0, output = 0, estimated = false }) {
    input = Math.max(0, Math.round(input)); output = Math.max(0, Math.round(output));
    if (!input && !output) return;
    const day = (this.d.days[dayKey()] ||= { agents: {}, providers: {} });
    const a = (day.agents[agentId] ||= { name, provider, input: 0, output: 0 });
    a.name = name; a.provider = provider; a.input += input; a.output += output;
    const p = (day.providers[provider] ||= { input: 0, output: 0, estimated: false });
    p.input += input; p.output += output; if (estimated) p.estimated = true;
    const keep = Object.keys(this.d.days).sort().slice(-120);
    for (const k of Object.keys(this.d.days)) if (!keep.includes(k)) delete this.d.days[k];
    this.store.save();
  }

  // One line per run, newest last, so Apiary can show which jobs and which added instructions cost the most.
  // sys and prompt are estimates (about 4 characters per token); input and output are what the AI reported when it did.
  noteTurn(t) {
    const log = (this.d.turns ||= []);
    log.push({ t: Date.now(), ...t }); if (log.length > 200) log.splice(0, log.length - 200);
    this.store.save();
  }

  // Where the tokens went, from the last `days` days of runs.
  breakdown(days = 7) {
    days = Math.min(30, Math.max(1, Math.round(days) || 7));
    const since = Date.now() - days * 86400000, turns = (this.d.turns || []).filter((x) => x.t >= since);
    const sum = (f) => turns.reduce((a, x) => a + (f(x) || 0), 0);
    const input = sum((x) => x.input), output = sum((x) => x.output), sys = sum((x) => x.sys), prompt = sum((x) => x.prompt);
    // The AI reports one input number; split it by the estimated size of what Apiary added versus what the person and task supplied.
    const known = sys + prompt, addedShare = known ? sys / known : 0;
    const jobs = new Map();
    for (const x of turns) {
      const key = x.task || '', j = jobs.get(key) || { task: x.task || '', title: x.title || (x.task ? '' : 'Chat and other messages'), runs: 0, input: 0, output: 0 };
      j.runs++; j.input += x.input || 0; j.output += x.output || 0; if (x.title) j.title = x.title; jobs.set(key, j);
    }
    const topJobs = [...jobs.values()].map((j) => ({ ...j, total: j.input + j.output })).sort((a, b) => b.total - a.total).slice(0, 5);
    const sections = new Map();
    for (const x of turns) for (const [n, v] of Object.entries(x.sections || {})) { const c = sections.get(n) || { name: n, tokens: 0, runs: 0 }; c.tokens += v; c.runs++; sections.set(n, c); }
    const parts = [...sections.values()].map((c) => ({ name: c.name, avg: Math.round(c.tokens / c.runs), runs: c.runs })).sort((a, b) => b.avg - a.avg).slice(0, 8);
    const estimated = turns.some((x) => x.estimated);
    return { days, runs: turns.length, input, output, addedShare, addedTokens: Math.round(input * addedShare), avgAdded: turns.length ? Math.round(sys / turns.length) : 0, topJobs, sections: parts, estimated };
  }

  markLimit(provider) {
    this.d.hits[provider] = Date.now();
    const log = ((this.d.hitLog ||= {})[provider] ||= []); log.push(Date.now()); if (log.length > 200) log.splice(0, log.length - 200);
    this.store.save();
  }
  limitHits(provider = null) { const l = this.d.hitLog || {}; return provider ? l[provider] || [] : Object.entries(l).flatMap(([prov, ts]) => ts.map((t) => ({ provider: prov, t }))); }
  setLimits(patch = {}) {
    for (const [prov, v] of Object.entries(patch)) {
      if (!/^\w+$/.test(prov) || typeof v !== 'object' || !v) continue;
      const num = (x) => { const n = Math.round(Number(x)); return Number.isFinite(n) && n > 0 ? n : 0; };
      this.limits[prov] = { daily: num(v.daily), weekly: num(v.weekly) };
    }
    this.store.save();
  }

  summary(days = 14) {
    days = Math.min(90, Math.max(1, Math.round(days) || 14));
    const series = [], totals = new Map();
    for (let i = days - 1; i >= 0; i--) {
      const date = dayKey(Date.now() - i * 86400000), day = this.d.days[date] || { agents: {}, providers: {} };
      const byAgent = {};
      for (const [id, a] of Object.entries(day.agents)) {
        byAgent[id] = a.input + a.output;
        const t = totals.get(id) || { id, name: a.name, provider: a.provider, input: 0, output: 0 };
        t.name = a.name; t.input += a.input; t.output += a.output; totals.set(id, t);
      }
      series.push({ date, total: Object.values(byAgent).reduce((x, y) => x + y, 0), byAgent });
    }
    const agents = [...totals.values()].map((t) => ({ ...t, total: t.input + t.output })).sort((a, b) => b.total - a.total);
    const sum = (prov, n) => { let t = 0; for (let i = 0; i < n; i++) { const p = this.d.days[dayKey(Date.now() - i * 86400000)]?.providers[prov]; if (p) t += p.input + p.output; } return t; };
    const ids = new Set([...Object.keys(this.limits), ...Object.values(this.d.days).flatMap((d) => Object.keys(d.providers))]);
    const providers = [...ids].map((id) => {
      const lim = this.limits[id] || { daily: 0, weekly: 0 }, today = sum(id, 1), week = sum(id, 7);
      const hitAt = this.d.hits[id] && Date.now() - this.d.hits[id] < 6 * 3600000 ? this.d.hits[id] : 0;
      const estimated = Object.values(this.d.days).some((d) => d.providers[id]?.estimated);
      return { id, today, week, daily: lim.daily, weekly: lim.weekly, pctDay: lim.daily ? today / lim.daily : null, pctWeek: lim.weekly ? week / lim.weekly : null, hitAt, estimated };
    });
    return { days, series, agents, providers };
  }
}
