// Naming the team after characters the person likes. Engine methods; engine.js adds them with useMethods().
import { NAME_THEMES, themeNames, pickName } from '../roles.js';

const clean = (v) => String(v || '').replace(/[\r\n"<>`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

export class NamingMethods {
  nameThemes() { return Object.entries(NAME_THEMES).map(([id, t]) => ({ id, label: t.label, titles: t.titles })); }

  // For each job (key, title, role), suggest a character name that suits it, drawn from the chosen kinds of story and the typed titles.
  async suggestNames({ themes = [], titles = [], jobs = [], taken = [] } = {}) {
    const kinds = [].concat(themes).filter((t) => NAME_THEMES[t]);
    const typed = [].concat(titles).map(clean).filter(Boolean).slice(0, 20);
    jobs = (Array.isArray(jobs) ? jobs : []).slice(0, 12).map((j, i) => ({ key: String(j.key ?? i).slice(0, 40), title: clean(j.title), role: String(j.role || '').slice(0, 200), department: String(j.department || '') }));
    if (!kinds.length && !typed.length) { const e = new Error('Pick a kind of story or type some titles first.'); e.status = 400; throw e; }
    if (!jobs.length) return { names: {}, source: 'none' };
    const used = new Set([...(Array.isArray(taken) ? taken : [])].map((n) => String(n).toLowerCase()));
    const names = {}; let source = 'ai';
    try {
      const out = await this._oneShot('You name AI team members after fictional characters. Reply with JSON only: {"names":{"<key>":"Character name"}}. Rules: one name per key; each name is a character from one of the stories given, and fits the job (for example a wise leader for the CEO, a careful guard for security). Use the character\'s short, well-known name, at most 3 words. No two the same. No real people.',
        `Kinds of story: ${kinds.map((k) => NAME_THEMES[k].label).join(', ') || 'any'}\nStories chosen: ${typed.join(', ') || '(choose well-known ones from those kinds)'}\nJobs:\n${jobs.map((j) => `- key ${j.key}: ${j.title}${j.role ? ' (' + j.role + ')' : ''}`).join('\n')}`);
      const m = /\{[\s\S]*\}/.exec(out || ''); const j = JSON.parse(m[0]).names || {};
      for (const job of jobs) { const n = clean(j[job.key]); if (n && !used.has(n.toLowerCase())) { names[job.key] = n; used.add(n.toLowerCase()); } }
    } catch { source = 'list'; }
    // anything the AI did not cover (or no AI at all): the built-in character names for those kinds of story
    const pool = themeNames(kinds);
    for (const job of jobs) if (!names[job.key]) {
      const n = pool.find((x) => !used.has(x.toLowerCase())) || pickName(job.department || 'general', used);
      names[job.key] = n; used.add(n.toLowerCase()); if (source === 'ai') source = 'mixed';
    }
    return { names, source };
  }
}
