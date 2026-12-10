// Step-by-step guides on the item itself. A "Guide" chip on a connection or device: hover (or focus) shows a short preview,
// click opens the whole guide in a panel that slides in from the right. The guides are Apiary's own docs/connections pages,
// served by Apiary, so they work offline and always match the version you run. Built with DOM nodes only, never innerHTML.

const NS = 'http://www.w3.org/2000/svg';
const ICONS = {
  book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
  x: 'M18 6L6 18 M6 6l12 12',
  ext: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6 M15 3h6v6 M10 14L21 3',
  copy: 'M20 9h-9a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2v-9a2 2 0 0 0-2-2z M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
  tip: 'M9 18h6 M10 22h4 M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z',
};
function ico(name, size = 16) {
  const s = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  for (const d of ICONS[name].split(/ (?=M)/)) { const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p); }
  return s;
}
function el(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat(Infinity)) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(String(k)));
  return e;
}

const DOCS = 'https://aber-28.gitbook.io/aber-28-docs/';
const cache = new Map();
export async function loadGuide(name) {
  if (!cache.has(name)) cache.set(name, fetch(`/api/guides/${encodeURIComponent(name)}`).then(async (r) => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'The guide could not be loaded'); return j; }).catch((e) => { cache.delete(name); throw e; }));
  return cache.get(name);
}

