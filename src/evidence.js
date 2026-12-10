// "Done" needs something to show for it. Before Apiary closes a task, it looks for evidence that the work happened:
// files changed in the workspace while the agent worked, commands it ran, or a real written answer. It also checks that
// files the agent says it made or changed are actually there. A bare "Done." with nothing behind it is not accepted.
import { readdirSync, statSync, existsSync } from 'node:fs';
import path from 'node:path';

const SKIP = new Set(['.git', 'node_modules', '.cache', '.venv', 'venv', '__pycache__', '.next', 'dist', 'build', '.apiary']);
const MIN_WORDS = 40;   // a written answer this long counts on its own (research, a plan, an explanation)

// Files in the workspace changed since `since` (ms), newest first. Bounded, so a huge folder never slows Apiary down.
export function changedFiles(dir, since, { maxScan = 5000, maxDepth = 6, limit = 50 } = {}) {
  if (!dir || !existsSync(dir)) return [];
  const out = []; let seen = 0;
  const walk = (d, depth) => {
    if (depth > maxDepth || seen > maxScan) return;
    let list; try { list = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (++seen > maxScan) return;
      if (SKIP.has(e.name)) continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f, depth + 1);
      else if (e.isFile()) { try { const m = statSync(f).mtimeMs; if (m >= since - 1000) out.push({ file: path.relative(dir, f), at: m }); } catch { /* gone meanwhile */ } }
    }
  };
  walk(dir, 0);
  return out.sort((a, b) => b.at - a.at).slice(0, limit).map((x) => x.file);
}

// Paths the agent says it created, wrote or changed ("I created `docs/setup.md`", "Updated src/app.js").
export function claimedPaths(text) {
  const s = String(text || ''), out = new Set();
  const verbs = /(?:creat|wrot|writ|sav|add|updat|chang|edit|modif|generat|produc|put|stor|mov|renam)\w*/i;
  for (const line of s.split('\n')) {
    if (!verbs.test(line)) continue;
    for (const m of line.matchAll(/`([^`\s]+\.[A-Za-z0-9]{1,8})`|(?:^|[\s(])((?:\.{0,2}\/)?[\w.-]+(?:\/[\w.-]+)*\.(?:md|txt|js|mjs|ts|tsx|jsx|json|ya?ml|toml|py|sh|css|html|sql|csv|conf|ini|env|go|rs|java|rb|php|xml|svg))(?=[\s).,:;]|$)/g)) {
      const p = (m[1] || m[2] || '').replace(/[.,:;]+$/, '');
      if (p && !/^https?:/i.test(p) && !p.includes('://') && p.length < 200) out.add(p);
    }
  }
  return [...out].slice(0, 12);
}

const words = (t) => String(t || '').replace(/```[\s\S]*?```/g, ' code ').split(/\s+/).filter(Boolean).length;
const READ_ONLY = /^(?:ls|cat|head|tail|less|more|pwd|echo|grep|rg|find|wc|stat|file|which|whoami|date|env|printenv|git (?:status|log|diff|show|branch)|sed -n)\b/;

// The verdict. ok: there is something to show. A missing claimed file is never ok, whatever else there is.
export function assessEvidence({ text = '', cwd = '', since = 0, commands = [], files = null }) {
  const changed = files ?? changedFiles(cwd, since);
  const claims = claimedPaths(text);
  const missing = claims.filter((p) => { const f = path.isAbsolute(p) ? p : path.join(cwd || '.', p); return !existsSync(f); });
  const acting = commands.filter((c) => !READ_ONLY.test(String(c).trim()));
  const n = words(text);
  const tests = /\b(?:\d+\s+(?:tests?|specs?)\s+pass(?:ed|ing)?|all tests pass(?:ed)?|tests? (?:are )?(?:green|passing)|0 fail(?:ed|ures)?)\b/i.test(text);
  let kind = 'none';
  if (missing.length) kind = 'missing';
  else if (changed.length) kind = 'changes';
  else if (acting.length) kind = 'commands';
  else if (n >= MIN_WORDS) kind = 'answer';
  return { ok: kind !== 'none' && kind !== 'missing', kind, files: changed.slice(0, 20), filesCount: changed.length, commands: acting.slice(-8).map((c) => String(c).slice(0, 160)), commandsCount: acting.length, words: n, missing, testsClaimed: tests };
}

// One line for the task log and the task page.
export function evidenceLine(ev) {
  const parts = [];
  if (ev.filesCount) parts.push(`${ev.filesCount} file${ev.filesCount === 1 ? '' : 's'} changed (${ev.files.slice(0, 4).join(', ')}${ev.filesCount > 4 ? ', …' : ''})`);
  if (ev.commandsCount) parts.push(`${ev.commandsCount} command${ev.commandsCount === 1 ? '' : 's'} run`);
  if (ev.kind === 'answer') parts.push(`a written answer of ${ev.words} words`);
  if (ev.testsClaimed) parts.push('says the tests passed');
  if (ev.missing?.length) return `It says it made ${ev.missing.join(', ')}, but ${ev.missing.length === 1 ? 'that file is' : 'those files are'} not there`;
  return parts.length ? `Evidence: ${parts.join('; ')}` : 'No evidence: no file changed, no command run, and only a short reply';
}
