// Naming the team after characters the person likes. Engine methods; engine.js adds them with useMethods().
import { NAME_THEMES, themeNames, pickName, buildProfile, DEPARTMENTS } from '../roles.js';

const clean = (v) => String(v || '').replace(/[\r\n"<>`]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);

export class NamingMethods {
  nameThemes() { return Object.entries(NAME_THEMES).map(([id, t]) => ({ id, label: t.label, titles: t.titles })); }

  // Ask the configured AI for a naming round; preserve a usable first round when offline.
  async namingRound({ answers = [] } = {}) {
    const history = (Array.isArray(answers) ? answers : []).map(a => ({question: String(a.question || '').slice(0, 300), answer: String(a.answer || '').slice(0, 1500)}));
    const fallback = ['Films','Cartoons','Manga','Anime','Real names','Greek mythology','Roman mythology','Norse mythology','Egyptian mythology','Comics','Science fiction','Fantasy','Video games','Literature','Historical figures','Scientists','Space','Technology','Animals','Original codenames'];
    try {
      const out = await this._oneShot('Help choose an AI workforce naming theme. Ask one question with exactly 20 distinct short options. Start with broad naming categories, then ask increasingly specific relevant preferences. Multiple choices and custom answers are allowed. Once enough is known, return {"done":true}. Otherwise return {"question":"...","choices":["..."]}. Do not ask unnecessary questions. JSON only.', JSON.stringify(history));
      const j = JSON.parse(/\{[\s\S]*\}/.exec(out || '')[0]);
      if (j.done === true && history.length) return {done:true,source:'ai'};
      const choices = [...new Set((Array.isArray(j.choices) ? j.choices : []).map(clean).filter(Boolean))];
      if (choices.length === 20 && clean(j.question)) return {question:String(j.question).slice(0,300),choices,source:'ai'};
    } catch { /* use explicit offline fallback */ }
    if (history.length) return {done:true,source:'list'};
    return {question:'What should your agents be called?',choices:fallback,source:'list'};
  }

  async starterProfiles({ roles = [], themes = [], titles = [] } = {}) {
    const selected = [...new Set((Array.isArray(roles) ? roles : []).map(String))].filter(id => DEPARTMENTS[id] && !['leadership','general'].includes(id)).slice(0,8);
    const jobs = [{key:'ceo',title:'CEO',role:'Lead the team',department:'leadership'}, ...selected.map(id => ({key:id,title:DEPARTMENTS[id].label+' Specialist',role:DEPARTMENTS[id].work,department:id}))];
    const names = (themes.length || titles.length) ? await this.suggestNames({themes,titles,jobs}) : {names:{},source:'list'};
    const used = new Set(Object.values(names.names).map(n=>n.toLowerCase()));
    let details = {};
    try {
      const out = await this._oneShot('Generate baseline job profiles for exactly the supplied roles. Return JSON {"profiles":{"<key>":{"role":"short focus","instructions":"responsibilities, practical skills, conservative limits and guardrails"}}}. Never grant permissions or suggest bypassing approvals. JSON only.',JSON.stringify(jobs));
      details = JSON.parse(/\{[\s\S]*\}/.exec(out || '')[0]).profiles || {};
    } catch { /* department defaults remain available */ }
    const profiles = jobs.map(job => {
      const name = names.names[job.key] || pickName(job.department,used); used.add(name.toLowerCase());
      const role = String(details[job.key]?.role || job.role).slice(0,300);
      const custom = String(details[job.key]?.instructions || '').slice(0,2000);
      return {name,...buildProfile({name,title:job.title,role,department:job.department,reason:'Selected during setup',instructions:custom})};
    });
    return {ceo:profiles[0],team:profiles.slice(1),source:names.source};
  }

  // For each job (key, title, role), suggest a character name that suits it, drawn from the chosen kinds of story and the typed titles.
  async suggestNames({ themes = [], titles = [], jobs = [], taken = [] } = {}) {
    const kinds = [].concat(themes).filter((t) => NAME_THEMES[t]);
    const typed = [].concat(titles).map(v => String(v || '').replace(/[\r\n<>`]/g, ' ').trim().slice(0, 1500)).filter(Boolean);
    jobs = (Array.isArray(jobs) ? jobs : []).slice(0, 12).map((j, i) => ({ key: String(j.key ?? i).slice(0, 40), title: clean(j.title), role: String(j.role || '').slice(0, 200), department: String(j.department || '') }));
    if (!kinds.length && !typed.length) { const e = new Error('Pick a kind of story or type some titles first.'); e.status = 400; throw e; }
    if (!jobs.length) return { names: {}, source: 'none' };
    const used = new Set([...(Array.isArray(taken) ? taken : [])].map((n) => String(n).toLowerCase()));
    const names = {}; let source = 'ai';
    try {
      const out = await this._oneShot('You name AI team members according to the chosen naming themes. Reply with JSON only: {"names":{"<key>":"Character name"}}. Rules: one name per key; each name follows the chosen themes, which may include ordinary names, mythology or fictional characters, and fits the job (for example a wise leader for the CEO, a careful guard for security). Use the character\'s short, well-known name, at most 3 words. No two the same. For real-name themes use ordinary first names; avoid impersonation.',
        `Kinds of story: ${kinds.map((k) => NAME_THEMES[k].label).join(', ') || 'any'}\nStories chosen: ${typed.join(', ') || '(choose well-known ones from those kinds)'}\nJobs:\n${jobs.map((j) => `- key ${j.key}: ${j.title}${j.role ? ' (' + j.role + ')' : ''}`).join('\n')}`);
      const m = /\{[\s\S]*\}/.exec(out || ''); const j = JSON.parse(m[0]).names || {};
      for (const job of jobs) { const n = clean(j[job.key]); if (n && !used.has(n.toLowerCase())) { names[job.key] = n; used.add(n.toLowerCase()); } }
    } catch { source = 'list'; }
    // anything the AI did not cover (or no AI at all): the built-in character names for those kinds of story
    const preference = typed.join(' ').toLowerCase();
    // Prefer specific selected worlds over broad category defaults when offline.
    const worlds = [
      [/\bmatrix\b/, ['Morpheus','Neo','Trinity','Oracle','Link','Niobe','Tank']],
      [/lord of the rings|middle.earth|\blotr\b/, ['Gandalf','Aragorn','Elrond','Galadriel','Samwise','Legolas','Gimli','Frodo','Éowyn']],
      [/greek mythology|greek gods/, ['Athena','Zeus','Apollo','Hermes','Artemis','Hera','Hephaestus','Demeter','Poseidon']],
      [/norse mythology|norse gods/, ['Odin','Freya','Thor','Frigg','Tyr','Heimdall','Bragi','Idunn','Baldr']],
      [/real names|ordinary names/, ['Alex','Morgan','Jordan','Taylor','Sam','Robin','Casey','Jamie','Charlie']]
    ];
    const specific = worlds.filter(([pattern]) => pattern.test(preference)).flatMap(([, pool]) => pool);
    const broad = themeNames(kinds.length ? kinds : Object.keys(NAME_THEMES).filter(id => typed.some(t => t.toLowerCase().includes(NAME_THEMES[id].label.toLowerCase()))));
    const pool = specific.length ? specific : broad;
    for (const job of jobs) if (!names[job.key]) {
      let n = pool.find((x) => !used.has(x.toLowerCase()));
      if (!n && typed.length) { n = job.title || 'Agent'; let i = 2; while (used.has(n.toLowerCase())) n = (job.title || 'Agent').slice(0,35) + ' ' + i++; }
      n ||= pickName(job.department || 'general', used);
      names[job.key] = n; used.add(n.toLowerCase()); if (source === 'ai') source = 'mixed';
    }
    return { names, source };
  }
}
