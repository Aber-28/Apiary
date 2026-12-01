// Dependency picture for tasks: who waits for whom. Pure functions (no DOM) so they can be tested in Node.
// An edge { from, to } means: `to` cannot continue until `from` is done. Blockers sit on the left, what they hold up on the right.

export const LABEL = { backburner: 'Back burner', todo: 'To do', inprogress: 'In progress', blocked: 'Blocked', review: 'In review', done: 'Done' };

export function analyse(nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, { ...n, blockers: [], blocks: [] }]));
  for (const e of edges) { const a = byId.get(e.from), b = byId.get(e.to); if (a && b) { b.blockers.push({ id: a.id, kind: e.kind }); a.blocks.push(b.id); } }
  const open = (n) => n.status !== 'done';
  for (const n of byId.values()) {
    n.waitingOn = n.blockers.filter((x) => open(byId.get(x.id)));
    n.state = n.status === 'done' ? 'done' : n.status === 'blocked' ? 'blocked' : n.waitingOn.length ? 'waiting' : n.status === 'inprogress' ? 'working' : 'ready';
  }
  // layer = how many steps of waiting come before it (cycles cannot be created, but never loop forever anyway)
  const layer = new Map(), visiting = new Set();
  const depth = (id) => { if (layer.has(id)) return layer.get(id); if (visiting.has(id)) return 0; visiting.add(id); const n = byId.get(id); const d = n.blockers.length ? 1 + Math.max(...n.blockers.map((b) => depth(b.id))) : 0; visiting.delete(id); layer.set(id, d); return d; };
  for (const id of byId.keys()) depth(id);
  // how many unfinished tasks sit downstream of each task
  const down = (id, seen = new Set()) => { for (const t of byId.get(id).blocks) if (!seen.has(t)) { seen.add(t); down(t, seen); } return seen; };
  for (const n of byId.values()) n.holdingUp = open(n) ? [...down(n.id)].filter((t) => open(byId.get(t))).length : 0;
  // the longest chain of waiting among unfinished tasks: what really decides when it is all finished
  const best = new Map(), chainFrom = (id) => { if (best.has(id)) return best.get(id); best.set(id, [id]); let top = [id]; for (const t of byId.get(id).blocks) if (open(byId.get(t))) { const c = [id, ...chainFrom(t)]; if (c.length > top.length) top = c; } best.set(id, top); return top; };
  let critical = [];
  for (const n of byId.values()) if (open(n)) { const c = chainFrom(n.id); if (c.length > critical.length) critical = c; }
  return { byId, layer, critical: critical.length > 1 ? critical : [] };
}

// Boxes in columns by layer; rows ordered so arrows cross as little as possible (average position of the blockers).
export function layout(nodes, edges, { w = 236, h = 74, gx = 96, gy = 26, pad = 16 } = {}) {
  const a = analyse(nodes, edges), cols = [];
  for (const [id, l] of a.layer) (cols[l] ||= []).push(id);
  const row = new Map();
  cols.forEach((col, l) => {
    if (l) col.sort((x, y) => avg(a.byId.get(x), row) - avg(a.byId.get(y), row) || (a.byId.get(x).code || '').localeCompare(a.byId.get(y).code || ''));
    else col.sort((x, y) => (a.byId.get(y).holdingUp - a.byId.get(x).holdingUp) || (a.byId.get(x).code || '').localeCompare(a.byId.get(y).code || ''));
    col.forEach((id, i) => row.set(id, i));
  });
  const pos = new Map();
  for (const [id, l] of a.layer) pos.set(id, { x: pad + l * (w + gx), y: pad + row.get(id) * (h + gy), w, h });
  const width = pad * 2 + cols.length * w + Math.max(0, cols.length - 1) * gx, height = pad * 2 + Math.max(1, ...cols.map((c) => c.length)) * (h + gy) - gy;
  return { ...a, pos, width: Math.max(width, 320), height };
}
const avg = (n, row) => (n.blockers.length ? n.blockers.reduce((s, b) => s + (row.get(b.id) ?? 0), 0) / n.blockers.length : 0);

// "T-0007 cannot continue: it is waiting for T-0004 (Neo, In progress) and ..." for every task that is held up or stuck.
export function sentences(nodes, edges) {
  const a = analyse(nodes, edges), out = [];
  const who = (n) => `${n.code} ${n.title}${n.assignee || n.status ? ` (${[n.assignee, LABEL[n.status]].filter(Boolean).join(', ')})` : ''}`;
  for (const n of a.byId.values()) {
    if (n.state !== 'waiting' && n.state !== 'blocked') continue;
    const parts = n.waitingOn.map((b) => { const x = a.byId.get(b.id); return b.kind === 'subtask' ? `its subtask ${who(x)}` : who(x); });
    const text = parts.length ? `${n.code} ${n.title} cannot continue yet. It is waiting for ${parts.length === 1 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1)}.` : `${n.code} ${n.title} is stuck.${n.help?.why ? ' ' + n.help.why : ''}`;
    out.push({ id: n.id, state: n.state, text, steps: n.help?.steps || [] });
  }
  return out;
}