// ---- a small Markdown reader, enough for the guides: headings, nested lists, quotes, tables, code, links ----
function inline(str, onGuide) {
  const out = []; let last = 0;
  const re = /`([^`]+)`|\*\*([^*]+)\*\*|\*([^*\s][^*]*)\*|\[([^\]]+)\]\(([^)\s]+)\)/g;
  for (const m of String(str).matchAll(re)) {
    if (m.index > last) out.push(str.slice(last, m.index));
    if (m[1] !== undefined) out.push(el('code', {}, m[1]));
    else if (m[2] !== undefined) out.push(el('strong', {}, ...inline(m[2], onGuide)));
    else if (m[3] !== undefined) out.push(el('em', {}, ...inline(m[3], onGuide)));
    else out.push(link(m[4], m[5], onGuide));
    last = m.index + m[0].length;
  }
  if (last < str.length) out.push(str.slice(last));
  return out;
}
function link(text, href, onGuide) {
  const local = /^(?!https?:|mailto:)([\w./-]+)\.md(#[\w-]+)?$/i.exec(href);
  if (local && /^[a-z0-9-]+$/.test(local[1])) return el('a', { href: '#', class: 'g-link', onclick: (e) => { e.preventDefault(); onGuide(local[1]); } }, text);   // another guide: opens here
  if (local) return el('a', { href: DOCS + local[1].replace(/^(\.\.\/|\.\/)+/, '') + (local[2] || ''), target: '_blank', rel: 'noopener noreferrer' }, text, ico('ext', 12));   // the rest of the docs
  if (!/^(https?:|mailto:)/i.test(href)) return el('span', {}, text);
  return el('a', { href, target: '_blank', rel: 'noopener noreferrer' }, text, ico('ext', 12));
}
export function renderGuide(md, onGuide = () => {}) {
  const lines = String(md).replace(/\r\n/g, '\n').split('\n'), root = el('div', { class: 'g-body' }), toc = [];
  let i = 0;
  const isList = (l) => /^\s*([-*]|\d+[.)])\s+/.test(l);
  const list = (indent) => {   // a list and anything nested deeper under its items
    const ordered = /^\s*\d+[.)]\s/.test(lines[i]), node = el(ordered ? 'ol' : 'ul', { class: ordered ? 'g-steps' : '' });
    while (i < lines.length && isList(lines[i]) && lines[i].search(/\S/) === indent) {
      const li = el('li', {}, ...inline(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''), onGuide)); i++;
      while (i < lines.length && lines[i].trim() && !isList(lines[i]) && lines[i].search(/\S/) > indent) li.append(' ', ...inline(lines[i++].trim(), onGuide));
      if (i < lines.length && isList(lines[i]) && lines[i].search(/\S/) > indent) li.append(list(lines[i].search(/\S/)));
      node.append(li);
      while (i < lines.length && !lines[i].trim() && i + 1 < lines.length && isList(lines[i + 1]) && lines[i + 1].search(/\S/) >= indent) i++;   // a blank line inside the list
    }
    return node;
  };
  while (i < lines.length) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; const code = buf.join('\n'); root.append(el('div', { class: 'g-code' }, el('pre', {}, el('code', {}, code)), el('button', { type: 'button', class: 'g-copy', 'aria-label': 'Copy', title: 'Copy', onclick: (e) => { navigator.clipboard?.writeText(code); const b = e.currentTarget; b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 1200); } }, ico('copy', 14)))); continue; }
    const hm = /^(#{1,4})\s+(.+)$/.exec(l);
    if (hm) { i++; if (hm[1].length === 1) continue; const id = 'g-' + hm[2].toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); if (hm[1].length === 2) toc.push({ id, text: hm[2].replace(/^Step \d+:\s*/i, '') , step: /^Step (\d+)/i.exec(hm[2])?.[1] }); root.append(el(`h${Math.min(hm[1].length + 1, 5)}`, { id }, ...inline(hm[2], onGuide))); continue; }
    if (/^\s*>/.test(l)) { const buf = []; while (i < lines.length && /^\s*>/.test(lines[i])) buf.push(lines[i++].replace(/^\s*>\s?/, '')); const t = buf.join(' ').trim(), tip = /^tip:/i.test(t); root.append(el('blockquote', { class: tip ? 'g-tip' : '' }, tip ? ico('tip', 16) : null, el('div', {}, ...inline(tip ? t.replace(/^tip:\s*/i, '') : t, onGuide)))); continue; }
    if (/^\s*\|/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const body = rows.filter((r, k) => k !== 1 || !/^[\s|:-]+$/.test(r));
      root.append(el('div', { class: 'g-table' }, el('table', {}, el('thead', {}, el('tr', {}, cells(body[0]).map((c) => el('th', {}, ...inline(c, onGuide))))), el('tbody', {}, body.slice(1).map((r) => el('tr', {}, cells(r).map((c) => el('td', {}, ...inline(c, onGuide)))))))));
      continue;
    }
    if (isList(l)) { root.append(list(l.search(/\S/))); continue; }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*>|\s*\|)/.test(lines[i]) && !isList(lines[i])) buf.push(lines[i++].trim());
    root.append(el('p', {}, ...inline(buf.join(' '), onGuide)));
  }
  return { body: root, toc };
}

// ---- the panel ----
let panel = null, lastFocus = null;
function close() {
  if (!panel) return;
  const p = panel; panel = null; p.classList.remove('open');
  document.removeEventListener('keydown', onKey, true);
  setTimeout(() => p.remove(), matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 260);
  lastFocus?.focus?.();
}
function onKey(e) {
  if (e.key === 'Escape') { e.stopPropagation(); close(); }
  if (e.key === 'Tab' && panel) {   // keep the keyboard inside the panel while it is open
    const f = [...panel.querySelectorAll('a[href],button,[tabindex="0"]')].filter((x) => x.offsetParent); if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) { e.preventDefault(); f[0].focus(); }
  }
}
export async function openGuide(name) {
  hidePeek();
  if (!panel) lastFocus = document.activeElement;
  panel?.remove();
  const scroll = el('div', { class: 'g-scroll', tabindex: '0' }, el('div', { class: 'g-loading' }, el('span'), el('span'), el('span')));
  const title = el('h2', { id: 'g-title' }, 'Guide');
  const p = el('div', { class: 'g-wrap', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'g-title' },
    el('div', { class: 'g-backdrop', onclick: close }),
    el('aside', { class: 'g-panel' },
      el('header', { class: 'g-head' }, el('span', { class: 'g-badge' }, ico('book', 18)), el('div', { class: 'g-titles' }, el('small', {}, 'Step-by-step guide'), title), el('button', { type: 'button', class: 'g-close', 'aria-label': 'Close the guide', title: 'Close (Esc)', onclick: close }, ico('x', 18))),
      scroll));
  panel = p; document.body.append(p);
  document.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => { p.classList.add('open'); p.querySelector('.g-close').focus(); });
  try {
    const g = await loadGuide(name); if (panel !== p) return;
    title.textContent = g.title;
    const { body, toc } = renderGuide(g.text, openGuide);
    const nav = toc.length > 1 ? el('nav', { class: 'g-toc', 'aria-label': 'In this guide' }, toc.map((t) => el('a', { href: '#', onclick: (e) => { e.preventDefault(); body.querySelector('#' + CSS.escape(t.id))?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }); } }, t.step ? el('b', {}, t.step) : null, t.text))) : null;
    scroll.replaceChildren(...[nav, body].filter(Boolean));
    scroll.scrollTop = 0;
  } catch (e) { if (panel === p) scroll.replaceChildren(el('p', { class: 'g-error' }, e.message)); }
}

// ---- the hover preview ----
let peek = null, peekTimer = 0, hideTimer = 0;
function hidePeek() { clearTimeout(peekTimer); clearTimeout(hideTimer); if (peek) { const x = peek; peek = null; x.classList.remove('open'); setTimeout(() => x.remove(), 160); } }
async function showPeek(anchor, name) {
  hidePeek();
  const box = el('div', { class: 'g-peek', role: 'tooltip', onmouseenter: () => clearTimeout(hideTimer), onmouseleave: () => { hideTimer = setTimeout(hidePeek, 200); } }, el('div', { class: 'g-loading' }, el('span'), el('span'), el('span')));
  peek = box; document.body.append(box);
  const place = () => { const r = anchor.getBoundingClientRect(), w = box.offsetWidth, hgt = box.offsetHeight; let x = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8), y = r.bottom + 8; if (y + hgt > innerHeight - 8) y = Math.max(8, r.top - hgt - 8); box.style.left = x + 'px'; box.style.top = y + 'px'; };
  place(); requestAnimationFrame(() => box.classList.add('open'));
  try {
    const g = await loadGuide(name); if (peek !== box) return;
    const lines = g.text.split('\n'), intro = lines.find((l, k) => k > 0 && l.trim() && !/^[#>|-]/.test(l.trim())) || '';
    const steps = lines.filter((l) => /^##\s+Step\s+\d+/i.test(l)).map((l) => l.replace(/^##\s+Step\s+\d+:\s*/i, ''));
    const need = (/^\*\*You need:\*\*\s*(.+)$/m.exec(g.text) || [])[1];
    box.replaceChildren(
      el('div', { class: 'g-peek-head' }, ico('book', 15), el('b', {}, g.title)),
      el('p', {}, ...inline(intro.replace(/\s+/g, ' ').slice(0, 220) + (intro.length > 220 ? '…' : ''), () => {})),
      need ? el('p', { class: 'g-need' }, el('b', {}, 'You need: '), ...inline(need, () => {})) : null,
      steps.length ? el('ol', { class: 'g-peek-steps' }, steps.map((s) => el('li', {}, s))) : null,
      el('small', {}, 'Click Guide to read it all'));
    place();
  } catch (e) { if (peek === box) box.replaceChildren(el('small', {}, e.message)); }
}

// The chip itself. Hover or keyboard focus shows the preview (only where there is a real mouse); click or Enter opens the panel.
export function guideChip(name, { label = 'Guide', compact = false } = {}) {
  const fine = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const b = el('button', { type: 'button', class: 'guide-chip' + (compact ? ' compact' : ''), 'aria-label': `Open the step-by-step guide`, 'data-guide': name,
    onclick: (e) => { e.preventDefault(); e.stopPropagation(); openGuide(name); },
    onmouseenter: () => { if (!fine) return; clearTimeout(hideTimer); clearTimeout(peekTimer); peekTimer = setTimeout(() => showPeek(b, name), 280); },
    onmouseleave: () => { clearTimeout(peekTimer); hideTimer = setTimeout(hidePeek, 200); },
    onfocus: () => { if (fine) peekTimer = setTimeout(() => showPeek(b, name), 400); },
    onblur: () => { clearTimeout(peekTimer); hideTimer = setTimeout(hidePeek, 150); },
  }, ico('book', 14), compact ? null : el('span', {}, label));
  return b;
}
