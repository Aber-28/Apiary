// The Engine is split over src/engine.js and src/engine/*.js. A method moved to a part file must import every
// top-level name from engine.js it uses, or it only fails when that code runs. This catches it straight away.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const engine = readFileSync(new URL('../src/engine.js', import.meta.url), 'utf8').split('\n');
const headEnd = engine.findIndex((l) => l.startsWith('export class Engine'));
const names = new Set();
for (const l of engine.slice(0, headEnd)) {
  let m = /^import (.+) from '(.+)';/.exec(l);
  if (m) {
    const spec = m[1];
    if (spec.startsWith('* as ')) names.add(spec.slice(5).trim());
    else { if (!spec.startsWith('{')) names.add(spec.split(',')[0].trim()); const inner = /\{([^}]*)\}/.exec(spec); if (inner) for (const p of inner[1].split(',')) if (p.trim()) names.add(p.trim().split(' as ').pop().trim()); }
  }
  m = /^(?:export )?(?:const|let|function|async function) (\w+)/.exec(l); if (m) names.add(m[1]);
}
for (const l of engine.slice(headEnd)) { const m = /^(?:export )?(?:const|function|async function) (\w+)/.exec(l); if (m) names.add(m[1]); }

const dir = new URL('../src/engine/', import.meta.url);
const parts = readdirSync(dir).filter((f) => f.endsWith('.js'));
assert.ok(parts.length >= 3, 'the engine is split into parts');
for (const f of parts) {
  const text = readFileSync(new URL(f, dir), 'utf8'), at = text.indexOf('export class'), head = text.slice(0, at), body = text.slice(at);
  // template text and comments can mention a name; only real uses count
  const code = body.replace(/\/\/[^\n]*/g, '').replace(/'(?:\\.|[^'\\\n])*'/g, "''");
  const missing = [...names].filter((n) => new RegExp(`(?<![\\w.$'"])${n}(?=\\s*[(.\\[])`).test(code) && !new RegExp(`\\b${n}\\b`).test(head) && !new RegExp(`\\b(?:const|let|function)\\s+${n}\\b|[({,]\\s*${n}\\s*[,)=]`).test(body));
  assert.deepEqual(missing, [], `src/engine/${f} uses names it does not import: ${missing.join(', ')}`);
}
// and the parts really are on the Engine
process.env.APIARY_HOME = (await import('node:fs')).mkdtempSync((await import('node:os')).tmpdir() + '/apiary-struct-');
const { Engine } = await import('../src/engine.js');
for (const m of ['troubleshoot', 'runTicket', 'ticketLive', '_secrets', '_secretsNote', 'runMeeting', 'tickMeetings']) assert.equal(typeof Engine.prototype[m], 'function', `Engine.${m}`);
console.log('structure checks passed');
