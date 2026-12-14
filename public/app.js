import { maintenancePanel } from './maintenance.js';
import { vmRequestPage } from './proxmox-vm.js';
import { boardTasks, taskState, GROUPS, GROUP_LABEL, MOVE } from './state.js';
import { managedTaskPanel } from './managed-task.js';
import { infraMap as buildInfraMap } from './map.js';
import { quickFor, questionFor } from './needs.js';
import { layout, LABEL as DEP_LABEL } from './depgraph.js';
import { guideChip } from './guide.js';
// Apiary web UI: vanilla JS, no build step. All text is inserted with textContent (never innerHTML),
// so agent output can never inject markup.
const S = { agents: [], providers: [], limits: {}, defs: [], approvals: [], approvalsDefault: true, onboardingDone: true, defaultProvider: '', conns: null, msgs: {}, msgsMore: {}, logs: {}, stream: {}, activity: {}, sel: null, tab: 'chat', open: {}, version: '' };
const hireDrafts = new Map();
const $ = (s) => document.querySelector(s);
const view = $('#view');
let page = null; // { update?() } for the current route
let ACTIVE_ATTACH = null; // Files pasted outside the composer go to the visible attach control.

const ICON = {
  home: 'M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  shield: 'M12 2l8 3v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5z M9 12l2 2 4-4',
  infra: 'M2 4h20v6H2z M2 14h20v6H2z M6 7h.01 M6 17h.01',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  agents: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M23 21v-2a4 4 0 0 0-3-3.87 M16 3.13a4 4 0 0 1 0 7.75',
  link: 'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71 M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  sliders: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
  sun: 'M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z M12 1v2 M12 21v2 M4.22 4.22l1.42 1.42 M18.36 18.36l1.42 1.42 M1 12h2 M21 12h2 M4.22 19.78l1.42-1.42 M18.36 5.64l1.42-1.42',
  moon: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z',
  plus: 'M12 5v14 M5 12h14', chev: 'M6 9l6 6 6-6',
};
// replaceChildren would print "null" for empty slots (conditional pieces); drop them instead.
const _replaceChildren = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...kids) { return _replaceChildren.apply(this, kids.flat().filter((k) => k != null && k !== false)); };
const NS = 'http://www.w3.org/2000/svg';
function svg(d, size = 20, sw = 1.8) {
  const s = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': sw, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) s.setAttribute(k, v);
  const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); s.append(p);
  return s;
}
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value') el.value = v;
    else if (k === 'checked' || k === 'disabled' || k === 'selected') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return el;
}
// Numbers on a page count up from zero the first time it opens (skipped when the system asks for less motion).
const lessMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(root) {
  if (lessMotion()) return;
  for (const el of root.querySelectorAll('[data-count]')) {
    const end = Number(el.dataset.count); if (!Number.isFinite(end) || end <= 0) continue;
    const t0 = performance.now(), dur = Math.min(900, 300 + end * 40);
    const step = (t) => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = String(Math.round(end * e)); if (k < 1 && el.isConnected) requestAnimationFrame(step); };
    el.textContent = '0'; requestAnimationFrame(step);
  }
}
let toastT;
function toast(msg, err = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'toast show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = 'toast'), err ? 6000 : 2500);
}
async function api(path, method = 'GET', body, options = {}) {
  const r = await fetch(path, { method, signal: options.signal, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && j.error === 'Sign in required') { location.replace('/login'); throw new Error('Signed out. Opening the sign-in page…'); }
  if (!r.ok) throw new Error(j.error || `Request failed (${r.status})`);
  return j;
}
const guard = (fn) => async (...a) => { try { await fn(...a); } catch (e) { toast(e.message, true); } };
// A secret is never typed into the browser's plain prompt (it shows the text). This dialog hides it.
// For a private key you can choose the key file instead of pasting it, so it is never displayed at all.
const askSecret = (title, label, { key = false } = {}) => new Promise((resolve) => {
  const inp = key ? h('textarea', { rows: '5', class: 'masked', spellcheck: 'false', autocomplete: 'off', 'aria-label': label }) : h('input', { type: 'password', autocomplete: 'new-password', spellcheck: 'false', 'aria-label': label });
  const file = key ? h('input', { type: 'file', 'aria-label': 'Choose the private key file', onchange: async (e) => { const f = e.target.files[0]; if (f) inp.value = await f.text(); } }) : null;
  const show = h('input', { type: 'checkbox', onchange: () => { if (key) inp.classList.toggle('masked', !show.checked); else inp.type = show.checked ? 'text' : 'password'; } });
  const ok = h('button', { class: 'btn primary', type: 'submit', value: 'ok' }, 'Save');
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, title), key ? h('label', { class: 'f' }, 'Choose the key file (best)', file) : null, h('label', { class: 'f' }, key ? 'or paste the key' : label, inp), h('label', { class: 'check' }, show, ' Show what I type'), h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'submit', value: 'cancel' }, 'Cancel'), ok)));
  dlg.addEventListener('close', () => { const v = dlg.returnValue === 'ok' ? inp.value : null; inp.value = ''; dlg.remove(); resolve(v || null); });
  document.body.append(dlg); dlg.showModal(); (key ? file : inp).focus();
});
// Copies text. The clipboard API only works on secure pages (https or localhost), and Apiary is often opened over
// plain http on the local network, so there is a fallback that uses a hidden text box.
const copy = async (text) => {
  const value = String(text ?? '');
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(value); toast('Copied'); return; } } catch { /* use the fallback */ }
  const ta = document.createElement('textarea');
  ta.value = value; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.top = '0'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.focus(); ta.select(); ta.setSelectionRange(0, value.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  if (ok) toast('Copied'); else toast('Could not copy. Select the text and press Ctrl+C.', true);
};
const cmdBox = (text) => h('div', { class: 'cmd mono' }, h('code', {}, text), h('button', { type: 'button', onclick: () => copy(text) }, 'Copy'));
const ago = (ts) => { const s = (Date.now() - ts) / 1000; return s < 60 ? 'just now' : s < 3600 ? `${Math.floor(s / 60)} min ago` : s < 86400 ? `${Math.floor(s / 3600)} h ago` : `${Math.floor(s / 86400)} d ago`; };
const STATUS = { retired: ['', 'Retired'], idle: ['ok', 'Available'], working: ['work', 'Working'], waiting: ['info', 'Waiting for team'], error: ['err', 'Error'] };
const STAGES = { building: ['Building', 'Being made for the first time', 'work'], maintenance: ['Maintenance', 'Finished. Fixes, security updates and small changes', 'ok'], closed: ['Closed', 'Finished for good. Kept, but not worked on', ''] };
const stageOf = (a) => a.stage || 'building';
const stagePill = (a) => h('span', { class: 'pill ' + STAGES[stageOf(a)][2], title: STAGES[stageOf(a)][1] }, STAGES[stageOf(a)][0]);
const pill = (status) => { const [c, t] = STATUS[status] || ['', status]; return h('span', { class: 'pill ' + c }, t); };
const PNAME = { claude: 'Claude', codex: 'Codex', mock: 'Mock' };
// The model an agent runs on; empty means the AI's own default.
const modelOf = (a) => a.model || 'Default model';
const pending = () => S.approvals.filter((a) => a.status === 'pending');
const pendingCount = () => pending().length;
function updateBadge() { document.title = pendingCount() ? `(${pendingCount()}) Apiary` : 'Apiary'; }
const leads = () => S.agents.filter((a) => !a.parentId && !a.kind).sort((a, b) => b.createdAt - a.createdAt);
const kidsOf = (id) => S.agents.filter((a) => a.parentId === id).sort((a, b) => a.createdAt - b.createdAt);
const rootOf = (a) => { while (a.parentId) a = S.agents.find((x) => x.id === a.parentId) || { id: null }; return a; };

// ---------- theme ----------
const PALETTE_ICON = 'M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.9 1.5-1.9-.3-1 .3-2.1 1.4-2.1H17a4 4 0 0 0 4-4c0-5-4-10-9-10z M7.5 11h.01 M10 7.5h.01 M14.5 7.5h.01 M17 11h.01';
function applyTheme(id) {
  const t = window.apiaryTheme.apply(id);
  const b = $('#theme'); b.replaceChildren(svg(PALETTE_ICON));
  const label = `Theme: ${t.name}. Choose a theme`;
  b.setAttribute('aria-label', label); b.title = label; b.setAttribute('aria-haspopup', 'menu');
}
function themeMenu() {
  const old = $('#thememenu'); if (old) { old.remove(); return; }
  const cur = window.apiaryTheme.get(), btn = $('#theme'), r = btn.getBoundingClientRect();
  const close = () => { menu.remove(); document.removeEventListener('mousedown', away, true); document.removeEventListener('keydown', key, true); btn.focus(); };
  const away = (e) => { if (!menu.contains(e.target) && e.target !== btn && !btn.contains(e.target)) close(); };
  const key = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); return; }
    const items = [...menu.querySelectorAll('button')], i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  };
  const menu = h('div', { id: 'thememenu', role: 'menu', 'aria-label': 'Choose a theme' }, window.apiaryTheme.list.map((t) => h('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(t.id === cur), onclick: () => { applyTheme(t.id); close(); } },
    h('span', { class: 'tsw', 'aria-hidden': 'true' }, t.sw.map((c) => h('i', { style: `background:${c}` }))), h('span', {}, h('b', {}, t.name), h('small', {}, t.note)))));
  document.body.append(menu);
  menu.style.top = `${r.bottom + 8}px`; menu.style.right = `${Math.max(12, innerWidth - r.right)}px`;
  document.addEventListener('mousedown', away, true); document.addEventListener('keydown', key, true);
  (menu.querySelector('[aria-checked=true]') || menu.querySelector('button')).focus();
}
// Over plain http from another device, the access link, API keys and the vault passphrase travel unencrypted.
if (location.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) {
  const live = document.querySelector('.live');
  if (live) { live.hidden = false; live.replaceChildren(h('span', { class: 'dot warn' }), 'Not encrypted. Use only on a network you trust.'); live.title = 'You are connected over plain http. Use an SSH tunnel, Tailscale or an https reverse proxy for anything you do not fully trust.'; }
}

// ---------- "Work in progress" button: hover to see who is doing what, click to go straight to it ----------
const wip = { open: false, items: [], t: 0, close: 0 };
function drawWip() {
  const btn = $('#wip'), menu = $('#wipmenu'); if (!btn) return;
  const n = S.agents.filter((a) => a.status === 'working' || a.status === 'waiting').length;
  $('#wipn').textContent = String(n); $('#wipn').hidden = !n; $('#wipdot').className = 'dot ' + (n ? 'work pulse' : 'ok');
  btn.setAttribute('aria-label', n ? `Work in progress: ${n} ${n === 1 ? 'agent is' : 'agents are'} working` : 'Work in progress: nobody is working right now');
  btn.setAttribute('aria-expanded', String(wip.open)); menu.hidden = !wip.open;
  if (!wip.open) return;
  const go = (href, agentId) => (e) => { e.preventDefault(); if (agentId) S.sel = agentId; wip.open = false; drawWip(); location.hash = href; };
  menu.replaceChildren(wip.items.length ? h('ul', { class: 'wip-list' }, wip.items.map((it) => {
    const chat = it.general ? '#/chat' : `#/project/${it.rootId}`, act = S.activity[it.agentId] || (it.waiting ? 'Waiting for teammates…' : 'Working…');
    return h('li', {}, h('a', { class: 'wip-agent', href: chat, onclick: go(chat, it.agentId) }, h('span', { class: 'dot work pulse' }), h('b', {}, it.agent), it.project ? h('small', {}, ` · ${it.project}`) : null),
      it.task ? h('a', { class: 'wip-task', href: `#/task/${it.task.id}`, onclick: go(`#/task/${it.task.id}`) }, h('b', {}, it.task.code), ' ', clip(it.task.title, 48)) : h('span', { class: 'wip-task none' }, it.general ? 'Answering in the chat' : 'Working in the project chat'),
      h('small', { class: 'wip-act' }, clip(act, 70)));
  })) : h('p', { class: 'hint', style: 'margin:6px 4px' }, 'Nobody is working right now.'), h('div', { class: 'wip-links' }, h('a', { class: 'wip-more', href: '#/activity' }, 'See live activity'), h('a', { class: 'wip-more', href: '#/dependencies', onclick: go('#/dependencies') }, 'Dependencies')));
}
async function loadWip() { try { wip.items = await api('/api/work'); } catch { /* keep the last list */ } drawWip(); }
function wipSoon() { drawWip(); if (wip.open) { clearTimeout(wip.t); wip.t = setTimeout(loadWip, 300); } }
{
  const box = $('#wipbox'), btn = $('#wip');
  const show = () => { clearTimeout(wip.close); if (!wip.open) { wip.open = true; drawWip(); loadWip(); } };
  const hide = (now) => { clearTimeout(wip.close); wip.close = setTimeout(() => { wip.open = false; drawWip(); }, now ? 0 : 250); };
  box.addEventListener('mouseenter', show); box.addEventListener('mouseleave', () => hide());
  btn.addEventListener('click', () => { if (wip.open && wip.pinned) { wip.pinned = false; hide(true); } else { wip.pinned = true; show(); } });
  box.addEventListener('focusout', (e) => { if (!box.contains(e.relatedTarget)) { wip.pinned = false; hide(); } });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && wip.open) { wip.open = false; wip.pinned = false; drawWip(); btn.focus(); } });
  document.addEventListener('click', (e) => { if (wip.open && !box.contains(e.target)) { wip.open = false; wip.pinned = false; drawWip(); } });
}
$('#theme').onclick = themeMenu;
// A "⋯" button that holds the less common actions of a page, so a dangerous one like Delete is never one slip away.
function moreMenu(label, items) {
  const wrap = h('div', { class: 'more-wrap' });
  const close = () => { wrap.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
  const btn = h('button', { class: 'btn icon-only', type: 'button', 'aria-label': label, title: label, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: () => { const o = !wrap.classList.contains('open'); wrap.classList.toggle('open', o); btn.setAttribute('aria-expanded', String(o)); if (o) menu.querySelector('button')?.focus(); } }, svg(P.more, 18, 2));
  const menu = h('div', { class: 'pop more-menu', role: 'menu', onkeydown: (e) => { if (e.key === 'Escape') { close(); btn.focus(); } } }, items.map((it) => h('button', { type: 'button', role: 'menuitem', class: it.danger ? 'danger' : '', title: it.title || null, onclick: (e) => { close(); it.onclick(e); } }, it.icon ? svg(it.icon, 16, 2) : null, it.label)));
  wrap.append(btn, menu);
  return wrap;
}
document.addEventListener('click', (e) => { for (const w of document.querySelectorAll('.more-wrap.open')) if (!w.contains(e.target)) { w.classList.remove('open'); w.querySelector('button').setAttribute('aria-expanded', 'false'); } });
// Small pop-up panels in the top bar: click to open, click outside or press Escape to close.
function popover(boxSel, btnSel, menuSel, onOpen) {
  const box = $(boxSel), btn = $(btnSel), menu = $(menuSel); if (!box) return () => {};
  const set = (open) => { menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
  btn.addEventListener('click', () => { set(menu.hidden); if (!menu.hidden) onOpen?.(); });
  document.addEventListener('click', (e) => { if (!menu.hidden && !box.contains(e.target)) set(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { set(false); btn.focus(); } });
  menu.addEventListener('click', (e) => { if (e.target.closest('a')) set(false); });
  return () => set(false);
}
const closeHelp = popover('#helpbox', '#help', '#helpmenu'), closeSrv = popover('#srvbox', '#srv', '#srvmenu');
const providerSwitchPanel = $('#provider-switch-panel');
const providerSwitch = providerFailoverPanel(providerSwitchPanel);
const closeProviderSwitch = popover('#provider-switch', '#provider-switch-button', '#provider-switch-panel', providerSwitch.open);
addEventListener('hashchange', () => { closeHelp(); closeSrv(); closeProviderSwitch(); if (wip.open) { wip.open = false; wip.pinned = false; drawWip(); } });
$('#menu').onclick = () => $('#side').classList.toggle('open');
// tapping outside the open menu (or pressing Escape) closes it
// A tap inside the menu never closes it. The path is read from the event itself, because tapping a folder redraws the menu and the tapped button is no longer in the page by the time this runs.
document.addEventListener('click', (e) => { const sd = $('#side'), path = e.composedPath ? e.composedPath() : []; if (sd.classList.contains('open') && !path.includes(sd) && !path.some((n) => n.id === 'menu')) sd.classList.remove('open'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#side').classList.remove('open'); });
applyTheme(window.apiaryTheme.get());

// Small icons for the menu's pages and folders (the headings have their own).
const P = {
  alert: 'M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z M12 9v4 M12 17h.01',
  folder: 'M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z', task: 'M9 11l3 3L22 4 M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11',
  ok: 'M22 11.08V12a10 10 0 1 1-5.93-9.14 M22 4L12 14.01l-3-3', buoy: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.93 4.93l4.24 4.24 M14.83 14.83l4.24 4.24 M14.83 9.17l4.24-4.24 M4.93 19.07l4.24-4.24',
  term: 'M4 17l6-6-6-6 M12 19h8', doc: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6 M16 13H8 M16 17H8 M10 9H8', book: 'M4 19.5A2.5 2.5 0 0 1 6.5 17H20 M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z',
  bars: 'M18 20V10 M12 20V4 M6 20v-6', org: 'M3 3h6v6H3z M15 3h6v6h-6z M9 15h6v6H9z M6 9v3h12V9 M12 12v3', cal: 'M3 4h18v18H3z M16 2v4 M8 2v4 M3 10h18', layers: 'M12 2L2 7l10 5 10-5z M2 17l10 5 10-5 M2 12l10 5 10-5',
  userplus: 'M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2 M8.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M20 8v6 M23 11h-6', shuffle: 'M16 3h5v5 M4 20L21 3 M21 16v5h-5 M15 15l6 6 M4 4l5 5',
  db: 'M12 8c4.97 0 9-1.34 9-3s-4.03-3-9-3-9 1.34-9 3 4.03 3 9 3z M21 12c0 1.66-4 3-9 3s-9-1.34-9-3 M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5', branch: 'M6 3v12 M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6z M18 9a9 9 0 0 1-9 9',
  box: 'M16.5 9.4L7.5 4.21 M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z M3.27 6.96L12 12.01l8.73-5.05 M12 22.08V12', map: 'M1 6v16l7-4 8 4 7-4V2l-7 4-8-4z M8 2v16 M16 6v16',
  pulse: 'M22 12h-4l-3 9L9 3l-3 9H2', key: 'M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.78 7.78 5.5 5.5 0 0 1 7.78-7.78zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4', lock: 'M5 11h14v10H5z M7 11V7a5 5 0 0 1 10 0v4',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z', clip: 'M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2 M9 2h6v4H9z M9 12h6 M9 16h6',
  palette: 'M12 2a10 10 0 1 0 0 20 2 2 0 0 0 2-2c0-.5-.2-1-.5-1.4-.3-.4-.5-.8-.5-1.3a2 2 0 0 1 2-2h2.4A4.6 4.6 0 0 0 22 10.6C22 5.8 17.5 2 12 2z', send: 'M22 2L11 13 M22 2l-7 20-4-9-9-4z',
  help: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3 M12 17h.01', save: 'M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2z M17 21v-8H7v8 M7 3v5h8',
  down: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4 M7 10l5 5 5-5 M12 15V3', trash: 'M3 6h18 M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6 M10 11v6 M14 11v6 M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2',
  refresh: 'M23 4v6h-6 M1 20v-6h6 M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15', power: 'M18.36 6.64a9 9 0 1 1-12.73 0 M12 2v10',
  cpu: 'M4 4h16v16H4z M9 9h6v6H9z M9 1v3 M15 1v3 M9 20v3 M15 20v3 M20 9h3 M20 14h3 M1 9h3 M1 14h3', grid: 'M3 3h7v7H3z M14 3h7v7h-7z M14 14h7v7h-7z M3 14h7v7H3z', disk: 'M22 12H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z M6 16h.01 M10 16h.01',
  dot: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z', chat2: 'M12 20.5a8.5 8.5 0 1 0-7.6-4.7L3 21l5.3-1.4A8.5 8.5 0 0 0 12 20.5z M8 12h.01 M12 12h.01 M16 12h.01',
  coffee: 'M18 8h1a4 4 0 0 1 0 8h-1 M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z M6 1v3 M10 1v3 M14 1v3', more: 'M12 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M19 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z M5 13a1 1 0 1 0 0-2 1 1 0 0 0 0 2z',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2 M5.45 5.11L2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z', alert: 'M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z M12 9v4 M12 17h.01',
  zap: 'M13 2L3 14h9l-1 8 10-12h-9z', clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M12 6v6l4 2', search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.35-4.35', server: 'M2 4h20v7H2z M2 13h20v7H2z M6 7.5h.01 M6 16.5h.01',
};
const NAV_ICON = { '#/stuck': P.alert, '#/network-security': P.shield, '#/home': ICON.home, '#/chat': ICON.chat, '#/projects': P.folder, '#/tasks': P.task, '#/dependencies': P.task, '#/approvals': P.ok, '#/tickets': P.buoy, '#/terminal': P.term, '#/project-templates': P.doc, '#/runbooks': P.book, '#/reports': P.bars,
  '#/agents': ICON.agents, '#/organisation': P.org, '#/meetings': P.cal, '#/teams': P.layers, '#/templates': P.userplus, '#/rules': P.shuffle, '#/memory': P.db, '#/repositories': P.branch,
  '#/infrastructure': ICON.infra, '#/library': P.box, '#/infrastructure/map': P.map, '#/health': P.pulse, '#/connections': P.grid, '#/usage': P.bars, '#/connections/claude': P.cpu, '#/connections/codex': P.cpu, '#/connections/github': ICON.link, '#/repomap': P.branch,
  '#/signin': P.key, '#/secrets': P.lock, '#/policy': ICON.shield, '#/access': P.shield, '#/audit': P.clip, '#/appearance': P.palette, '#/behaviour': P.chat2, '#/telegram': P.send, '#/backups': P.save, '#/transfer': P.down, '#/reset': P.trash, '#/updates': P.refresh, '#/startup': P.power, '#/folders': P.folder, '#/setup': P.help };
const FOLDER_ICON = { reuse: P.layers, library: P.layers, knowledge: P.db, ai: P.cpu, github: P.branch, data: P.disk, system: ICON.sliders };
const navIco = (d) => { const e = svg(d || P.dot, 16, 1.8); e.setAttribute('class', 'nav-ico'); return e; };

// ---------- sidebar ----------
const DOCS_URL = 'https://aber-28.gitbook.io/aber-28-docs/';
// The pages used every day sit at the top of the menu, always visible, one click away.
const DAILY = [['#/home', 'Dashboard'], ['#/chat', 'Chat'], ['#/projects', 'Projects'], ['#/tasks', 'Tasks'], ['#/approvals', 'Approvals'], ['#/stuck', "What's stuck"]];
// A menu entry is [href, label] or { id, label, items: [...] } (a folder; folders can hold folders).
const NAV = [
  { id: 'workspace', label: 'Workspace', icon: P.layers, items: [['#/dependencies', 'Dependencies'], ['#/tickets', 'Support tickets'], ['#/terminal', 'Terminal sessions'],
    { id: 'reuse', label: 'Plan and reuse', items: [['#/project-templates', 'Project templates'], ['#/runbooks', 'Runbooks'], ['#/reports', 'Weekly report']] }] },
  { id: 'agents', label: 'Agents', icon: ICON.agents, items: [['#/agents', 'All agents'], ['#/organisation', 'Organisation'], ['#/meetings', 'Team meetings'],
    { id: 'library', label: 'Templates', items: [['#/teams', 'Teams'], ['#/templates', 'Saved agents'], ['#/rules', 'Delegation rules']] },
    { id: 'knowledge', label: 'Knowledge', items: [['#/memory', 'Memory'], ['#/repositories', 'Repositories']] }] },
  { id: 'infra', label: 'Infrastructure', icon: ICON.infra, items: [['#/infrastructure', 'Devices'], ['#/library', 'Library'], ['#/infrastructure/map', 'Map'], ['#/health', 'Health'], ['#/network-security', 'Network security']] },
];
const navLeaves = (items) => items.flatMap((it) => (Array.isArray(it) ? [it] : navLeaves(it.items)));
// Everything you set up once lives in one Settings area: a single menu entry, and a list of its pages down the side of the page.
const SETTINGS = [
  { id: 'general', label: 'General', items: [['#/appearance', 'Appearance'], ['#/behaviour', 'Agent behaviour'], ['#/telegram', 'Telegram'], ['#/setup', 'Setup guide']] },
  { id: 'connections', label: 'Connections', items: [['#/connections', 'Overview'], ['#/connections/claude', 'Claude Code'], ['#/connections/codex', 'Codex'], ['#/connections/github', 'GitHub'], ['#/repomap', 'GitHub repository map'], ['#/usage', 'Usage']] },
  { id: 'security', label: 'Security', items: [['#/signin', 'Sign-in'], ['#/secrets', 'Secrets vault'], ['#/policy', 'Approval rules'], ['#/access', 'Access and safety'], ['#/audit', 'Audit log']] },
  { id: 'data', label: 'Data', items: [['#/backups', 'Backups'], ['#/transfer', 'Export and import'], ['#/reset', 'Factory reset']] },
  { id: 'system', label: 'System', items: [['#/updates', 'Updates'], ['#/startup', 'Startup'], ['#/folders', 'Folders']] },
];
const SETTINGS_PAGES = new Set(navLeaves(SETTINGS).map(([href]) => href));
const inSettings = () => SETTINGS_PAGES.has(cur());
// The list of Settings pages shown beside the page while you are in Settings (a row of tabs on phones).
function renderSettingsNav() {
  const nav = $('#setnav'); if (!nav) return;
  const on = inSettings(); nav.hidden = !on; $('#viewwrap')?.classList.toggle('with-setnav', on);
  if (!on) return;
  nav.replaceChildren(h('h2', { class: 'setnav-title' }, svg(ICON.sliders, 18, 2), 'Settings'), ...SETTINGS.map((g) => h('div', { class: 'setnav-group' }, h('h3', {}, g.label),
    g.items.map(([href, label]) => h('a', { href, class: 'setnav-item', 'aria-current': isActive(href) ? 'page' : null }, navIco(NAV_ICON[href]), h('span', {}, label))))));
  nav.querySelector('[aria-current=page]')?.scrollIntoView?.({ block: 'nearest', inline: 'center' });
}
const cur = () => location.hash.replace(/\?.*$/, '') || '#/home';
const isActive = (href) => cur() === href || (href === '#/home' && cur() === '#/') || (href === '#/projects' && cur().startsWith('#/project/'));
function renderSide() {
  const side = $('#side');
  const focusedUsage = side.contains(document.activeElement) && document.activeElement.dataset.usageRefresh;
  const newBtn = h('button', { class: 'btn primary big', onclick: () => openNewProject() }, svg(ICON.plus, 16, 2.2), 'New project');
  const badgeFor = (href) => {
    if (href === '#/approvals' && pendingCount()) return { n: pendingCount(), label: 'waiting' };
    if (href === '#/network-security' && S.netsec?.threats24h) return { n: S.netsec.threats24h, label: 'security alerts today', err: true };
    if (href === '#/stuck' && S.taskCounts?.blocked) return { n: S.taskCounts.blocked, label: 'stuck', err: true };
    if (href === '#/runbooks' && S.runbookDrafts) return { n: S.runbookDrafts, label: 'to review' };
    if (href === '#/health' && S.health?.count) return { n: S.health.count, label: 'warnings', err: S.health.level === 'err' };
    return null;
  };
  const sumBadge = (items) => { const bs = navLeaves(items).map(([href]) => badgeFor(href)).filter(Boolean); return bs.length ? { n: bs.reduce((x, b) => x + b.n, 0), label: 'need attention', err: bs.some((b) => b.err) } : null; };
  const badgeEl = (b) => (b ? h('span', { class: 'badge', style: b.err ? 'background:var(--err)' : '', 'aria-label': `${b.n} ${b.label}` }, b.n) : null);
  S.navOpen ||= {};
  const draw = (items, depth) => items.map((it) => {
    if (Array.isArray(it)) { const [href, label] = it; return h('a', { class: 'nav-item', href, 'aria-current': isActive(href) ? 'page' : null, onclick: () => $('#side').classList.remove('open') }, navIco(NAV_ICON[href]), h('span', { style: 'flex:1' }, label), badgeEl(badgeFor(href))); }
    const has = navLeaves(it.items).some(([href]) => isActive(href)), open = S.navOpen[it.id] === undefined ? has : S.navOpen[it.id];
    return h('div', { class: `nav-group nested${has ? ' has-active' : ''}${open ? '' : ' closed'}${S.justOpened === it.id ? ' opening' : ''}` },
      h('button', { 'aria-expanded': String(open), onclick: () => { S.navOpen[it.id] = !open; S.justOpened = open ? null : it.id; renderSide(); } }, navIco(FOLDER_ICON[it.id] || P.folder), h('span', { style: 'flex:1' }, it.label), open ? null : badgeEl(sumBadge(it.items)), h('span', { class: 'chev' }, svg(ICON.chev, 14, 2))),
      h('div', { class: 'sub' }, draw(it.items, depth + 1)));
  });
  const groups = NAV.map((g) => {
    const has = navLeaves(g.items).some(([href]) => isActive(href));
    const open = S.openGroup === undefined ? has : S.openGroup === g.id;
    return h('div', { class: `nav-group${has ? ' has-active' : ''}${open ? '' : ' closed'}${S.justOpened === g.id ? ' opening' : ''}` },
      h('button', { 'aria-expanded': String(open), onclick: () => { S.openGroup = open ? null : g.id; S.justOpened = open ? null : g.id; renderSide(); } }, svg(g.icon), h('span', { style: 'flex:1' }, g.label), open ? null : badgeEl(sumBadge(g.items)), h('span', { class: 'chev' }, svg(ICON.chev, 16, 2))),
      h('div', { class: 'sub' }, draw(g.items, 1)));
  });
  const conn = (S.conns || []).map(sideConnection);
  const daily = DAILY.map(([href, label]) => h('a', { class: 'nav-item nav-top', href, 'aria-current': isActive(href) ? 'page' : null, onclick: () => $('#side').classList.remove('open') }, svg(NAV_ICON[href], 18), h('span', { style: 'flex:1' }, label), badgeEl(badgeFor(href))));
  side.replaceChildren(
    h('div', { class: 'brand' }, h('img', { class: 'brand-logo', src: '/brand/logo-256.webp', alt: 'Apiary', width: 96, height: 96 })),
    newBtn, h('nav', { 'aria-label': 'Main', class: 'side-nav' }, h('div', { class: 'nav-daily' }, daily), h('div', { class: 'nav-sep', role: 'presentation' }), groups,
      h('a', { class: 'nav-item nav-top nav-settings', href: S.lastSettings || '#/appearance', 'aria-current': inSettings() ? 'page' : null, onclick: () => $('#side').classList.remove('open') }, svg(ICON.sliders, 18), h('span', { style: 'flex:1' }, 'Settings'), badgeEl(S.update?.state === 'ready' ? { n: 1, label: 'update ready' } : null))),
    h('div', { class: 'conn-box' }, h('h4', {}, 'Connections'), conn.length ? conn : h('small', { class: 'hint' }, 'Checking…')),
    h('div', { class: 'side-foot' }, h('a', { class: 'coffee', href: 'https://www.buymeacoffee.com/aber28', target: '_blank', rel: 'noopener noreferrer', title: 'Apiary is free. If it saves you time, a coffee helps keep it going.' }, svg(P.coffee, 16, 2), 'Buy me a coffee')));
  if (focusedUsage) [...side.querySelectorAll('[data-usage-refresh]')].find((button) => button.dataset.usageRefresh === focusedUsage)?.focus({ preventScroll: true });
  S.justOpened = null;
  renderBanner(); renderTabbar();
}
// On phones, the pages used most sit in a bar at the bottom of the screen, one tap away; More opens the full menu.
function renderTabbar() {
  const bar = $('#tabbar'); if (!bar) return;
  const n = pendingCount();
  const tab = (href, label, icon, badge) => h('a', { href, class: 'tab', 'aria-current': isActive(href) || (href === '#/chat' && cur().startsWith('#/project/')) ? 'page' : null }, h('span', { class: 'tab-ico' }, svg(icon, 22, 1.9), badge ? h('span', { class: 'badge', 'aria-label': `${badge} waiting` }, badge) : null), h('span', {}, label));
  bar.replaceChildren(tab('#/home', 'Home', ICON.home), tab('#/chat', 'Chat', ICON.chat), tab('#/tasks', 'Tasks', P.task), tab('#/approvals', 'Approvals', P.ok, n || null),
    h('button', { type: 'button', class: 'tab', 'aria-label': 'Open the full menu', onclick: (e) => { e.stopPropagation(); $('#side').classList.add('open'); } }, h('span', { class: 'tab-ico' }, svg('M4 6h16 M4 12h16 M4 18h16', 22, 1.9)), h('span', {}, 'More')));
}
// A warning that matters everywhere sits in a strip under the top bar, not in the menu.
function renderBanner() {
  const slot = $('#banner'); if (!slot) return;
  const need = S.onboardingDone && S.account && !S.account.exists;
  if (!need) { slot.replaceChildren(); return; }
  if (slot.querySelector('.signin-nag')) return;
  slot.replaceChildren(h('a', { href: '#/signin', class: 'signin-nag', role: 'alert' }, svg(P.lock, 16, 2), h('span', {}, h('b', {}, 'No sign-in yet. '), h('span', { class: 'nag-long' }, 'Anyone who can reach this page can use it.')), h('span', { class: 'nag-go' }, h('span', { class: 'nag-long' }, 'Create one now'), h('span', { class: 'nag-short' }, 'Create one'), ' →')));
}
function navPath(items, label, trail = []) {
  for (const it of items) {
    if (Array.isArray(it)) { if (it[1] === label) return [...trail, it[1]]; }
    else { const r = navPath(it.items, label, [...trail, it.label]); if (r) return r; }
  }
  return null;
}
// The path above each page was removed; pages still call this, so it stays as a no-op.
function crumbs() {}

// ---------- routing ----------
const ROUTES = [
  [/^#\/(home)?$/, () => pageHome()],
  [/^#\/chat$/, () => pageChat()],
  [/^#\/library$/, () => pageLibrary()],
  [/^#\/task\/([\w-]+)$/, (m) => pageTask(m[1])],
  [/^#\/organisation$/, () => { S.nextTab = 'org'; pageChat(); }],
  [/^#\/meetings$/, () => pageMeetings()],
  [/^#\/tasks$/, () => pageTasks()],
  [/^#\/dependencies$/, () => pageDependencies()],
  [/^#\/tickets$/, () => pageTickets()],
  [/^#\/tickets\/([\w-]+)$/, (m) => pageTickets(m[1])],
  [/^#\/repositories$/, () => pageRepos()],
  [/^#\/repomap$/, () => pageRepoMap()],
  [/^#\/usage$/, () => pageUsage()],
  [/^#\/secrets$/, () => pageSecrets()],
  [/^#\/infrastructure$/, () => pageInfra('devices')],
  [/^#\/infrastructure\/map$/, () => pageInfra('map')],
  [/^#\/proxmox\/vm-requests\/([a-f0-9-]+)$/, (m) => {
    crumbs('Infrastructure', 'Create a Proxmox VM');
    vmRequestPage({ h, api, view, id: m[1], connect: async done => {
      const lib = await api('/api/library');
      openLibraryForm(lib.entries.find(entry => entry.id === 'proxmox'), lib.vault, done, { test: false });
    } });
  }],
  [/^#\/signin$/, () => pageSignin()],
  [/^#\/backups$/, () => pageBackups()],
  [/^#\/audit$/, () => pageAudit()],
  [/^#\/health$/, () => pageHealth()],
  [/^#\/runbooks$/, () => pageRunbooks()],
  [/^#\/policy$/, () => pagePolicy()],
  [/^#\/reports$/, () => pageReports()],
  [/^#\/project-templates$/, () => pageProjectTemplates()],
  [/^#\/telegram$/, () => pageTelegram()],
  [/^#\/reset$/, () => pageReset()],
  [/^#\/updates$/, () => pageUpdates()],
  [/^#\/transfer$/, () => pageTransfer()],
  [/^#\/teams$/, () => pageTeams()],
  [/^#\/memory$/, () => pageMemory()],
  [/^#\/activity$/, () => pageActivity()],
  [/^#\/projects$/, () => pageProjects()],
  [/^#\/project\/([\w-]+)$/, (m) => pageProject(m[1])],
  [/^#\/approvals$/, () => pageApprovals()],
  [/^#\/stuck$/, () => pageStuck()],
  [/^#\/network-security$/, () => pageNetSec()],
  [/^#\/terminal$/, () => pageTerminals()],
  [/^#\/agents$/, () => pageAgents()],
  [/^#\/templates$/, () => pageTemplates()],
  [/^#\/rules$/, () => pageRules()],
  [/^#\/connections$/, () => pageConnections()],
  [/^#\/connections\/(claude|codex|github)$/, (m) => pageConnection(m[1])],
  [/^#\/appearance$/, () => pageAppearance()],
  [/^#\/behaviour$/, () => pageBehaviour()],
  [/^#\/startup$/, () => pageStartup()],
  [/^#\/setup$/, () => { pageProjects(); openSetup(); }],
  [/^#\/access$/, () => pageAccess()],
  [/^#\/folders$/, () => pageFolders()],
];
function route() {
  const hash = cur();
  view.className = 'view'; page = null; ACTIVE_ATTACH = null;
  const r = ROUTES.find(([re]) => re.test(hash));
  if (!r) { location.hash = '#/home'; return; }
  S.openGroup = NAV.find((g) => navLeaves(g.items).some(([href]) => isActive(href)))?.id ?? S.openGroup; // only one submenu stays open
  if (SETTINGS_PAGES.has(hash) && hash !== '#/setup') S.lastSettings = hash;
  renderSide(); renderSettingsNav(); renderTabbar();
  view.classList.add('enter'); clearTimeout(route.t); route.t = setTimeout(() => view.classList.remove('enter'), 700);
  r[1](r[0].exec(hash));
}
addEventListener('hashchange', route);

// ---------- live updates ----------
function refreshConns() { return api('/api/connections').then((c) => { S.conns = c; renderSide(); }).catch(() => {}); }
async function loadState() {
  const st = await api('/api/state');
  Object.assign(S, { netsec: st.netsec || {}, taskCounts: st.tasks || {}, checkEvidence: st.checkEvidence, fixFirst: st.fixFirst, previewEnabled: !!st.previewEnabled, agents: st.agents, providers: st.providers, limits: st.limits, recur: st.recur, defs: st.defs, teams: st.teams || [], memory: st.memory || { enabled: true, count: 0 }, approvals: st.approvals || [], reviewWork: st.reviewWork !== false, approvalsDefault: st.approvalsDefault !== false, onboardingDone: st.onboardingDone !== false, orgDone: !!st.orgDone, account: st.account || { exists: false }, defaultProvider: st.defaultProvider || '', version: st.version, meeting: st.meeting || { frequency: 'off' }, autoUpdate: st.autoUpdate !== false, updateCheck: st.updateCheck || 'daily', vault: st.vault || { exists: false, unlocked: false }, update: st.update || null, plainEnglish: st.plainEnglish !== false, imageKeepDays: st.imageKeepDays ?? 30, handover: st.handover !== false, modelAuto: !!st.modelAuto });
  S.health = st.health; S.runbookDrafts = st.runbookDrafts || 0; renderUpdateChip(); renderSignOut();
  const pv = $('#help-preview'); if (pv) pv.hidden = !S.previewEnabled;
  updateBadge();
}
// A live update redraws the page. Where a person is in the middle of typing in a form, wait until they leave the field, so nothing they wrote is wiped.
// Pages built to keep what is typed (the chats, tickets and the task conversation) say so with keepsInput and get every update at once.
let heldEvent = null;
function typingInForm() {
  const a = document.activeElement;
  return !!a && view.contains(a) && ((a.tagName === 'TEXTAREA' || a.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'file', 'range'].includes(a.type)) && String(a.value || '').length > 0);
}
function armRelease() {
  view.addEventListener('focusout', () => setTimeout(() => {
    if (!heldEvent) return;
    if (typingInForm()) { armRelease(); return; }   // moved to another field they are still writing in
    const e = heldEvent; heldEvent = null; page?.update?.(e);
  }, 150), { once: true });
}
function deliverToPage(ev) {
  if (!page?.update) return;
  if (!page.keepsInput && typingInForm()) {
    if (!heldEvent) armRelease();
    heldEvent = ev; return;
  }
  page.update(ev);
}
function connectEvents() {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    const ev = JSON.parse(e.data);
    if (ev.type === 'agent') {
      const i = S.agents.findIndex((a) => a.id === ev.agent.id);
      if (i >= 0) S.agents[i] = ev.agent; else S.agents.push(ev.agent);
      if (ev.agent.status !== 'working') delete S.stream[ev.agent.id];
    } else if (ev.type === 'removed') {
      S.agents = S.agents.filter((a) => a.id !== ev.id);
      if (S.sel === ev.id) S.sel = null;
    } else if (ev.type === 'message') {
      if (!ev.message.room) (S.msgs[ev.agentId] ||= []).push(ev.message);   // work in a task or ticket room is not part of the agent's chat
      if (ev.message.role === 'agent') delete S.stream[ev.agentId];
    } else if (ev.type === 'approval') {
      if (ev.approval.status !== 'pending') hireDrafts.delete(ev.approval.id);
      const i = S.approvals.findIndex((a) => a.id === ev.approval.id);
      if (i >= 0) S.approvals[i] = ev.approval; else S.approvals.unshift(ev.approval);
      updateBadge(); renderSide();
      if (ev.approval.status === 'pending' && document.hidden) try { new Notification('Apiary needs your approval', { body: ev.approval.title }); } catch { /* not allowed */ }
    } else if (ev.type === 'delta') { if (!ev.room) S.stream[ev.agentId] = (S.stream[ev.agentId] || '') + ev.text; }
    else if (ev.type === 'runbook') { S.runbookDrafts = ev.drafts; renderSide(); }
    else if (ev.type === 'health') { S.health = { level: ev.level, count: ev.count }; renderSide(); }
    else if (ev.type === 'activity') S.activity[ev.agentId] = ev.text;
    else if (ev.type === 'log') { (S.logs[ev.agentId] ||= []).push(ev.line); }
    if (['agent', 'removed', 'activity', 'task'].includes(ev.type)) wipSoon();
    if (['agent', 'removed'].includes(ev.type)) renderSide(); else if (ev.type === 'activity') wipSoon();
    if (ev.type === 'approval') toastIfPending(ev.approval);
    if (ev.type === 'provider-failover' && !providerSwitchPanel.hidden) providerSwitch.load();
    deliverToPage(ev);
  };
}

function toastIfPending(a) { if (a.status === 'pending' && !(page && page.shows?.(a))) toast(`Needs your approval: ${a.title}`); }

// ---------- approvals ----------
function diffView(d) {
  const pre = h('pre', { class: 'diff mono', tabindex: '0' });
  for (const line of (d.patch || '').split('\n')) pre.append(h('span', { class: line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'del' : line.startsWith('@@') ? 'hunk' : line.startsWith('diff ') ? 'file' : '' }, line), '\n');
  return h('div', {}, d.stat ? h('pre', { class: 'diffstat mono' }, d.stat) : h('p', { class: 'hint' }, 'No changes.'),
    d.patch ? h('details', {}, h('summary', {}, 'Show the full changes'), pre, d.truncated ? h('p', { class: 'hint' }, 'Only the first part is shown. Review the rest on the branch.') : null) : null);
}
// An agent asked to save a secret it made. The value is typed here and goes straight to the vault; it is not kept on the request.
function newSecretForm(ap, decide) {
  const nm = h('input', { type: 'text', value: ap.secretName || '', maxlength: '80', 'aria-label': 'Secret name' });
  const ty = h('select', { 'aria-label': 'Kind of secret' }, [['login', 'Login (username and password)'], ['token', 'Token or API key'], ['ssh', 'SSH login (server, username, password or key)']].map(([k, t]) => h('option', { value: k, selected: (ap.secretType || 'login') === k }, t)));
  const us = h('input', { type: 'text', value: ap.username || '', placeholder: 'Username (if any)', 'aria-label': 'Username' });
  const ho = h('input', { type: 'text', value: ap.host || '', placeholder: 'Server (SSH logins only)', 'aria-label': 'Server' });
  const po = h('input', { type: 'text', value: '22', inputmode: 'numeric', 'aria-label': 'Port (SSH logins only)' });
  const va = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Password, token or private key', 'aria-label': 'Secret value' });
  const save = guard(async () => {
    if (!va.value) throw new Error('Type the secret value first');
    await api(`/api/approvals/${ap.id}/decide`, 'POST', { decision: 'approve', secret: { name: nm.value, type: ty.value, username: us.value, host: ho.value, port: po.value, value: va.value } });
    va.value = ''; toast(`Saved "${nm.value}" to the vault`);
  });
  return h('div', { class: 'kv', style: 'margin-top:12px;flex-wrap:wrap;gap:8px;align-items:stretch' },
    h('div', { style: 'width:100%;display:grid;gap:6px' }, nm, ty, us, ho, po, va),
    h('button', { class: 'btn primary', onclick: save }, 'Save to the vault'),
    h('button', { class: 'btn danger', onclick: decide('deny') }, 'Deny'));
}
// Recognize requests for a reply in chat, without treating mentions of past approvals as requests.
function asksForDecision(text) {
  const t = String(text || '').trim().slice(-500);
  if (!t) return false;
  return /\?\s*[\u201d"')\]*_]*\s*$/.test(t) || /\b(?:please (?:approve|confirm|choose)|(?:need|awaiting|waiting for) your approval|let me know (?:if|whether|how)|reply (?:with )?(?:yes|no|approve|ok))\b/i.test(t);
}
function approvalCard(ap) {
  const isPending = ap.status === 'pending';
  const hireItems = ap.kind === 'hire' ? ap.items : [];
  let hireDraft = hireDrafts.get(ap.id);
  if (ap.kind === 'hire' && isPending && !hireDraft) {
    hireDraft = { names: hireItems.map((it) => it.name), models: hireItems.map((it) => it.suggestedModel), selected: hireItems.map(() => true), note: '' };
    hireDrafts.set(ap.id, hireDraft);
  }
  const note = h('input', { type: 'text', value: hireDraft?.note, placeholder: 'Optional note to the agent', 'aria-label': 'Note to the agent',
    oninput: hireDraft && ((e) => { hireDraft.note = e.target.value; }) });
  const checks = (ap.items || []).map((it, i) => h('input', { type: 'checkbox', checked: hireDraft?.selected[i] ?? true, 'aria-label': `${ap.kind === 'hire' ? 'Hire' : 'Create'} ${it.name}`, 'data-i': i,
    onchange: hireDraft && ((e) => { hireDraft.selected[i] = e.target.checked; }) }));
  const nameIn = hireItems.map((it, i) => h('input', { type: 'text', value: hireDraft?.names[i] ?? it.name, maxlength: '40', 'aria-label': `Name for the ${it.title || it.role}`,
    oninput: hireDraft && ((e) => { hireDraft.names[i] = e.target.value; }) }));
  const modelIn = hireItems.map((it, i) => {
    if (!it.suggestedModel) return null;
    const model = h('select', { 'aria-label': `AI model for ${it.title || it.name}`, onchange: hireDraft && ((e) => { hireDraft.models[i] = e.target.value; }) },
      h('option', { value: it.suggestedModel }, `Suggested: ${it.suggestedModel}`), h('option', { value: '' }, 'Default model'), (it.modelOptions || []).filter((m) => m !== it.suggestedModel).map((m) => h('option', { value: m }, m)));
    if (hireDraft) model.value = hireDraft.models[i];
    return model;
  });
  // A plan can be edited while you approve it: change a step, give it to someone, remove it or add one.
  const teamNames = () => { const byId = new Map(S.agents.map((a) => [a.id, a])), rootOf = (a) => { let x = a; while (x && x.parentId) x = byId.get(x.parentId); return x; }; return S.agents.filter((a) => rootOf(a)?.id === ap.projectId).map((a) => a.name); };
  const draft = ap.kind === 'plan' ? (ap.phases || []).map((p) => ({ title: p.title, goal: p.goal || '', steps: (p.steps || []).map((t, i) => ({ text: t, owner: (p.owners || [])[i] || '' })) })) : [];
  const planBox = h('ol', { class: 'plan-list' });
  const drawPlan = () => planBox.replaceChildren(...draft.map((p, pi) => h('li', {}, h('b', {}, p.title), p.goal ? ` — ${p.goal}` : '',
    h('ul', { style: 'list-style:none;padding-left:0' }, p.steps.map((st, si) => {
      const who = h('select', { style: 'width:auto;flex:0 0 150px', 'aria-label': `Who does step ${si + 1} of ${p.title}`, onchange: (e) => { st.owner = e.target.value; } }, h('option', { value: '' }, 'The lead'), [...new Set([...teamNames(), st.owner].filter(Boolean))].map((n) => h('option', { value: n, selected: st.owner === n }, n)));
      return h('li', { class: 'kv', style: 'gap:6px;margin:4px 0' }, h('input', { type: 'text', value: st.text, maxlength: '160', style: 'flex:1 1 200px;width:auto;min-width:0', 'aria-label': `Step ${si + 1} of ${p.title}`, oninput: (e) => { st.text = e.target.value; } }), who,
        h('button', { class: 'btn', style: 'flex:0 0 auto', type: 'button', 'aria-label': `Remove step ${si + 1} of ${p.title}`, onclick: () => { p.steps.splice(si, 1); drawPlan(); } }, 'Remove'));
    })), h('button', { class: 'btn', type: 'button', onclick: () => { p.steps.push({ text: '', owner: '' }); drawPlan(); } }, 'Add a step'))));
  if (ap.kind === 'plan' && isPending) drawPlan();
  const planOut = () => draft.map((p) => ({ title: p.title, goal: p.goal, steps: p.steps.filter((x) => x.text.trim()).map((x) => ({ text: x.text.trim(), owner: x.owner })) }));
  const decide = (decision, mode) => guard(async () => {
    const body = { decision, note: note.value };
    if (mode) body.mode = mode;
    if (decision === 'approve' && ap.kind === 'plan') body.phases = planOut();
    if (decision === 'approve' && modelIn.some(Boolean)) { body.models = {}; modelIn.forEach((m, i) => { if (m) body.models[i] = m.value; }); }
    if (decision === 'approve' && checks.length) {
      const only = checks.filter((c) => c.checked).map((c) => Number(c.dataset.i));
      if (!only.length) { toast('Select at least one, or choose Deny', true); return; }
      if (only.length < checks.length) body.only = only;
      if (nameIn.length) body.names = Object.fromEntries(only.map((i) => [i, nameIn[i].value.trim()]));
    }
    await api(`/api/approvals/${ap.id}/decide`, 'POST', body);
  });
  const label = { approved: ['ok', 'Approved'], denied: ['err', 'Denied'], cancelled: ['', 'Cancelled'], expired: ['', 'Expired'], pending: ['work', 'Waiting for you'] }[ap.status];
  return h('section', { class: 'approval' + (isPending ? ' pending' : ''), 'aria-label': ap.title, 'data-ap': ap.id },
    h('div', { class: 'kv', style: 'justify-content:space-between;align-items:flex-start' }, h('b', {}, ap.num ? h('span', { class: 'mono', style: 'font-weight:600;opacity:.7;margin-right:8px' }, `AP-${String(ap.num).padStart(4, '0')}`) : null, ap.title), h('span', { class: 'pill ' + label[0] }, label[1])),
    ap.detail ? rich(ap.detail, 'hint') : null,
    ap.kind === 'plan' ? (isPending ? h('div', {}, planBox, h('p', { class: 'hint' }, 'Edit anything you like, then approve. Every step becomes a task with its own ID, given to the person you choose.')) : h('ol', { class: 'plan-list' }, (ap.phases || []).map((p) => h('li', {}, h('b', {}, p.title), p.goal ? ` — ${p.goal}` : '', p.steps?.length ? h('ul', {}, p.steps.map((t, i) => h('li', {}, t, (p.owners || [])[i] ? ` (${p.owners[i]})` : ''))) : null)))) :
    ap.kind === 'hire' ? h('div', { class: 'items' }, ap.items.map((it, i) => h('label', { class: 'item' }, isPending ? checks[i] : null, h('span', { style: 'flex:1' }, isPending ? nameIn[i] : h('b', {}, ap.names?.[i] ?? it.name), ` · ${it.title ? it.title + ' · ' : ''}${it.departmentLabel}${it.role ? ' · ' + it.role : ''}`, h('span', { class: 'task' }, `Why: ${it.reason || 'not given'}`), it.modelWhy ? h('span', { class: 'task' }, `Model: ${it.modelWhy}`) : null, isPending && modelIn[i] ? modelIn[i] : null, h('small', { class: 'hint', style: 'display:block' }, `Reports to ${it.reportsTo} · ${PNAME[it.provider] || it.provider}`), h('details', {}, h('summary', {}, 'Profile and guardrails (written for you)'), h('pre', { class: 'diffstat mono', style: 'white-space:pre-wrap' }, it.instructions)))))) :
    ap.items ? h('div', { class: 'items' }, ap.items.map((it, i) => h('label', { class: 'item' }, isPending ? checks[i] : null, h('span', {}, h('b', {}, it.name), ` · ${PNAME[it.provider] || it.provider}`, it.role ? ` · ${it.role}` : '', h('div', { class: 'task' }, rich(it.task)))))) : null,
    ap.diff ? diffView(ap.diff) : null,
    isPending && ap.kind === 'newsecret' ? newSecretForm(ap, decide)
    : isPending && ap.kind === 'command' ? h('div', { class: 'kv', style: 'margin-top:12px;flex-wrap:wrap' }, note,
      h('button', { class: 'btn primary', onclick: decide('approve', 'once') }, 'Allow once'),
      ap.canExact ? h('button', { class: 'btn', onclick: decide('approve', 'exact') }, 'Always allow this exact command') : null,
      ap.program ? h('button', { class: 'btn', onclick: decide('approve', 'program') }, `Always allow "${ap.program}" commands`) : null,
      h('button', { class: 'btn', onclick: decide('approve', 'readonly') }, 'Always allow read-only commands'),
      h('button', { class: 'btn', onclick: () => { if (confirm('Allow every command this agent runs, including ones that delete or change things? You can take this back on Approval rules.')) decide('approve', 'agent')(); } }, 'Allow everything for this agent'),
      h('button', { class: 'btn danger', onclick: decide('deny') }, 'Deny'))
    : isPending && ap.kind === 'pickSecret' ? (() => {
      const pick = h('select', { 'aria-label': 'Which secret does it mean' }, h('option', { value: '' }, 'Choose a secret…'), (ap.choices || []).map((c) => h('option', { value: c.id }, c.name)));
      const go = (mode) => guard(async () => { if (!pick.value) { toast('Choose a secret first', true); return; } await api(`/api/approvals/${ap.id}/decide`, 'POST', { decision: 'approve', mode, pick: pick.value, note: note.value }); });
      return h('div', { class: 'kv', style: 'margin-top:12px;flex-wrap:wrap;gap:8px' }, pick, note, h('button', { class: 'btn primary', onclick: go('once') }, 'Allow once'), h('button', { class: 'btn', onclick: go('always') }, 'Always allow'), h('button', { class: 'btn danger', onclick: decide('deny') }, 'Deny'));
    })()
    : isPending && ap.kind === 'secret' ? h('div', { class: 'kv', style: 'margin-top:12px' }, note, h('button', { class: 'btn primary', onclick: decide('approve', 'once') }, 'Allow once'), h('button', { class: 'btn', onclick: decide('approve', 'always') }, 'Allow always'), h('button', { class: 'btn danger', onclick: decide('deny') }, 'Deny'))
    : isPending ? h('div', { class: 'kv', style: 'margin-top:12px' }, note, h('button', { class: 'btn primary', onclick: decide('approve') }, ap.kind === 'plan' ? 'Approve plan' : ap.kind === 'hire' ? 'Approve hiring' : quickFor(ap).buttons[0].label), h('button', { class: 'btn danger', onclick: decide('deny') }, ap.kind === 'stuck' ? 'Give up' : 'Deny'))
      : ap.note ? h('p', { class: 'hint', style: 'margin-top:8px' }, `Your note: ${ap.note}`) : null);
}
// The pinned "Waiting for you" bar: big visible buttons, outside the scrolling conversation, so nothing required can be missed.
function needBar(items, { reply, focusInput, scrollTo } = {}) {
  if (!items.length) return null;
  const rows = items.map((it) => {
    if (it.ap) {
      const q = quickFor(it.ap), go = (body) => guard(async () => { await api(`/api/approvals/${it.ap.id}/decide`, 'POST', body); });
      const show = () => { const c = scrollTo?.(it.ap); if (c) { c.classList.add('flash'); setTimeout(() => c.classList.remove('flash'), 1800); } };
      return h('div', { class: 'need-row' }, h('div', { class: 'need-q' }, h('b', {}, it.ap.title), it.ap.detail ? h('small', {}, String(it.ap.detail).split('\n')[0].slice(0, 140)) : null),
        h('div', { class: 'need-btns', role: 'group', 'aria-label': `Answer: ${it.ap.title}` },
          ...q.buttons.map((b) => h('button', { class: 'btn big' + (b.primary ? ' primary' : b.danger ? ' danger' : ''), onclick: go(b.body) }, b.label)),
          q.review ? h('button', { class: 'btn big primary', onclick: show }, q.label) : h('button', { class: 'btn', onclick: show }, q.more || 'Details…')));
    }
    const { choices, question, context } = it.q;
    return h('div', { class: 'need-row' }, h('div', { class: 'need-q' },
      h('b', {}, `${it.name} is asking you`),
      question ? rich(question, 'need-question') : h('small', {}, 'No question was provided. Ask the agent to clarify.'),
      context ? h('details', {}, h('summary', {}, 'Read the agent’s message'), rich(context, 'need-question')) : null),
      h('div', { class: 'need-btns', role: 'group', 'aria-label': `Answer ${it.name}` },
        ...choices.map((choice) => h('button', { class: 'btn big', onclick: () => reply(choice) }, choice)),
        h('button', { class: `btn big${choices.length ? '' : ' primary'}`, onclick: focusInput }, choices.length ? 'Other…' : 'Reply')));
  });
  return h('section', { class: 'needbar', role: 'region', 'aria-label': 'Waiting for you' },
    h('div', { class: 'need-head' }, h('span', { class: 'need-badge' }, String(items.length)), h('b', {}, items.length === 1 ? 'Waiting for you' : 'Waiting for you, one at a time or all of them')), ...rows);
}
// What a task has to show for itself (files changed, commands run, a written answer), checked before it was closed.
function evidenceBox(ev) {
  const bad = !ev.ok;
  return h('div', { class: 'evidence' + (bad ? ' bad' : '') },
    h('p', { class: 'ev-head' }, svg(bad ? P.alert : P.ok, 15, 2), bad ? (ev.missing?.length ? ' A file it named is missing' : ' Nothing to show for it yet') : ' Evidence it was done'),
    ev.filesCount ? h('p', {}, `${ev.filesCount} file${ev.filesCount === 1 ? '' : 's'} changed: `, h('code', {}, ev.files.slice(0, 6).join(', ')), ev.filesCount > 6 ? ' …' : '') : null,
    ev.commandsCount ? h('details', {}, h('summary', {}, `${ev.commandsCount} command${ev.commandsCount === 1 ? '' : 's'} run`), h('ul', {}, ev.commands.map((c) => h('li', {}, h('code', {}, c))))) : null,
    ev.kind === 'answer' ? h('p', {}, `A written answer of ${ev.words} words.`) : null,
    ev.testsClaimed ? h('p', { class: 'hint' }, 'It says the tests passed (Apiary did not run them).') : null,
    ev.missing?.length ? h('p', {}, 'Not found: ', h('code', {}, ev.missing.join(', '))) : null,
    h('small', { class: 'hint' }, `Checked ${ago(ev.checkedAt)}`));
}

// The UniFi gateway's security log: switch the receiver on, see the last day at a glance, and search the events.
const NET_KIND = { 'threat-blocked': 'Threat blocked', 'threat-detected': 'Threat detected', 'port-scan': 'Port scan', 'connection-blocked': 'Blocked connections', 'admin-login-failed': 'Failed admin sign-ins', 'unknown-client': 'Unknown device', activity: 'Other activity' };
async function pageNetSec() {
  crumbs('Infrastructure', 'Network security');
  view.replaceChildren(h('h1', {}, 'Network security'), h('p', { class: 'hint' }, 'Loading…'));
  let sum = await api('/api/unifi/summary');
  const filt = { range: '24h', kind: '', ip: '' };
  const who = (w) => w?.ip ? h('span', {}, h('code', {}, w.ip), w.name ? h('span', { class: 'hint' }, ` ${w.name}`) : w.inside ? null : h('span', { class: 'hint' }, ' internet')) : h('span', { class: 'hint' }, '—');
  const list = h('div');
  const loadEvents = async () => {
    if (!sum.listening && !sum.stored) { list.replaceChildren(); return; }
    const from = Date.now() - { '1h': 3600e3, '24h': 86400e3, '7d': 7 * 86400e3 }[filt.range];
    const p = new URLSearchParams({ from: String(Math.floor(from)), limit: '100', ...(filt.kind ? { kind: filt.kind } : {}), ...(filt.ip ? { ip: filt.ip } : {}) });
    let ev = []; try { ev = (await api('/api/unifi/security-log?' + p)).events; } catch (e) { list.replaceChildren(h('p', { class: 'hint' }, e.message)); return; }
    list.replaceChildren(ev.length ? h('div', { class: 'net-table' }, h('table', {}, h('thead', {}, h('tr', {}, ['Time', 'What', 'From', 'To', 'Port', 'Level'].map((x) => h('th', {}, x)))),
      h('tbody', {}, ev.map((e) => h('tr', { class: /^threat|port-scan|admin/.test(e.kind) ? 'net-bad' : '' }, h('td', {}, new Date(e.at).toLocaleString()), h('td', {}, e.what, e.sig ? h('small', { class: 'hint', style: 'display:block' }, e.sig) : null), h('td', {}, who(e.from)), h('td', {}, who(e.to)), h('td', {}, e.dpt ? `${e.dpt}${e.proto ? '/' + e.proto : ''}` : '—'), h('td', {}, String(e.severity))))))) : h('div', { class: 'card empty' }, 'No events for this filter.'));
  };
  const draw = () => {
    const c = sum.config || {};
    const status = h('div', { class: 'card net-status' + (sum.listening ? ' on' : '') },
      h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, h('h2', { style: 'margin:0' }, 'Receiver'), guideChip('unifi-security-log')),
      sum.listening ? h('p', {}, svg(P.ok, 15, 2), ` Listening on ${c.bind}:${c.port} for the gateway at ${c.source}. Events are kept ${c.retentionDays} days.`) : h('p', {}, sum.error ? h('span', { style: 'color:var(--err)' }, sum.error) : 'Off. Switch it on to receive the gateway\'s security log.'),
      sum.listening ? h('p', { class: 'hint' }, sum.lastEventAt ? `Last event ${ago(sum.lastEventAt)}. ${sum.stored} stored.` : 'Nothing received yet. Turn on the log export in UniFi (see the Guide).') : null,
      c.fromEnv ? h('p', { class: 'hint' }, 'Set in Apiary\'s service environment (APIARY_UNIFI_LOG_…), so it is changed there, not here.') : setupForm(c));
    const k = sum.last24h || {};
    const tile = (n, label, bad) => h('div', { class: 'stuck-stat' + (bad && n ? ' err' : '') }, h('b', {}, String(n || 0)), h('span', {}, label));
    const tiles = h('div', { class: 'stuck-stats' }, tile(k['threat-blocked'], 'threats blocked', false), tile(k['threat-detected'], 'threats not blocked', true), tile(k['port-scan'], 'port scans', true), tile(k['admin-login-failed'], 'failed admin sign-ins', true), tile(k['connection-blocked'], 'blocked connections'), tile(sum.total24h, 'events in total'));
    const top = sum.topSources?.length ? h('div', { class: 'card' }, h('h2', { style: 'margin-top:0' }, 'Seen most in the last day'), h('ol', {}, sum.topSources.map((s) => h('li', {}, h('a', { href: '#', onclick: (e) => { e.preventDefault(); filt.ip = s.ip; ipIn.value = s.ip; loadEvents(); } }, s.ip), s.name ? ` ${s.name}` : s.inside ? ' (your network)' : ' (internet)', h('span', { class: 'hint' }, ` · ${s.count} event${s.count === 1 ? '' : 's'}`))))) : null;
    const range = h('select', { 'aria-label': 'Period', onchange: () => { filt.range = range.value; loadEvents(); } }, ['1h', '24h', '7d'].map((r) => h('option', { value: r, selected: r === filt.range }, { '1h': 'Last hour', '24h': 'Last day', '7d': 'Last week' }[r])));
    const kind = h('select', { 'aria-label': 'Kind', onchange: () => { filt.kind = kind.value; loadEvents(); } }, h('option', { value: '' }, 'Everything'), h('option', { value: 'threat' }, 'Threats'), ...Object.entries(NET_KIND).filter(([x]) => !x.startsWith('threat')).map(([v, l]) => h('option', { value: v }, l)));
    const ipIn = h('input', { type: 'search', placeholder: 'IP address', 'aria-label': 'Filter by IP address', value: filt.ip, onchange: () => { filt.ip = ipIn.value.trim(); loadEvents(); } });
    const filters = h('div', { class: 'formrow', style: 'margin:18px 0 10px' }, range, kind, ipIn);
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Network security'), h('p', { class: 'sub-title' }, 'Your UniFi gateway sends its security log here. Apiary alerts you (dashboard, support ticket, Telegram) when something looks like an attack, and agents use the log when they troubleshoot the network. Apiary only reads: it never changes the gateway or the firewall.'))),
      status, ...(sum.listening || sum.stored ? [tiles, top, h('h2', {}, 'Events'), filters, list] : []).filter(Boolean));
    loadEvents();
  };
  const setupForm = (c) => {
    const bind = h('select', { 'aria-label': 'Listen on' }, sum.lan.map((a) => h('option', { value: a.address, selected: a.address === c.bind }, `${a.address} (${a.name})`)));
    const source = h('input', { type: 'text', value: c.source || sum.gatewayGuess || '', placeholder: '192.168.1.1', 'aria-label': 'Gateway address' });
    const port = h('input', { type: 'number', value: c.port || 5514, min: '1024', max: '65535', 'aria-label': 'Port' });
    const keep = h('input', { type: 'number', value: c.retentionDays || 7, min: '1', max: '30', 'aria-label': 'Keep for days' });
    const unknown = h('input', { type: 'checkbox', checked: !!c.unknownClients });
    const err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
    const save = async (enabled) => { err.textContent = ''; try { sum = await api('/api/unifi/config', 'PUT', { enabled, bind: bind.value, source: source.value.trim(), port: Number(port.value), retentionDays: Number(keep.value), unknownClients: unknown.checked }); toast(enabled ? (sum.listening ? 'Receiver on' : 'Saved, but it could not start') : 'Receiver off'); draw(); } catch (e) { err.textContent = e.message; } };
    if (!sum.lan.length) return h('p', { class: 'hint' }, 'This computer has no private network address to listen on.');
    return h('details', { class: 'net-setup', open: !sum.listening }, h('summary', {}, sum.listening ? 'Change the settings' : 'Set it up'),
      h('label', { class: 'f' }, 'Listen on (this computer)', bind), h('label', { class: 'f' }, 'Gateway address', source, h('small', {}, 'Only messages from this address are accepted.')),
      h('div', { class: 'formrow' }, h('label', { class: 'f', style: 'flex:1' }, 'Port', port), h('label', { class: 'f', style: 'flex:1' }, 'Keep events (days)', keep)),
      h('label', { class: 'check' }, unknown, h('span', {}, 'Also alert when an unknown device joins the network')), err,
      h('div', { class: 'kv', style: 'margin-top:10px;gap:8px' }, h('button', { class: 'btn primary', onclick: guard(() => save(true)) }, sum.listening ? 'Save and restart' : 'Switch on'), sum.listening ? h('button', { class: 'btn', onclick: guard(() => save(false)) }, 'Switch off') : null));
  };
  draw();
}

// Everything that is stuck, in one place, grouped by cause, with what to do.
async function pageStuck() {
  crumbs('Workspace', "What's stuck");
  view.replaceChildren(h('h1', {}, "What's stuck"), h('p', { class: 'hint' }, 'Loading…'));
  const r = await api('/api/stuck');
  const head = h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, "What's stuck"),
    h('p', { class: 'sub-title' }, 'Every task that is blocked or has stopped moving, grouped by cause, with what to do. Before a task lands here, Apiary retries, tries a different way and, if it is on, lets a specialist try to fix it.')));
  const stat = (n, label, cls = '') => h('div', { class: 'stuck-stat ' + cls }, h('b', {}, String(n)), h('span', {}, label));
  const stats = h('div', { class: 'stuck-stats' }, stat(r.blocked, 'stuck', r.blocked ? 'err' : ''), stat(r.fixing, 'being fixed'), stat(r.quiet, 'not moving'), h('a', { class: 'stuck-stat', href: '#/approvals' }, h('b', {}, String(r.approvals)), h('span', {}, 'approvals waiting')));
  if (!r.total) { view.replaceChildren(head, stats, h('div', { class: 'card empty' }, svg(P.ok, 22, 2), h('p', {}, 'Nothing is stuck. Everything is moving or done.'))); return; }
  const item = (it) => h('div', { class: 'card stuck-item' + (it.state === 'fixing' ? ' fixing' : '') },
    h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' },
      h('a', { href: `#/task/${it.id}`, class: 'stuck-title' }, h('span', { class: 'pill' }, it.code), ' ', it.title),
      h('span', { class: 'pill ' + (it.state === 'blocked' ? 'err' : 'info') }, it.state === 'fixing' ? 'A specialist is fixing it' : it.state === 'quiet' ? 'Not moving' : 'Stuck')),
    h('small', { class: 'hint' }, [it.assignee && `With ${it.assignee}`, it.project && `Project ${it.project}`, `since ${ago(it.since)}`].filter(Boolean).join(' · ')),
    h('p', { style: 'margin:8px 0 4px' }, it.why),
    it.tried?.length || it.fixTried ? h('p', { class: 'hint', style: 'margin:0 0 6px' }, 'Already tried: ', [...(it.tried || []), it.fixTried ? 'a specialist had a go' : ''].filter(Boolean).join('; ')) : null,
    it.state !== 'fixing' && it.steps?.length ? h('ol', { class: 'stuck-steps' }, it.steps.map((x) => h('li', {}, x))) : null,
    h('div', { class: 'kv' }, h('a', { class: 'btn', href: `#/task/${it.id}` }, 'Open the task')));
  view.replaceChildren(head, stats, ...r.groups.flatMap((g) => [h('h2', { class: 'stuck-cause' }, g.cause, h('span', { class: 'badge' }, g.count)), ...g.items.map(item)]));
}

function pageApprovals() {
  crumbs('Workspace', 'Approvals');
  const draw = () => {
    const p = pending(), manual = S.approvals.filter((a) => a.status !== 'pending' && !a.auto), done = manual.filter((a) => !a.archived), old = manual.filter((a) => a.archived); // decisions your rules made on their own are not listed here (the audit log has them)
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Approvals'), h('p', { class: 'sub-title' }, 'Agents ask you before they create sub-agents or merge their work. Nothing is pushed to GitHub until you open a pull request.'))),
      p.length ? p.map(approvalCard) : h('div', { class: 'card empty' }, 'Nothing is waiting for you.'),
      done.length ? h('h2', { style: 'margin-top:28px' }, 'Earlier decisions') : null, ...done.slice(0, 30).map(approvalCard),
      old.length ? h('details', { style: 'margin-top:28px' }, h('summary', {}, h('b', {}, `Archived decisions (${old.length})`), ' · decisions move here after 1 hour'), ...old.slice(0, 100).map(approvalCard)) : null);
  };
  draw(); page = { shows: () => true, update: (ev) => ev.type === 'approval' && draw() };
}
async function openReview(agent) {
  const body = h('div', {}, h('p', { class: 'hint' }, 'Loading…'));
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, `Review changes: ${agent.name}`), body, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary' }, 'Close'))));
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
  try { const d = await api(`/api/agents/${agent.id}/diff`); body.replaceChildren(h('p', { class: 'hint' }, `Compared with ${d.from}`), diffView(d)); }
  catch (e) { body.replaceChildren(h('p', { class: 'hint' }, e.message)); }
}

// ---------- projects ----------
function stagePicker(a) {
  const hint=h('small',{class:'hint',role:'status'});
  const refresh=async()=>{
    if(!S.previewEnabled)return;
    try{
      const {result}=await api('/api/preview/project?project='+encodeURIComponent(a.id));
      if(!result.managed)return;
      hint.textContent=result.ready?'All project tasks independently verified':result.verified+' / '+result.total+' project tasks verified'+(result.unmanaged?' · '+result.unmanaged+' not managed':'')+(result.unverifiedPlanSteps?' · '+result.unverifiedPlanSteps+' unverified plan steps':'');
    }catch{hint.textContent='Project verification unavailable; refresh before completing.';}
  };
  const sel = h('select', { 'aria-label': 'Project stage', class: 'model-pick', onchange: guard(async (e) => {
    const to = e.target.value;
    if (to === 'closed' && !confirm('Close "'+a.name+'"? Nothing is deleted and you can reopen it any time.')) { e.target.value = stageOf(a); return; }
    e.target.disabled=true;
    try {
      const { stage, approval } = await api('/api/projects/'+a.id+'/stage', 'PUT', { stage: to });
      e.target.value = stage;
      toast(approval ? 'Maintenance is waiting for your approval.' : 'Moved to '+STAGES[stage][0]);
    }
    catch(error){e.target.value=stageOf(a);throw error;}
    finally{e.target.disabled=false;refresh();}
  }) }, Object.entries(STAGES).map(([k, [label]]) => h('option', { value: k, selected: stageOf(a) === k }, label)));
  refresh();
  return h('label', { class: 'model-box' }, h('small', {}, 'Stage'), sel,hint);
}
// Who is responsible for a project: the CEO unless you choose someone else.
const isProjectLead = (a) => !a.parentId && !a.kind && !a.member;
function ownerOf(a) { return S.agents.find((x) => !x.retired && (a.ownerId ? x.id === a.ownerId : S.orgDone && x.kind === 'general')); }
function ownerPicker(a) {
  const sel = h('select', { 'aria-label': 'Responsible agent', class: 'model-pick', onchange: guard(async (e) => {
    const agent = e.target.value;
    sel.value = ownerOf(a)?.id || '';
    const result = await api(`/api/projects/${a.id}/owner`, 'PUT', { agent });
    if (result.approval) toast('The project handover is waiting for your approval.');
  }) }, h('option', {}, ownerOf(a)?.name || 'Choose a responsible agent'));
  api('/api/tasks/agents').then((list) => {
    const cur = ownerOf(a)?.id;
    sel.replaceChildren(
      cur ? null : h('option', { value: '', disabled: true, selected: true }, 'Choose a responsible agent'),
      ...list.filter((x) => x.id !== a.id && !S.agents.find((agent) => agent.id === x.id)?.retired).map((x) => h('option', { value: x.id, selected: x.id === cur }, x.label + (x.ceo ? ' (default)' : ''))));
  }).catch(() => {});
  return h('label', { class: 'model-box' }, h('small', {}, 'Responsible'), sel);
}
function projectTrustPicker(a) {
  const owner = ownerOf(a);
  const select = h('select', { 'aria-label': 'Project command approvals', class: 'model-pick', onchange: guard(async (e) => {
    const value = e.target.value;
    try {
      const settings = value === '' ? { inherit: true } : { level: Number(value) };
      const result = await api(`/api/agents/${a.id}/trust`, 'POST', settings);
      a.trust = result.trust;
      toast(result.text);
    } finally { e.target.value = a.trust ?? ''; }
  }) },
  h('option', { value: '', selected: a.trust == null }, owner ? `Inherit from ${owner.name}` : 'Inherit from owner'),
  TRUST_LABELS.map((label, level) => h('option', { value: level, selected: a.trust != null && Number(a.trust) === level }, label)));
  return h('label', { class: 'model-box' }, h('small', {}, 'Command approvals'), select);
}
function pageProjects() {
  crumbs('Workspace', 'Projects');
  const draw = () => {
    const ls = leads();
    view.replaceChildren(
      h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Projects'), h('p', { class: 'sub-title' }, 'Every project is led by your CEO (or whoever you set as Responsible), who hands work to your specialists.')),
        h('button', { class: 'btn primary big', onclick: () => openNewProject() }, svg(ICON.plus, 16, 2.2), 'New project')),
      ls.length ? Object.keys(STAGES).map((k) => { const g = ls.filter((a) => stageOf(a) === k); if (!g.length) return null;
        const grid = h('div', { class: 'grid' }, g.map((a) => h('a', { class: 'card', href: `#/project/${a.id}`, style: 'display:block' },
        h('div', { class: 'kv', style: 'justify-content:space-between' }, h('b', {}, a.name), h('span', { class: 'kv' }, stagePill(a), pill(a.retired ? 'retired' : a.status))),
        h('p', { class: 'hint', style: 'margin:8px 0' }, `${PNAME[a.provider] || a.provider} · ${modelOf(a)} · ${kidsOf(a.id).length} sub-agents`), h('div', { class: 'hint' }, `Responsible: ${ownerOf(a)?.name || 'not set'}`),
        a.git ? h('div', { class: 'mono hint' }, a.git.branch) : h('div', { class: 'hint' }, 'Plain folder'),
        a.plan ? (() => { const st = planStats(a.plan); return h('div', { style: 'margin-top:10px' }, bar(st.pct, `${a.name} progress`), h('small', { class: 'hint' }, `${st.pct}% · ${st.current ? `Phase ${st.index} of ${st.phases}: ${st.current.title}` : 'All phases done'}`)); })() : null,
        h('div', { class: 'hint', style: 'margin-top:6px' }, `Started ${ago(a.createdAt)}`))));
        const head = h('h2', { style: 'margin:22px 0 4px' }, `${STAGES[k][0]} `, h('small', { class: 'hint' }, `(${g.length})`)), hint = h('p', { class: 'hint', style: 'margin:0 0 10px' }, STAGES[k][1]);
        return k === 'closed' ? h('details', { class: 'stage-closed' }, h('summary', {}, head), hint, grid) : h('section', { 'aria-label': STAGES[k][0] }, head, hint, grid); })
        : h('div', { class: 'card empty' }, h('p', {}, 'No projects yet. Describe a goal and your CEO gets started.'), h('button', { class: 'btn primary big', onclick: () => openNewProject() }, 'Start your first project')));
  };
  draw(); page = { update: (ev) => ['agent', 'removed'].includes(ev.type) && draw() };
}

// ---------- project plan: where a big project stands ----------
const PH = { pending: ['', 'Not started'], active: ['work', 'Working'], done: ['ok', 'Done'], blocked: ['err', 'Needs you'] };
function planStats(plan) {
  if (!plan) return null;
  const total = plan.phases.reduce((n, p) => n + p.steps.length, 0) || plan.phases.length;
  const done = plan.phases.reduce((n, p) => n + (p.steps.length ? p.steps.filter((x) => x.done).length : p.status === 'done' ? 1 : 0), 0);
  const cur = plan.phases.find((p) => p.status === 'active' || p.status === 'blocked');
  return { total, done, pct: total ? Math.round((done / total) * 100) : 0, current: cur, index: cur ? plan.phases.indexOf(cur) + 1 : plan.phases.length, phases: plan.phases.length };
}
const bar = (pct, label, tone = 'ok') => h('div', { class: 'ubar big', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct), 'aria-label': label }, h('span', { class: tone, style: `width:${pct}%` }));

// ---------- which model an agent uses: a list that fills itself from the AI it runs on ----------
S.models = {};
function modelPicker(a) {
  if (!a || a.provider === 'mock') return null;
  const list = S.models[a.provider];
  if (!list) { api(`/api/connections/${a.provider}/models`).then((r) => { S.models[a.provider] = r.models || []; page?.redrawHead?.(); }).catch(() => { S.models[a.provider] = []; }); }
  const opts = [...(list || [])]; if (a.model && !opts.some((m) => m.id === a.model)) opts.unshift({ id: a.model, label: a.model });
  const sel = h('select', { class: 'model-pick', 'aria-label': `AI model for ${a.name}`, title: 'Which AI model this agent uses', onchange: guard(async (e) => {
    let v = e.target.value;
    if (v === '__other') { v = (prompt('Type the model name exactly as the provider calls it') || '').trim(); if (!v) { e.target.value = a.model || ''; return; } }
    await api(`/api/agents/${a.id}/model`, 'PUT', { model: v }); toast(v ? `${a.name} now uses ${v}` : `${a.name} now uses the default model`);
  }) }, h('option', { value: '' }, 'Default model'), opts.map((m) => h('option', { value: m.id, selected: m.id === a.model }, m.label || m.id)), h('option', { value: '__other' }, 'Other…'));
  sel.value = a.model || '';
  return h('label', { class: 'model-box' }, h('small', {}, 'Model'), sel);
}

function providerPicker(a) {
  const real = (S.providers || []).filter((p) => p.id !== 'mock');
  if (!a || a.provider === 'mock' || real.length < 1) return null;
  const sel = h('select', { class: 'model-pick', 'aria-label': `AI provider for ${a.name}`, title: 'Which AI runs this agent: change it by hand if the automatic switch does not happen', onchange: guard(async (e) => {
    const v = e.target.value; if (!v || v === a.provider) return;
    try { await api(`/api/agents/${a.id}/provider`, 'PUT', { provider: v }); toast(`${a.name} now runs on ${PNAME[v] || v}`); } catch (err) { e.target.value = a.provider; throw err; }
  }) }, real.map((p) => h('option', { value: p.id, selected: p.id === a.provider }, PNAME[p.id] || p.id)));
  sel.value = a.provider;
  return h('label', { class: 'model-box' }, h('small', {}, 'AI'), sel);
}

async function ensureMsgs(id) {
  if (Object.hasOwn(S.msgsMore, id)) return;
  const p = await api(`/api/agents/${id}/messages?page=1`);
  if (Object.hasOwn(S.msgsMore, id)) return;
  // Live events can arrive before the first history request finishes.
  const loaded = new Set(p.messages.map(message => message.id));
  const live = (S.msgs[id] || []).filter(message => !loaded.has(message.id));
  S.msgs[id] = [...p.messages, ...live].sort((a, b) => a.ts - b.ts);
  S.msgsMore[id] = p.more;
  if (!S.logs[id]) S.logs[id] = await api(`/api/agents/${id}/logs`);
}

function pageProject(leadId, general = false) {
  const lead = S.agents.find((a) => a.id === leadId);
  if (!lead && !pageProject.retried) { pageProject.retried = true; loadState().then(() => { pageProject.retried = false; route(); }).catch(() => { pageProject.retried = false; }); return; }
  if (!lead) { view.replaceChildren(h('div', { class: 'card empty' }, 'This project no longer exists. ', h('a', { href: '#/projects', style: 'text-decoration:underline' }, 'Back to projects'))); crumbs('Workspace', 'Projects'); return; }
  if (general) crumbs('Workspace', 'Chat'); else crumbs('Workspace', 'Projects', lead.name);
  view.className = 'view flush';
  if (!S.sel || rootOf(S.agents.find((a) => a.id === S.sel) || { id: null }).id !== leadId) S.sel = leadId;
  S.tab = S.nextTab || 'chat'; S.nextTab = null;
  const el = { head: h('div', { class: 'chat-head' }), tabs: h('div', { class: 'tabs', role: 'tablist' }), body: h('div', { style: 'flex:1;display:flex;flex-direction:column;min-height:0' }), team: h('aside', { class: 'team', 'aria-label': 'Team' }) };
  view.replaceChildren(h('div', { class: 'ws' }, h('section', { class: 'chat' }, el.head, el.tabs, el.body), el.team));
  let msgsEl, termEl, liveEl, needEl, input;

  const sel = () => S.agents.find((a) => a.id === S.sel) || lead;
  const drawHead = () => {
    const a = sel(), l = S.agents.find((x) => x.id === leadId) || lead;
    const owner = isProjectLead(a) ? ownerOf(a) : null;
    let role = a.role || '';
    if (owner) role = `Led by ${owner.name}`;
    else if (isProjectLead(a) && a.ownerId) role = 'Owner approval needed';
    el.head.replaceChildren(...[
      h('a', { class: 'btn only-small chat-back', href: '#/projects', 'aria-label': 'Back to all projects' }, '‹ All chats'),
      h('div', { class: 't' }, h('h1', {}, a.name), h('div', { class: 'hint' }, `${role} · ${PNAME[a.provider] || a.provider} · ${modelOf(a)}`, a.git ? h('span', { class: 'mono' }, ` · ${a.git.branch}`) : '')),
      !a.parentId && a.plan ? (() => { const st = planStats(a.plan); return h('a', { class: 'chip s-inprogress', href: '#', onclick: (e) => { e.preventDefault(); S.tab = 'plan'; drawTabs(); drawBody(); }, 'aria-label': `Project ${st.pct} percent done. Open the plan` }, `${st.pct}% done`); })() : null,
      pill(a.retired ? 'retired' : a.status),
      h('button', { class: 'btn only-small ch-toggle', 'aria-expanded': String(el.head.classList.contains('more')), onclick: () => { el.head.classList.toggle('more'); drawHead(); } }, el.head.classList.contains('more') ? 'Hide details' : 'Details'),
      h('div', { class: 'ch-more' }, ...[
      providerPicker(a),
      modelPicker(a),
      isProjectLead(a) ? stagePicker(a) : null,
      isProjectLead(a) ? ownerPicker(a) : null,
      isProjectLead(a) ? projectTrustPicker(a) : null,
      a.kind === 'general' || a.title || a.mdFile ? h('button', { class: 'btn', onclick: () => openProfile(a) }, 'Edit profile') : null,
      a.status !== 'idle' ? h('button', { class: 'btn', onclick: guard(() => api(`/api/agents/${a.id}/stop`, 'POST', {})) }, 'Stop') : null,
      a.parentId && !a.kind && !a.retired ? h('button', { class: 'btn', title: 'Hide from routing. Their record and history are kept', onclick: guard(async () => { const why = prompt(`Retire ${a.name}? They stop getting work, and their record is kept. Reason (optional):`); if (why === null) return; await api(`/api/agents/${a.id}/retire`, 'POST', { reason: why }); toast(`${a.name} retired`); }) }, 'Retire') : null,
      a.retired ? h('button', { class: 'btn primary', onclick: guard(async () => { await api(`/api/agents/${a.id}/unretire`, 'POST', {}); toast(`${a.name} restored`); }) }, 'Restore') : null,
      a.git ? h('button', { class: 'btn', onclick: () => openReview(a) }, 'Review changes') : null,
      a.method !== 'api' ? h('button', { class: 'btn', onclick: guard(() => takeOver(a)) }, 'Take over') : null,
      l.git && a.id === l.id ? (l.git.prUrl ? h('a', { class: 'btn', href: l.git.prUrl, target: '_blank', rel: 'noopener' }, 'View pull request') : h('button', { class: 'btn', onclick: () => openPrDialog(l) }, 'Open pull request')) : null,
      a.id === l.id && !general ? moreMenu('More project actions', [
        { label: 'Save as template', icon: P.save, title: 'Keep this goal, plan and team to start similar projects', onclick: () => openSaveTemplate(l) },
        { label: 'Delete project', icon: P.trash, danger: true, onclick: guard(async () => { if (!confirm(`Delete "${a.name}" and its sub-agents for good? To keep everything, set the stage to Closed instead. Git branches are kept.`)) return; await api(`/api/agents/${a.id}`, 'DELETE'); location.hash = '#/projects'; }) }]) : null].filter(Boolean))].filter(Boolean));
  };
  const TABS = { chat: 'Chat', tasks: 'Tasks', plan: 'Plan', org: 'Organisation', files: 'Files', terminal: 'Terminal', maintenance: 'Maintenance' };
  const drawTabs = () => el.tabs.replaceChildren(...(general ? (S.orgDone ? ['chat', 'tasks', 'org'] : ['chat']) : Object.keys(TABS)).map((t) => h('button', { role: 'tab', 'aria-selected': String(S.tab === t), onclick: () => { S.tab = t; drawTabs(); drawBody(); } }, TABS[t])));
  if (general && !S.orgDone) el.tabs.style.display = 'none';
  // The right-hand side of every chat: the team, and the tasks this chat is about, so the conversation can take the middle.
  let sideTasks = [];
  const loadSide = () => api('/api/tasks').then(({ tasks }) => { sideTasks = boardTasks(tasks).filter((t) => (general ? !t.project : t.project === leadId) && t.status !== 'done').slice(0, 10); drawTeam(); }).catch(() => {});
  const drawTeam = () => {
    const hasTeam = !(general && !kidsOf(leadId).length);
    if (!hasTeam && !sideTasks.length) { el.team.style.display = 'none'; return; }
    el.team.style.display = '';
    const node = (a, d) => h('button', { class: 'node', style: `padding-left:${10 + d * 18}px`, 'aria-current': String(a.id === S.sel), onclick: () => { S.sel = a.id; drawAll(); } },
      h('span', { class: 'dot ' + ({ working: 'work pulse', waiting: 'info pulse', error: 'err' }[a.status] || 'ok') }),
      h('span', { class: 'n', title: `${a.name}: ${S.activity[a.id] || `${PNAME[a.provider] || a.provider}${a.role ? ' · ' + a.role : ''}`}` }, h('b', {}, a.name), h('small', {}, S.activity[a.id] || `${PNAME[a.provider] || a.provider}${a.role ? ' · ' + a.role : ''}`)));
    const walk = (a, d) => [node(a, d), ...kidsOf(a.id).flatMap((k) => walk(k, d + 1))];
    const tasks = sideTasks.length ? [h('h3', { style: 'margin-top:14px' }, 'Tasks'), ...sideTasks.map((t) => {
      const wait = (t.dependsOn || []).filter((x) => x.status !== 'done');
      return h('a', { class: 'side-task st-' + t.status, href: `#/task/${t.id}` }, h('b', {}, t.code), ' ', clip(t.title, 38), h('small', {}, [stateOf(t).label, wait.length ? `waiting for ${wait.map((x) => x.code).join(', ')}` : ''].filter(Boolean).join(' · ')));
    }), h('a', { class: 'hint side-deps', href: '#/dependencies', style: 'margin-top:6px' }, 'Dependencies'), h('a', { class: 'side-all', href: '#/tasks' }, `Tasks · ${sideTasks.length}`)] : [];
    el.team.replaceChildren(...(hasTeam ? [h('h3', {}, 'Team'), ...walk(S.agents.find((x) => x.id === leadId) || lead, 0)] : []), ...tasks);
  };
  let forceBottom = false; // after you send something, always show it (and the answer coming in) without scrolling
  const drawMsgs = () => {
    if (!msgsEl) return;
    if (msgsEl.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // don't wipe a note being typed
    const a = sel(), near = forceBottom || msgsEl.scrollHeight - msgsEl.scrollTop - msgsEl.clientHeight < 80;
    refreshTaskIndex();
    const list = groupCommandApprovals(S.msgs[a.id] || []).flatMap((m) => {
      const t = timeOf(m.ts);
      if (m.role === 'system') {
        // "Asked Neo: …", "Told Neo: …" and "Assigned to Neo: …" are handoffs: shown as @Name with their text, from this chat's agent.
        const d = /^(Asked|Told|Assigned to) (.+?): ([\s\S]*)$/.exec(m.text || '');
        if (d && m.agentId) return bubble('them', a.name, colourOf(a.id), t, [h('span', { class: 'cb-mention', style: `color:${colourOf(m.agentId)}` }, `@${d[2]}: `), ...linkify(d[3]), h('small', { class: 'cb-note' }, ` (${d[1].toLowerCase()})`)]);
        return h('div', { class: 'cb-line' + (m.error ? ' error' : '') }, ...linkify(m.text || ''),
          m.vmRequestId ? h('a', { class: 'btn', style: 'margin-left:8px', href: '#/proxmox/vm-requests/' + encodeURIComponent(m.vmRequestId) }, 'Open VM request') : null);
      }
      if (m.role === 'user' && !m.from) return bubble('me', null, null, m.via === 'telegram' ? `${t} · from Telegram` : t, [...linkify(m.text || ''), picStrip(m.images)].filter(Boolean));
      if (m.role === 'user' && m.from) return bubble('them', m.from.name, colourOf(m.from.id), t, [...linkify(m.text || ''), picStrip(m.images)].filter(Boolean));
      if (m.role === 'report') return reportBubbles(m.text, t);
      if (m.narration && m.by) return h('div', { class: 'cb-line narr' }, h('b', { style: `color:${colourOf(m.by.id)}` }, m.by.name), ' ', ...linkify(m.text || ''));
      const who = m.by ? m.by.name : (!a.parentId && !a.kind && !a.member ? ownerOf(a)?.name : null) || a.name;
      return bubble('them', who, colourOf(m.by?.id || a.id), t, linkify(m.text || ''));
    });
    if (S.stream[a.id]) list.push(bubble('them', a.name, colourOf(a.id), '', S.stream[a.id]));
    for (const ap of pending().filter((x) => x.projectId === leadId)) list.push(approvalCard(ap));
    if (!list.length) list.push(h('div', { class: 'empty' }, 'Nothing here yet.'));
    if (S.msgsMore[a.id] && S.msgs[a.id]?.length) list.unshift(h('div', { style: 'text-align:center;margin:6px 0 12px' }, h('button', { class: 'btn', onclick: guard(async () => {
      const first = S.msgs[a.id][0], h0 = msgsEl.scrollHeight, top0 = msgsEl.scrollTop;
      const p = await api(`/api/agents/${a.id}/messages?page=1&before=${first.ts}`); S.msgs[a.id] = [...p.messages, ...S.msgs[a.id]]; S.msgsMore[a.id] = p.more; drawMsgs();
      msgsEl.scrollTop = msgsEl.scrollHeight - h0 + top0;   // stay where you were reading
    }) }, 'Show earlier messages')));
    msgsEl.replaceChildren(...list);
    if (near) msgsEl.scrollTop = msgsEl.scrollHeight;
    if (needEl) {
      const items = pending().filter((x) => x.projectId === leadId).map((ap) => ({ ap }));
      const last = (S.msgs[a.id] || []).findLast((msg) => msg.role === 'agent' || msg.role === 'user');
      const q = items.length || S.stream[a.id] ? null : questionFor(last, a.status === 'idle', asksForDecision);
      if (q) items.push({ q, name: a.name });
      const reply = guard(async (text) => { forceBottom = true; setTimeout(() => { forceBottom = false; }, 4000); await api(`/api/agents/${a.id}/messages`, 'POST', { text }); drawMsgs(); });
      const focusInput = () => { if (input) { input.placeholder = 'Write your reply…'; input.focus(); } };
      const scrollTo = (ap) => { const c = msgsEl.querySelector(`[data-ap="${ap.id}"]`); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); return c; };
      needEl.replaceChildren(...[needBar(items, { reply, focusInput, scrollTo })].filter(Boolean));
    }
    if (liveEl) liveEl.replaceChildren(...(a.status === 'working' || a.status === 'waiting' ? [h('span', { class: 'dot work pulse' }), S.activity[a.id] || (a.status === 'waiting' ? 'Waiting for sub-agents…' : 'Working…')] : []));
  };
  window.__drawChat = drawMsgs;   // lets the task index redraw the chat when it loads
  const drawTerm = () => {
    if (!termEl) return;
    const near = termEl.scrollHeight - termEl.scrollTop - termEl.clientHeight < 80;
    termEl.replaceChildren(...(S.logs[S.sel] || []).flatMap((l) => [h('span', { class: l.startsWith('$') || l.startsWith('──') ? 'c' : l.startsWith('!') ? 'e' : l.startsWith('✔') ? 'o' : '' }, l), '\n']));
    if (!(S.logs[S.sel] || []).length) termEl.textContent = 'No terminal activity yet.';
    if (near) termEl.scrollTop = termEl.scrollHeight;
  };
  // ----- organisation chart -----
  const deptOf = (a) => a.profile?.departmentLabel || (a.department === 'leadership' ? 'Leadership' : a.department ? a.department[0].toUpperCase() + a.department.slice(1) : 'General');
  const drawOrg = () => {
    const l = S.agents.find((x) => x.id === leadId) || lead;
    const members = S.agents.filter((a) => a.member && a.parentId === leadId);
    const boss = (a) => (members.some((m) => m.id === a.reportsTo) ? a.reportsTo : leadId);
    const under = (id) => members.filter((m) => boss(m) === id);
    const card = (a) => h('button', { class: 'org-card', 'aria-label': `${a.name}, ${deptOf(a)}`, title: a.role || deptOf(a), onclick: () => { S.sel = a.id; S.tab = 'chat'; drawAll(); } },
      h('b', {}, a.name), h('small', {}, deptOf(a)));
    const branch = (a) => h('div', { class: 'org-branch' }, card(a), under(a.id).length ? h('div', { class: 'org-sub' }, under(a.id).map(branch)) : null);
    const direct = under(leadId), depts = [...new Set(direct.map(deptOf))];
    const ask = guard(async () => { await api(`/api/agents/${leadId}/messages`, 'POST', { text: 'Look at this project and propose the permanent specialists we need to do it well (use apiary-hire, with a real reason for each). Do not propose anyone we do not need.' }); S.tab = 'chat'; drawTabs(); drawBody(); });
    return h('div', { class: 'org-wrap' },
      pending().filter((x) => x.projectId === leadId && x.kind === 'hire').map(approvalCard),
      h('div', { class: 'org' }, h('div', { class: 'org-top' }, card(l)),
        depts.length ? h('div', { class: 'org-row' }, depts.map((d) => h('div', { class: 'org-col' }, h('h4', {}, d), direct.filter((m) => deptOf(m) === d).map(branch))))
          : h('div', { class: 'card empty' }, h('p', {}, 'No one has been hired yet. The lead suggests hires when the work needs a specialist, with the reason and a ready-made profile for you to approve.'), h('button', { class: 'btn primary', onclick: ask }, 'Ask the lead for a hiring plan'))),
      (() => { const n = S.agents.filter((a) => !a.member && a.parentId && rootOf(a).id === leadId).length; return n ? h('p', { class: 'hint', style: 'text-align:center' }, `${n} temporary helper${n > 1 ? 's' : ''} created for one-off tasks are not shown here.`) : null; })());
  };

  // ----- project files -----
  const fs = { dir: '', file: null };
  const drawFiles = async () => {
    const box = h('div', { class: 'files' });
    el.body.replaceChildren(box);
    const q = (p) => encodeURIComponent(p);
    const crumbBar = () => h('div', { class: 'kv', style: 'flex-wrap:wrap' }, h('button', { class: 'btn', onclick: () => { fs.dir = ''; fs.file = null; drawFiles(); } }, 'Project folder'),
      ...fs.dir.split('/').filter(Boolean).map((part, i, arr) => h('button', { class: 'btn', onclick: () => { fs.dir = arr.slice(0, i + 1).join('/'); fs.file = null; drawFiles(); } }, part)));
    if (fs.file) {
      const f = await api(`/api/agents/${leadId}/file?path=${q(fs.file)}`).catch((e) => ({ error: e.message }));
      const area = h('textarea', { rows: '22', class: 'mono', 'aria-label': 'File contents', style: 'width:100%' }); area.value = f.content ?? '';
      box.replaceChildren(crumbBar(), h('h2', { style: 'margin:14px 0 8px;font-size:14px' }, fs.file),
        f.error ? h('p', { class: 'hint' }, f.error) : f.binary ? h('p', { class: 'hint' }, `This file is not text (${f.size} bytes). Download it to open it.`) : area,
        h('div', { class: 'kv', style: 'margin-top:12px' },
          !f.binary && !f.error ? h('button', { class: 'btn primary', onclick: guard(async () => { await api(`/api/agents/${leadId}/file?path=${q(fs.file)}`, 'PUT', { content: area.value }); toast('Saved'); }) }, 'Save') : null,
          h('a', { class: 'btn', href: `/api/agents/${leadId}/file?path=${q(fs.file)}&raw=1` }, 'Download'),
          h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm(`Delete ${fs.file}?`)) return; await api(`/api/agents/${leadId}/file?path=${q(fs.file)}`, 'DELETE'); fs.file = null; drawFiles(); }) }, 'Delete'),
          h('button', { class: 'btn', onclick: () => { fs.file = null; drawFiles(); } }, 'Back')));
      return;
    }
    let ls; try { ls = await api(`/api/agents/${leadId}/files?path=${q(fs.dir)}`); } catch (e) { box.replaceChildren(crumbBar(), h('p', { class: 'hint' }, e.message)); return; }
    const newDoc = () => {
      const name = h('input', { type: 'text', value: (fs.dir ? fs.dir + '/' : 'documents/') + 'notes.md', 'aria-label': 'File path' }), err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
      const go = h('button', { class: 'btn primary', type: 'button' }, 'Create');
      const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, 'New document'), h('label', { class: 'f' }, 'Path inside the project', name), err, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), go)));
      go.onclick = async () => { try { await api(`/api/agents/${leadId}/file?path=${q(name.value.trim())}`, 'PUT', { content: '' }); fs.file = name.value.trim(); dlg.close(); drawFiles(); } catch (e) { err.textContent = e.message; } };
      document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); name.focus();
    };
    const kb = (n) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`);
    box.replaceChildren(h('div', { class: 'head-row' }, crumbBar(), h('button', { class: 'btn primary', onclick: newDoc }, svg(ICON.plus, 16, 2.2), 'New document')),
      h('p', { class: 'hint' }, 'Documents and data for this project. Agents work in this same folder, so anything saved here is visible to them.'),
      ls.items.length ? h('div', { class: 'filelist' }, ls.items.map((it) => h('button', { class: 'filerow', onclick: () => { if (it.type === 'dir') fs.dir = (fs.dir ? fs.dir + '/' : '') + it.name; else fs.file = (fs.dir ? fs.dir + '/' : '') + it.name; drawFiles(); } }, h('span', { 'aria-hidden': 'true' }, it.type === 'dir' ? '📁' : '📄'), h('b', { style: 'flex:1;text-align:left' }, it.name), h('small', {}, it.type === 'dir' ? '' : kb(it.size)), h('small', {}, ago(it.mtime)))))
        : h('div', { class: 'card empty' }, 'This folder is empty.'));
  };

  let planReview;
  const drawPlan = () => {
    const l = S.agents.find((x) => x.id === leadId) || lead, plan = l.plan, st = planStats(plan);
    const draft = pending().find((ap) => ap.kind === 'plan' && ap.projectId === leadId);
    if (draft) {
      if (planReview?.dataset.ap !== draft.id) planReview = approvalCard(draft);
      return h('div', {}, h('h2', {}, 'Plan'), planReview);
    }
    planReview = null;
    if (!plan && l.status === 'working') return h('div', {}, h('h2', {}, 'Plan'), h('p', { role: 'status' }, 'The lead is working.'));
    const call = guard(async (body) => { await api(`/api/projects/${leadId}/plan`, 'PUT', body); });
    if (!plan) return h('div', {}, h('h2', {}, 'Plan'), h('div', { class: 'card empty' }, h('p', {}, 'No plan yet.'), h('p', { class: 'hint' }, 'Ask the lead for phases and steps, or open Chat to see its latest reply.'),
      h('button', { class: 'btn primary', onclick: guard(async () => { await api(`/api/projects/${leadId}/plan/ask`, 'POST', {}); S.tab = 'chat'; drawTabs(); drawBody(); toast('The lead is making a plan'); }) }, 'Ask the lead to make a plan')));
    return h('div', {}, h('div', { class: 'kv', style: 'justify-content:space-between;align-items:baseline' }, h('h2', { style: 'margin:0' }, 'Plan'), h('b', {}, `${st.pct}% done`)),
      bar(st.pct, 'Project progress', plan.phases.some((p) => p.status === 'blocked') ? 'warn' : 'ok'),
      h('p', { class: 'hint' }, `${st.current ? `Phase ${st.index} of ${st.phases}: ${st.current.title}` : 'All phases are done.'} · ${st.done} of ${st.total} steps finished`), plan.goal ? h('p', {}, h('b', {}, 'Goal: '), plan.goal) : null,
      plan.phases.map((p, i) => { const [tone, label] = PH[p.status] || PH.pending;
        return h('section', { class: 'card phase' + (p.status === 'active' ? ' current' : ''), style: 'margin-bottom:10px', 'aria-label': `Phase ${i + 1}: ${p.title}` },
          h('div', { class: 'kv', style: 'justify-content:space-between' }, h('b', {}, `${i + 1}. ${p.title}`), h('span', { class: 'pill ' + tone }, label)),
          p.goal ? h('p', { class: 'hint', style: 'margin:4px 0 8px' }, p.goal) : null, p.note ? h('p', { class: 'hint', style: 'margin:0 0 8px' }, `Note: ${p.note}`) : null,
          p.steps.map((t, j) => h('label', { class: 'check step' + (t.done ? ' done' : '') }, h('input', { type: 'checkbox', checked: t.done, 'aria-label': t.text, onchange: (e) => call({ phase: i + 1, step: j + 1, done: e.target.checked }) }), ` ${t.text}`, t.owner ? h('small', { class: 'hint' }, ` · ${t.owner}`) : null, t.task ? h('span', {}, ' ', ...linkify(t.task)) : null)),
          h('div', { class: 'kv', style: 'margin-top:8px' }, p.status !== 'done' ? h('button', { class: 'btn', onclick: () => call({ phase: i + 1, status: 'done' }) }, 'Mark phase done') : null, p.status === 'blocked' ? h('button', { class: 'btn', onclick: () => call({ phase: i + 1, status: 'active' }) }, 'Unblock') : p.status !== 'done' ? h('button', { class: 'btn', onclick: () => { const n = prompt('Why is it blocked?') ; if (n !== null) call({ phase: i + 1, status: 'blocked', note: n }); } }, 'Mark blocked') : null));
      }),
      h('div', { class: 'kv' }, h('button', { class: 'btn', onclick: guard(async () => { await api(`/api/projects/${leadId}/plan/ask`, 'POST', { text: prompt('What should change in the plan?') || '' }); S.tab = 'chat'; drawTabs(); drawBody(); }) }, 'Ask the lead to revise it'), h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm('Remove the plan? The work already done is kept.')) return; await api(`/api/projects/${leadId}/plan`, 'DELETE'); }) }, 'Remove plan')));
  };
  // Tasks tab: everything in this project, or, when a team member is selected, everything in that agent's name.
  const drawTasksTab = () => {
    const a = sel(), mine = a.id !== leadId || general, box = h('div', {}, h('p', { class: 'hint' }, 'Loading tasks…'));
    api('/api/tasks').then(({ tasks }) => {
      const list = (mine ? tasks : boardTasks(tasks)).filter((t) => (mine ? t.assignee?.id === a.id : t.project === leadId));
      const groups = [['blocked', 'Needs you'], ['review', 'Needs you: review'], ['inprogress', 'Working'], ['todo', 'Not started'], ['backburner', 'Not started: back burner'], ['done', 'Done']];
      const row = (t) => h('li', { class: 'tcard', style: 'list-style:none;margin:6px 0' }, h('div', { class: 'kv', style: 'gap:8px;flex-wrap:wrap' }, h('span', { class: 'chip mono' }, t.code || ''), h('a', { href: `#/task/${t.id}` }, h('b', {}, t.title)), h('span', { class: `chip s-${t.status}` }, statusWord(t.status)), !mine && t.assignee ? h('small', { class: 'hint' }, t.assignee.name) : null),
        t.status === 'blocked' ? stuckBox(t.help) : null);
      box.replaceChildren(h('h2', {}, mine ? `Tasks for ${a.name}` : 'Tasks in this project'), list.length ? groups.map(([k, n]) => { const g = list.filter((t) => t.status === k); return g.length ? h('div', {}, h('h3', {}, `${n} (${g.length})`), h('ul', { style: 'padding:0;margin:0' }, g.map(row))) : null; }) : h('div', { class: 'card empty' }, mine ? `${a.name} has no tasks yet.` : 'This project has no tasks yet. Tasks the team creates for it appear here.'));
    }).catch((e) => box.replaceChildren(h('div', { class: 'card empty' }, e.message)));
    return box;
  };
  const drawBody = () => {
    const a = sel();
    if (S.tab === 'tasks') { msgsEl = null; termEl = null; el.body.replaceChildren(h('div', { class: 'pane' }, drawTasksTab())); return; }
    if (S.tab === 'plan') { msgsEl = null; termEl = null; el.body.replaceChildren(h('div', { class: 'pane' }, drawPlan())); return; }
    if (S.tab === 'maintenance') { msgsEl = null; termEl = null; el.body.replaceChildren(h('div', { class: 'pane' }, maintenancePanel({ h, api, id: leadId }))); return; }
    if (S.tab === 'org') { msgsEl = null; termEl = null; el.body.replaceChildren(h('div', { class: 'pane' }, drawOrg())); return; }
    if (S.tab === 'files') { msgsEl = null; termEl = null; drawFiles().catch((e) => toast(e.message, true)); return; }
    if (S.tab === 'terminal') {
      termEl = h('pre', { class: 'term', tabindex: '0', 'aria-label': 'Terminal output' });
      msgsEl = null; el.body.replaceChildren(termEl); drawTerm(); return;
    }
    termEl = null;
    msgsEl = h('div', { class: 'msgs', 'aria-live': 'polite' });
    liveEl = h('div', { class: 'live-line' }); needEl = h('div', { class: 'need-slot' });
    // Typing @ offers the people who can be called from this chat.
    let cands = null, shown = [], hi = 0, atStart = -1;
    const pop = h('div', { class: 'mention-pop', role: 'listbox', 'aria-label': 'Who do you want to call?', hidden: true });
    const loadCands = () => cands ||= api(`/api/agents/${sel().id}/mentionables`).catch(() => []);
    const closePop = () => { pop.hidden = true; shown = []; atStart = -1; };
    const choose = (c) => {
      const v = input.value, caret = input.selectionStart;
      input.value = v.slice(0, atStart) + '@' + c.name + ' ' + v.slice(caret);
      const pos = atStart + c.name.length + 2; input.setSelectionRange(pos, pos); closePop(); input.focus();
    };
    const drawPop = () => pop.replaceChildren(...shown.map((c, i) => h('button', { type: 'button', role: 'option', class: 'mention-opt', 'aria-selected': String(i === hi), onmousedown: (e) => { e.preventDefault(); choose(c); } }, h('b', {}, c.name), c.title ? h('span', { class: 'hint' }, ` ${c.title}`) : null)));
    const onType = async () => {
      const before = input.value.slice(0, input.selectionStart), m = /(^|[\s(,;:])@([^@\n]{0,40})$/.exec(before);
      if (!m) return closePop();
      const q = m[2].toLowerCase(), list = await loadCands();
      const hits = list.filter((c) => !q || c.name.toLowerCase().includes(q) || (c.title || '').toLowerCase().includes(q))
        .sort((x, y) => Number(y.name.toLowerCase().startsWith(q)) - Number(x.name.toLowerCase().startsWith(q))).slice(0, 6);
      if (!hits.length) return closePop();
      shown = hits; hi = 0; atStart = before.length - m[2].length - 1; pop.hidden = false; drawPop();
    };
    const att = attacher();
    input = h('textarea', { rows: '2', onpaste: att.onPaste, placeholder: (a.parentId ? `Message ${a.name} directly…` : general ? 'Ask anything…' : `Tell ${ownerOf(a)?.name || 'your CEO'} what you need…`) + ' Type @ to call a teammate.', 'aria-label': 'Message', oninput: onType, onblur: () => setTimeout(closePop, 120), onkeydown: (e) => {
      if (!pop.hidden && shown.length) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); hi = (hi + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length; drawPop(); return; }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); choose(shown[hi]); return; }
        if (e.key === 'Escape') { e.preventDefault(); closePop(); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    } });
    const send = guard(async () => {
      if (att.uploading()) throw new Error('Wait for your attachments to finish uploading.');
      const text = input.value.trim(), images = att.items(); if (!text && !images.length) return;
      forceBottom = true; setTimeout(() => { forceBottom = false; }, 4000);
      const r = await api(`/api/agents/${sel().id}/messages`, 'POST', { text, images });
      input.value = ''; att.clear(images); closePop(); drawMsgs();
      if (r.tagged?.length) toast(`Sent to ${r.tagged.join(' and ')}. The answer will appear here.`);
    });
    const composer = h('div', { class: 'composer' }, att.strip, pop, att.btn, att.file, input, h('button', { class: 'btn primary big', onclick: send }, 'Send'));
    att.dropOn(msgsEl); att.dropOn(composer); ACTIVE_ATTACH = att;
    el.body.replaceChildren(msgsEl, liveEl, needEl, composer);
    drawMsgs();
  };
  const drawAll = () => { drawHead(); drawTabs(); drawTeam(); drawBody(); };
  const load = guard(async () => { await Promise.all(S.agents.filter((a) => rootOf(a).id === leadId).map((a) => ensureMsgs(a.id))); drawAll(); });
  drawAll(); load(); loadSide();
  page = {
    keepsInput: true,
    redrawHead: () => drawHead(),
    update(ev) {
      if (ev.type === 'agent' || ev.type === 'removed') { if (!S.agents.find((a) => a.id === leadId)) { location.hash = '#/projects'; return; } drawHead(); drawTeam(); if (ev.agent && !S.msgs[ev.agent.id]) ensureMsgs(ev.agent.id).then(drawAll).catch(() => {}); }
      if (['message', 'delta', 'activity', 'agent'].includes(ev.type)) { drawMsgs(); if (ev.type === 'activity') drawTeam(); }
      if (ev.type === 'log') drawTerm();
      if (['task', 'approval'].includes(ev.type)) { clearTimeout(loadSide.t); loadSide.t = setTimeout(loadSide, 400); }
      if (ev.type === 'approval') { drawMsgs(); drawHead(); }
      if (['org', 'plan'].includes(S.tab) && ['agent', 'approval', 'removed'].includes(ev.type)) drawBody();
    },
    shows: (ap) => ap.projectId === leadId,
  };
}

async function pageChat() {
  crumbs('Workspace', 'Chat');
  view.replaceChildren(h('div', { class: 'card empty' }, 'Opening chat…'));
  try {
    const a = await api('/api/chat');
    if (!S.agents.some((x) => x.id === a.id)) S.agents.push(a);
    if (cur() !== '#/chat' && cur() !== '#/organisation') return;
    await ensureMsgs(a.id);
    if (!S.sel || rootOf(S.agents.find((x) => x.id === S.sel) || { id: null }).id !== a.id) S.sel = a.id;
    pageProject(a.id, true);
    if (!S.orgDone) { const cta = h('div', { class: 'card', style: 'margin:12px 16px 0;display:flex;gap:12px;align-items:center;flex-wrap:wrap' }, h('div', { style: 'flex:1;min-width:240px' }, h('b', {}, 'You have not set up your CEO yet'), h('p', { class: 'hint', style: 'margin:2px 0 0' }, 'A short interview about your setup lets Apiary propose the team you need and write each person\'s profile for you.')), h('button', { class: 'btn primary', onclick: () => openSetup(3) }, 'Set up my CEO')); view.querySelector('.chat')?.prepend(cta); }
  } catch (e) { view.replaceChildren(...[getStartedCard(() => route()), h('div', { class: 'card empty' }, getStartedCard() ? 'No AI is connected yet.' : e.message, ' ', h('a', { href: '#/connections', style: 'text-decoration:underline' }, 'Open Connections'))].filter(Boolean)); }
}

// ---------- profile editor ----------
async function openProfile(agent) {
  const err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
  let p;
  try { p = await api(`/api/agents/${agent.id}/profile`); } catch (e) { toast(e.message, true); return; }
  const name = h('input', { type: 'text', value: p.name || agent.name, 'aria-label': 'Name' });
  const text = h('textarea', { rows: '16', style: 'font-family:var(--mono,monospace)', 'aria-label': 'Profile in Markdown' }); text.value = p.text || '';
  let adv = null; if (agent.provider !== 'mock') { try { adv = await api(`/api/agents/${agent.id}/model-advice`); } catch { /* none */ } }
  const advBox = adv ? h('div', { class: 'card', style: 'margin:8px 0' }, h('b', {}, 'Which AI model?'), h('p', { class: 'hint', style: 'margin:4px 0' }, adv.why), h('div', { class: 'kv' }, h('span', {}, `Now: ${adv.current || 'default'}`), adv.differs ? h('button', { class: 'btn', onclick: (e) => { e.preventDefault(); guard(async () => { await api(`/api/agents/${agent.id}/model`, 'PUT', { model: adv.model }); toast(`Now using ${adv.model}`); advBox.querySelector('.kv').replaceChildren(`Now: ${adv.model}`); })(); } }, `Use ${adv.model}`) : h('span', { class: 'pill ok' }, 'Already a good fit'))) : null;
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, `Profile: ${agent.title || agent.name}`),
    h('p', { class: 'hint' }, p.file ? `Saved as a Markdown file: ${p.file}` : 'Saved as a Markdown file.'),
    advBox, h('label', { class: 'f' }, 'Name', name), h('label', { class: 'f' }, 'Standing instructions and guardrails (Markdown)', text), err,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), h('button', { class: 'btn primary', value: 'save', onclick: (e) => { e.preventDefault(); guard(async () => { await api(`/api/agents/${agent.id}/profile`, 'PUT', { name: name.value, text: text.value }); dlg.close(); await loadState(); route(); toast('Profile saved'); })(); } }, 'Save'))));
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
}

// ---------- team meetings ----------
function pageMeetings() {
  crumbs('Agents', 'Team meetings');
  const draw = async () => {
    const list = await api('/api/meetings').catch(() => []);
    const m = { frequency: S.meeting.frequency || 'off', time: S.meeting.time || '00:00', weekday: S.meeting.weekday ?? 0 };
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const freq = h('select', { 'aria-label': 'How often' }, [['off', 'Never'], ['daily', 'Every day'], ['weekly', 'Every week']].map(([v, t]) => h('option', { value: v, selected: m.frequency === v }, t)));
    const day = h('select', { 'aria-label': 'Day of the week' }, days.map((d, i) => h('option', { value: i, selected: m.weekday === i }, d)));
    const time = h('input', { type: 'time', value: m.time, 'aria-label': 'Time' });
    const sync = () => { day.style.display = freq.value === 'weekly' ? '' : 'none'; time.style.display = freq.value === 'off' ? 'none' : ''; }; freq.onchange = sync; sync();
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Team meetings'), h('p', { class: 'sub-title' }, 'Your agents meet to stay in sync. Each says what they did and what changed, then reacts to the others. Minutes are saved as Markdown and added to everyone\'s memory.'))),
      h('div', { class: 'card' }, h('div', { class: 'kv' }, freq, day, time, h('button', { class: 'btn primary', onclick: guard(async () => { await api('/api/settings', 'PUT', { meeting: { frequency: freq.value, time: time.value || '00:00', weekday: Number(day.value) } }); await loadState(); toast('Meeting schedule saved'); }) }, 'Save schedule'),
        h('button', { class: 'btn', onclick: guard(async () => { await api('/api/meetings/run', 'POST', {}); toast('Meeting started. Minutes will appear below.'); setTimeout(draw, 4000); }) }, 'Hold a meeting now'))),
      h('h2', { style: 'margin-top:24px' }, 'Minutes'),
      list.length ? list.map((x) => h('div', { class: 'card', style: 'display:flex;gap:12px;align-items:center;margin-bottom:8px' }, h('b', { style: 'flex:1' }, `${x.date} · ${x.scopeName || x.scope}`), h('button', { class: 'btn', onclick: guard(async () => { const d = await api(`/api/meetings/${encodeURIComponent(x.scope)}/${x.date}`); const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, `Meeting ${x.date}`), h('pre', { class: 'diffstat mono', style: 'white-space:pre-wrap;max-height:60vh;overflow:auto' }, d.text || d.markdown || ''), h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary' }, 'Close')))); document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); }) }, 'Read'))) : h('div', { class: 'card empty' }, 'No meetings yet.'));
  };
  draw(); page = { shows: () => true };
}

// ---------- secrets vault ----------
const SECRET_TYPES = { ssh: 'SSH login', login: 'Login', token: 'API key or token' };
// The "Add a secret" card. Each kind asks for what it needs, and agents can use all of them.
// Read-only Gmail, with the person's own Google sign-in (see docs: Connect Gmail)
let gmailKeep = { id: '', secret: '', at: 0 };   // kept in this page's memory for ten minutes so the second address needs no retyping
function gmailCard(draw) {
  const id = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', placeholder: '123456-abc.apps.googleusercontent.com', 'aria-label': 'Google client ID' }), secret = h('input', { type: 'password', autocomplete: 'off', placeholder: 'GOCSPX-…', 'aria-label': 'Google client secret' });
  const pasted = h('textarea', { rows: '3', spellcheck: 'false', 'aria-label': 'The address from the browser', placeholder: 'http://127.0.0.1:8765/?state=…&code=…&scope=…' }), step2 = h('div', { hidden: true });
  let session = '';
  if (Date.now() - gmailKeep.at < 600000) { id.value = gmailKeep.id; secret.value = gmailKeep.secret; } else gmailKeep = { id: '', secret: '', at: 0 };
  const link = (href, t) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, t);
  const start = guard(async () => {
    const r = await api('/api/gmail/start', 'POST', { clientId: id.value, clientSecret: secret.value }); session = r.id; gmailKeep = { id: id.value, secret: secret.value, at: Date.now() };
    step2.hidden = false; pasted.value = ''; step2.querySelector('.glink').replaceChildren(link(r.url, 'Open Google sign-in again'));
    window.open(r.url, '_blank', 'noopener,noreferrer'); pasted.focus();
  });
  const finish = guard(async () => { const r = await api('/api/gmail/finish', 'POST', { id: session, pasted: pasted.value }); toast(`Connected ${r.email} (read-only)`); pasted.value = ''; step2.hidden = true; draw(); });
  step2.append(h('p', {}, h('b', {}, '2. '), 'Choose the Google account, then Continue or Allow. If Google says the app is not verified, choose Advanced, then Go to Apiary: it is your own app. When the page that opens cannot be reached, that is expected. Copy the whole address from the address bar and paste it here.'),
    h('p', { class: 'glink hint' }), h('label', { class: 'f' }, 'The address from the browser', pasted), h('button', { class: 'btn primary', onclick: finish }, 'Finish connecting'));
  return h('div', { class: 'card' }, h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px' }, h('h2', { style: 'margin:0' }, 'Connect Gmail (read-only)'), guideChip('gmail')),
    h('p', { class: 'hint' }, 'Agents can search and read this mailbox. They cannot send, delete or change anything: Google is only asked for read access. The sign-in is kept encrypted in this vault, and you approve each use.'),
    h('details', {}, h('summary', {}, 'One-time setup in Google Cloud (about 10 minutes)'), h('ol', { class: 'hint' },
      h('li', {}, link('https://console.cloud.google.com/projectcreate', 'Create a project'), ' (any name, for example Apiary).'),
      h('li', {}, link('https://console.cloud.google.com/apis/library/gmail.googleapis.com', 'Turn on the Gmail API'), ' for it.'),
      h('li', {}, link('https://console.cloud.google.com/auth/overview', 'Set up the sign-in screen'), ': audience External (for a Google Workspace address Internal is simpler), your email as contact. Under Data access add the permission gmail.readonly. Add both of your addresses as test users.'),
      h('li', {}, 'On the Audience page choose ', h('b', {}, 'Publish app'), ' (In production). Needed: while it says Testing, Google ends the sign-in after 7 days. You do not need to submit it for verification for your own accounts.'),
      h('li', {}, link('https://console.cloud.google.com/auth/clients', 'Create a client'), ' of type ', h('b', {}, 'Desktop app'), '. Copy the Client ID and the Client secret into the boxes below.'))),
    h('div', { class: 'formrow', style: 'margin-top:10px;flex-wrap:wrap' }, h('label', { class: 'f', style: 'flex:2;min-width:240px' }, 'Client ID', id), h('label', { class: 'f', style: 'flex:1;min-width:200px' }, 'Client secret', secret)),
    h('p', {}, h('b', {}, '1. '), h('button', { class: 'btn primary', onclick: start }, 'Open Google sign-in'), h('span', { class: 'hint' }, '  Repeat for each address; the same client works for both.')), step2, h('button',{class:'btn',onclick:guard(()=>editGmailMonitor())},'Gmail monitoring rules'));
}
async function editGmailMonitor() {
  const state = await api('/api/gmail/monitor');
  const account = h('select',{},h('option',{value:''},'Choose a personal Gmail account'),...state.accounts.map(entry =>
    h('option',{value:entry.id,selected:entry.id===state.accountId},entry.name)));
  const enabled = h('input',{type:'checkbox',checked:state.enabled});
  const rows = h('div');
  const records = [];
  const status = {
    ok:'Last check completed', partial:'Some rules could not be checked', limited:'A search exceeded the per-check result limit',
    unavailable:'Could not check Gmail. Check the saved sign-in and internet access',
  }[state.status?.state];
  function add(rule = {}) {
    const name = h('input',{maxlength:60,value:rule.name||''});
    const query = h('input',{maxlength:500,value:rule.query||'',placeholder:'label:Important'});
    const delivery = h('select',{},...[[ 'brief','Daily brief only' ],[ 'alert','Ticket alert and daily brief' ]].map(([value,label]) =>
      h('option',{value,selected:rule.delivery===value},label)));
    const fields = { id:rule.id,name,query,delivery };
    const row = h('fieldset',{},h('label',{class:'f'},'Rule name',name),h('label',{class:'f'},'Gmail search',query),
      h('label',{class:'f'},'Delivery',delivery),h('button',{class:'btn',onclick:()=>{records.splice(records.indexOf(fields),1);row.remove();}},'Remove rule'));
    records.push(fields);
    rows.append(row);
  }
  for(const rule of state.rules)add(rule);
  const dlg = h('dialog',{},h('h2',{},'Gmail monitoring rules'),
    h('p',{class:'hint'},'Apiary checks only the searches you add and reports counts. Message subjects and contents stay in Gmail.'),
    status ? h('p',{role:'status'},status + ' · ' + new Date(state.status.at).toLocaleString()) : null,
    h('label',{class:'check'},enabled,' Check Gmail every five minutes'),
    h('label',{class:'f'},'Personal Gmail account',account),rows);
  dlg.append(h('div',{class:'dlg-actions'},
    h('button',{class:'btn',onclick:()=>{if(records.length<10)add();else toast('Use up to ten Gmail rules.',true);}},'Add rule'),
    h('button',{class:'btn',onclick:()=>dlg.close()},'Cancel'),
    h('button',{class:'btn primary',onclick:guard(async()=>{
      await api('/api/gmail/monitor','PUT',{enabled:enabled.checked,accountId:account.value,rules:records.map(row=>({id:row.id,name:row.name.value,query:row.query.value,delivery:row.delivery.value}))});
      dlg.close();
      toast('Gmail monitoring settings saved');
    })},'Save rules')));
  dlg.addEventListener('close',()=>dlg.remove(),{once:true});
  document.body.append(dlg);
  dlg.showModal();
}
function secretForm(draw) {
  const I = (ph, label, extra = {}) => h('input', { type: 'text', autocomplete: 'off', placeholder: ph, 'aria-label': label, ...extra });
  const nm = I('Name, e.g. Router or GitHub token', 'Secret name'), note = I('What is it for? (optional)', 'Note'), usr = I('Username', 'Username');
  const host = I('Server, e.g. 10.0.0.5 or server.example.com', 'Server'), port = I('Port', 'Port', { value: '22', inputmode: 'numeric' });
  const type = h('select', { 'aria-label': 'Kind of secret', onchange: () => drawF() }, [['ssh', 'SSH login (log in to a server)'], ['login', 'Login (username and password)'], ['token', 'API key or long-lived token']].map(([k, t]) => h('option', { value: k }, t)));
  const auth = h('select', { 'aria-label': 'Log in with', onchange: () => drawF() }, [['password', 'Password'], ['key', 'Private key']].map(([k, t]) => h('option', { value: k }, t)));
  const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Password', 'aria-label': 'Password' });
  const tok = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'API key or token', 'aria-label': 'API key or token' });
  const key = h('textarea', { rows: '4', class: 'masked', spellcheck: 'false', autocomplete: 'off', placeholder: 'or paste the private key here', 'aria-label': 'Private key' });
  const keyFile = h('input', { type: 'file', 'aria-label': 'Choose the private key file', onchange: async (e) => { const f = e.target.files[0]; if (f) { key.value = await f.text(); toast('Key loaded. It is not shown.'); } } });
  const fields = h('div', { class: 'secret-fields' });
  const row = (...c) => h('div', { class: 'formrow', style: 'margin-top:8px' }, ...c);
  const hints = { ssh: 'Agents log in with the built-in apiary-ssh command. They never see the password or key. Keys must not have a passphrase.', login: 'Agents get the password and username as environment variables for one task, after you approve.', token: 'Agents get it as an environment variable for one task, after you approve.' };
  function drawF() {
    const t = type.value;
    fields.replaceChildren(...(t === 'ssh' ? [row(host, port), row(usr, auth), auth.value === 'key' ? h('div', { style: 'margin-top:8px' }, h('label', { class: 'f' }, 'Choose the key file (best, it is never shown)', keyFile), key) : row(pw)] : t === 'login' ? [row(usr, pw)] : [row(tok)]), h('small', { class: 'hint', style: 'display:block;margin-top:6px' }, hints[t]));
  }
  const save = guard(async () => {
    const t = type.value, value = t === 'ssh' ? (auth.value === 'key' ? key.value : pw.value) : t === 'login' ? pw.value : tok.value;
    await api('/api/vault/secrets', 'POST', { name: nm.value, value, note: note.value, type: t, username: t === 'token' ? '' : usr.value, host: host.value, port: port.value, auth: auth.value });
    for (const x of [pw, tok, key]) x.value = '';
    draw();
  });
  drawF();
  return h('div', { class: 'card', style: 'margin-bottom:16px' }, h('h2', {}, 'Add a secret'), row(type), row(nm, note), fields, h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: save }, 'Save to vault')));
}
function pageSecrets() {
  crumbs('Settings', 'Secrets vault');
  const draw = async () => {
    let v; try { v = await api('/api/vault'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    S.vault = { exists: v.exists, unlocked: v.unlocked, auto: v.auto };
    const head = h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Secrets vault'), h('p', { class: 'sub-title' }, 'Passwords and keys are encrypted with your passphrase and never stored in plain text. Assign each secret to the agents that may use it. When an agent asks to use one you approve it once or always. Never paste secrets into a chat.')),
      v.exists && v.unlocked ? h('button', { class: 'btn', onclick: guard(async () => { await api('/api/vault/lock', 'POST', {}); draw(); }) }, 'Lock now') : null);
    if (!v.exists) {
      const a = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Passphrase' }), b = h('input', { type: 'password', autocomplete: 'new-password', 'aria-label': 'Repeat passphrase' });
      view.replaceChildren(head, h('div', { class: 'card' }, h('h2', {}, 'Create the vault'), h('label', { class: 'f' }, 'Passphrase (8+ characters)', a), h('label', { class: 'f' }, 'Repeat it', b), h('p', { class: 'hint' }, 'If you forget it the secrets cannot be recovered.'), h('button', { class: 'btn primary', onclick: guard(async () => { if (a.value !== b.value) throw new Error('The passphrases differ.'); await api('/api/vault/init', 'POST', { passphrase: a.value }); draw(); }) }, 'Create vault'))); return;
    }
    if (!v.unlocked) {
      const a = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Passphrase', onkeydown: (e) => { if (e.key === 'Enter') go(); } });
      const go = guard(async () => { await api('/api/vault/unlock', 'POST', { passphrase: a.value }); draw(); });
      view.replaceChildren(head, h('div', { class: 'card' }, h('h2', {}, 'The vault is locked'), h('p', { class: 'hint' }, v.auto === 'broken' ? v.autoProblem : v.auto === 'on' ? 'Auto-unlock is on, but the vault was locked by hand. It unlocks by itself after the next restart, or enter the passphrase now.' : 'It locks whenever Apiary restarts, and updates restart it. Agents cannot use secrets while it is locked. You can turn on auto-unlock once it is open.'), h('label', { class: 'f' }, 'Passphrase', a), h('button', { class: 'btn primary', onclick: go }, 'Unlock'))); return;
    }
    const autoCard = (() => {
      const pass = h('input', { type: 'password', autocomplete: 'current-password', 'aria-label': 'Passphrase', placeholder: 'Passphrase' });
      const on = guard(async () => { await api('/api/vault/auto', 'POST', { enable: true, passphrase: pass.value }); pass.value = ''; toast('Auto-unlock is on'); draw(); });
      const off = guard(async () => { await api('/api/vault/auto', 'POST', { enable: false }); toast('Auto-unlock is off'); draw(); });
      const isOn = v.auto === 'on';
      return h('div', { class: 'card' }, h('h2', {}, 'Auto-unlock ', h('span', { class: 'pill ' + (isOn ? 'ok' : v.auto === 'broken' ? 'err' : '') }, isOn ? 'On' : v.auto === 'broken' ? 'Needs attention' : 'Off')),
        h('p', { class: 'hint' }, 'After a restart or an update, the vault unlocks by itself using a key file that only your user can read (kept outside the Apiary folder, so exports and backups never include it). Your passphrase still works as a backup. This protects against a stolen backup, but not against someone who is signed in to this computer as you.'),
        v.auto === 'broken' ? h('p', { class: 'hint', role: 'alert' }, v.autoProblem) : null,
        isOn ? h('button', { class: 'btn', onclick: off }, 'Turn off auto-unlock')
          : h('form', { class: 'formrow', onsubmit: (e) => { e.preventDefault(); on(); } }, pass, h('button', { class: 'btn primary', type: 'submit' }, 'Turn on auto-unlock')));
    })();
    const addCard = secretForm(draw);
    const rows = v.secrets.map((x) => {
      const asg = Object.fromEntries((x.assigned || []).map((a) => [a.key, a]));   // the server sends a list; this is the same thing by key
      // Agents that already have access are listed (change or remove); everyone else is added from one drop-down.
      const save = guard(async (next) => { await api(`/api/vault/secrets/${x.id}`, 'PUT', { assigned: Object.entries(next).map(([key, g]) => ({ key, label: g.label, grant: g.grant })) }); draw(); });
      const GRANTS = [['ask', 'Ask me each time'], ['always', 'Always allowed']];
      const has = v.eligible.filter((a) => asg[a.key]);
      const without = v.eligible.filter((a) => !asg[a.key]);
      const current = has.map((a) => {
        const sel = h('select', { 'aria-label': `${a.label} access to ${x.name}`, onchange: () => save({ ...asg, [a.key]: { label: a.label, grant: sel.value } }) }, GRANTS.map(([k, t]) => h('option', { value: k, selected: asg[a.key].grant === k }, t)));
        return h('div', { class: 'kv', style: 'justify-content:space-between;margin:4px 0;gap:8px' }, h('span', { style: 'flex:1' }, a.label), sel,
          h('button', { class: 'btn', 'aria-label': `Remove ${a.label}'s access to ${x.name}`, onclick: () => { const next = { ...asg }; delete next[a.key]; save(next); } }, 'Remove'));
      });
      const who = h('select', { 'aria-label': `Agent to give access to ${x.name}` }, h('option', { value: '' }, 'Choose an agent…'), without.map((a) => h('option', { value: a.key }, a.label)));
      const how = h('select', { 'aria-label': 'Kind of access' }, GRANTS.map(([k, t]) => h('option', { value: k }, t)));
      const add = h('div', { class: 'kv', style: 'margin-top:8px;gap:8px;flex-wrap:wrap' }, who, how,
        h('button', { class: 'btn primary', onclick: () => { const ag = without.find((q) => q.key === who.value); if (!ag) return toast('Choose an agent first.', true); save({ ...asg, [ag.key]: { label: ag.label, grant: how.value } }); } }, 'Add'));
      const picks = [...(current.length ? current : [h('p', { class: 'hint' }, 'No agent can use this yet.')]), without.length ? add : (v.eligible.length ? h('p', { class: 'hint' }, 'Every agent already has access.') : h('p', { class: 'hint' }, 'No agents yet.'))];
      const EV = 'APIARY_SECRET_' + x.name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '');
      const usage = x.type === 'ssh' ? `Agents use it with: apiary-ssh "${x.name}" -- command` : x.type === 'login' ? `Agents get it as $${EV} and $${EV}_USER` : `Agents get it as $${EV}`;
      const detail = x.type === 'ssh' ? `${x.username || '?'}@${x.host}:${x.port} · ${x.auth === 'key' ? 'private key' : 'password'}` : x.type === 'login' && x.username ? `Username: ${x.username}` : '';
      const editConn = () => {
        const host = h('input', { type: 'text', value: x.host, 'aria-label': 'Server' }), port = h('input', { type: 'text', value: String(x.port), inputmode: 'numeric', 'aria-label': 'Port' }), usr = h('input', { type: 'text', value: x.username, 'aria-label': 'Username' });
        const au = h('select', { 'aria-label': 'Log in with' }, [['password', 'Password'], ['key', 'Private key']].map(([k, t]) => h('option', { value: k, selected: x.auth === k }, t)));
        const d = dlgOpen(`Connection: ${x.name}`, h('label', { class: 'f' }, 'Server (name or IP address)', host), h('label', { class: 'f' }, 'Port', port), h('label', { class: 'f' }, 'Username', usr), h('label', { class: 'f' }, 'Log in with', au), h('p', { class: 'hint' }, 'Switching between password and key also needs the new password or key: use Replace secret afterwards.'),
          h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'x' }, 'Cancel'), h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { await api(`/api/vault/secrets/${x.id}`, 'PUT', { host: host.value, port: port.value, username: usr.value, auth: au.value }); d.close(); draw(); })(); } }, 'Save')));
      };
      const replaceLabel = x.type === 'ssh' ? (x.auth === 'key' ? 'New private key' : 'New password') : x.type === 'login' ? 'New password' : 'New token or key';
      // The full details and actions open in a window; the box on the page shows only the title and who it is assigned to.
      const full = h('div', {}, h('div', { class: 'kv', style: 'justify-content:space-between' }, h('div', {}, h('span', { class: 'chip' }, SECRET_TYPES[x.type] || 'Secret'), detail ? h('small', { style: 'display:block' }, detail) : null, x.note ? h('small', { class: 'hint', style: 'display:block' }, x.note) : null, h('small', { class: 'hint mono', style: 'display:block' }, usage)),
        h('div', { class: 'kv' }, x.type === 'ssh' ? h('button', { class: 'btn', onclick: editConn }, 'Edit connection') : null, x.type === 'login' ? h('button', { class: 'btn', onclick: guard(async () => { const nu = prompt(`Username for ${x.name}`, x.username || ''); if (nu !== null) { await api(`/api/vault/secrets/${x.id}`, 'PUT', { username: nu }); draw(); } }) }, 'Username') : null, h('button', { class: 'btn', onclick: guard(async () => { const nv = await askSecret(`Replace ${x.name}`, replaceLabel, { key: x.type === 'ssh' && x.auth === 'key' }); if (nv) { await api(`/api/vault/secrets/${x.id}`, 'PUT', { value: nv }); toast('Replaced'); } }) }, 'Replace secret'), h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm(`Delete ${x.name}?`)) return; await api(`/api/vault/secrets/${x.id}`, 'DELETE'); draw(); }) }, 'Delete'))),
        h('details', { open: Object.keys(asg).length > 0 }, h('summary', {}, 'Who may use it'), picks));
      const assignedNames = (x.assigned || []).map((a) => a.label);
      return h('div', { class: 'card secret-card', style: 'margin-bottom:8px;padding:10px 14px' }, h('div', { class: 'secret-row' },
        h('button', { class: 'btn', 'aria-label': `Open ${x.name}`, style: 'background:none;border:0;padding:0;font-weight:600;color:var(--accent);cursor:pointer;text-align:left;font-size:inherit', onclick: () => dlgOpen(x.name, full, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'x' }, 'Close'))) }, x.name),
        h('small', { class: 'mono hint secret-id', title: 'Secret ID' }, x.code || ''),
        h('small', { class: 'hint' }, assignedNames.length ? `Assigned to: ${assignedNames.join(', ')}` : 'Not assigned to anyone yet')));
    });
    view.replaceChildren(head, autoCard, gmailCard(draw), addCard, rows.length ? rows : h('div', { class: 'card empty' }, 'No secrets yet.'));
  };
  draw(); page = { shows: () => true };
}

// ---------- updates ----------
let updPoll = null;
function renderUpdateChip() {
  let c = document.getElementById('upd');
  const u = S.update;
  // While an update waits for work to finish, keep the count live so nobody waits on a stale number.
  if (u?.queued && !updPoll) updPoll = setInterval(() => { if (!document.hidden) refreshUpdate(); }, 3000);
  else if (!u?.queued && updPoll) { clearInterval(updPoll); updPoll = null; }
  if (!u || u.state !== 'ready') { c?.remove(); return; }
  if (!c) { c = h('a', { id: 'upd', class: 'btn primary', href: '#/updates', style: 'padding:4px 12px;font-size:12px' }); $('#theme').before(c); }
  c.textContent = u.queued ? (u.busy ? `Update waiting for ${u.busy} ${u.busy === 1 ? 'job' : 'jobs'} to finish` : 'Update now!') : `Update ready: ${u.latest}`;
}
async function refreshUpdate() {
  try { S.update = await api('/api/update'); renderUpdateChip(); if (location.hash === '#/updates' && typeof page?.redraw === 'function') page.redraw(); } catch { /* ignore */ }
}
setInterval(() => { if (!document.hidden) refreshUpdate(); }, 5 * 60 * 1000);
// A full-screen view of the installation, so nobody thinks it has frozen.
// ---------- install the AI tools from inside Apiary ----------
const TOOLNAME = { claude: 'Claude Code', codex: 'Codex', gh: 'the GitHub tool' };
function installOverlay(ids, after) {
  if (document.getElementById('inst-overlay')) return;
  const bar2 = h('span', { style: 'width:0%' }), log = h('pre', { class: 'term upd-log', tabindex: '0', 'aria-label': 'Install log' }), list = h('ol', { class: 'upd-steps' });
  const title = h('h2', {}, `Installing ${ids.map((i) => TOOLNAME[i]).join(' and ')}`), sub = h('p', { class: 'hint', role: 'status' }, 'Please keep this page open. This usually takes one to three minutes.');
  const secs = h('small', { class: 'hint' }), actions = h('div', { class: 'kv', style: 'justify-content:flex-end;margin-top:10px' }), next = h('div');
  const ov = h('div', { id: 'inst-overlay', class: 'upd-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Installing' }, h('div', { class: 'card upd-card' }, title, sub, h('div', { class: 'ubar big' }, bar2), list, log, h('div', { class: 'kv', style: 'justify-content:space-between;margin-top:6px' }, secs), next, actions));
  document.body.append(ov);
  const close = () => { ov.remove(); clearInterval(tick); stop = true; };
  const t0 = Date.now(); let stop = false;
  const tick = setInterval(() => { secs.textContent = `${Math.round((Date.now() - t0) / 1000)} s`; }, 500);
  const icon = { wait: '○', run: '◐', done: '✔', skip: '✔', fail: '✖' };
  const begin = async () => { try { await api('/api/tools/install', 'POST', { tools: ids }); } catch (e) { if (!/already running/i.test(e.message)) { sub.textContent = e.message; actions.replaceChildren(h('button', { class: 'btn', onclick: close }, 'Close')); return; } } stop = false; poll(); };
  const poll = async () => {
    if (stop) return;
    try {
      const { install: st } = await api('/api/tools');
      bar2.style.width = st.pct + '%'; bar2.className = st.state === 'failed' ? 'err' : '';
      list.replaceChildren(...st.steps.map((x) => h('li', { class: 'st-' + (x.state === 'skip' ? 'done' : x.state) }, h('span', { 'aria-hidden': 'true' }, icon[x.state]), ` ${x.label}${x.state === 'skip' ? ' (already there)' : ''}`)));
      log.textContent = st.log.join('\n'); log.scrollTop = log.scrollHeight;
      if (st.state === 'failed') {
        stop = true; clearInterval(tick); title.textContent = 'The install did not finish'; sub.textContent = st.failed?.message || 'Something went wrong.';
        actions.replaceChildren(h('button', { class: 'btn', onclick: close }, 'Close'), h('button', { class: 'btn primary', onclick: () => { clearInterval(tick); ov.remove(); installOverlay(ids, after); } }, 'Try again')); return;
      }
      if (st.state === 'done') {
        if (ids.length === 1 && ids[0] === 'gh') { await loadState().catch(() => {}); await refreshConns(); close(); if (after) after(); else route(); return; }
        stop = true; clearInterval(tick); bar2.style.width = '100%'; title.textContent = 'Installed'; sub.textContent = 'One last step: sign in once, so Apiary can use your account.';
        await loadState().catch(() => {}); await refreshConns();
        // the page underneath now knows the tools are installed, so it stops offering to install them
        try { if (after) after(); } catch { /* the overlay still works */ }
        const verified = new Set();
        const done = () => { close(); if (after) after(); else route(); };
        const checkConnection = async (i, res, login) => {
          res.className = 'hint'; res.textContent = 'Testing the connection with a tiny request…';
          let r; try { r = await api(`/api/connections/${i}/test`, 'POST', {}, {signal:AbortSignal.timeout(40000)}); } catch (e) { r = { ok: false, error: e.name==='TimeoutError'||e.name==='AbortError'?'Connection test timed out. Try again.':e.message }; }
          res.className = r.ok ? 'pill ok' : 'pill err'; res.style.whiteSpace = 'normal';
          res.textContent = r.ok ? `✔ ${TOOLNAME[i]} works. You can close this window.` : `The test did not pass: ${r.error || 'unknown reason'}`;
          if (r.ok) { verified.add(i); login.replaceChildren(); }
          else { verified.delete(i); login.replaceChildren(h('button', { class: 'btn', onclick: guard(() => checkConnection(i, res, login)) }, 'Check again')); }
          if (ids.every((id) => verified.has(id))) { title.textContent = 'Successfully connected'; sub.textContent = 'All selected AI providers are ready.'; actions.replaceChildren(h('button', { class: 'btn primary', onclick: done }, 'OK / Close')); }
          try { if (after) after({provider:i,result:r}); } catch { /* ignore */ }
          void refreshConns();
        };
        next.replaceChildren(...ids.map((i) => {
          const res = h('p', { class: 'hint', role: 'status', 'aria-live': 'polite' }), login = h('div');
          login.append(aiSignIn({ id: i }, () => checkConnection(i, res, login)));
          return h('div', {}, h('p', {}, h('b', {}, TOOLNAME[i])), login, res);
        }));
        actions.replaceChildren(h('button', { class: 'btn', onclick: done }, 'Close')); return;
      }
    } catch { /* the page keeps trying */ }
    setTimeout(poll, 600);
  };
  begin();
}
const installBtn = (id, after, label) => h('button', { class: 'btn primary', onclick: () => installOverlay([id], after) }, label || `Install ${TOOLNAME[id]} for me`);
function getStartedCard(after) {
  if (!S.providers || S.providers.some((p) => p.id !== 'mock')) return null;
  return h('div', { class: 'card start-card', role: 'region', 'aria-label': 'Get an AI onto this computer' },
    h('h2', { style: 'margin-top:0' }, 'Let us get an AI onto this computer'),
    h('p', {}, 'Apiary needs an AI to work with, and none is installed yet. Click one and Apiary downloads and installs it for you. You will see what is happening.'),
    h('div', { class: 'kv' }, installBtn('claude', after), installBtn('codex', after), h('button', { class: 'btn', onclick: () => installOverlay(['claude', 'codex'], after) }, 'Install both')),
    h('p', { class: 'hint', style: 'margin-bottom:0' }, 'Already have an API key? ', h('a', { href: '#/connections', style: 'text-decoration:underline' }, 'Use it under Connections'), ' instead.'));
}

// ---------- export and import: move everything to another computer ----------
function pageTransfer() {
  crumbs('Settings', 'Export and import');
  if(S.previewEnabled){view.replaceChildren(h('h1',{},'Export and import'),h('div',{class:'card',role:'status'},"This developer preview stores execution records in PostgreSQL. File-only transfers would omit those records. Stop Apiary and take a coordinated VM and database backup instead."));return;}
  const vault = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include the secrets vault' }), files = h('input', { type: 'checkbox', checked: true, 'aria-label': 'Include project files and repositories' });
  const info = h('p', { class: 'hint', role: 'status' }, 'Checking what will be included…');
  const refresh = () => api(`/api/export?info=1&vault=${vault.checked ? 1 : 0}&files=${files.checked ? 1 : 0}`).then((i) => {
    const mb = (i.bytes / 1048576).toFixed(i.bytes > 1e8 ? 0 : 1);
    info.replaceChildren(`About ${mb} MB. `, i.hasVault ? (vault.checked ? 'The vault is included and stays encrypted.' : 'The vault is left out.') : 'You have no vault yet.', i.external.length ? h('div', { style: 'margin-top:6px' }, 'These folders are outside Apiary and cannot travel in the file. Copy them yourself and keep the same path, or point the agents at the new place: ', h('span', { class: 'mono' }, i.external.join(', '))) : '');
  }).catch(() => {});
  vault.onchange = files.onchange = refresh; refresh();
  const exportBtn = h('a', { class: 'btn primary big', href: '#', onclick: (e) => { e.preventDefault(); const a = h('a', { href: `/api/export?vault=${vault.checked ? 1 : 0}&files=${files.checked ? 1 : 0}`, download: '' }); document.body.append(a); a.click(); a.remove(); toast('Your download is starting. A large export can take a minute to begin.'); } }, 'Download export');
  const file = h('input', { type: 'file', accept: '.gz,.tgz,application/gzip', 'aria-label': 'Export file' }), pass = h('input', { type: 'password', autocomplete: 'off', placeholder: 'Vault passphrase', 'aria-label': 'Vault passphrase' });
  const prog = h('div', { class: 'ubar big', style: 'display:none', role: 'progressbar', 'aria-label': 'Upload progress', 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('span', { style: 'width:0%' })), msg = h('p', { class: 'hint', role: 'status' });
  const importBtn = h('button', { class: 'btn primary big', onclick: () => {
    const f = file.files[0];
    if (!f) return toast('Choose the export file first', true);
    if (!confirm('Import this file? Everything in this Apiary is replaced by what is in the file. What is here now is not deleted: it is moved to a backup folder inside ~/.apiary. Apiary restarts afterwards.')) return;
    importBtn.disabled = true; prog.style.display = ''; msg.textContent = 'Uploading…';
    const x = new XMLHttpRequest(); x.open('POST', '/api/import');
    x.setRequestHeader('content-type', 'application/gzip'); x.setRequestHeader('x-apiary-import', '1'); x.setRequestHeader('x-vault-passphrase', encodeURIComponent(pass.value));
    x.upload.onprogress = (e) => { if (e.lengthComputable) { const pc = Math.round((e.loaded / e.total) * 100); prog.firstChild.style.width = pc + '%'; prog.setAttribute('aria-valuenow', pc); msg.textContent = pc < 100 ? `Uploading… ${pc}%` : 'Checking and importing… this can take a moment.'; } };
    x.onerror = () => { importBtn.disabled = false; msg.textContent = 'The upload failed. Check the connection and try again.'; };
    x.onload = () => {
      let r = {}; try { r = JSON.parse(x.responseText); } catch { /* not JSON */ }
      if (x.status !== 200) { importBtn.disabled = false; prog.style.display = 'none'; msg.replaceChildren(h('span', { style: 'color:var(--err)', role: 'alert' }, r.error || `Import failed (${x.status}).`)); if (r.needsPassphrase) pass.focus(); return; }
      msg.textContent = 'Imported. Restarting Apiary…'; prog.firstChild.style.width = '100%';
      const t0 = Date.now(), wait = async () => { try { await fetch('/api/state', { cache: 'no-store' }).then((q) => q.json()); if (Date.now() - t0 > 2500) { location.hash = '#/chat'; location.reload(); return; } } catch { /* still restarting */ } setTimeout(wait, 1000); };
      setTimeout(wait, 2000);
    };
    x.send(f);
  } }, 'Import');
  view.replaceChildren(h('div', {}, h('h1', {}, 'Export and import'), h('p', { class: 'sub-title' }, 'Move everything to another computer: your projects, agents, chats, memory, tasks, tickets, settings and project files in one file.'),
    h('div', { class: 'card', style: 'max-width:640px' }, h('h2', {}, 'Export'),
      h('label', { class: 'check' }, files, ' Include project files and repositories'), h('label', { class: 'check' }, vault, ' Include the secrets vault (stays encrypted)'), info,
      h('p', { class: 'hint' }, 'The file also holds your connection keys and tokens, so keep it private and delete it after the move.'), exportBtn),
    h('div', { class: 'card', style: 'max-width:640px;margin-top:16px' }, h('h2', {}, 'Import'),
      h('p', { class: 'hint' }, 'Do this on the new computer, after installing Apiary. If the file has a vault, its passphrase is required and is checked before anything changes.'),
      h('label', { class: 'f' }, 'Export file', file), h('label', { class: 'f' }, 'Vault passphrase (only if the file has a vault)', pass), prog, msg, importBtn)));
}
function updateOverlay(from) {
  if (document.getElementById('upd-overlay')) return;
  const bar2 = h('span', { style: 'width:0%' }), log = h('pre', { class: 'term upd-log', tabindex: '0', 'aria-label': 'Update log' }), list = h('ol', { class: 'upd-steps' }), title = h('h2', {}, 'Updating Apiary'), sub = h('p', { class: 'hint', role: 'status' }, 'Please keep this page open. It refreshes by itself when the update is done.');
  const secs = h('small', { class: 'hint' }), close = h('button', { class: 'btn', style: 'display:none', onclick: () => ov.remove() }, 'Close');
  const ov = h('div', { id: 'upd-overlay', class: 'upd-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Updating Apiary' }, h('div', { class: 'card upd-card' }, title, sub, h('div', { class: 'ubar big' }, bar2), list, log, h('div', { class: 'kv', style: 'justify-content:space-between' }, secs, close)));
  document.body.append(ov);
  const t0 = Date.now(); let restarting = false, stop = false;
  const icon = { wait: '○', run: '◐', done: '✔', skip: '–', fail: '✖' };
  const tick = setInterval(() => { secs.textContent = `${Math.round((Date.now() - t0) / 1000)} s`; }, 500);
  const poll = async () => {
    if (stop) return;
    try {
      if (restarting) {
        const st = await fetch('/api/state', { cache: 'no-store' }).then((r) => r.json());
        if (st.version && st.version !== from) { stop = true; clearInterval(tick); bar2.style.width = '100%'; sub.textContent = `Updated to ${st.version}. Refreshing…`; setTimeout(() => location.reload(), 700); return; }
        if (Date.now() - t0 > 40000) { sub.textContent = 'This is taking longer than usual. If the page does not come back, restart Apiary by hand: systemctl --user restart apiary (or start it again in the terminal). Then refresh this page. Your update is installed.'; close.style.display = ''; }
      } else {
        const u = await fetch('/api/update', { cache: 'no-store' }).then((r) => r.json()), pr = u.progress;
        if (pr) {
          bar2.style.width = pr.pct + '%'; bar2.className = pr.failed ? 'err' : '';
          list.replaceChildren(...pr.steps.map((x) => h('li', { class: 'st-' + x.state }, h('span', { 'aria-hidden': 'true' }, icon[x.state]), ` ${x.label}`)));
          log.textContent = pr.log.join('\n'); log.scrollTop = log.scrollHeight;
          if (pr.failed) { stop = true; clearInterval(tick); title.textContent = 'The update did not work'; sub.textContent = 'Nothing was broken: the old version is still in place. You can try again later.'; close.style.display = ''; return; }
          if (pr.steps[4].state === 'run') { restarting = true; sub.textContent = 'Restarting Apiary. This usually takes a few seconds…'; }
        }
      }
    } catch { if (restarting === false && Date.now() - t0 > 3000) { restarting = true; sub.textContent = 'Restarting Apiary. This usually takes a few seconds…'; } }
    setTimeout(poll, restarting ? 1200 : 500);
  };
  poll();
}
function pageUpdates() {
  crumbs('Settings', 'Updates');
  const draw = () => {
    const u = S.update || { state: 'unsupported' };
    const msg = { uptodate: `You are up to date (version ${S.version}).`, ready: `Version ${u.latest} is downloaded and ready to install.`, error: u.error || 'The last check failed.', unsupported: u.error || 'Updates are not available for this install (it is not a git checkout).', checking: 'Checking…' }[u.state] || 'Not checked yet. Press Check for updates.';
    const busy = h('p', { class: 'hint', role: 'status' });
    const check = h('button', { class: 'btn', onclick: guard(async () => { busy.textContent = 'Checking GitHub…'; S.update = await api('/api/update/check', 'POST', {}); renderUpdateChip(); draw(); }) }, 'Check for updates');
    const nWait = u.busy || 0, readyNow = u.queued && nWait === 0;
    const queuedMsg = u.queued ? (readyNow ? 'All jobs have finished. Press Update now! to install. New work stays on hold until the update is done and Apiary has restarted; then everything resumes.' : `New work is on hold so the update is not delayed. It resumes after the update is installed and Apiary has restarted.`) : null;
    const install = u.state === 'ready' ? (u.queued
      ? h('button', { class: 'btn primary big', disabled: !readyNow, 'aria-live': 'polite', onclick: guard(async () => { await api('/api/update/install', 'POST', {}); updateOverlay(S.version); }) }, readyNow ? 'Update now!' : `Waiting for ${nWait} ${nWait === 1 ? 'job' : 'jobs'} to finish…`)
      : h('button', { class: 'btn primary big', onclick: guard(async () => {
        const r = await api('/api/update/install', 'POST', {});
        if (r.queued) { S.update = await api('/api/update'); renderUpdateChip(); draw(); return; }
        updateOverlay(S.version);
      }) }, `Install ${u.latest}`)) : null;
    const cancelQueue = u.queued ? h('button', { class: 'btn', onclick: guard(async () => { await api('/api/update/cancel', 'POST', {}); S.update = await api('/api/update'); renderUpdateChip(); toast('Waiting cancelled. New messages are accepted again.'); draw(); }) }, 'Cancel waiting') : null;
    const auto = h('select', { 'aria-label': 'How often to check for updates', onchange: guard(async (e) => { const r = await api('/api/settings', 'PUT', { updateCheck: e.target.value }); S.updateCheck = r.updateCheck; S.autoUpdate = r.autoUpdate; toast(e.target.value === 'manual' ? 'Apiary will only check when you press the button' : `Apiary will check ${e.target.value}`); }) }, [['daily', 'Every day'], ['weekly', 'Every week'], ['monthly', 'Every month'], ['manual', 'Only when I press the button']].map(([v, l]) => h('option', { value: v, selected: S.updateCheck === v }, l)));
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Updates'), h('p', { class: 'sub-title' }, S.previewEnabled ? 'Use the release upgrade instructions for this PostgreSQL installation.' : 'Apiary downloads updates for review. Installation waits for active work to finish.'))),
      h('div', { class: 'card' }, h('p', {}, h('b', {}, `Installed: ${S.version}`), u.latest && u.state === 'ready' ? ` · Available: ${u.latest}` : ''), h('p', {}, msg), u.checkedAt ? h('p', { class: 'hint' }, `Last checked ${new Date(u.checkedAt).toLocaleString()}`) : null,
        u.notes?.length ? h('details', { open: true }, h('summary', {}, 'What is new'), h('pre', { class: 'diffstat mono', style: 'white-space:pre-wrap' }, [].concat(u.notes).join('\n'))) : null,
        queuedMsg ? h('p', { class: 'hint', role: 'status', style: 'margin-top:10px' }, queuedMsg) : null,
        h('div', { class: 'kv', style: 'margin-top:12px' }, u.state==='unsupported'?null:check, install, cancelQueue), busy,
        u.state==='unsupported'?null:h('label', { class: 'f', style: 'margin-top:12px;max-width:340px' }, 'Look for new versions', auto, h('small', {}, 'A new version is only downloaded. It is never installed until you press Install.'))));
  };
  draw(); refreshUpdate().then(() => { if (cur() === '#/updates') draw(); if (S.update?.state === 'installing') updateOverlay(S.version); }); page = { shows: () => true, redraw: draw };
}

// ---------- teams ----------
function pageTeams() {
  crumbs('Agents', 'Teams');
  const draw = async () => {
    const teams = await api('/api/teams'); S.teams = teams;
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Teams'), h('p', { class: 'sub-title' }, 'Ready-made organisations. Pick one when you start a project: the lead hands each job to the right member, who first checks with the others.')), h('button', { class: 'btn primary big', onclick: () => editTeam() }, svg(ICON.plus, 16, 2.2), 'New team')),
      teams.length ? h('div', { class: 'grid' }, teams.map((t) => h('div', { class: 'card' }, h('b', {}, t.name), h('p', { class: 'hint', style: 'margin:6px 0' }, t.description || ''),
        h('p', { class: 'hint' }, `Lead: ${t.lead.name}`), h('p', { class: 'hint', style: 'margin-bottom:10px' }, `Members: ${t.members.map((m) => m.name).join(', ')}`),
        h('div', { class: 'kv' }, h('button', { class: 'btn', onclick: () => editTeam(t) }, 'Edit'), h('button', { class: 'btn danger', onclick: guard(async () => { await api('/api/teams/' + t.id, 'DELETE'); draw(); }) }, 'Delete'))))) : h('div', { class: 'card empty' }, 'No teams yet.'));
  };
  function editTeam(t = null) {
    const mk = (m = {}) => ({ name: h('input', { type: 'text', value: m.name || '', placeholder: 'Name' }), role: h('input', { type: 'text', value: m.role || '', placeholder: 'What they do' }), ins: h('textarea', { rows: '2', placeholder: 'Optional specifics. Guardrails are added for you.' }), consult: h('input', { type: 'checkbox', checked: m.consult !== false, 'aria-label': 'Others check with this member first' }) });
    const lead = mk(t?.lead || { name: 'CEO', role: 'Decides who does the work and reports back' }); lead.ins.value = t?.lead.instructions || '';
    const members = (t?.members || [{}]).map((m) => { const r = mk(m); r.ins.value = m.instructions || ''; return r; });
    const name = h('input', { type: 'text', value: t?.name || '' }), desc = h('input', { type: 'text', value: t?.description || '' });
    const box = h('div'), err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
    const drawM = () => box.replaceChildren(...members.map((m, i) => h('div', { class: 'card', style: 'margin:8px 0' }, h('div', { class: 'kv' }, m.name, m.role), m.ins, h('div', { class: 'kv', style: 'margin-top:6px' }, h('label', { class: 'check' }, m.consult, h('span', {}, 'Others check with them before a job')), h('button', { type: 'button', class: 'btn danger', onclick: () => { members.splice(i, 1); drawM(); } }, 'Remove')))));
    drawM();
    const save = h('button', { class: 'btn primary', type: 'button' }, 'Save');
    const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, t ? 'Edit team' : 'New team'), h('label', { class: 'f' }, 'Team name', name), h('label', { class: 'f' }, 'Description', desc),
      h('div', { class: 'f' }, 'Lead'), h('div', { class: 'card' }, h('div', { class: 'kv' }, lead.name, lead.role), lead.ins),
      h('div', { class: 'f', style: 'margin-top:12px' }, 'Members'), box, h('button', { type: 'button', class: 'btn', onclick: () => { members.push(mk()); drawM(); } }, 'Add member'), err,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), save)));
    save.onclick = async () => {
      try {
        const p = (m) => ({ name: m.name.value, role: m.role.value, instructions: m.ins.value, consult: m.consult.checked });
        await api(t ? '/api/teams/' + t.id : '/api/teams', t ? 'PUT' : 'POST', { name: name.value, description: desc.value, lead: p(lead), members: members.map(p) });
        dlg.close(); draw();
      } catch (e) { err.textContent = e.message; }
    };
    document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
  }
  draw().catch((e) => toast(e.message, true));
}

// ---------- memory ----------
function pageMemory() {
  crumbs('Agents', 'Memory');
  const st = { q: '', agent: '', data: null };
  const q = h('input', { type: 'search', placeholder: 'Search everything remembered', 'aria-label': 'Search memory' });
  const sel = h('select', { 'aria-label': 'Filter by agent' });
  const out = h('div'), toggle = h('input', { type: 'checkbox', checked: S.memory?.enabled !== false, 'aria-label': 'Memory on' });
  toggle.onchange = guard(async () => { await api('/api/settings', 'PUT', { memory: toggle.checked }); S.memory = { ...S.memory, enabled: toggle.checked }; toast(toggle.checked ? 'Memory is on' : 'Memory is off: nothing new is recorded or recalled'); });
  const load = guard(async () => {
    const d = await api(`/api/memory?q=${encodeURIComponent(q.value)}&agent=${encodeURIComponent(sel.value)}`);
    const cur = sel.value; sel.replaceChildren(h('option', { value: '' }, 'All agents'), ...d.agents.map((a) => h('option', { value: a, selected: a === cur }, a)));
    out.replaceChildren(h('p', { class: 'hint' }, `${d.total} memories in total${d.items.length < d.total ? ` · showing ${d.items.length}` : ''}`),
      d.items.length ? d.items.map((m) => h('div', { class: 'card', style: 'margin:8px 0' }, h('div', { class: 'kv', style: 'justify-content:space-between' }, h('span', { class: 'hint' }, `${new Date(m.ts).toLocaleString()} · ${m.who || 'someone'} · ${m.agent === null && m.project === null ? 'everyone' : m.project ? 'project' : 'agent'}`), h('span', { class: 'kv' }, h('span', { class: 'pill' }, m.kind === 'note' ? 'Note' : m.digest ? 'Summary' : 'Task'), h('button', { class: 'btn danger', onclick: guard(async () => { await api('/api/memory/' + m.id, 'DELETE'); load(); }) }, 'Forget'))), h('p', { style: 'margin:8px 0 0;white-space:pre-wrap' }, m.text))) : h('div', { class: 'card empty' }, 'Nothing remembered yet. Agents remember each finished task automatically.'));
  });
  let t; q.oninput = () => { clearTimeout(t); t = setTimeout(load, 250); }; sel.onchange = load;
  const addNote = () => {
    const text = h('textarea', { rows: '3', placeholder: 'e.g. I prefer short answers. My server is called Zeus.' }), err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
    const go = h('button', { class: 'btn primary', type: 'button' }, 'Remember');
    const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, 'Add a note for every agent'), text, err, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), go)));
    go.onclick = async () => { try { await api('/api/memory', 'POST', { text: text.value, scope: 'global' }); dlg.close(); load(); } catch (e) { err.textContent = e.message; } };
    document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); text.focus();
  };
  view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Memory'), h('p', { class: 'sub-title' }, 'Every agent remembers what it did tonight, yesterday, last week, last month and last year, plus notes you give it. Older history is folded into monthly summaries, never thrown away.')), h('button', { class: 'btn primary big', onclick: addNote }, svg(ICON.plus, 16, 2.2), 'Add a note')),
    h('label', { class: 'check', style: 'margin-bottom:14px' }, toggle, h('span', {}, h('b', {}, 'Memory on'), h('small', { class: 'hint', style: 'display:block' }, 'Stored on this machine only (memory.json in the Apiary folder).'))),
    h('div', { class: 'kv', style: 'margin-bottom:10px' }, q, sel), out);
  load();
}

async function takeOver(a) {
  const { command } = await api(`/api/agents/${a.id}/takeover`, 'POST', {});
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, `Take over ${a.name}`),
    h('p', {}, 'The agent has been stopped so only one of you writes at a time. Paste this into a terminal to continue the same session yourself:'),
    cmdBox(command), h('p', { class: 'hint' }, 'When you are done, come back and message the agent here to hand it back.'),
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary' }, 'Done'))));
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
}
function openPrDialog(lead) {
  const title = h('input', { type: 'text', value: lead.name }), body = h('textarea', { rows: '4', placeholder: 'What changed and why (optional)' });
  const go = h('button', { class: 'btn primary', type: 'button' }, 'Open pull request');
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, 'Open a pull request'),
    h('p', { class: 'hint' }, `Pushes ${lead.git.branch} and opens a PR into ${lead.git.base} using your GitHub connection.`),
    h('label', { class: 'f' }, 'Title', title), h('label', { class: 'f' }, 'Description', body),
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), go)));
  go.onclick = guard(async () => { go.disabled = true; go.textContent = 'Opening…'; try { const r = await api(`/api/agents/${lead.id}/pr`, 'POST', { title: title.value, body: body.value }); toast('Pull request opened'); dlg.close(); window.open(r.url, '_blank', 'noopener'); } finally { go.disabled = false; go.textContent = 'Open pull request'; } });
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
}

// ---------- new project dialog ----------
async function openNewProject() {
  if (!S.conns) await refreshConns();
  const st = { approvals: S.approvalsDefault, src: 'empty', ai: S.providers.find((p) => p.id === S.defaultProvider)?.id || S.providers.find((p) => p.id !== 'mock')?.id || S.providers[0]?.id || '', access: 'safe', repo: '', branches: [], base: '', team: '' };
  const goal = h('textarea', { rows: '4', placeholder: 'e.g. Add dark mode to the settings page and write tests', 'aria-label': 'Goal' });
  const name = h('input', { type: 'text', placeholder: 'Optional — defaults to your goal' });
  const draftPlan = h('input', { type: 'checkbox' });
  const sourceBox = h('div'), aiBox = h('div'), accBox = h('div'), err = h('p', { class: 'hint', style: 'color:var(--err);min-height:20px', role: 'alert' });
  const folder = h('input', { type: 'text', placeholder: '/home/you/projects/my-app' });
  const choice = (opts, key, redraw) => h('div', { class: 'choice' }, opts.map(([v, t, s]) => h('button', { type: 'button', 'aria-pressed': String(st[key] === v), onclick: () => { st[key] = v; redraw(); } }, h('b', {}, t), h('small', {}, s))));
  const drawAI = () => aiBox.replaceChildren(S.providers.filter((p) => p.id !== 'mock' || S.providers.length === 1 || true).length
    ? choice(S.providers.map((p) => [p.id, p.label, p.method === 'api' ? 'Web · API key' : 'Terminal']), 'ai', drawAI)
    : h('p', { class: 'hint' }, 'No AI connected yet. Open Connections first.'));
  const teamBox = h('div');
  const drawTeamPick = () => teamBox.replaceChildren(choice([['', 'Just a lead', 'It proposes hires when it needs them'], ...(S.teams || []).map((t) => [t.id, t.name, `${t.members.length} ready members`])], 'team', drawTeamPick));
  const drawAcc = () => accBox.replaceChildren(choice([['safe', 'Safe', 'Edits files in its folder; no unrestricted commands'], ['full', 'Full access', 'Runs any command without asking']], 'access', drawAcc));
  async function drawSource() {
    const ghOk = S.conns?.find((c) => c.id === 'github')?.status?.ok;
    const parts = [choice([['empty', 'Empty workspace', 'A fresh folder'], ['folder', 'Local folder', 'A folder or git repo on this machine'], ['github', 'GitHub repository', ghOk ? 'Pick from your repos' : 'Connect GitHub first']], 'src', drawSource)];
    if (st.src === 'folder') parts.push(h('label', { class: 'f' }, 'Folder path', folder, h('small', {}, 'If it is a git repository, every agent works on its own branch and your checkout stays untouched.')));
    if (st.src === 'github') {
      if (!ghOk) parts.push(h('p', { class: 'hint' }, 'GitHub is not connected. ', h('a', { href: '#/connections/github', style: 'text-decoration:underline', onclick: () => dlg.close() }, 'Connect it')));
      else {
        const q = h('input', { type: 'text', placeholder: 'Search your repositories or type owner/name', 'aria-label': 'Search repositories', value: st.repo });
        const list = h('div', { class: 'repo-list' }), br = h('div');
        const drawBr = () => br.replaceChildren(st.branches.length ? h('label', { class: 'f' }, 'Branch', h('select', { onchange: (e) => (st.base = e.target.value) }, st.branches.map((b) => h('option', { value: b, selected: b === st.base }, b)))) : null);
        const pick = guard(async (r) => { st.repo = r.name; q.value = r.name; st.base = r.defaultBranch; st.branches = await api('/api/github/branches?repo=' + encodeURIComponent(r.name)).catch(() => [r.defaultBranch]); drawList(); drawBr(); });
        let repos = [];
        const drawList = () => list.replaceChildren(...(repos.length ? repos : [{ name: 'Loading…' }]).filter((r) => r.name.toLowerCase().includes(q.value.toLowerCase()) || r.name === 'Loading…').slice(0, 50).map((r) => h('button', { type: 'button', 'aria-pressed': String(r.name === st.repo), onclick: () => r.defaultBranch && pick(r) }, h('span', { style: 'flex:1' }, r.name), r.private ? h('span', { class: 'pill' }, 'private') : null)));
        q.oninput = () => { st.repo = q.value.trim(); drawList(); };
        parts.push(h('label', { class: 'f' }, 'Repository', q), list, br); drawList(); drawBr();
        api('/api/github/repos').then((r) => { repos = r; drawList(); }).catch((e) => { repos = []; list.replaceChildren(h('p', { class: 'hint', style: 'padding:10px' }, e.message)); });
      }
    }
    sourceBox.replaceChildren(...parts);
  }
  const appr = h('input', { type: 'checkbox', checked: st.approvals, 'aria-label': 'Ask me before agents create sub-agents or merge changes' });
  const go = h('button', { class: 'btn primary big', type: 'button' }, 'Start project');
  const dlg = h('dialog', { 'aria-label': 'New project' }, h('form', { method: 'dialog' }, h('h2', { style: 'font-size:20px' }, 'New project'),
    h('label', { class: 'f' }, 'Project name', name), h('label', { class: 'f' }, 'What should the team do?', goal),
    h('label', { class: 'check' }, draftPlan, h('span', {}, h('b', {}, 'Draft a plan first'), h('small', { class: 'hint', style: 'display:block' }, 'Review the phases and steps before Apiary creates tasks.'))),
    h('div', { class: 'f' }, 'Your CEO uses'), aiBox, h('div', { class: 'f' }, 'Where does the work happen?'), sourceBox, ...(S.orgDone ? [h('p', { class: 'hint' }, 'Your CEO leads this project and brings in specialists from your team as the work needs them.')] : [h('div', { class: 'f' }, 'Start with a team?'), teamBox]), h('div', { class: 'f' }, 'Access'), accBox, h('label', { class: 'check' }, appr, h('span', {}, h('b', {}, 'Ask me before agents create sub-agents or merge changes'), h('small', { class: 'hint', style: 'display:block' }, 'Recommended. You can review exactly what will happen first.'))), err,
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), go)));
  go.onclick = async () => {
    err.textContent = '';
    if (!st.ai) { err.textContent = 'Connect an AI first (Connections).'; return; }
    if (!goal.value.trim() && !name.value.trim()) { err.textContent = 'Describe what you want done.'; return; }
    const body = { provider: st.ai, goal: goal.value.trim(), name: name.value.trim(), access: st.access, approvals: appr.checked, draftPlan: draftPlan.checked };
    if (st.team && !S.orgDone) body.team = st.team;
    if (st.src === 'folder') { if (!folder.value.trim()) { err.textContent = 'Enter a folder path.'; return; } body.source = folder.value.trim(); }
    if (st.src === 'github') { if (!st.repo) { err.textContent = 'Choose a repository.'; return; } body.source = st.repo; if (st.base) body.base = st.base; }
    go.disabled = true; go.textContent = st.src === 'github' ? 'Cloning…' : 'Starting…';
    try {
      const a = await api('/api/agents', 'POST', body);
      if (!S.agents.some((x) => x.id === a.id)) S.agents.push(a);
      if (body.draftPlan) S.nextTab = 'plan';
      dlg.close();
      location.hash = `#/project/${a.id}`;
    }
    catch (e) { err.textContent = e.message; go.disabled = false; go.textContent = 'Start project'; }
  };
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove());
  drawAI(); drawTeamPick(); drawAcc(); drawSource(); dlg.showModal(); name.focus();
}

// ---------- terminal sessions ----------
function pageTerminals() {
  crumbs('Workspace', 'Terminal sessions');
  const draw = () => view.replaceChildren(
    h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Terminal sessions'), h('p', { class: 'sub-title' }, 'Every agent that runs through a terminal CLI. Take over any of them in your own terminal.'))),
    h('div', { class: 'card scroll-x', style: 'padding:0' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Agent', 'AI', 'Status', 'Folder', ''].map((t) => h('th', {}, t)))),
      h('tbody', {}, S.agents.filter((a) => a.method !== 'api').map((a) => h('tr', {}, h('td', {}, h('b', {}, a.name)), h('td', {}, PNAME[a.provider] || a.provider), h('td', {}, pill(a.retired ? 'retired' : a.status)), h('td', { class: 'mono hint' }, a.cwd),
        h('td', {}, h('div', { class: 'kv' }, h('a', { class: 'btn', href: `#/project/${rootOf(a).id}`, onclick: () => (S.sel = a.id) }, 'Open'), h('button', { class: 'btn', onclick: guard(() => takeOver(a)) }, 'Take over'))))))),
      S.agents.length ? null : h('div', { class: 'empty' }, 'No sessions yet.')),
    h('div', { class: 'card' }, h('h2', {}, 'Watch from a terminal'), h('p', { class: 'hint' }, 'Read-only live log of any agent:'), cmdBox('apiary attach <agent-name>')));
  draw(); page = { update: (ev) => ev.type === 'agent' && draw() };
}

// ---------- agents ----------
function pageAgents() {
  crumbs('Agents', 'All agents');
  const draw = () => {
    const rows = [], hide = (a) => S.orgDone && !a.parentId && a.kind !== 'general'; // with a CEO set up, a project's own lead is the CEO, so it is not listed again
    const walk = (a, d) => { if (!hide(a)) rows.push([a, d, hide(a.parentId ? rootOf(a) : a) ? rootOf(a) : null]); kidsOf(a.id).forEach((k) => walk(k, hide(a) ? 0 : d + 1)); }; S.agents.filter((a) => !a.parentId).sort((a, b) => (b.kind === 'general') - (a.kind === 'general') || a.createdAt - b.createdAt).forEach((l) => walk(l, 0));
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'All agents'), h('p', { class: 'sub-title' }, S.orgDone ? `${rows.length} ${rows.length === 1 ? 'agent' : 'agents'}.` : `${S.agents.length} agents across ${S.agents.filter((a) => !a.parentId).length} ${S.agents.filter((a) => !a.parentId).length === 1 ? 'group' : 'groups'}.`))),
      rows.length ? h('div', { class: 'card scroll-x', style: 'padding:0' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Name', 'Role', 'AI', 'Model', 'Status', 'Branch'].map((t) => h('th', {}, t)))),
        h('tbody', {}, rows.map(([a, d, proj]) => h('tr', {}, h('td', { style: `padding-left:${16 + d * 22}px` }, h('a', { href: `#/project/${rootOf(a).id}`, onclick: () => (S.sel = a.id), style: 'font-weight:600' }, a.name)), h('td', { class: 'hint' }, a.role, proj ? ` · Project: ${proj.name}` : ''), h('td', {}, PNAME[a.provider] || a.provider), h('td', { class: 'mono' }, modelOf(a)), h('td', {}, pill(a.retired ? 'retired' : a.status)), h('td', { class: 'mono hint' }, a.git?.branch || '—')))))) : h('div', { class: 'card empty' }, 'No agents yet.'));
  };
  draw(); page = { update: (ev) => ['agent', 'removed'].includes(ev.type) && draw() };
}

function pageTemplates() {
  crumbs('Agents', 'Saved agents');
  const draw = async () => {
    const defs = await api('/api/defs'); S.defs = defs;
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Saved agents'), h('p', { class: 'sub-title' }, 'Reusable specialists. Any agent can call one by name when it delegates.')), h('button', { class: 'btn primary big', onclick: () => editDef() }, svg(ICON.plus, 16, 2.2), 'New saved agent')),
      defs.length ? h('div', { class: 'grid' }, defs.map((d) => h('div', { class: 'card' }, h('b', {}, d.name), h('p', { class: 'hint', style: 'margin:6px 0' }, d.role || 'No role set'), h('p', { class: 'hint' }, d.provider ? `Always uses ${PNAME[d.provider]}` : 'Uses the caller’s AI'),
        h('div', { class: 'kv', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: () => editDef(d) }, 'Edit'), h('button', { class: 'btn danger', onclick: guard(async () => { await api('/api/defs/' + d.id, 'DELETE'); draw(); }) }, 'Delete'))))) : h('div', { class: 'card empty' }, 'No saved agents yet. Try a “Reviewer” or “Test writer”.'));
  };
  function editDef(d = null) {
    const f = { name: h('input', { type: 'text', value: d?.name || '' }), role: h('input', { type: 'text', value: d?.role || '', placeholder: 'What is it good at?' }), provider: h('select', {}, h('option', { value: '' }, 'Same as the agent that calls it'), S.providers.filter((p) => p.id !== 'mock').map((p) => h('option', { value: p.id, selected: d?.provider === p.id }, p.label))), model: h('input', { type: 'text', value: d?.model || '', placeholder: 'Optional model override' }), instructions: h('textarea', { rows: '5', placeholder: 'Standing instructions, e.g. “Review for security issues first.”' }, d?.instructions || '') };
    f.instructions.value = d?.instructions || '';
    const err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
    const save = h('button', { class: 'btn primary', type: 'button' }, 'Save');
    const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, d ? 'Edit saved agent' : 'New saved agent'), h('label', { class: 'f' }, 'Name', f.name), h('label', { class: 'f' }, 'Role', f.role), h('label', { class: 'f' }, 'AI', f.provider), h('label', { class: 'f' }, 'Model', f.model), h('label', { class: 'f' }, 'Instructions', f.instructions), err, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), save)));
    save.onclick = async () => { try { const b = Object.fromEntries(Object.entries(f).map(([k, e]) => [k, e.value])); await api(d ? '/api/defs/' + d.id : '/api/defs', d ? 'PUT' : 'POST', b); dlg.close(); draw(); } catch (e) { err.textContent = e.message; } };
    document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal();
  }
  draw().catch((e) => toast(e.message, true));
}

function pageRules() {
  crumbs('Agents', 'Delegation rules');
  const L = S.limits;
  const field = (k, label, help, max = 40) => ({ k, el: h('input', { type: 'number', value: L[k], min: '0', max: String(max), 'aria-label': label }), node: (el) => h('label', { class: 'f' }, label, el, h('small', {}, help)) });
  const fs = [field('maxDepth', 'How deep the team can go', '1 = the lead can create sub-agents, 2 = they can create their own. Lower is simpler and cheaper.'), field('maxAgents', 'Maximum agents per project', 'A hard cap on the whole team, including the lead.'), field('maxRounds', 'Delegation rounds per message', 'How many times the lead may hand out work and read reports before it must answer.'), field('maxPeerMessages', 'Agent-to-agent messages per project', 'How many messages agents may send each other. 0 turns teammate messaging off.'), field('maxRetries', 'Retries when a run fails or gets stuck', 'How many times Apiary runs the same job again after a short failure (network, overloaded, stuck) before it changes AI or asks you. Every retry spends tokens, so a lower number costs less. 0 means no retries. The most is 5.', 5),
    field('unblockTries', 'Try a different way, with the strongest AI', 'When a helper fails, how many extra times it is asked to find another approach (using the most capable model) before it is put to you. 0 turns this off. The most is 3.', 3)];
  const appr = h('input', { type: 'checkbox', checked: S.approvalsDefault, 'aria-label': 'Ask before agents create sub-agents or merge changes' });
  const rc = S.recur || { after: 2, days: 30 };
  const recA = h('input', { type: 'number', min: '0', max: '10', value: rc.after, 'aria-label': 'Dig deeper after this many earlier fixes' }), recD = h('input', { type: 'number', min: '1', max: '365', value: rc.days, 'aria-label': 'Within this many days' });
  const rev = h('input', { type: 'checkbox', checked: S.reviewWork !== false, 'aria-label': 'A teammate reviews finished work before it counts as done' });
  const evi = h('input', { type: 'checkbox', checked: S.checkEvidence !== false, 'aria-label': 'Check done against evidence' });
  const fix = h('input', { type: 'checkbox', checked: S.fixFirst !== false, 'aria-label': 'Let a specialist fix stuck work before asking me' });
  view.replaceChildren(h('h1', {}, 'Delegation rules'), h('p', { class: 'sub-title' }, 'Guard rails that keep teams small and costs predictable.'),
    h('div', { class: 'card', style: 'max-width:640px' }, h('label', { class: 'check', style: 'margin-bottom:18px' }, appr, h('span', {}, h('b', {}, 'Ask me first (default for new projects)'), h('small', { class: 'hint', style: 'display:block' }, 'Approve or deny new sub-agents and merges of their work. You can change this per project when you create it.'))),
      h('label', { class: 'check', style: 'margin-bottom:18px' }, rev, h('span', {}, h('b', {}, 'Teammates review finished work'), h('small', { class: 'hint', style: 'display:block' }, 'When a teammate finishes a job, another teammate checks it. If changes are needed it goes back with notes (twice at most), then you are told. Turn off for faster, cheaper runs.'))),
      h('label', { class: 'check', style: 'margin-bottom:18px' }, evi, h('span', {}, h('b', {}, 'Check "done" against evidence'), h('small', { class: 'hint', style: 'display:block' }, 'Before a task is closed, Apiary looks for something to show for it: files changed, commands run, or a full written answer. Files the agent says it made must really be there. If there is nothing, the agent is asked once, then the task is marked stuck.'))),
      h('label', { class: 'check', style: 'margin-bottom:18px' }, fix, h('span', {}, h('b', {}, 'Let a specialist fix stuck work before asking me'), h('small', { class: 'hint', style: 'display:block' }, 'When a task gets stuck for a reason that is not yours to answer (a password, an approval, a decision), the strongest model has one go at finding the cause and fixing it. Only then does it come to you.'))),
      fs.map((f) => f.node(f.el)),
      h('h2', { style: 'margin:22px 0 4px;font-size:14px' }, 'Problems that come back'), h('p', { class: 'hint', style: 'margin:0 0 8px' }, 'A quick fix such as a restart can hide a problem that keeps returning. When the same problem on the same device comes back, Apiary stops repeating the quick fix as the answer: it still brings the service back, then the most capable model looks for the real cause and a permanent fix. This costs more tokens, but only for repeats.'),
      h('label', { class: 'f' }, 'Dig deeper after this many earlier fixes', recA, h('small', {}, '2 (the default) means the third time it happens, 1 the second time. 0 turns this off.')), h('label', { class: 'f' }, 'Counting problems from the last (days)', recD, h('small', {}, 'Older fixes are not counted as the same problem coming back.')),
      h('button', { class: 'btn primary', onclick: guard(async () => { const r = await api('/api/settings', 'PUT', { recur: { after: Number(recA.value), days: Number(recD.value) }, approvalsDefault: appr.checked, reviewWork: rev.checked, checkEvidence: evi.checked, fixFirst: fix.checked, limits: Object.fromEntries(fs.map((f) => [f.k, Number(f.el.value)])) }); S.limits = r.limits; S.recur = r.recur; S.approvalsDefault = r.approvalsDefault; S.reviewWork = rev.checked; S.checkEvidence = evi.checked; S.fixFirst = fix.checked; toast('Saved'); }) }, 'Save')));
}

// ---------- connections ----------
const CINFO = {
  claude: { title: 'Claude Code', login: 'claude', install: 'curl -fsSL https://claude.ai/install.sh | bash', key: 'Anthropic API key', keyUrl: 'console.anthropic.com' },
  codex: { title: 'Codex', login: 'codex login', install: 'npm install -g @openai/codex', key: 'OpenAI API key', keyUrl: 'platform.openai.com' },
  github: { title: 'GitHub', login: 'gh auth login', install: 'See cli.github.com', key: 'Personal access token' },
  gh: { title: 'GitHub tool', login: 'gh auth login', install: 'See cli.github.com' },
};
// Sign in to Claude or Codex from the page: open the sign-in page, paste the code it shows, and Apiary checks it.
function aiSignIn(c, onDone = null) {
  const box = h('div', {}); let timer = null, shownDone = false, lastSig = '', draft = '';
  const base = `/api/ai-login/${c.id}`;
  const signInBtn = (label) => h('button', { class: 'btn primary big', onclick: start }, label);
  const poll = async () => {
    if (!box.isConnected) return;
    let st; try { st = await api(base); } catch { timer = setTimeout(poll, 2500); return; }
    const sig = `${st.state}|${st.url || ''}|${st.code || ''}|${st.message || ''}`;
    if (sig !== lastSig) draw(st);   // only redraw on a real change, so what you are typing is not wiped
    if (['starting', 'waiting', 'checking'].includes(st.state)) timer = setTimeout(poll, 1500);
    else if (st.state === 'done' && !shownDone) { shownDone = true; toast(`Signed in to ${CINFO[c.id].title}`); if(onDone){onDone();void refreshConns();}else void refreshConns().then(()=>route()); }
  };
  const start = guard(async () => { draw({ state: 'starting' }); draw(await api(base, 'POST')); clearTimeout(timer); timer = setTimeout(poll, 1000); });
  const draw = (st) => {
    lastSig = `${st.state}|${st.url || ''}|${st.code || ''}|${st.message || ''}`;
    if (st.state === 'starting') box.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Getting the sign-in link…'));
    else if (st.state === 'waiting' && st.device) {
      // Codex: the page shows a short code to type on the sign-in page. Nothing to paste back; this page updates by itself.
      box.replaceChildren(
        h('p', { style: 'margin:0 0 6px' }, h('b', {}, '1.'), ' Open the sign-in page and type this code:'),
        h('div', { class: 'cmd mono', style: 'justify-content:center;font-size:1.7em;letter-spacing:.14em' }, h('code', { 'aria-label': 'One-time code' }, st.code || '…'), st.code ? h('button', { type: 'button', onclick: () => copy(st.code) }, 'Copy') : null),
        h('div', { class: 'kv', style: 'margin:10px 0' }, h('a', { class: 'btn primary', href: st.url || '#', target: '_blank', rel: 'noopener' }, 'Open the sign-in page'),
          h('button', { class: 'btn', onclick: guard(async () => { await api(base, 'DELETE'); clearTimeout(timer); draw({ state: 'idle' }); }) }, 'Cancel')),
        h('p', { class: 'hint', role: 'status' }, h('b', {}, '2.'), ' Approve it there. This page updates by itself.'));
    } else if (st.state === 'waiting') {
      const code = h('input', { type: 'text', autocomplete: 'off', placeholder: 'Paste the code here', 'aria-label': 'Code from the sign-in page', value: draft, oninput: (e) => { draft = e.target.value; } });
      const send = guard(async () => { await api(base + '/code', 'POST', { code: code.value }); code.value = ''; draft = ''; draw({ state: 'checking' }); clearTimeout(timer); timer = setTimeout(poll, 1000); });
      box.replaceChildren(
        h('p', { style: 'margin:0 0 6px' }, h('b', {}, '1.'), ' Open the sign-in page and approve:'),
        h('div', { class: 'kv', style: 'margin:6px 0' }, h('a', { class: 'btn primary', href: st.url || '#', target: '_blank', rel: 'noopener' }, 'Open the sign-in page'),
          h('button', { class: 'btn', onclick: guard(async () => { await api(base, 'DELETE'); clearTimeout(timer); draw({ state: 'idle' }); }) }, 'Cancel')),
        h('p', { style: 'margin:6px 0 0' }, h('b', {}, '2.'), ' Copy the code it shows you, paste it here:'),
        h('div', { class: 'kv', style: 'margin-top:6px' }, code, h('button', { class: 'btn primary', onclick: send }, 'Sign in')),
        h('p', { class: 'hint' }, 'Apiary never sees your password. The code goes straight to the sign-in and is not kept.'));
    } else if (st.state === 'checking') box.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Checking the code…'));
    else if (st.state === 'failed') box.replaceChildren(h('p', { class: 'pill err', role: 'alert', style: 'white-space:normal' }, st.message || 'The sign-in did not finish.'), h('div', { class: 'kv', style: 'margin-top:8px' }, signInBtn('Try again')));
    else if (st.state === 'done') box.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Signed in. Testing the connection…'));
    else box.replaceChildren(signInBtn(`Sign in to ${CINFO[c.id].title}`), h('p', { class: 'hint' }, c.id === 'codex' ? 'You get a short code and type it on the sign-in page. No terminal needed.' : 'You approve in your browser, then paste the code it shows. No terminal needed.'));
  };
  draw({ state: 'idle' }); poll();
  return box;
}
// Sign in to GitHub from the page: the person gets a short code, types it at github.com, and Apiary waits.
function ghSignIn(c, onDone = () => route()) {
  const box = h('div', {}); let timer = null, shownDone = false;
  const redraw = () => { timer = null; onDone(); };
  const poll = async () => {
    if (!box.isConnected) return;
    let st; try { st = await api('/api/github/login'); } catch { timer = setTimeout(poll, 2500); return; }
    draw(st);
    if (st.state === 'waiting' || st.state === 'starting') timer = setTimeout(poll, 1500);
    else if (st.state === 'done' && !shownDone) { shownDone = true; toast('Signed in to GitHub'); refreshConns().then(redraw); }
  };
  const start = guard(async () => { box.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Getting a code from GitHub…')); draw(await api('/api/github/login', 'POST')); clearTimeout(timer); timer = setTimeout(poll, 1200); });
  const signInBtn = (label) => h('button', { class: 'btn primary big', onclick: start }, label);
  const draw = (st) => {
    if (st.state === 'waiting' || st.state === 'starting') {
      box.replaceChildren(
        h('p', { style: 'margin:0 0 6px' }, h('b', {}, '1.'), ' Open GitHub and type this code:'),
        h('div', { class: 'cmd mono', style: 'justify-content:center;font-size:1.7em;letter-spacing:.14em' }, h('code', { 'aria-label': 'One-time code' }, st.code || '…'), st.code ? h('button', { type: 'button', onclick: () => copy(st.code) }, 'Copy') : null),
        h('div', { class: 'kv', style: 'margin:10px 0' }, h('a', { class: 'btn primary', href: st.url || 'https://github.com/login/device', target: '_blank', rel: 'noopener' }, 'Open github.com'),
          h('button', { class: 'btn', onclick: guard(async () => { await api('/api/github/login', 'DELETE'); clearTimeout(timer); draw({ state: 'idle' }); }) }, 'Cancel')),
        h('p', { class: 'hint', role: 'status' }, h('b', {}, '2.'), ' Approve it on GitHub. This page updates by itself.'));
    } else if (st.state === 'failed') {
      box.replaceChildren(h('p', { class: 'pill err', role: 'alert', style: 'white-space:normal' }, st.message || 'The sign-in did not finish.'), h('div', { class: 'kv', style: 'margin-top:8px' }, signInBtn('Try again')));
    } else if (st.state === 'done') {
      box.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Signed in. Checking…'));
    } else box.replaceChildren(signInBtn('Sign in with GitHub'), h('p', { class: 'hint' }, 'GitHub shows a short code. You type it on github.com and press approve. Apiary never sees your password.'));
  };
  draw({ state: 'idle' }); poll();
  return box;
}
function connCard(c, full = false) {
  const info = CINFO[c.id], isGh = c.id === 'github', webM = isGh ? 'token' : 'api';
  const readiness=c.readiness||{status:c.ready?'untested':'missing'};
  const ok = isGh ? c.status?.ok : readiness.status==='verified';
  const connectionLabel=isGh?(ok?'Connected':'Not connected'):({verified:'Test passed',untested:'Not tested',missing:'Not configured',stale:'Test outdated',failed:'Test failed'}[readiness.status]||'Not tested');
  const connectionBadge=h('span',{class:'pill '+(ok?'ok':readiness.status==='untested'||readiness.status==='stale'?'':'err')},connectionLabel);
  const lastCheck=h('p',{class:'hint'},!isGh&&readiness.at?'Last explicit test: '+new Date(readiness.at).toLocaleString():!isGh?'An installed CLI or saved key does not prove sign-in or model availability.':'');
  const key = h('input', { type: 'password', autocomplete: 'off', placeholder: (isGh ? c.token : c.api).saved ? `Saved ${(isGh ? c.token : c.api).hint} — type to replace` : isGh ? 'ghp_… or github_pat_…' : 'Paste key', 'aria-label': info.key });
  const model = isGh ? null : h('input', { type: 'text', value: c.api.model || '', placeholder: c.id === 'codex' ? 'Model name (required for web)' : 'claude-sonnet-5-5' });
  const result = h('p', { class: 'hint', role: 'status' });
  const setMethod = guard(async (m) => { await api('/api/connections/' + c.id, 'PUT', { method: m }); await refreshConns(); route(); });
  const ghBody = () => h('div', {},
    c.status?.ok ? h('p', {}, h('span', { class: 'pill ok' }, `Signed in as ${c.status.account || 'unknown'}`)) : null,
    !c.cli.found
      ? h('div', {}, h('p', {}, 'Apiary needs the free GitHub tool to sign in. It installs for this user only, with no password needed.'), h('div', { class: 'kv' }, installBtn('gh', () => route(), 'Install GitHub tool for me')),
          h('p', { class: 'hint' }, 'Prefer to do it yourself? See cli.github.com, or switch to Web · token above.'))
      : c.status?.ok ? null : ghSignIn(c),
    c.cli.found && c.cli.version ? h('p', { class: 'hint mono' }, c.cli.version) : null,
    c.cli.found && !c.status?.ok && c.status?.reason && !/Not signed in/.test(c.status.reason) ? h('p', { class: 'hint' }, c.status.reason) : null,
    h('details', { style: 'margin-top:10px' }, h('summary', { class: 'hint' }, 'Prefer the terminal?'), h('p', { class: 'hint' }, 'Run this once. Apiary reuses the login:'), cmdBox(info.login)));
  const body = isGh && c.method === 'cli' ? ghBody() : c.method === 'cli'
    ? h('div', {}, h('p', {}, c.cli.found ? h('span', {}, h('span', { class: 'pill ok' }, 'Found'), ' ', h('span', { class: 'mono hint' }, `${c.cli.path}${c.cli.version ? ' · ' + c.cli.version : ''}`)) : h('span', {}, h('span', { class: 'pill err' }, 'Not installed'))),
      c.cli.found ? null : h('div', {}, isGh ? null : h('div', { class: 'kv', style: 'margin-bottom:6px' }, installBtn(c.id, () => route())), h('p', { class: 'hint' }, isGh ? 'Install it:' : 'Or run it yourself:'), cmdBox(info.install)),
      !isGh && (c.id === 'claude' || c.id === 'codex') && c.cli.found ? aiSignIn(c) : null,
      h('p', { class: 'hint' }, isGh ? 'Sign in once in a terminal. Apiary reuses that login:' : 'Or log in once in a terminal. Apiary reuses that login — no key needed:'), cmdBox(info.login),
      isGh && c.status ? h('p', { class: 'hint' }, c.status.ok ? `Signed in as ${c.status.account || 'unknown'}` : c.status.reason) : null)
    : h('div', {}, h('label', { class: 'f' }, info.key, key, h('small', {}, isGh ? h('span', {}, 'Needs “repo” access. Stored only on this machine in a private file. ', h('a', { href: 'https://github.com/settings/tokens/new?scopes=repo&description=Apiary', target: '_blank', rel: 'noopener', style: 'text-decoration:underline' }, 'Create one on GitHub (the form is filled in for you)')) : `From ${info.keyUrl}. Stored only on this machine in a private file. Web agents can chat but cannot edit files.`)), model ? h('label', { class: 'f' }, 'Model', model) : null,
      h('button', { class: 'btn', onclick: guard(async () => { const p = { method: webM }; if (key.value) p[isGh ? 'token' : 'apiKey'] = key.value; if (model) p.model = model.value; await api('/api/connections/' + c.id, 'PUT', p); toast('Saved'); await refreshConns(); route(); }) }, 'Save'));
  return h('div', { class: 'card' },
    h('div', { class: 'kv', style: 'justify-content:space-between;margin-bottom:14px' }, h('h2', { style: 'margin:0' }, info.title), connectionBadge),
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Connection method', style: 'margin-bottom:16px' },
      h('button', { 'aria-pressed': String(c.method === 'cli'), onclick: () => c.method !== 'cli' && setMethod('cli') }, isGh ? 'Sign in' : 'Terminal'),
      h('button', { 'aria-pressed': String(c.method === webM), onclick: () => c.method !== webM && setMethod(webM) }, isGh ? 'Web · token' : 'Web · API key')),
    body, lastCheck,
    h('div', { class: 'kv', style: 'margin-top:12px' }, h('button', { class: 'btn', onclick: guard(async (e) => { const b = e.currentTarget; b.disabled = true; result.textContent = 'Testing…'; try { const r = await api(`/api/connections/${c.id}/test`, 'POST', {}); result.textContent = r.ok ? '✔ ' + r.detail : '✘ ' + r.error; result.style.color = r.ok ? 'var(--ok-text)' : 'var(--err)'; await refreshConns(); const current=S.conns.find(x=>x.id===c.id); if(!isGh&&current?.readiness){const check=current.readiness; connectionBadge.textContent=({verified:'Test passed',untested:'Not tested',missing:'Not configured',stale:'Test outdated',failed:'Test failed'}[check.status]||'Not tested');connectionBadge.className='pill '+(check.status==='verified'?'ok':check.status==='failed'||check.status==='missing'?'err':'');lastCheck.textContent=check.at?'Last explicit test: '+new Date(check.at).toLocaleString():'No completed connection test';} } finally { b.disabled = false; } }) }, 'Test connection'), result));
}
function pageConnections() {
  crumbs('Connections', 'Overview');
  view.replaceChildren(h('h1', {}, 'Connections'), h('p', { class: 'sub-title' }, 'Connect each service through your terminal or through the web. You can mix them.'), h('div', { class: 'hint' }, 'Loading…'));
  refreshConns().then(() => view.replaceChildren(h('h1', {}, 'Connections'), h('p', { class: 'sub-title' }, 'Connect each service through your terminal or through the web. You can mix them.'), getStartedCard(() => pageConnections()) || h('span'), h('div', { class: 'grid', style: 'grid-template-columns:repeat(auto-fit,minmax(340px,1fr))' }, S.conns.map((c) => connCard(c)))));
}
function pageConnection(id) {
  crumbs('Connections', CINFO[id].title);
  refreshConns().then(() => view.replaceChildren(h('div', { class: 'kv', style: 'gap:10px;align-items:center' }, h('h1', {}, CINFO[id].title), id === 'claude' || id === 'codex' ? guideChip(id) : null), h('p', { class: 'sub-title' }, 'Choose how Apiary reaches it.'), h('div', { style: 'max-width:640px' }, connCard(S.conns.find((c) => c.id === id)))));
}

// ---------- shared helpers for the 0.6.0 pages ----------
const fmtTok = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n || 0));
// ---------- chat bubbles ----------
const CB_COLOURS = ['#2563eb', '#16a34a', '#d97706', '#9333ea', '#db2777', '#0891b2', '#dc2626', '#4f46e5', '#65a30d', '#c2410c'];
const colourOf = (id) => { let x = 0; for (const c of String(id || '')) x = (x * 31 + c.charCodeAt(0)) >>> 0; return CB_COLOURS[x % CB_COLOURS.length]; };
const timeOf = (ts) => (ts ? new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
const initials = (name) => String(name || '?').split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join('');
// Short IDs (T-0012 task, TK-0003 ticket, AP-0007 approval, SC-0002 secret) become small chips with a status icon.
// The index maps each ID to what it is and how it is going, and is refreshed as needed. Colour never stands alone: each state has its own icon.
const taskIdx = { map: {}, ips: {}, at: 0, loading: false };
const REF_STATE = {
  done: ['✓', 'Done'], blocked: ['⛔', 'Needs you'], progress: ['⏳', 'Working'], waiting: ['✋', 'Waiting'],
  todo: ['○', 'To do'], later: ['💤', 'Back burner'], cancelled: ['⊘', 'Cancelled'], secret: ['🔑', 'Secret'],
};
async function loadTaskIndex() {
  if (taskIdx.loading) return;
  taskIdx.loading = true;
  try { const r = await api('/api/refs'); taskIdx.map = r.refs || {}; taskIdx.ips = r.ips || {}; } catch { /* keep the old index */ }
  taskIdx.at = Date.now(); taskIdx.loading = false;
}
function refreshTaskIndex() { if (!taskIdx.loading && Date.now() - taskIdx.at > 4000) loadTaskIndex().then(() => { const f = window.__drawChat; if (f) f(); }); }
// One chip: the ID with its icon beside it. Hovering shows the name and the status (a secret shows its name only).
function refChip(code) {
  const r = taskIdx.map[code];
  if (!r) return code;
  const [icon, word] = REF_STATE[r.state] || REF_STATE.todo;
  const title = r.kind === 'secret' ? `${code} · ${r.title} (secret)` : `${code} · ${r.title} · ${r.label || word}`;
  return h('a', { class: `idchip st-${r.state}`, href: r.href || '#', title, 'aria-label': title }, h('span', { class: 'idc' }, code), h('span', { class: 'idi', 'aria-hidden': 'true' }, icon));
}
// Plain text with task/approval chips (T-0004), `inline code` and ``` fenced blocks ```. Fenced blocks get a Copy button.
// An internal IP address in a message: when it is on the map, show the name beside it and link to its box.
function ipRef(ip) {
  const d = taskIdx.ips[ip];
  if (!d) return ip;
  return h('span', { class: 'ipref' }, ip, ' (', h('a', { href: '#/infrastructure/map', title: `${d.name} is on the map. Click to show it.`, onclick: () => { S.mapFocus = d.id; } }, d.name), ')');
}
function chipsIn(str) {
  const out = []; let last = 0;
  for (const m of str.matchAll(/\b(?:T|TK|AP|SC)-\d{4,}\b|\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[01])(?:\.\d{1,3}){2})\b/g)) { out.push(str.slice(last, m.index)); out.push(/^\d/.test(m[0]) ? ipRef(m[0]) : refChip(m[0])); last = m.index + m[0].length; }
  out.push(str.slice(last));
  return out;
}
function codeBlock(code, lang) {
  const text = code.replace(/[ \t]+$/gm, '').replace(/^\s*\n/, '').trim();   // no stray blank lines or spaces at either end
  const btn = h('button', { type: 'button', class: 'copy', 'aria-label': 'Copy this code', onclick: async () => {
    try { await navigator.clipboard.writeText(text); } catch { const t = h('textarea', { style: 'position:fixed;opacity:0' }); t.value = text; document.body.append(t); t.select(); try { document.execCommand('copy'); } catch { /* nothing more to try */ } t.remove(); }
    btn.textContent = 'Copied'; setTimeout(() => { btn.textContent = 'Copy'; }, 1500);
  } }, 'Copy');
  return h('div', { class: 'codeblock' }, h('div', { class: 'cb-bar' }, h('span', {}, lang || 'code'), btn), h('pre', { tabindex: '0', oncopy: (e) => { const sel = String(getSelection()).replace(/[ \t]+$/gm, '').trim(); if (sel) { e.clipboardData.setData('text/plain', sel); e.preventDefault(); } } }, h('code', {}, text)));
}
function linkify(text) {
  const str = String(text ?? ''), out = [];
  let last = 0;
  // an unfinished block (the AI is still typing) is already shown as code
  for (const m of str.matchAll(/```[ \t]*([\w+#.-]*)[ \t]*\n([\s\S]*?)(?:\n?```|$)/g)) {
    out.push(...inlineCode(unwall(str.slice(last, m.index))));
    out.push(codeBlock(m[2], m[1]));
    last = m.index + m[0].length;
  }
  out.push(...inlineCode(unwall(str.slice(last).replace(/^\n/, ''))));
  return out;
}

// Long plain text (task details, approval details, reports) shown properly: paragraphs, lists, code, bold labels.
// Works on text people or agents wrote without any markup: "Steps: (1) do this (2) do that" becomes a numbered list.
// Break a wall of text into readable paragraphs: numbered "(1) ... (2) ..." runs become a list, "Label:" sentences start a new
// paragraph, and long runs of sentences are cut into short groups. Text that is already laid out (it has line breaks) is kept.
const ABBR = /(?:e\.g|i\.e|vs|etc|approx|no|cf|incl|esp)$/i;
function unwall(text) {
  const src = String(text ?? '');
  return src.split('\n').map((line) => {
    if (line.length < 260) return line;
    let t = line;
    const marks = [...t.matchAll(/\((\d{1,2})\)\s+/g)];
    if (marks.length >= 2 && marks[0][1] === '1') {
      const pre = t.slice(0, marks[0].index).trim();
      const items = marks.map((mk, k) => t.slice(mk.index + mk[0].length, k + 1 < marks.length ? marks[k + 1].index : undefined).trim().replace(/[;,]$/, ''));
      const tail = items[items.length - 1].match(/^(.*?[.!?])\s+((?:[A-Z][\w ]{0,30}:\s).*)$/);
      let after = ''; if (tail) { items[items.length - 1] = tail[1]; after = tail[2]; }
      else { const last = items[items.length - 1], sp = last.match(/^(.*?[.!?])\s+([A-Z].{30,})$/); if (sp && last.length > 90) { items[items.length - 1] = sp[1]; after = sp[2]; } }
      const lab = pre.match(/^(.*[.!?])\s+([A-Z][\w ]{0,30}:)$/);
      return [lab ? unwall(lab[1]) : pre ? unwall(pre) : '', lab ? lab[2] : '', items.map((x, k) => `${k + 1}. ${x}`).join('\n'), after ? unwall(after) : ''].filter(Boolean).join('\n\n');
    }
    const parts = []; let from = 0;
    for (const m of t.matchAll(/([.!?])\s+(?=[A-Z(`])/g)) {
      const before = t.slice(from, m.index + 1);
      if (ABBR.test(t.slice(Math.max(0, m.index - 6), m.index))) continue;
      parts.push(before.trim()); from = m.index + m[0].length;
    }
    parts.push(t.slice(from).trim());
    const paras = []; let cur = '';
    for (const sent of parts.filter(Boolean)) {
      const label = /^[A-Z][\w ]{0,24}:\s/.test(sent);
      if (cur && (label || cur.length >= 220)) { paras.push(cur); cur = ''; }
      cur = cur ? cur + ' ' + sent : sent;
    }
    if (cur) paras.push(cur);
    return paras.join('\n\n');
  }).join('\n');
}
function richInline(str) {
  const out = []; let last = 0;
  const re = /`([^`\n]+)`|\*\*([^*\n]+)\*\*|(?<![\w/])((?:~\/|\/)[\w.@+\-]+(?:\/[\w.@+\-]*)+|\/(?:srv|etc|var|usr|opt|mnt|tmp|home|root)\b)(?![\w])|\b((?:\d{1,3}\.){3}\d{1,3})\b|(?:^|(?<=[.!?]\s))([A-Z][A-Za-z ]{2,26}):(?=\s)/g;
  for (const m of str.matchAll(re)) {
    out.push(...chipsIn(str.slice(last, m.index)));
    if (m[1] !== undefined) out.push(h('code', { class: 'ic' }, m[1]));
    else if (m[2] !== undefined) out.push(h('b', {}, m[2]));
    else if (m[3] !== undefined || m[4] !== undefined) out.push(h('code', { class: 'ic' }, (m[3] ?? m[4]).replace(/[.,;:]+$/, '')), (m[3] ?? m[4]).match(/[.,;:]+$/)?.[0] || '');
    else out.push(h('b', {}, m[5] + ':'));
    last = m.index + m[0].length;
  }
  out.push(...chipsIn(str.slice(last)));
  return out;
}
function rich(text, cls = '', keep = false) {   // keep: the writer's own line breaks stay as typed
  const src = String(text ?? '').replace(/\r\n/g, '\n').replace(/\n[ \t]+(?=\n)/g, '\n').trim();
  if (!src) return null;
  const root = h('div', { class: ('rich ' + cls).trim() });
  const para = (t) => { for (const x of (keep ? t.trim() : unwall(t.trim())).split(/\n{2,}/)) if (x.trim()) root.append(h('p', {}, ...(keep ? x.trim().split('\n').flatMap((ln, k) => [...(k ? [h('br')] : []), ...richInline(ln.trim())]) : richInline(x.trim())))); };
  const list = (tag, items, props = {}) => root.append(h(tag, props, items.map((x) => h('li', {}, ...richInline(x.trim())))));
  const bulletMarker = /^\s*[-*•]\s+/;
  const orderedMarker = /^\s*(\d+)[.)]\s+/;
  const heading = /^\s*#{1,4}\s+/;
  let nextNumber = 1, continuingAfterCode = false;
  const blockOf = (blk) => {
    const lines = blk.split('\n').filter((l) => l.trim());
    let i = 0;
    while (i < lines.length) {
      const ln = lines[i];
      if (bulletMarker.test(ln)) {
        const items = [];
        while (i < lines.length && bulletMarker.test(lines[i])) items.push(lines[i++].replace(bulletMarker, ''));
        list('ul', items);
        nextNumber = 1;
        continuingAfterCode = false;
        continue;
      }
      const marker = orderedMarker.exec(ln);
      if (marker) {
        const first = Number(marker[1]);
        const start = first === 1 ? nextNumber : first;
        const items = [];
        while (i < lines.length && orderedMarker.test(lines[i])) items.push(lines[i++].replace(orderedMarker, ''));
        list('ol', items, start === 1 ? {} : { start });
        nextNumber = start + items.length;
        continuingAfterCode = false;
        continue;
      }
      if (heading.test(ln)) {
        root.append(h('h4', {}, ...richInline(ln.replace(heading, ''))));
        nextNumber = 1;
        continuingAfterCode = false;
        i++;
        continue;
      }
      if (!continuingAfterCode) nextNumber = 1;
      const buf = []; while (i < lines.length && !/^\s*([-*•]|\d+[.)]|#{1,4})\s+/.test(lines[i])) buf.push(lines[i++]);
      const t = buf.join(keep ? '\n' : ' ');
      const u = keep ? t : unwall(t);
      if (u !== t) u.split(/\n{2,}/).forEach((x) => blockOf(x)); else para(t);
    }
  };
  let last = 0;
  for (const m of src.matchAll(/```[ \t]*([\w+#.-]*)[ \t]*\n([\s\S]*?)(?:\n?```|$)/g)) {
    for (const blk of src.slice(last, m.index).split(/\n{2,}/)) blockOf(blk);
    root.append(codeBlock(m[2], m[1])); last = m.index + m[0].length;
    // Code and its explanatory prose can sit between steps in the same list.
    continuingAfterCode = nextNumber !== 1;
  }
  for (const blk of src.slice(last).split(/\n{2,}/)) blockOf(blk);
  return root;
}

function boldIn(str) { const out = []; let last = 0; for (const m of str.matchAll(/\*\*([^*\n]+)\*\*/g)) { out.push(...chipsIn(str.slice(last, m.index)), h('b', {}, m[1])); last = m.index + m[0].length; } out.push(...chipsIn(str.slice(last))); return out; }
function inlineCode(str) {
  const out = []; let last = 0;
  for (const m of str.matchAll(/`([^`\n]+)`/g)) { out.push(...boldIn(str.slice(last, m.index))); out.push(h('code', { class: 'ic' }, m[1])); last = m.index + m[0].length; }
  out.push(...boldIn(str.slice(last)));
  return out;
}
// Collapse consecutive copies of the rule's command approval notice for display.
function groupCommandApprovals(messages) {
  const grouped = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    const match = message.role === 'system' && /^Allowed automatically by your rule: (.+) wants to run a command$/.exec(message.text);
    if (!match) {
      grouped.push(message);
      continue;
    }
    let end = i + 1;
    while (messages[end]?.role === 'system' && messages[end].text === message.text) end++;
    const count = end - i;
    grouped.push(count === 1 ? message : { ...message, text: `Allowed automatically by your rule: ${count} commands for ${match[1]}` });
    i = end - 1;
  }
  return grouped;
}

// side: 'me' (yours, right) or 'them' (an agent, left, in its colour)
// A report holds several sub-agents' replies under "### Name (T-…)" headings. Each one is shown under its own name.
function reportBubbles(text, time) {
  const str = String(text || '');
  const cut = str.search(/^\s*(Notes from Apiary:|Continue:)/m);
  const main = cut >= 0 ? str.slice(0, cut) : str;
  const rest = cut >= 0 ? str.slice(cut).trim() : '';
  const out = main.split(/^### /m).slice(1).map((sec) => {
    const nl = sec.indexOf('\n');
    const head = (nl < 0 ? sec : sec.slice(0, nl)).trim();
    const body = nl < 0 ? '' : sec.slice(nl + 1).trim();
    const name = head.replace(/\s*\(T-\d+[^)]*\)\s*$/, '').trim() || 'Sub-agent';
    return bubble('them', name, colourOf(name), time, linkify(body || '(no reply)'));
  });
  if (rest) out.push(h('div', { class: 'cb-line' }, ...linkify(rest)));
  return out.length ? out : [bubble('them', 'Report', '#64748b', time, linkify(str))];
}

// ---------- attachments ----------
const MAX_ATTACHMENTS = 6;
const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024;
const inlineImage = /^image\/(png|jpeg|gif|webp)$/;
const readAttachment = (blob) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(new Error('Could not read that file.'));
  reader.readAsDataURL(blob);
});
// Big pictures (phone screenshots especially) are shrunk in the browser first: smaller to send and cheaper for the AI to read.
async function shrinkImage(file) {
  if (file.type === 'image/gif' || file.size < 1.2 * 1024 * 1024) return file;
  try {
    const bmp = await createImageBitmap(file), k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.86)) || file;
  } catch { return file; }
}
document.addEventListener('paste', (e) => {
  if (!e.defaultPrevented) ACTIVE_ATTACH?.onPaste(e);
});
// Keep dropped files from navigating the browser away from Apiary.
for (const ev of ['dragover', 'drop']) window.addEventListener(ev, (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
const picUrl = (id) => `/api/images/${encodeURIComponent(id)}`;
const attachmentPreview = ({ id, name }, sent = false) => {
  if (id.startsWith('file-')) {
    const label = name || 'Attached file';
    const props = { class: 'file-attachment', title: label };
    return sent
      ? h('a', { ...props, href: `/api/attachments/${encodeURIComponent(id)}`, download: label }, label)
      : h('span', props, label);
  }
  const pic = h('img', { class: 'pic', src: picUrl(id), alt: name || 'Attached picture', loading: 'lazy' });
  return sent ? h('a', { href: picUrl(id), target: '_blank', rel: 'noopener', title: name }, pic) : pic;
};
const picStrip = (list) => list?.length ? h('div', { class: 'pics' }, list.map((item) => attachmentPreview(item, true))) : null;

function attacher(initial = []) {
  let items = [...initial], uploading = 0;
  const strip = h('div', { class: 'pics pending', hidden: !items.length });
  const draw = () => {
    strip.hidden = !items.length && !uploading;
    strip.replaceChildren(...items.map((item, i) => h('span', { class: 'pic-wrap' },
      attachmentPreview(item),
      h('button', { type: 'button', class: 'pic-x', 'aria-label': `Remove ${item.name}`, onclick: () => { items.splice(i, 1); draw(); } }, '×'))));
    if (uploading) strip.append(h('small', { class: 'hint', role: 'status' }, 'Uploading attachments…'));
  };
  const available = () => !btn.disabled && btn.getClientRects().length > 0;
  const add = async (files) => {
    if (!available()) return;
    const batch = [...files].slice(0, MAX_ATTACHMENTS - items.length - uploading);
    if (batch.length < files.length) toast(`You can attach up to ${MAX_ATTACHMENTS} files.`, true);
    uploading += batch.length;
    draw();
    for (const item of batch) {
      try {
        const picture = inlineImage.test(item.type);
        const blob = picture ? await shrinkImage(item) : item;
        if (blob.size > MAX_ATTACHMENT_BYTES) throw new Error(`${item.name || 'The attachment'} exceeds the 8 MB limit.`);
        const data = await readAttachment(blob);
        items.push(await api(picture ? '/api/images' : '/api/attachments', 'POST', { name: item.name || (picture ? 'screenshot.png' : 'attachment'), data }));
      } catch (e) { toast(e.message, true); }
      finally { uploading--; draw(); }
    }
  };
  const file = h('input', { type: 'file', multiple: true, hidden: true, onchange: (e) => { add(e.target.files); e.target.value = ''; } });
  const btn = h('button', { type: 'button', class: 'btn attach', title: 'Attach files, or drop files or paste a screenshot here', 'aria-label': 'Attach files', onclick: () => file.click() }, 'Attach');
  const onPaste = (e) => { if (available() && e.clipboardData?.files.length) { e.preventDefault(); add(e.clipboardData.files); } };
  const dropOn = (node) => {
    node.addEventListener('dragover', (e) => { if (available() && [...(e.dataTransfer?.types || [])].includes('Files')) { e.preventDefault(); node.classList.add('dropping'); } });
    node.addEventListener('dragleave', (e) => { if (!node.contains(e.relatedTarget)) node.classList.remove('dropping'); });
    node.addEventListener('drop', (e) => {
      node.classList.remove('dropping');
      if (!available() || !e.dataTransfer?.files?.length) return;
      e.preventDefault();
      if (e.attachHandled) return;
      e.attachHandled = true;
      add(e.dataTransfer.files);
    });
  };
  draw();
  return {
    btn, file, strip, onPaste, dropOn,
    uploading: () => uploading > 0,
    items: () => items.map(({ id, name }) => ({ id, name })),
    clear: (sent = items) => { items = items.filter((item) => !sent.some(({ id }) => id === item.id)); draw(); },
  };
}

function bubble(side, who, colour, time, body) {
  const bub = h('div', { class: 'cb-bub', style: side === 'them' ? `--c:${colour}` : '' },
    who ? h('div', { class: 'cb-who', style: `color:${colour}` }, who) : null,
    h('div', { class: 'cb-text' }, ...(Array.isArray(body) ? body : [body])),
    time ? h('small', { class: 'cb-time' }, time) : null);
  return side === 'me' ? h('div', { class: 'cb-row me' }, bub)
    : h('div', { class: 'cb-row them' }, h('span', { class: 'cb-av', style: `background:${colour}` }, initials(who)), bub);
}

const debounce = (fn, ms = 700) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const dlgOpen = (title, ...body) => { const d = h('dialog', {}, h('form', { method: 'dialog' }, h('h2', {}, title), ...body)); document.body.append(d); d.addEventListener('close', () => d.remove()); d.showModal(); return d; };

// ---------- usage numbers shown next to the connections ----------
function sideConnection(c) {
  const link = { href: `#/connections/${c.id}`, onclick: () => $('#side').classList.remove('open') };
  if (c.id === 'github') {
    const ok = c.status?.ok, label = ok ? (c.method === 'cli' ? 'Terminal' : 'Web · token') : 'Not connected';
    return h('a', { ...link, class: 'conn-row', title: `GitHub: ${label}` }, h('span', { class: 'dot ' + (ok ? 'ok' : 'err') }), h('span', {}, 'GitHub'), h('small', {}, label));
  }
  const name = c.id === 'claude' ? 'Claude Code' : 'Codex';
  const check = c.readiness?.status || (c.ready ? 'untested' : 'missing');
  const limited = check === 'failed' && c.readiness?.category === 'limit';
  const status = check === 'verified' || limited ? 'OK' : check === 'failed' || check === 'missing' ? 'Error' : 'Unknown';
  const detail = limited ? 'Provider responded with a usage limit' : ({
    verified: 'Last connection check passed', failed: 'Last connection check failed', missing: 'Connection is not configured', stale: 'Connection check is outdated', untested: 'Connection has not been tested'
  }[check]);
  const tone = status === 'OK' ? 'ok' : status === 'Error' ? 'err' : '';
  const report = S.reported?.[c.id];
  const usage = report?.ok && report.windows.reduce((highest, current) =>
    Number.isFinite(current.pct) && (!highest || current.pct > highest.pct) ? current : highest, null);
  const pct = usage ? Math.max(0, Math.min(100, Math.round(usage.pct))) : null;
  const usageLabel = usage ? `${name} ${usage.label} usage${report.source === 'last-session' ? ' from the last recorded session' : ''}` : `${name} usage unavailable`;
  const usageTone = pct >= 100 ? 'var(--err)' : pct >= 80 ? 'var(--warn)' : 'var(--ok)';
  const refreshing = S.refreshing?.has(c.id) || false;
  const gauge = h('span', { class: 'conn-gauge', role: usage ? 'meter' : 'img', 'aria-label': usageLabel,
      'aria-valuemin': usage ? '0' : null, 'aria-valuemax': usage ? '100' : null, 'aria-valuenow': pct,
      style: `--gauge-fill:${(pct ?? 0) * 2.7}deg;--gauge-tone:${usageTone}` }, pct == null ? '—' : `${pct}%`);
  const usageDetail = usage ? `${pct}% · ${usageLabel}` : usageLabel;
  return h('div', { class: 'conn-row conn-ai' },
    h('a', { ...link, class: 'conn-ai-link', title: detail }, h('span', { class: 'dot ' + tone }), h('span', {}, name)),
    h('button', { type: 'button', class: 'conn-gauge-refresh', 'data-usage-refresh': c.id, 'aria-label': `Refresh ${name} usage`,
      'aria-description': usageDetail, 'aria-busy': String(refreshing), 'aria-disabled': String(refreshing), title: `Refresh usage · ${usageDetail}`,
      onclick: () => refreshProviderUsage(c.id) }, gauge),
    h('small', { class: 'conn-state ' + tone, title: detail }, status));
}

async function loadUsage() {
  try {
    S.usage = await api('/api/usage?days=14');
    const l = await api('/api/provider-usage');
    for (const id of ['claude', 'codex']) {
      const current = S.reported?.[id], next = l.limits[id];
      if (S.refreshing?.has(id) || (next && current?.fetchedAt > next.fetchedAt)) continue;
      (S.reported ||= {})[id] = next;
    }
    if (l.pending?.length) setTimeout(loadUsage, 4000);
    renderSide();
  } catch { /* not ready */ }
}
setInterval(() => { if (!document.hidden) loadUsage(); }, 60000);
const untilText = (iso) => { const m = Math.round((Date.parse(iso) - Date.now()) / 60000); if (!(m > 0)) return 'resets soon'; if (m < 90) return `resets in ${m} min`; if (m < 2880) return `resets in ${Math.round(m / 60)} h`; return `resets in ${Math.round(m / 1440)} days`; };
async function refreshProviderUsage(id) {
  const refreshing = (S.refreshing ||= new Set());
  if (refreshing.has(id)) return;
  refreshing.add(id);
  renderSide();
  try {
    const { limits } = await api('/api/provider-usage/refresh', 'POST', { id });
    const report = limits[id];
    (S.reported ||= {})[id] = report;
    if (!report?.ok) toast(report?.error || 'No usage information is available for this provider.', true);
  } catch (e) { toast(e.message, true); }
  finally {
    refreshing.delete(id);
    renderSide();
    if (cur() === '#/usage') pageUsage();
  }
}
const refreshBtn = (id) => h('button', { type: 'button', class: 'icon-btn' + (S.refreshing?.has(id) ? ' spin' : ''), 'aria-label': `Refresh ${PNAME[id] || id} usage`, title: 'Refresh usage now', disabled: S.refreshing?.has(id) || null, onclick: () => refreshProviderUsage(id) }, '↻');
function reportedLine(id, R) {
  const old = R.source === 'last-session';
  return h('div', { class: 'ulines' },
    ...R.windows.map((w) => { const tone = w.pct >= 100 ? 'err' : w.pct >= 80 ? 'warn' : 'ok';
      return h('div', { class: 'uwin' },
        h('div', { class: 'urow' }, h('small', {}, w.label, w.resetsAt && !w.reset ? h('span', { class: 'hint' }, ` · ${untilText(w.resetsAt)}`) : w.reset ? h('span', { class: 'hint' }, ' · reset since') : null), h('small', { class: tone === 'ok' ? '' : tone }, `${Math.round(w.pct)}%`)),
        h('div', { class: 'ubar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(w.pct)), 'aria-label': `${PNAME[id] || id} ${w.label} usage` }, h('span', { class: tone, style: `width:${Math.min(100, w.pct)}%` })),
      ); }),
    h('div', { class: 'uscale', 'aria-hidden': 'true' }, h('span', {}, '0%'), h('span', {}, '100%')),
    h('div', { class: 'urow' }, h('small', { class: 'hint' }, old ? `From ${PNAME[id]}'s own records, ${ago(Date.parse(R.asOf))}` : `From ${PNAME[id]}${R.plan ? ` (${R.plan})` : ''}, ${ago(R.fetchedAt)}`), refreshBtn(id)),
    old && R.note ? h('small', { class: 'hint' }, R.note) : null);
}
function usageLine(id) {
  const R = S.reported?.[id];
  if (R?.ok) return reportedLine(id, R);
  if (!S.usage) return null;
  const p = S.usage.providers.find((x) => x.id === id) || { id, today: 0, week: 0 };
  const pct = p.pctDay ?? p.pctWeek, lim = p.pctDay != null ? p.daily : p.weekly, used = p.pctDay != null ? p.today : p.week;
  const tone = p.hitAt || (pct != null && pct >= 1) ? 'err' : pct != null && pct >= 0.8 ? 'warn' : 'ok';
  return h('div', { class: 'ulines' },
    h('div', { class: 'ubar' + (pct == null ? ' nolimit' : ''), role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct == null ? 0 : Math.min(100, Math.round(pct * 100))), 'aria-label': `${PNAME[id] || id} usage, 0 to 100 percent` }, h('span', { class: tone, style: `width:${pct == null ? 0 : Math.min(100, Math.round(pct * 100))}%` })),
    h('div', { class: 'uscale', 'aria-hidden': 'true' }, h('span', {}, '0%'), h('span', {}, pct == null ? '' : `${Math.min(100, Math.round(pct * 100))}%`), h('span', {}, '100%')),
    h('small', { class: tone === 'ok' ? '' : tone }, p.hitAt ? 'Limit reached. Wait a while.' : pct != null ? `${fmtTok(used)} of ${fmtTok(lim)} ${p.pctDay != null ? 'today' : 'this week'}${pct >= 0.8 ? ' · nearly full' : ''}` : `${fmtTok(p.today)} today${p.estimated ? ' (estimated)' : ''}. ` , h('a', { href: '#/usage', style: 'text-decoration:underline' }, 'Set a limit to see the %')),
    h('div', { class: 'urow' }, h('small', { class: 'hint' }, R?.error ? `Not the provider's number: ${R.error}` : 'Counted by Apiary only. Checking with the provider…'), refreshBtn(id)));
}

// ---------- usage page: tokens per agent ----------
const PALETTE = ['#f6b73c', '#3b82f6', '#10b981', '#ef4444', '#8b5cf6', '#06b6d4', '#ec4899', '#84cc16'];
// ---------- where did the tokens go? ----------
function whereCard(bd) {
  const pct = (x) => `${Math.round(x * 100)}%`;
  if (!bd || !bd.runs) return h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Where did the tokens go?'), h('p', { class: 'hint' }, 'Nothing to show yet. After agents have done some work, this shows which jobs and which added instructions cost the most.'));
  const bar = (v, max) => h('span', { class: 'tbar' }, h('i', { style: `width:${Math.max(2, Math.round((v / Math.max(1, max)) * 100))}%` }));
  const jobMax = Math.max(...bd.topJobs.map((j) => j.total)), secMax = Math.max(1, ...bd.sections.map((x) => x.avg));
  return h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'Where did the tokens go?'),
    h('p', { class: 'hint' }, `The last ${bd.runs} runs in the past ${bd.days} days.${bd.estimated ? ' Some numbers are estimates.' : ''}`),
    h('p', {}, h('b', {}, pct(bd.addedShare)), ` of what was sent to the AI is text Apiary adds to every run (rules, team, memory), about ${fmtTok(bd.avgAdded)} per run. The rest is your messages and the task itself (an estimate, because the AI reports one total).`),
    h('h3', { style: 'margin:14px 0 6px;font-size:13px' }, 'The five costliest jobs'),
    h('table', { class: 'tbl' }, h('tbody', {}, bd.topJobs.map((j) => h('tr', {}, h('td', {}, j.task ? h('a', { href: '#/tasks' }, h('span', { class: 'mono' }, j.task), ' ', j.title) : j.title), h('td', { class: 'hint' }, `${j.runs} run${j.runs > 1 ? 's' : ''}`), h('td', {}, fmtTok(j.total)), h('td', { style: 'width:30%' }, bar(j.total, jobMax)))))),
    bd.sections.length ? [h('h3', { style: 'margin:14px 0 6px;font-size:13px' }, 'Biggest parts of the added instructions (average per run)'),
      h('table', { class: 'tbl' }, h('tbody', {}, bd.sections.map((x) => h('tr', {}, h('td', {}, x.name), h('td', {}, `${fmtTok(x.avg)} tokens`), h('td', { style: 'width:30%' }, bar(x.avg, secMax))))))] : null);
}

function pageUsage() {
  crumbs('Connections', 'Usage');
  const draw = async () => {
    const [u, bd] = await Promise.all([api('/api/usage?days=14'), api('/api/usage/breakdown?days=7').catch(() => null)]); S.usage = u; renderSide();
    const top = u.agents.slice(0, 7), colorOf = new Map(top.map((a, i) => [a.id, PALETTE[i]]));
    const W = 760, H = 240, L = 44, B = 28, T = 10, bw = (W - L - 8) / u.series.length;
    const max = Math.max(1, ...u.series.map((d) => d.total)), nice = (() => { const e = Math.pow(10, Math.floor(Math.log10(max))); return Math.ceil(max / e) * e; })();
    const NS = 'http://www.w3.org/2000/svg', el = (t, a = {}, ...kids) => { const n = document.createElementNS(NS, t); for (const [k, v] of Object.entries(a)) n.setAttribute(k, v); kids.forEach((c) => n.append(c)); return n; };
    const chart = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Tokens used per day, split by agent', style: 'width:100%;height:auto' });
    for (let i = 0; i <= 4; i++) { const y = T + (H - B - T) * (1 - i / 4); chart.append(el('line', { x1: L, x2: W, y1: y, y2: y, stroke: 'currentColor', 'stroke-opacity': '.12' }), el('text', { x: L - 6, y: y + 4, 'text-anchor': 'end', 'font-size': '11', fill: 'currentColor', 'fill-opacity': '.65' }, fmtTok(Math.round(nice * i / 4)))); }
    u.series.forEach((d, i) => {
      let y = H - B; const x = L + i * bw + 3, sc = (H - B - T) / nice;
      const parts = [...top.map((a) => [a, d.byAgent[a.id] || 0]), [{ name: 'Others' }, d.total - top.reduce((s, a) => s + (d.byAgent[a.id] || 0), 0)]];
      for (const [a, v] of parts) { if (v <= 0) continue; const hh = Math.max(1, v * sc); y -= hh; chart.append(el('rect', { x, y, width: Math.max(2, bw - 6), height: hh, fill: colorOf.get(a.id) || '#94a3b8', rx: 2 }, el('title', {}, `${d.date}: ${a.name} ${fmtTok(v)}`))); }
      if (i % 2 === 0 || u.series.length < 9) chart.append(el('text', { x: x + (bw - 6) / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': '11', fill: 'currentColor', 'fill-opacity': '.65' }, d.date.slice(5)));
    });
    const total = u.agents.reduce((s, a) => s + a.total, 0);
    const lim = {};
    const rows = u.providers.map((p) => {
      const d = h('input', { type: 'number', min: '0', step: '1000', value: p.daily || '', placeholder: 'No limit', 'aria-label': `${PNAME[p.id] || p.id} daily limit in tokens`, style: 'width:130px' }), w = h('input', { type: 'number', min: '0', step: '1000', value: p.weekly || '', placeholder: 'No limit', 'aria-label': `${PNAME[p.id] || p.id} weekly limit in tokens`, style: 'width:130px' });
      lim[p.id] = [d, w];
      return h('div', { class: 'card', style: 'margin-bottom:10px' }, h('div', { class: 'kv', style: 'justify-content:space-between' }, h('b', {}, PNAME[p.id] || p.id), h('span', { class: 'hint' }, `${fmtTok(p.today)} today · ${fmtTok(p.week)} this 7 days${p.estimated ? ' · partly estimated' : ''}`)), usageLine(p.id) || h('span'),
        p.hitAt ? h('p', { class: 'hint', style: 'color:var(--err)' }, `The AI said its limit was reached ${ago(p.hitAt)}.`) : null,
        h('div', { class: 'kv', style: 'margin-top:8px' }, h('label', { class: 'f', style: 'margin:0' }, 'Stay under per day', d), h('label', { class: 'f', style: 'margin:0' }, 'Stay under per week', w)));
    });
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Usage'), h('p', { class: 'sub-title' }, 'How many tokens each agent has used in the last 14 days. A token is a small piece of text, roughly three-quarters of a word.'))),
      h('div', { class: 'card' }, h('h2', {}, 'Tokens per day'), total ? chart : h('p', { class: 'hint' }, 'Nothing has been used yet.'),
        h('div', { class: 'legend' }, [...top.map((a) => [a.name, colorOf.get(a.id)]), ...(u.agents.length > 7 ? [['Others', '#94a3b8']] : [])].map(([n, c]) => h('span', {}, h('i', { style: `background:${c}` }), n)))),
      h('div', { class: 'card', style: 'margin-top:16px' }, h('h2', {}, 'By agent'), u.agents.length ? h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, ['Agent', 'AI', 'In', 'Out', 'Total', 'Share'].map((x) => h('th', {}, x)))), h('tbody', {}, u.agents.map((a) => h('tr', {}, h('td', {}, a.name), h('td', {}, PNAME[a.provider] || a.provider), h('td', {}, fmtTok(a.input)), h('td', {}, fmtTok(a.output)), h('td', {}, h('b', {}, fmtTok(a.total))), h('td', {}, `${Math.round((a.total / total) * 100)}%`))))) : h('p', { class: 'hint' }, 'No agent has worked yet.')),
      whereCard(bd),
      h('h2', { style: 'margin-top:24px' }, 'Limits'), h('p', { class: 'hint' }, 'Set a daily or weekly budget for Apiary. The sidebar gauges show usage reported by each AI provider.'),
      rows.length ? rows : h('div', { class: 'card empty' }, 'No usage yet.'),
      rows.length ? h('button', { class: 'btn primary', onclick: guard(async () => { const limits = {}; for (const [id, [d, w]] of Object.entries(lim)) limits[id] = { daily: d.value, weekly: w.value }; await api('/api/usage/limits', 'PUT', { limits }); toast('Limits saved'); draw(); }) }, 'Save limits') : null,
      h('p', { class: 'hint', style: 'margin-top:16px' }, 'Numbers come from the AI when it reports them. Otherwise Apiary estimates (about 4 characters per token) and marks them as estimated. Cached input is not counted.'));
  };
  draw().catch((e) => toast(e.message, true)); page = { shows: () => true, update: debounce((ev) => { if (ev.type === 'agent' && ev.agent.status === 'idle') draw().catch(() => {}); }, 1500) };
}

// ---------- task board ----------
const statusWord = (st) => ({ done: 'Done', blocked: 'Needs you', review: 'Needs you', inprogress: 'Working' }[st] || 'Not started');
const ownerIds = (id) => { const out = []; for (let a = S.agents.find((x) => x.id === id), n = 0; a && n < 8; a = S.agents.find((x) => x.id === a.parentId), n++) out.push(a.id); return out; };
const stateOf = (t) => taskState(t, { approvals: pending().flatMap((ap) => ownerIds(ap.agentId).map((id) => ({ ...ap, agentId: id }))) });

// ---------- dashboard (the home page) ----------
async function pageHome() {
  crumbs('Dashboard');
  let D = null, range = Number(S.dashRange) || 14, B = null;
  const fmtTok = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const dayStart = (ms) => { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const tile = (icon, label, value, sub, href, warn) => h('a', { class: 'dash-k' + (warn ? ' warn' : ''), href }, h('span', { class: 'dash-ico' }, svg(icon, 18, 2)), h('small', {}, label), h('b', { 'data-count': String(value) }, String(value)), h('span', {}, sub || ''));
  const panel = (title, icon, ...body) => h('section', { class: 'dash-pan', 'aria-label': title }, h('h3', { class: 'ico-h' }, icon ? svg(icon, 16, 2) : null, title), ...body);
  const briefCard = () => {
    if (!B) return null;
    const st = B.settings, b = B.latest, save = guard(async (patch) => { B.settings = await api('/api/brief', 'PUT', patch); drawBrief(); });
    const tone = { warn: 'work', ok: 'ok', info: 'info' };
    if (st.closedAt && (!b || b.at <= st.closedAt)) return h('p', { class: 'hint brief brief-off' }, svg(ICON.sun, 15, 2), st.enabled ? ' Morning brief hidden until the next one. ' : ' Morning brief hidden. ', h('a', { href: '#', onclick: (e) => { e.preventDefault(); save({ closed: false }); } }, 'Show it'));
    return h('div', { class: 'card brief', style: 'margin-bottom:14px' },
      h('div', { class: 'kv', style: 'justify-content:space-between;flex-wrap:wrap;gap:8px' }, h('div', {}, h('h2', { class: 'ico-h' }, svg(ICON.sun, 18, 2), 'Morning brief'), h('small', { class: 'hint' }, b ? `${b.date} · made ${ago(b.at)}` : 'A short summary of the last day and what needs you.')),
        h('div', { class: 'kv', style: 'gap:6px' }, h('button', { class: 'btn', onclick: guard(async (e) => { e.currentTarget.disabled = true; await api('/api/brief/run', 'POST', {}); }) }, b ? 'Make a new one now' : 'Make one now'), h('button', { class: 'btn', title: st.enabled ? 'Hide the brief. The next one shows by itself.' : 'Hide the brief', 'aria-label': 'Hide the morning brief', onclick: () => save({ closed: true }) }, svg('M18 6L6 18 M6 6l12 12', 15, 2.2), 'Hide'))),
      b ? h('div', {}, h('p', { style: 'font-weight:600;margin:10px 0 6px' }, b.headline),
        b.sections.map((sec) => h('div', { style: 'margin:8px 0' }, h('span', { class: 'pill ' + (tone[sec.tone] || '') , style: 'height:20px;font-size:11px' }, sec.title), h('ul', { style: 'margin:6px 0 0;padding-left:20px' }, sec.items.map((x) => h('li', {}, x)))))) : h('p', { class: 'hint', style: 'margin:10px 0' }, 'No brief yet. Press the button for a first one, or turn on the daily brief below.'),
      h('div', { class: 'kv', style: 'margin-top:12px;flex-wrap:wrap;gap:14px;border-top:1px solid var(--line);padding-top:10px' },
        h('label', { class: 'kv' }, h('input', { type: 'checkbox', checked: st.enabled, onchange: (e) => save({ enabled: e.target.checked }) }), ' Make one every morning at'),
        h('input', { type: 'time', value: st.time, 'aria-label': 'Time of the morning brief', onchange: (e) => e.target.value && save({ time: e.target.value }) }),
        h('label', { class: 'kv' }, h('input', { type: 'checkbox', checked: st.telegram, onchange: (e) => save({ telegram: e.target.checked }) }), ' Also send a short version to Telegram')));
  };
  const drawBrief = () => { const el = document.querySelector('.brief'); const n = briefCard(); if (el && n) el.replaceWith(n); };
  const draw = () => {
    if (!D) { view.replaceChildren(h('div', { class: 'card empty' }, 'Loading your dashboard…')); return; }
    const today = dayStart(D.now), days = Array.from({ length: range }, (_, i) => today - (range - 1 - i) * 864e5);
    const bucket = (from, to) => D.finished.filter((t) => t >= from && t < to).length;
    const per = days.map((d) => bucket(d, d + 864e5)), total = per.reduce((a, b) => a + b, 0), prev = bucket(days[0] - range * 864e5, days[0]), max = Math.max(1, ...per);
    const waiting = pending(), off = D.offline, warns = S.health?.count || 0;
    const delta = total - prev;
    const bars = h('div', { class: 'dash-bars', role: 'img', 'aria-label': `Tasks finished per day over the last ${range} days: ${per.join(', ')}` }, days.map((d, i) => h('div', { class: 'dash-col', title: `${new Date(d).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${per[i]} finished` },
      h('i', { style: `height:${Math.round((per[i] / max) * 100)}%`, class: per[i] ? '' : 'zero' }), h('em', {}, range <= 14 || i % 2 === 0 ? String(new Date(d).getDate()) : ''))));
    const dot = (st) => h('span', { class: 'dot ' + ({ done: 'ok', blocked: 'err', inprogress: 'work pulse' }[st] || 'ok') });
    const verb = (t) => (t.status === 'done' ? `${t.who || 'Someone'} finished` : t.status === 'blocked' ? `${t.who || 'Someone'} is stuck on` : `${t.who || 'Someone'} is working on`);
    const feed = D.recent.length ? D.recent.map((t) => h('a', { class: 'dash-row', href: `#/task/${t.id}` }, dot(t.status), h('div', { style: 'flex:1;min-width:0' }, h('span', {}, `${verb(t)} `, h('b', {}, t.code)), h('small', {}, `${t.title}${t.reason ? ' · ' + t.reason : ''} · ${ago(t.at)}${t.project ? ' · ' + t.project : ''}`))))
      : [h('p', { class: 'hint' }, 'No work yet. Give your CEO something to do and it shows up here.')];
    const needs = [
      ...waiting.slice(0, 4).map((a) => h('a', { class: 'dash-row', href: '#/approvals' }, h('div', { style: 'flex:1;min-width:0' }, a.title || 'Approval', h('small', {}, `${a.agentName || 'An agent'} is waiting for your answer`)), h('span', { class: 'pill warn' }, 'Review'))),
      waiting.length > 4 ? h('a', { class: 'hint', href: '#/approvals' }, `and ${waiting.length - 4} more approvals`) : null,
      ...off.map((d) => h('div', { class: 'dash-row' }, h('span', { class: 'dot err' }), h('div', { style: 'flex:1;min-width:0' }, d.name, h('small', {}, `Not reachable since ${new Date(d.since).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`)),
        d.ticket ? h('a', { class: 'btn', href: `#/tickets/${d.ticket.id}`, title: 'Open the support ticket for this' }, `TK-${String(d.ticket.num).padStart(4, '0')}`) : h('button', { class: 'btn', onclick: guard(async (e) => { e.currentTarget.disabled = true; await api(`/api/infra/${d.id}/troubleshoot`, 'POST', {}); location.hash = '#/infrastructure'; }) }, 'Troubleshoot'))),
      warns ? h('a', { class: 'dash-row', href: '#/health' }, h('div', { style: 'flex:1' }, `${warns} health ${warns === 1 ? 'warning' : 'warnings'}`, h('small', {}, 'Open the health check')), h('span', { class: 'pill warn' }, 'Look')) : null,
    ].filter(Boolean);
    const meters = D.usage.length ? D.usage.map((u) => {
      const pct = u.pctWeek != null ? Math.min(1, u.pctWeek) : null;
      return h('div', { class: 'dash-meter' }, h('div', { class: 'kv' }, h('span', {}, u.id === 'claude' ? 'Claude Code' : u.id === 'codex' ? 'Codex' : u.id), h('small', { class: 'hint' }, pct != null ? `${Math.round(pct * 100)}% of your weekly limit${u.hitAt ? ' · limit reached' : ''}` : `${fmtTok(u.week)} tokens this week`)),
        pct != null ? h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': String(Math.round(pct * 100)), 'aria-valuemin': '0', 'aria-valuemax': '100' }, h('i', { class: pct > 0.85 ? 'hot' : '', style: `width:${Math.round(pct * 100)}%` })) : null);
    }) : [h('p', { class: 'hint' }, 'Nothing used yet.')];
    const empty = !D.recent.length && !D.agents.total && !D.projects.length;
    view.replaceChildren(
      h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Dashboard'), h('p', { class: 'sub-title' }, 'What your team has done, and what needs you.')),
        h('div', { class: 'dash-actions' }, h('select', { 'aria-label': 'Time range', onchange: (e) => { range = S.dashRange = Number(e.target.value); draw(); } }, [[7, 'Last 7 days'], [14, 'Last 14 days'], [28, 'Last 28 days']].map(([v, n]) => h('option', { value: String(v), selected: v === range }, n))),
          h('a', { class: 'btn', href: '#/chat' }, svg(ICON.chat, 16, 2), 'Open chat'), h('button', { class: 'btn primary', onclick: () => openNewProject() }, svg(ICON.plus, 16, 2.2), 'New project'))),
      empty ? h('div', { class: 'card', style: 'margin-bottom:14px' }, h('h2', { style: 'margin-top:0' }, 'Start your first project'), h('p', {}, 'Tell your CEO what you need and it builds a team, makes a plan and gets to work. Everything it does shows up here.'), h('a', { class: 'btn primary', href: '#/chat' }, 'Talk to your CEO')) : null,
      h('div', { class: 'dash-kpis' },
        tile(P.ok, 'Tasks finished', total, `${delta > 0 ? '+' : ''}${delta} vs the ${range} days before`, '#/tasks'),
        tile(ICON.agents, 'Agents working now', D.agents.working, `of ${D.agents.total} on the team`, '#/activity'),
        tile(P.inbox, 'Waiting for you', waiting.length, waiting.length ? 'approvals to answer' : 'nothing to approve', '#/approvals', waiting.length > 0),
        tile(P.alert, 'Needs attention', off.length + (warns ? 1 : 0), off.length ? `${off[0].name}${off.length > 1 ? ` and ${off.length - 1} more` : ''} offline` : warns ? 'health warnings' : 'all quiet', off.length ? '#/infrastructure' : '#/health', off.length > 0)),
      briefCard(),
      panel(`Tasks finished per day`, P.bars, bars),
      h('div', { class: 'dash-grid' },
        panel('Needs you', P.inbox, ...(needs.length ? needs : [h('p', { class: 'hint' }, 'Nothing needs you right now.')])),
        panel('What your agents did', P.zap, ...feed, h('a', { class: 'hint', href: '#/tasks' }, 'All tasks'))),
      h('div', { class: 'dash-grid' },
        panel('AI usage this week', P.cpu, ...meters, h('a', { class: 'hint', href: '#/usage' }, 'Usage and limits')),
        panel('Projects', P.folder, ...(D.projects.length ? D.projects.map((p) => { const pc = p.pct ?? (p.total ? Math.round((p.done / p.total) * 100) : 0); return h('a', { class: 'dash-row', href: `#/project/${p.id}` }, h('div', { style: 'flex:1;min-width:0' }, p.name, h('small', {}, `${p.done} of ${p.total} ${p.basis === 'steps' ? 'plan steps' : 'tasks'} done${p.working ? ' · working now' : ''}`), h('div', { class: 'bar' }, h('i', { style: `width:${pc}%` }))), h('span', { class: 'hint' }, `${pc}%`)); }) : [h('p', { class: 'hint' }, 'No active projects.')]), h('a', { class: 'hint', href: '#/projects' }, 'All projects'))));
  };
  const loadBrief = async () => { try { B = await api('/api/brief'); if (D) draw(); } catch { /* the brief is optional */ } };
  let counted = false;
  const load = async () => { try { D = await api('/api/dashboard'); draw(); if (!counted) { counted = true; countUp(view); } } catch (e) { if (!D) view.replaceChildren(h('div', { class: 'card empty' }, e.message)); } };
  const soon = debounce(load, 800);
  draw(); load(); loadBrief();
  page = { update(ev) { if (ev.type === 'brief') loadBrief(); if (['agent', 'approval', 'message', 'removed'].includes(ev.type)) { soon(); if (D && ev.type === 'approval') draw(); } } };
}

// Why a blocked task is stuck and what to do, in plain steps (built on the server).
const stuckBox = (help) => help ? h('div', { class: 'card stuck', style: 'margin:8px 0;border-left:4px solid var(--err)' }, h('b', {}, 'What happened'), h('p', { style: 'margin:4px 0' }, help.why), help.tried?.length ? h('details', { style: 'margin:4px 0' }, h('summary', {}, 'What Apiary already tried'), h('ul', { class: 'hint', style: 'margin:4px 0;padding-left:20px' }, help.tried.map((x) => h('li', {}, x)))) : null, h('b', {}, 'What to do'), h('ol', { style: 'margin:4px 0 0;padding-left:20px' }, help.steps.map((x) => h('li', {}, x)))) : null;
const automaticStartLabel = (input) => h('label', { class: 'check task-auto-start' }, input, ' Start automatically when ready');

function pageTasks() {
  crumbs('Workspace', 'Tasks');
  let tasks = [], showAllDone = false, agents = [], form = null, board = null;
  const taskOpen = (S.taskOpen ||= {}), narrow = matchMedia('(max-width:760px)');
  const load = async () => { [tasks, agents] = [boardTasks((await api('/api/tasks')).tasks), await api('/api/tasks/agents').catch(() => [])]; draw(); };
  const agentSel = (value, label, project = null, current = null) => {
    const choices = project
      ? S.agents.filter((a) => !a.retired && rootOf(a).id === project)
        .map((a) => ({ id: a.id, label: a.id === project ? `${a.name} (lead)` : a.name }))
      : agents.map((a) => ({ id: a.id, label: a.label + (a.ceo ? ' (default)' : '') }));
    // Preserve an existing assignment even if that worker is no longer selectable.
    if (current && !choices.some((a) => a.id === current.id)) {
      choices.unshift({ id: current.id, label: current.name });
    }
    return h('select', { 'aria-label': label }, choices.map((a) => h('option', { value: a.id, selected: a.id === value }, a.label)));
  };
  const edit = (t) => {
    const title = h('input', { type: 'text', value: t.title, 'aria-label': 'Title' }), notes = h('textarea', { rows: '5', 'aria-label': 'Details' }); notes.value = t.notes || '';
    const labels = h('input', { type: 'text', value: t.labels.join(', '), 'aria-label': 'Labels' }), st = h('select', { 'aria-label': 'Status' }, MOVE.map(([k, n]) => h('option', { value: k, selected: t.status === k }, n))), who = agentSel(t.assignee?.id, 'Who does it', t.project, t.assignee);
    const autoStart = h('input', { type: 'checkbox', checked: !!t.autoStart });
    const autoStartRow = automaticStartLabel(autoStart);
    const updateAutoStartRow = () => { autoStartRow.hidden = st.value !== 'todo' || !!t.postgresDescendants; };
    st.onchange = updateAutoStartRow;
    updateAutoStartRow();
    const att = attacher(t.images || []); notes.onpaste = att.onPaste;
    const d = dlgOpen('Edit task', h('label', { class: 'f' }, 'Title', title), h('label', { class: 'f' }, 'Details', notes), h('div', { class: 'f' }, h('span', {}, 'Attachments'), h('div', { class: 'kv' }, att.btn, att.file), att.strip), h('label', { class: 'f' }, 'Labels (comma separated)', labels), h('label', { class: 'f' }, 'Status', st), h('label', { class: 'f' }, 'Who does it', who),
      autoStartRow, t.log?.length ? h('details', {}, h('summary', {}, 'History'), h('ul', { class: 'hint' }, t.log.slice().reverse().map((l) => h('li', {}, `${new Date(l.at).toLocaleString()}: ${l.text}`)))) : null,
      h('div', { class: 'dlg-actions' }, h('button', { class: 'btn danger', value: 'x', onclick: (e) => { e.preventDefault(); guard(async () => { await api('/api/tasks/' + t.id, 'DELETE'); d.close(); load(); })(); } }, 'Delete'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', value: 'c' }, 'Cancel'),
        h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { if (att.uploading()) throw new Error('Wait for your attachments to finish uploading.'); await api('/api/tasks/' + t.id, 'PUT', { title: title.value, notes: notes.value, labels: labels.value, status: st.value, assignee: who.value, images: att.items(), autoStart: !autoStartRow.hidden && autoStart.checked }); d.close(); load(); })(); } }, 'Save')));
    att.dropOn(d); const prevActive = ACTIVE_ATTACH; ACTIVE_ATTACH = att; d.addEventListener('close', () => { ACTIVE_ATTACH = prevActive; });
  };
  const card = (t) => {
    const st = stateOf(t);
    return h('div', { class: 'tcard st-' + st.key }, h('b', { class: 'ttl' }, h('span', { class: 'chip mono', title: 'Task ID', style: 'margin-right:6px' }, t.code || ''), h('a', { href: `#/task/${t.id}`, title: 'Open this task' }, t.title)),
    h('small', { class: 'tline' }, st.line),
    (() => {
      const w = t.assignee && S.agents.find((a) => a.id === t.assignee.id);
      if (!w || t.status === 'done') return null;
      const live = [w, ...S.agents.filter((a) => a.parentId === w.id)].filter((a) => a.status === 'working' || a.status === 'waiting');
      return live.length ? h('div', { role: 'status', style: 'margin-top:8px' }, live.map((a) => h('div', { class: 'kv', style: 'gap:8px;align-items:center;margin:2px 0' }, h('span', { class: 'dot work pulse' }), h('span', { style: 'flex:1;min-width:0' }, `${a.name}: ${S.activity[a.id] || (a.status === 'waiting' ? 'waiting for the team' : 'working…')}`), h('button', { class: 'btn', onclick: () => openAgent(a.id) }, 'Watch')))) : null;
    })(),
    h('details', { class: 'tmore' }, h('summary', {}, st.key === 'needs' ? 'Why and what to do' : 'More'),
    t.parentCode ? h('small', { class: 'hint', style: 'display:block' }, `Subtask of ${t.parentCode}`) : null,
    t.subtasks?.length ? h('small', { class: 'hint tsub', style: 'display:block' }, (t.dependsOn.length ? `Waiting for ${t.dependsOn.join(', ')}. ` : 'All subtasks closed. '), t.subtasks.map((k) => `${k.code} ${k.assignee} (${k.status === 'done' ? 'closed' : k.status})`).join(' · ')) : null,
    t.status === 'blocked' && t.help ? h('details', {}, h('summary', {}, 'Why is it stuck?'), stuckBox(t.help)) : null,
    t.closure ? h('small', { style: 'display:block;color:var(--ok-text);font-weight:600' }, t.closure) : null, t.notes ? rich(t.notes, 'hint tnote') : null, picStrip(t.images),
    t.labels.length ? h('div', { class: 'chips' }, t.labels.map((l) => h('span', { class: 'chip' }, l))) : null,
    h('small', { class: 'hint tmeta' }, [t.source === 'human' ? '' : t.source === 'system' ? 'Added by Apiary' : t.source === 'ticket' ? 'From a ticket' : `Added by ${t.source}`, t.projectName ? `Project ${t.projectName}` : '', ago(t.updatedAt)].filter(Boolean).join(' · ')),
    h('label', { class: 'tresp', title: 'Responsible' }, (() => { const x = agentSel(t.assignee?.id, `Who does "${t.title}"`, t.project, t.assignee); x.disabled=!!t.postgresLink; x.onchange = guard(async () => { await api('/api/tasks/' + t.id, 'PUT', { assignee: x.value }); load(); }); return x; })()),
    h('div', { class: 'kv tctl' }, t.postgresLink ? h('a', {class:'btn',href:'#/task/'+encodeURIComponent(t.id)}, 'Open execution and review') : h('select', { 'aria-label': `Move "${t.title}"`, onchange: guard(async (e) => { await api('/api/tasks/' + t.id, 'PUT', { status: e.target.value }); load(); }) }, MOVE.map(([k, n]) => h('option', { value: k, selected: t.status === k }, n))), !t.postgresLink && t.status !== 'done' ? h('button', { class: 'btn', title: 'Send this task to the agent now', onclick: guard(async () => { const r = await api(`/api/tasks/${t.id}/start`, 'POST', {}); toast(`Sent to ${r.agent}. Follow it in their chat.`); load(); }) }, 'Start') : null, !t.postgresLink && t.status !== 'done' ? h('button', { class: 'btn', title: 'Stop the work and close this task as cancelled', onclick: guard(async () => { if (!confirm('Cancel this task? Whoever is working on it is stopped.')) return; await api(`/api/tasks/${t.id}/cancel`, 'POST', {}); toast('Cancelled'); load(); }) }, 'Cancel') : null, !t.postgresLink ? h('button', { class: 'btn', onclick: () => edit(t) }, 'Edit') : null)),
    st.key === 'needs' ? h('a', { class: 'btn primary tgo', href: `#/task/${t.id}` }, 'Open and answer') : null);
  };
  const draw = () => {
    // The new-task form is built once. Live updates (a ticket opening, an agent moving) redraw only the board, so what you are typing is never lost.
    if (!form) {
    const title = h('input', { type: 'text', placeholder: 'Task title', 'aria-label': 'New task title', onkeydown: (e) => { if (e.key === 'Enter') add.click(); } }), notes = h('textarea', { rows: '5', placeholder: 'More detail (optional). Write as much as you need; new lines and paragraphs are kept.', 'aria-label': 'Details', style: 'width:100%;resize:vertical;min-height:110px' }), labels = h('input', { type: 'text', placeholder: 'Labels, e.g. website, money', 'aria-label': 'Labels' });
    const st = h('select', { 'aria-label': 'Where does it go' }, h('option', { value: 'backburner' }, 'Back burner (unfinished idea)'), h('option', { value: 'todo' }, 'To do (ready to start)'));
    const autoStart = h('input', { type: 'checkbox' });
    const autoStartRow = automaticStartLabel(autoStart);
    const updateAutoStartRow = () => { autoStartRow.hidden = st.value !== 'todo'; };
    st.onchange = updateAutoStartRow;
    updateAutoStartRow();
    const who = agentSel(agents.find((a) => a.ceo)?.id, 'Who does it');
    // A task can belong to a project: it then runs in that project's folder, by one of its own agents.
    const openProjects = () => leads().filter((a) => !a.member && !a.retired && a.stage !== 'closed');
    const proj = h('select', { 'aria-label': 'Project' }, h('option', { value: '' }, 'No project'), openProjects().map((a) => h('option', { value: a.id }, a.name)));
    proj.onchange = () => {
      const project = proj.value;
      const defaultWorker = project || agents.find((a) => a.ceo)?.id;
      who.replaceChildren(...agentSel(defaultWorker, 'Who does it', project).children);
    };
    const att = attacher(); notes.onpaste = att.onPaste; title.onpaste = att.onPaste; ACTIVE_ATTACH = att;
    const clearForm = () => { title.value = ''; notes.value = ''; labels.value = ''; autoStart.checked = false; att.clear(); title.focus(); };
    const add = h('button', { class: 'btn primary', onclick: guard(async () => { if (att.uploading()) throw new Error('Wait for your attachments to finish uploading.'); await api('/api/tasks', 'POST', { title: title.value, notes: notes.value, labels: labels.value, status: st.value, assignee: who.value, ...(proj.value ? { project: proj.value } : {}), images: att.items(), autoStart: !autoStartRow.hidden && autoStart.checked }); clearForm(); load(); }) }, 'Submit');
      form = (() => { const c = h('div', { class: 'card', style: 'margin-bottom:16px' }, h('div', { class: 'formrow' }, title, st), h('div', { class: 'formrow', style: 'margin-top:8px;flex-direction:column;align-items:stretch' }, h('label', { class: 'f' }, 'More details', notes)), autoStartRow, h('div', { class: 'formrow', style: 'margin-top:8px;flex-wrap:wrap' }, labels, proj, who, att.btn, add), att.file, att.strip, h('small', { class: 'hint' }, 'Drop files or paste a screenshot here.')); att.dropOn(c); return c; })();
    }
    if (!board) { board = h('div', { class: 'board' }); const adder = h('details', { class: 'new-task', open: !tasks.length }, h('summary', { class: 'btn primary' }, svg(ICON.plus, 16, 2.2), 'New task'), form);
      view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Tasks'), h('p', { class: 'sub-title' }, 'What your team is working on, and what needs you.')), adder), board); }
    const by = (k) => tasks.filter((t) => stateOf(t).key === k);
    board.replaceChildren(...GROUPS.map(([k, name, sub]) => {
      const all = by(k); let list = all; const more = k === 'done' && !showAllDone && list.length > 12; if (more) list = list.slice(0, 12);
      const open = taskOpen[k] ?? (k === 'needs' || k === 'working' || (k === 'waiting' && all.length > 0) ? true : k === 'todo' && !narrow.matches);
      const box = h('details', { class: 'col gr-' + k, open }, h('summary', {}, h('h3', {}, svg({ needs: P.inbox, working: P.zap, waiting: P.clock, todo: P.task, done: P.ok }[k] || P.dot, 15, 2.2), name, h('span', { class: 'count' }, String(all.length))), h('small', { class: 'hint' }, sub)),
        list.length ? list.map(card) : h('p', { class: 'hint empty-col' }, 'Nothing here'), more ? h('button', { class: 'btn', onclick: () => { showAllDone = true; draw(); } }, 'Show all') : null);
      box.addEventListener('toggle', () => { taskOpen[k] = box.open; });
      return box;
    }));
  };
  load().catch((e) => toast(e.message, true)); page = { shows: () => true, update: debounce((ev) => { if (['agent', 'message', 'task'].includes(ev.type)) load().catch(() => {}); else if (ev.type === 'activity') draw(); }) };
}

// ---------- one task: read it, see its conversation, and carry on working on it ----------
const clip = (t, n) => (String(t).length > n ? String(t).slice(0, n - 1) + '…' : String(t));
// ---------- what waits for what: a picture of blocked and waiting tasks ----------
async function pageDependencies() {
  crumbs('Workspace', 'Dependencies');
  const ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const holder = h('div', { class: 'dep-wrap', tabindex: '0', 'aria-label': 'Diagram of tasks that wait for other tasks. Press Tab to move between the tasks.' }), summary = h('p', { class: 'hint' });
  let data = { nodes: [], edges: [] }, onlyStuck = false;
  const draw = () => {
    let { nodes, edges } = data;
    if (onlyStuck) {   // only the tasks that are held up or stuck, and what holds them up
      const L0 = layout(nodes, edges), keep = new Set();
      for (const n of L0.byId.values()) if (n.state === 'waiting' || n.state === 'blocked') { keep.add(n.id); for (const b of n.waitingOn) keep.add(b.id); }
      nodes = nodes.filter((n) => keep.has(n.id)); edges = edges.filter((e) => keep.has(e.from) && keep.has(e.to));
    }
    if (!nodes.length) {
      holder.replaceChildren(h('div', { class: 'card empty' }, onlyStuck ? 'Nothing is blocked or waiting right now.' : 'Nothing is waiting for anything yet. When a task has to wait for another one, or is stuck, it shows up here. On any task, use "Waiting for" to say which tasks must finish first.'));
      summary.textContent = ''; return;
    }
    const L = layout(nodes, edges), crit = new Set(L.critical), critEdge = (e) => crit.has(e.from) && crit.has(e.to) && L.critical.indexOf(e.to) === L.critical.indexOf(e.from) + 1;
    const svg = el('svg', { width: L.width, height: L.height, viewBox: `0 0 ${L.width} ${L.height}`, class: 'dep-svg', 'aria-hidden': 'true', style: `width:100%;height:auto;max-width:${L.width}px;min-width:${Math.min(L.width, 680)}px` });
    const defs = el('defs'); for (const [id, cls] of [['dep-a', 'dep-head'], ['dep-c', 'dep-head crit']]) { const m = el('marker', { id, viewBox: '0 0 10 10', refX: '9', refY: '5', markerWidth: '8', markerHeight: '8', orient: 'auto-start-reverse' }); m.append(el('path', { d: 'M0 0L10 5L0 10z', class: cls })); defs.append(m); }
    svg.append(defs);
    const arrows = [], boxes = new Map();
    for (const e of edges) {
      const a = L.pos.get(e.from), b = L.pos.get(e.to); if (!a || !b) continue;
      const x1 = a.x + a.w, y1 = a.y + a.h / 2, x2 = b.x - 2, y2 = b.y + b.h / 2, mx = (x1 + x2) / 2, c = critEdge(e);
      const path = el('path', { d: `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`, class: 'dep-edge' + (c ? ' crit' : '') + (e.kind === 'subtask' ? ' sub' : ''), 'marker-end': `url(#${c ? 'dep-c' : 'dep-a'})`, 'data-from': e.from, 'data-to': e.to });
      arrows.push(path); svg.append(path);
    }
    for (const n of L.byId.values()) {
      const p = L.pos.get(n.id);
      const g = el('a', { href: `#/task/${n.id}`, class: `dep-node st-${n.state}` + (n.holdingUp >= 2 ? ' hot' : ''), 'data-id': n.id });
      g.append(el('title', {}, `${n.code} ${n.title}`), el('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 12, class: 'dep-box' }),
        el('text', { x: p.x + 12, y: p.y + 22, class: 'dep-code' }, `${n.code} · ${n.state === 'waiting' ? 'Waiting' : n.state === 'blocked' ? 'Needs you' : DEP_LABEL[n.status] || n.status}`),
        el('text', { x: p.x + 12, y: p.y + 43, class: 'dep-title' }, clip(n.title, 30)),
        el('text', { x: p.x + 12, y: p.y + 62, class: 'dep-who' }, [n.assignee, n.holdingUp ? `holding up ${n.holdingUp}` : ''].filter(Boolean).join(' · ')));
      const focus = (on) => { svg.classList.toggle('dim', on); if (!on) { svg.querySelectorAll('.lit').forEach((x) => x.classList.remove('lit')); return; }
        const up = new Set([n.id]), walk = (id, dir) => { for (const e of edges) { const [a, b] = dir === 'up' ? [e.to, e.from] : [e.from, e.to]; if (a === id && !up.has(b)) { up.add(b); walk(b, dir); } } }; walk(n.id, 'up'); walk(n.id, 'down');
        svg.querySelectorAll('.dep-node').forEach((x) => x.classList.toggle('lit', up.has(x.getAttribute('data-id')))); arrows.forEach((x) => x.classList.toggle('lit', up.has(x.getAttribute('data-from')) && up.has(x.getAttribute('data-to')))); };
      g.addEventListener('mouseenter', () => focus(true)); g.addEventListener('mouseleave', () => focus(false)); g.addEventListener('focus', () => focus(true)); g.addEventListener('blur', () => focus(false));
      boxes.set(n.id, g); svg.append(g);
    }
    holder.replaceChildren(svg);
    const stuck = L.byId.size && [...L.byId.values()].filter((n) => n.state === 'blocked').length, wait = [...L.byId.values()].filter((n) => n.state === 'waiting').length;
    summary.textContent = `${wait} waiting on another task, ${stuck} needing you.${L.critical.length ? ` The longest chain is ${L.critical.length} tasks long (drawn in orange): it decides when everything is finished.` : ''}`;
  };
  const load = async () => { data = await api('/api/dependencies'); draw(); };
  const only = h('input', { type: 'checkbox', 'aria-label': 'Only show what needs you or is waiting', onchange: (e) => { onlyStuck = e.target.checked; draw(); } });
  view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Dependencies'), h('p', { class: 'sub-title' }, 'What waits for what. An arrow goes from the task that must finish first to the task waiting for it. Click a task to open it.'))),
    h('div', { class: 'kv', style: 'gap:16px;margin:6px 0 10px;flex-wrap:wrap' }, h('label', { class: 'kv', style: 'gap:6px' }, only, 'Only what needs you or is waiting'),
      h('span', { class: 'dep-legend' }, h('i', { class: 'lg ready' }), 'Ready ', h('i', { class: 'lg working' }), 'Working ', h('i', { class: 'lg waiting' }), 'Waiting ', h('i', { class: 'lg blocked' }), 'Needs you ', h('i', { class: 'lg done' }), 'Done')),
    summary, holder);
  try { await load(); } catch (e) { holder.replaceChildren(h('div', { class: 'card empty' }, e.message)); }
  page = { shows: () => true, update: debounce((ev) => { if (['task', 'agent', 'approval'].includes(ev.type)) load().catch(() => {}); }, 600) };
}

async function pageTask(id) {
  crumbs('Workspace', 'Tasks', 'Task');
  // Built once: live updates redraw only the task and the conversation, never the message box.
  const info = h('div'), side = h('aside', { class: 'task-side', 'aria-label': 'About this task' });
  const convo = h('div', { class: 'tk-chat cb-convo', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversation, newest message at the bottom', tabindex: '0' });
  const live = h('div', { class: 'live-line', style: 'padding:0 2px 6px' }), needSlot = h('div', { class: 'need-slot' });
  const att = attacher();
  const text = h('textarea', { rows: '3', onpaste: att.onPaste, 'aria-label': 'What to tell the agent next', placeholder: 'Tell the agent what to do next, or answer a question…  (Enter sends, Shift+Enter adds a line)' });
  let t = null, who = null, msgs = [], forceBottom = true;
  const managed = managedTaskPanel({h,api,onChange:()=>load()});
  // Reads top to bottom like every other conversation; the switch is only for anyone who prefers the newest on top.
  const order = { newest: false };
  const orderBtn = h('button', { class: 'btn', onclick: () => { order.newest = !order.newest; orderBtn.textContent = order.newest ? 'Show newest at the bottom' : 'Show newest on top'; forceBottom = true; drawConvo(); } }, 'Show newest on top');
  const clean = (x) => String(x || '').replace(/^About task \S+ "[^"]*": /, '');
  const drawApprovals = () => {
    const approvals = pending().filter((ap) => ap.taskId === id);
    if (!approvals.length) { needSlot.replaceChildren(); return; }
    const details = h('details', { open: needSlot.querySelector('details')?.open, class: 'task-approvals' },
      h('summary', {}, 'Approval details'), approvals.map(approvalCard));
    const review = (ap) => {
      details.open = true;
      const card = [...details.querySelectorAll('[data-ap]')].find((item) => item.dataset.ap === ap.id);
      card?.scrollIntoView({ block: 'nearest' });
      return card;
    };
    needSlot.replaceChildren(needBar(approvals.map((ap) => ({ ap })), { scrollTo: review }), details);
  };
  const drawConvo = () => {
    const near = convo.scrollHeight - convo.scrollTop - convo.clientHeight < 80;
    const nodes = groupCommandApprovals(msgs).flatMap((m) => {
      const tm = m.ts ? new Date(m.ts).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '';
      if (m.role === 'system') {
        const d = /^(Asked|Told|Assigned to) (.+?): ([\s\S]*)$/.exec(m.text || '');
        if (d) return h('div', { class: 'cb-line' }, `${d[1]} ${d[2]}: ${d[3].slice(0, 200)}`);
        return h('div', { class: 'cb-line' + (m.error ? ' error' : '') }, m.text || '');
      }
      if (m.role === 'user' && !m.from) return bubble('me', null, null, tm, [rich(clean(m.text), '', true), picStrip(m.images)]);
      const name = m.from?.name || m.by?.name || who?.name || 'Agent', cid = m.from?.id || m.by?.id || who?.id;
      return bubble('them', name, colourOf(cid), tm, [rich((m.text || '').slice(0, 6000)), picStrip(m.images)]);
    });
    if (!nodes.length) nodes.push(h('p', { class: 'hint', style: 'text-align:center' }, who ? 'No conversation about this task yet. Write below to start.' : 'Assign someone to this task to see their conversation here.'));
    convo.replaceChildren(...(order.newest ? nodes.slice().reverse() : nodes));
    if (order.newest) { if (forceBottom) convo.scrollTop = 0; } else if (forceBottom || near) convo.scrollTop = convo.scrollHeight;
    forceBottom = false;
    live.replaceChildren(...(who && (who.status === 'working' || who.status === 'waiting') ? [h('span', { class: 'dot work pulse' }), `${who.name} is working on this…`] : []));
  };
  const sendMsg = guard(async () => {
    if (!who) { toast('Assign someone to this task first', true); return; }
    if (att.uploading()) throw new Error('Wait for your attachments to finish uploading.');
    const v = text.value.trim(), images = att.items();
    if (!v && !images.length) { toast('Write a message or attach a file first', true); return; }
    const draft = { role: 'user', text: v, images, ts: Date.now() };
    text.value = ''; msgs.push(draft); forceBottom = true; drawConvo();
    try {
      await api(`/api/agents/${who.id}/messages`, 'POST', { taskId: t.id, text: v ? `About task ${t.code} "${t.title}": ${v}` : '', images });
      att.clear(images);
    } catch (e) {
      if (!text.value) text.value = v;
      msgs = msgs.filter((message) => message !== draft);
      drawConvo();
      throw e;
    }
  });
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendMsg(); } });
  const send = h('button', { class: 'btn primary', onclick: sendMsg }, 'Send');
  const start = h('button', { class: 'btn', onclick: guard(async () => { const r = await api(`/api/tasks/${t.id}/start`, 'POST'); toast(`${r.agent} is working on it`); load().catch(() => {}); }) }, 'Start work on this task');
  const composer = h('div', { class: 'card', style: 'margin:6px 0 12px' }, att.strip, att.file,
    h('div', { class: 'formrow', style: 'flex-direction:column;align-items:stretch' }, text),
    h('div', { class: 'formrow', style: 'margin-top:8px;flex-wrap:wrap' }, att.btn, send, start));
  const legacyPanel=h('div',{},h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;margin:0 0 8px' }, h('h3', { style: 'margin:0' }, 'Conversation'), orderBtn), convo, live, needSlot, composer);
  att.dropOn(convo); att.dropOn(composer); ACTIVE_ATTACH = att;
  view.replaceChildren(h('p', {}, h('a', { href: '#/tasks' }, '← Back to Tasks')), info,
    h('div', { class: 'task-grid' }, h('div', { class: 'task-main' }, managed.element, legacyPanel), side));
  // "Waiting for": which tasks must be finished before this one can continue
  const waitBox = () => {
    const mine = new Set((t.dependsOn || []).map((x) => x.id)), pick = h('select', { 'aria-label': 'Add a task this one waits for' }, h('option', { value: '' }, 'Add a task it waits for…'));
    api('/api/tasks').then(({ tasks }) => { for (const x of tasks.filter((x) => x.id !== t.id && !mine.has(x.id) && x.status !== 'done')) pick.append(h('option', { value: x.id }, `${x.code} ${clip(x.title, 50)}`)); }).catch(() => {});
    const save = (ids) => guard(async () => { await api('/api/tasks/' + t.id, 'PUT', { blockedBy: ids }); toast('Saved'); load().catch(() => {}); });
    pick.onchange = () => { if (pick.value) save([...mine, pick.value])(); };
    return h('div', { style: 'margin-top:12px' }, h('b', {}, 'Waiting for'), h('p', { class: 'hint', style: 'margin:2px 0 6px' }, 'This task cannot continue until these are done.'),
      (t.dependsOn || []).length ? h('ul', { style: 'list-style:none;padding:0;margin:0 0 6px' }, t.dependsOn.map((x) => h('li', { class: 'kv', style: 'gap:8px;margin:3px 0' }, h('a', { href: `#/task/${x.id}` }, `${x.code} ${x.title}`), h('span', { class: 'chip' }, statusWord(x.status)), h('button', { class: 'btn', 'aria-label': `Stop waiting for ${x.code}`, onclick: save([...mine].filter((i) => i !== x.id)) }, 'Remove')))) : null,
      pick,
      (t.blocks || []).length ? h('p', { class: 'hint', style: 'margin:8px 0 0' }, `Holding up: ${t.blocks.map((x) => x.code).join(', ')}. `, h('a', { href: '#/dependencies' }, 'See the picture')) : (t.dependsOn || []).length ? h('p', { class: 'hint', style: 'margin:8px 0 0' }, h('a', { href: '#/dependencies' }, 'See the picture')) : null);
  };
  const addPlannedSubtask=guard(async()=>{
    const parent=t;
    const delegationRequestId=crypto.randomUUID();
    const {result:workers}=await api('/api/preview/agents?board='+encodeURIComponent(parent.id));
    if(!workers.length)throw Error('No eligible workers in this project');
    const title=h('input',{required:true,maxlength:140,'aria-label':'Subtask title'});
    const notes=h('textarea',{rows:4,maxlength:4000,'aria-label':'Subtask instructions'});
    const worker=h('select',{'aria-label':'Subtask worker'},workers.map(w=>h('option',{value:w.id,selected:w.id===parent.assignee?.id},w.label)));
    const message=h('p',{role:'status',class:'hint'});
    const submit=h('button',{class:'btn primary',type:'submit'},'Create planned subtask');
    const cancel=h('button',{class:'btn',type:'button'},'Cancel');
    const form=h('form',{},h('h2',{},'Plan a subtask'),h('p',{class:'hint'},'Activate and independently verify this child before running its parent.'),
      h('label',{class:'f'},'Title',title),h('label',{class:'f'},'Instructions',notes),h('label',{class:'f'},'Responsible worker',worker),message,h('div',{class:'formrow'},cancel,submit));
    const dlg=h('dialog',{'aria-label':'Plan a subtask'},form);
    cancel.onclick=()=>dlg.close();
    dlg.addEventListener('close',()=>dlg.remove(),{once:true});
    form.onsubmit=async e=>{
      e.preventDefault();submit.disabled=true;cancel.disabled=true;message.textContent='';
      try{
        const child=await api('/api/tasks','POST',{parent:parent.id,title:title.value.trim(),notes:notes.value,assignee:worker.value,delegationRequestId});
        dlg.close();location.hash='#/task/'+child.id;
      }catch(e){message.textContent=e.message;submit.disabled=false;cancel.disabled=false;}
    };
    document.body.append(dlg);dlg.showModal();title.focus();
  });
  const load = async () => {
    try { t = await api('/api/tasks/' + id); } catch (e) { info.replaceChildren(h('div', { class: 'card empty' }, e.message)); convo.replaceChildren(); return; }
    who = (t.assignee && S.agents.find((a) => a.id === t.assignee.id)) || null;
    const st = stateOf(t), statusLabel = st.label;
    send.textContent = who ? (t.status === 'done' ? 'Reopen and send' : `Send to ${who.name}`) : 'Send';
    start.textContent = t.status === 'inprogress' ? 'Ask the agent to carry on' : 'Start work on this task';
    const executionLocked=!!t.postgresLink||!!t.postgresDescendants;
    start.disabled = executionLocked || t.status === 'done';
    send.disabled = executionLocked;
    text.disabled = executionLocked;
    att.btn.disabled = !who || executionLocked;
    legacyPanel.hidden=executionLocked;
    if (executionLocked && needSlot.parentNode === legacyPanel) managed.element.after(needSlot);
    else if (!executionLocked && needSlot.parentNode !== legacyPanel) live.after(needSlot);
    const eligible=S.previewEnabled&&!t.autoStart&&t.source==='human'&&!t.ref&&['todo','backburner'].includes(t.status)&&!t.images?.length;
    await managed.show(t.postgresLink||eligible?t:null);
    const cancelBtn = !executionLocked && t.status !== 'done' ? h('button', { class: 'btn', title: 'Stop the work and close this task as cancelled', onclick: guard(async () => { if (!confirm('Cancel this task? Whoever is working on it is stopped.')) return; await api(`/api/tasks/${t.id}/cancel`, 'POST', {}); toast('Cancelled'); load().catch(() => {}); }) }, 'Cancel task') : null;
    const statusSel = h('select', { disabled: executionLocked, 'aria-label': 'Status', onchange: guard(async (e) => { await api('/api/tasks/' + t.id, 'PUT', { status: e.target.value }); toast('Status updated'); load().catch(() => {}); }) }, MOVE.map(([k, n]) => h('option', { value: k, selected: t.status === k }, n)));
    info.replaceChildren(
      h('h1', {}, h('span', { class: 'chip mono', style: 'margin-right:8px' }, t.code || ''), t.title),
      h('div', { class: 'chips' }, h('span', { class: `chip st-${st.key}` }, statusLabel), h('span', { class: 'nextline' }, st.line), (t.labels || []).map((l) => h('span', { class: 'chip' }, l))),
      cancelBtn ? h('div', { class: 'kv', style: 'margin:0 0 6px' }, cancelBtn) : null,
      t.postgresLink ? h('p', {class:'hint'}, 'Managed by PostgreSQL') : null,
      h('small', { class: 'hint', style: 'display:block;margin:6px 0 14px' }, [who ? `With ${who.name}` : 'Not assigned', t.projectName ? `Project ${t.projectName}` : '', t.source === 'human' ? '' : `Added by ${t.source}`, ago(t.updatedAt)].filter(Boolean).join(' · ')));
    const sideBody = [
      t.status === 'blocked' && !t.postgresLink ? stuckBox(t.help) : null,
      h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h2', { style: 'margin-top:0' }, 'Details'), t.notes ? rich(t.notes) : h('p', { class: 'hint' }, 'No details yet.'), picStrip(t.images),
        t.closure ? h('p', { style: 'color:var(--ok-text);font-weight:600' }, t.closure) : null,
        t.evidence ? evidenceBox(t.evidence) : null,
        h('label', { class: 'f', style: 'margin-top:8px' }, 'Status', statusSel),
        !executionLocked && t.status === 'todo' ? automaticStartLabel(h('input', { type: 'checkbox', checked: !!t.autoStart, onchange: guard(async (e) => { await api('/api/tasks/' + t.id, 'PUT', { autoStart: e.target.checked }); await load(); }) })) : null,
        executionLocked ? h('p', {class:'hint'}, t.postgresLink?'Managed by PostgreSQL — use the execution and review panel.':'Activate this parent after its subtasks are managed.') : waitBox()),
      t.checklist?.length ? h('section', { class: 'card', 'aria-label': 'Checklist', style: 'margin-bottom:12px' },
        h('h2', { style: 'margin-top:0' }, 'Checklist'),
        h('ul', {}, t.checklist.map((step) => {
          const state = taskState(step);
          return h('li', {}, h('span', { class: `chip st-${state.key}` }, state.label), ' ', step.title, step.notes ? h('p', { class: 'hint' }, step.notes) : null);
        }))) : null,
      (t.subtasks?.length||eligible&&!t.postgresLink) ? h('div', { class: 'card', style: 'margin-bottom:12px' }, h('h2', { style: 'margin-top:0' }, 'Subtasks'), h('ul', {}, (t.subtasks||[]).map((k) => h('li', {}, h('a', { href: `#/task/${k.id}` }, `${k.code} ${k.title}`), ` · ${k.assignee || 'unassigned'} · ${k.status === 'done' ? 'closed' : k.status}`))), eligible&&!t.postgresLink?h('button',{class:'btn',onclick:addPlannedSubtask},'Add planned subtask'):null) : null,
      t.log?.length ? h('details', {}, h('summary', {}, 'History'), h('ul', { class: 'hint' }, t.log.slice().reverse().map((l) => h('li', {}, `${new Date(l.at).toLocaleString()}: ${l.text}`)))) : null];
    const wasOpen = side.querySelector('.task-more')?.open;
    side.replaceChildren(h('details', { class: 'task-more', open: wasOpen ?? (!matchMedia('(max-width:760px)').matches || t.status === 'blocked') }, h('summary', {}, 'Details, waiting and history'), ...sideBody));
    msgs = (await api(`/api/tasks/${t.id}/messages`).catch(() => [])) || [];
    drawConvo();
  };
  drawApprovals();
  const reload = debounce(() => load().catch(() => {}), 300);
  page = {
    keepsInput: true,
    shows: (ap) => ap.taskId === id,
    update: (ev) => {
      if (ev.type === 'approval' && ev.approval.taskId === id) drawApprovals();
      if (['message', 'agent', 'activity', 'task'].includes(ev.type) || (ev.type === 'approval' && ev.approval.taskId === id)) reload();
    },
  };
  await load();
}

// ---------- repositories ----------
function pageRepos() {
  crumbs('Agents', 'Repositories');
  const draw = async () => {
    const [repos, st] = await Promise.all([api('/api/repos'), api('/api/state').catch(() => null)]);
    const who = S.agents.filter((a) => a.member || !a.parentId).map((a) => ({ id: a.id, label: a.title ? `${a.name} (${a.title})` : a.kind === 'general' ? `${a.name} (CEO)` : `${a.name} (project lead)` }));
    const src = h('input', { type: 'text', placeholder: 'Paste a URL (https://github.com/owner/name), owner/name, or a folder', 'aria-label': 'Repository address or folder' }), nm = h('input', { type: 'text', placeholder: 'Name (optional)', 'aria-label': 'Name' }), br = h('input', { type: 'text', placeholder: 'Branch (optional)', 'aria-label': 'Branch' }), nt = h('input', { type: 'text', placeholder: 'What should agents use it for?', 'aria-label': 'What it is for' });
    const btn = h('button', { class: 'btn primary', onclick: guard(async () => { btn.disabled = true; btn.textContent = 'Adding…'; try { await api('/api/repos', 'POST', { source: src.value, name: nm.value, branch: br.value, notes: nt.value }); } finally { btn.disabled = false; btn.textContent = 'Add repository'; } draw(); }) }, 'Add repository');
    const card = (r) => {
      const save = guard(async (p) => { await api('/api/repos/' + r.id, 'PUT', p); });
      return h('div', { class: 'card', style: 'margin-bottom:12px' }, h('div', { class: 'kv', style: 'justify-content:space-between' }, h('div', {}, h('b', {}, r.name), h('small', { class: 'hint mono', style: 'display:block' }, `${r.kind === 'local' ? 'Folder' : 'Copy'}: ${r.path}${r.branch ? ' · ' + r.branch : ''}`)),
        h('div', { class: 'kv' }, h('button', { class: 'btn', onclick: guard(async () => { await api(`/api/repos/${r.id}/sync`, 'POST', {}); toast('Up to date'); draw(); }) }, r.kind === 'clone' ? 'Update from GitHub' : 'Refresh'), h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm(`Remove "${r.name}"? ${r.kind === 'local' ? 'Your folder is not touched.' : 'The downloaded copy is deleted.'}`)) return; await api('/api/repos/' + r.id, 'DELETE'); draw(); }) }, 'Remove'))),
        r.notes ? rich(r.notes) : null, r.overview ? h('details', {}, h('summary', {}, 'What is in it'), h('pre', { class: 'diffstat mono', style: 'white-space:pre-wrap' }, r.overview)) : null,
        h('fieldset', { class: 'who' }, h('legend', {}, 'Who may read from it'),
          h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.everyone, onchange: async (e) => { await save({ everyone: e.target.checked }); draw(); } }), ' Everyone'),
          r.everyone ? null : who.map((a) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: r.agents.includes(a.id), onchange: async (e) => { const next = new Set(r.agents); e.target.checked ? next.add(a.id) : next.delete(a.id); r.agents = [...next]; await save({ agents: r.agents }); } }), ` ${a.label}`))),
        h('small', { class: 'hint' }, `Updated ${ago(r.syncedAt)}. Agents only read from it. They never change it.`));
    };
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Repositories'), h('p', { class: 'sub-title' }, 'Point agents at a repository so they can read information from it, such as notes, code or documents. They treat it as read-only.'))),
      h('div', { class: 'card', style: 'margin-bottom:16px' }, h('div', { class: 'formrow' }, src, btn), h('div', { class: 'formrow', style: 'margin:8px 0' }, nm, br, nt), h('small', { class: 'hint' }, 'Private GitHub repositories work once GitHub is connected under Connections. Never put a password in the address.')),
      repos.length ? repos.map(card) : h('div', { class: 'card empty' }, 'No repositories yet.'));
  };
  draw().catch((e) => toast(e.message, true)); page = { shows: () => true };
}

// The simple map: the main branch as a row of recent saves, "you are here", and unmerged branches hanging off it.
// A tooltip that shows at once (the browser's own one waits a second or two).
let rmTipEl = null;
function rmTipHide() { if (rmTipEl) rmTipEl.style.display = 'none'; }
function rmHover(node, text) {
  const place = (e) => { rmTipEl.style.left = Math.max(8, Math.min(e.clientX + 14, innerWidth - 340)) + 'px'; rmTipEl.style.top = (e.clientY + 18) + 'px'; };
  node.addEventListener('pointerenter', (e) => { rmTipEl ||= document.body.appendChild(h('div', { class: 'rm-tip', role: 'tooltip' })); rmTipEl.textContent = text; rmTipEl.style.display = 'block'; place(e); });
  node.addEventListener('pointermove', (e) => { if (rmTipEl) place(e); });
  node.addEventListener('pointerleave', rmTipHide);
}
function simpleMap(m, remote, when, onPick, picked) {
  const GAP = 124, LEFT = 56, MAINY = 128, ns = 'http://www.w3.org/2000/svg', n = m.line.length;
  const el = (tag, attrs = {}, text) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; return e; };
  const cut = (t, k) => { t = String(t || ''); return t.length > k ? t.slice(0, k - 1) + '…' : t; };
  const clickable = (node, label, fn, tip) => { node.setAttribute('class', node.getAttribute('class') + ' rm2-click'); node.setAttribute('tabindex', '0'); node.setAttribute('role', 'button'); node.setAttribute('aria-label', label);
    node.addEventListener('click', () => { rmTipHide(); fn(); }); node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fn(); } }); rmHover(node, tip || label); };
  const X = (i) => LEFT + i * GAP, mainEnd = X(n - 1) + 70;
  const rows = m.branches, rowY = (i) => MAINY + 150 + i * 104;
  const statusX = (b) => Math.max(X(b.index) + GAP + 300, mainEnd - 250);
  const W = Math.max(mainEnd, ...rows.map((b) => statusX(b) + 250)), H = rows.length ? rowY(rows.length - 1) + 60 : MAINY + 80;
  const svg = el('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, class: 'rm2', role: 'img', 'aria-label': 'Map of the main branch and the other branches' });
  svg.append(el('text', { x: 4, y: 22, class: 'rm2-title' }, remote ? `${m.base} on GitHub (the official copy)` : `${m.base} (the main line)`));
  svg.append(el('line', { x1: X(0), y1: MAINY, x2: X(n - 1), y2: MAINY, class: 'rm2-main' }));
  const callout = (cx, y, text, toY) => {
    svg.append(el('rect', { x: cx - 62, y, width: 124, height: 34, rx: 9, class: 'rm2-here' }), el('text', { x: cx, y: y + 22, 'text-anchor': 'middle', class: 'rm2-heret' }, text),
      el('path', { d: `M${cx} ${y + 36} L${cx} ${toY}`, class: 'rm2-arrow' }), el('path', { d: `M${cx - 5} ${toY - 6} L${cx} ${toY} L${cx + 5} ${toY - 6}`, class: 'rm2-arrow' }));
  };
  const verLabel = (c) => (/^v?\d+\.\d+(\.\d+)?/.exec(c.tag || '') || /^v?\d+\.\d+(\.\d+)?/.exec(c.subject || '') || [c.hash])[0];
  const tipOf = (c) => `${verLabel(c)}\n${c.subject || ''}\n${[c.author, when(c.date), c.hash].filter(Boolean).join(' · ')}`;
  m.line.forEach((c, i) => {
    const last = i === n - 1, hereMain = !!m.here?.onMain && last;
    const mn = el('circle', { cx: X(i), cy: MAINY, r: hereMain ? 17 : 15, class: (hereMain ? 'rm2-node rm2-on' : 'rm2-node') + (picked?.kind === 'version' && picked.hash === c.hash ? ' rm2-sel' : '') });
    const pickV = () => onPick({ kind: 'version', hash: c.hash, name: c.hash, label: verLabel(c), subject: c.subject, full: c.full, tip: last, here: hereMain, when: c.date, at: { x: X(i), y: MAINY + 84, w: W } });
    if (onPick) clickable(mn, `${verLabel(c)}: show what you can do`, pickV, tipOf(c));
    if (!onPick) rmHover(mn, tipOf(c));
    svg.append(mn);
    const lab = el('text', { x: X(i), y: MAINY + 46, 'text-anchor': 'middle', class: last ? 'rm2-lab rm2-labb' : 'rm2-lab' }, verLabel(c));
    if (onPick) clickable(lab, `${verLabel(c)}: show what you can do`, pickV, tipOf(c)); else rmHover(lab, tipOf(c));
    svg.append(lab);
  });
  if (m.here?.onMain) callout(X(n - 1), 36, 'You are here', MAINY - 22);
  rows.forEach((b, i) => {
    const xf = X(b.index), xb = xf + GAP - 8, y = rowY(i), sx = statusX(b);
    svg.append(el('path', { d: `M${xf} ${MAINY + 74} C${xf} ${y} ${xf + 24} ${y} ${xb - 17} ${y}`, class: 'rm2-br' }));
    const bn = el('circle', { cx: xb, cy: y, r: 15, class: 'rm2-bnode' + (picked?.name === b.name ? ' rm2-sel' : '') });
    if (onPick) clickable(bn, `${b.name}: show Git actions`, () => onPick({ kind: 'branch', name: b.name, local: b.local !== false, at: { x: xb, y: y + 50, w: W } }), `${b.name}\n${b.subject || ''}\n${when(b.date)} · ${b.ahead} save${b.ahead === 1 ? '' : 's'} ahead of ${m.base}`);
    svg.append(bn);
    svg.append(el('text', { x: xb + 26, y: y - 12, class: 'rm2-bname' }, cut(b.name, 36)), el('text', { x: xb + 26, y: y + 30, class: 'rm2-sub' }, cut(`${b.subject} · ${when(b.date)}`, 48)));
    svg.append(el('line', { x1: xb + 17, y1: y, x2: sx - 8, y2: y, class: 'rm2-br' }));
    svg.append(el('rect', { x: sx, y: y - 24, width: 236, height: 48, rx: 9, class: 'rm2-warn' }), el('text', { x: sx + 118, y: y - 3, 'text-anchor': 'middle', class: 'rm2-warnt' }, 'Not merged into main yet'),
      el('text', { x: sx + 118, y: y + 14, 'text-anchor': 'middle', class: 'rm2-sub' }, cut([b.agentProject ? `Agent work: ${b.agentProject}` : '', `${b.ahead} save${b.ahead === 1 ? '' : 's'} ahead`, b.remote ? '' : 'only on this computer'].filter(Boolean).join(' · '), 40)));
    if (b.current || (m.here && !m.here.onMain && m.here.branch === b.name)) callout(xb, y - 74, 'You are here', y - 22);
  });
  return svg;
}

// The branch map: a drawing of commits in lanes, with branches splitting off and merging back.
const LANE_COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16'];
function branchGraph(g, when) {
  const LW = 22, RH = 36, lanes = Math.max(g.lanes, 1), W = lanes * LW + 8, ns = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs) => { const n = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
  const X = (l) => Math.min(l, lanes - 1) * LW + LW / 2 + 4, col = (l) => LANE_COLORS[l % LANE_COLORS.length];
  const svg = el('svg', { width: W, height: g.rows.length * RH, class: 'rm-svg', 'aria-hidden': 'true' });
  const line = (x1, y1, x2, y2, c) => {
    if (x1 === x2) return el('line', { x1, y1, x2, y2, stroke: c, 'stroke-width': 2, 'stroke-linecap': 'round' });
    const m = (y1 + y2) / 2; return el('path', { d: `M${x1} ${y1} C${x1} ${m} ${x2} ${m} ${x2} ${y2}`, stroke: c, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round' });
  };
  const arrow = (x, y, c, up) => el('path', { d: up ? `M${x - 4} ${y + 5} L${x} ${y} L${x + 4} ${y + 5}` : `M${x - 4} ${y - 5} L${x} ${y} L${x + 4} ${y - 5}`, stroke: c, 'stroke-width': 2, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' });
  g.rows.forEach((r, i) => {
    const y0 = i * RH, yc = y0 + RH / 2, y1 = y0 + RH, xc = X(r.lane);
    r.before.forEach((h, j) => {
      if (!h) return;
      if (h === r.hash) { svg.append(line(X(j), y0, xc, yc, col(j))); if (j !== r.lane) svg.append(arrow(xc - (xc > X(j) ? 7 : -7), yc - 1, col(j), false)); }
      else svg.append(line(X(j), y0, X(j), y1, col(j)));
    });
    r.to.forEach((k, n) => { svg.append(line(xc, yc, X(k), y1, col(k === r.lane ? r.lane : k))); if (k !== r.lane && n > 0) svg.append(arrow(X(k), y1 - 3, col(k), false)); });
    svg.append(r.merge ? el('circle', { cx: xc, cy: yc, r: 6, fill: 'var(--surface)', stroke: col(r.lane), 'stroke-width': 3 }) : el('circle', { cx: xc, cy: yc, r: 5, fill: col(r.lane) }));
  });
  const rows = h('div', { class: 'rm-grows', style: `padding-left:${W + 10}px` }, g.rows.map((r) => h('div', { class: 'rm-grow', style: `height:${RH}px` },
    (r.refs || []).slice(0, 3).map((x) => h('span', { class: 'pill ' + (/^origin\//.test(x) ? '' : x.startsWith('tag:') ? 'info' : 'work'), style: 'height:18px;font-size:10px;flex:none' }, x.replace(/^tag: /, '🏷 '))),
    r.merge ? h('span', { class: 'pill info', style: 'height:18px;font-size:10px;flex:none' }, 'merge') : null,
    h('span', { class: 'rm-gs' }, r.subject), h('small', { class: 'hint', style: 'flex:none' }, `${r.hash} · ${r.author || ''} · ${when(r.date)}`))));
  return h('div', { class: 'rm-graph' }, h('div', { class: 'rm-svgwrap' }, svg), rows);
}

// ---------- repository map ----------
function pageRepoMap() {
  crumbs('Connections', 'GitHub repository map');
  let choice = sessionStorageGet('repomap') || '', list = { local: [], remote: [], remoteError: '' };
  const body = h('div', {});
  let picked = null, op = '';
  const outLines = h('pre', { class: 'gitout mono', tabindex: '0', 'aria-live': 'polite' }), outTitle = h('b', {}, ''), outState = h('span', { class: 'pill work' }, '');
  const outBox = h('div', { class: 'card', hidden: true, style: 'margin-top:12px' }, h('div', { class: 'kv', style: 'justify-content:space-between' }, outTitle, outState), outLines);
  const addLine = (t, cls) => { outLines.append(h('span', { class: cls || '' }, t + '\n')); outLines.scrollTop = outLines.scrollHeight; };
  const runGit = async (action, args = {}, ask) => {
    if (ask && !confirm(ask)) return;
    op = 'o' + Math.random().toString(36).slice(2, 10); outLines.replaceChildren(); outBox.hidden = false; outTitle.textContent = 'Working…'; outState.className = 'pill work'; outState.textContent = 'Running';
    try { await api('/api/repomap/local/action', 'POST', { id: choice, opId: op, action, args, confirmed: true }); }
    catch (e) { outTitle.textContent = 'Not done'; outState.className = 'pill err'; outState.textContent = 'Stopped'; addLine(e.message, 'err'); toast(e.message, true); }
  };
  const ghAct = async (action, args = {}, ask) => {   // changes made on GitHub itself, for repositories that are not on this computer
    if (ask && !confirm(ask)) return;
    outLines.replaceChildren(); outBox.hidden = false; outTitle.textContent = 'Working on GitHub…'; outState.className = 'pill work'; outState.textContent = 'Running';
    try { const r = await api('/api/repomap/github/action', 'POST', { repo: choice.slice(2), action, args, confirmed: true }); outTitle.textContent = r.message; outState.className = 'pill ok'; outState.textContent = 'Done'; addLine(r.message + (r.url ? '\n' + r.url : '')); await show(); }
    catch (e) { outTitle.textContent = 'Not done'; outState.className = 'pill err'; outState.textContent = 'Stopped'; addLine(e.message, 'err'); toast(e.message, true); }
  };
  const when = (d) => (d ? ago(new Date(d).getTime()) : '');
  const sel = h('select', { 'aria-label': 'Choose a repository', onchange: (e) => { choice = e.target.value; sessionStorageSet('repomap', choice); show(); } });
  const bar = (b) => {
    const a = b.aheadDefault || 0, d = b.behindDefault || 0, max = Math.max(a, d, 1);
    return h('div', { class: 'rm-bar', title: `${a} ahead and ${d} behind the main branch` },
      h('span', { class: 'rm-behind' }, h('i', { style: `width:${Math.round((d / max) * 100)}%` })), h('span', { class: 'rm-ahead' }, h('i', { style: `width:${Math.round((a / max) * 100)}%` })));
  };
  const commitRow = (c) => h('div', { class: 'rm-commit' }, h('span', { class: 'mono hint' }, c.hash), h('span', {}, c.subject), (c.refs || []).slice(0, 3).map((r) => h('span', { class: 'pill', style: 'height:18px;font-size:10px' }, r)), h('small', { class: 'hint' }, `${c.author || ''} · ${when(c.date)}`));
  const here = (d) => h('div', { class: 'card rm-here' },
    h('div', { class: 'kv', style: 'justify-content:space-between;flex-wrap:wrap' },
      h('div', {}, h('small', { class: 'hint' }, 'You are here'), h('h2', { style: 'margin:2px 0' }, d.detached ? 'No branch (detached)' : d.current || 'No commits yet'), h('small', { class: 'hint' }, `Main branch: ${d.defaultBranch || 'unknown'}`)),
      h('div', { class: 'kv' }, h('span', { class: 'pill ' + (d.clean ? 'ok' : 'work') }, d.clean ? 'Nothing waiting to be saved' : `${d.changes} unsaved change${d.changes > 1 ? 's' : ''}`),
        d.hasUpstream ? h('span', { class: 'pill' }, `${d.ahead} to send, ${d.behind} to fetch`) : h('span', { class: 'pill' }, 'Not on GitHub yet'))),
    d.head?.hash ? h('p', { class: 'hint', style: 'margin:8px 0 0' }, `Latest save: ${d.head.subject} (${d.head.hash}) by ${d.head.author}, ${when(d.head.date)}`) : null,
    h('p', { class: 'hint mono', style: 'margin:4px 0 0;word-break:break-all' }, d.path + (d.remote ? '  ←  ' + d.remote : '')));
  const local = (d) => {
    if (d.error) return h('div', { class: 'card empty' }, d.error);
    const bs = d.branches || [];
    const pop = h('div', { class: 'rm-pop', 'aria-live': 'polite' });
    const mapBox = h('div', { class: 'rm-scroll rm-anchor' });
    const cur = d.current || '';
    const drawMap = () => { mapBox.style.paddingBottom = picked ? '260px' : ''; mapBox.replaceChildren(simpleMap(d.map, d.remote, when, (p) => { picked = (picked && picked.name === p.name && picked.kind === p.kind) ? null : p; drawMap(); drawPop(); }, picked), picked ? pop : null); };
    const drawPop = () => {
      if (!picked) { pop.replaceChildren(); return; }
      { const at = picked.at || { x: 160, y: 56, w: 700 }; pop.style.left = Math.max(4, Math.min(at.x - 170, at.w - 350)) + 'px'; pop.style.top = at.y + 'px'; }
      const p = picked, base = d.map?.base || 'main', dirty = !d.clean, onBranch = !d.detached && !!cur;
      const go = (label, action, args, ask, tip) => h('button', { class: 'btn', title: tip || '', onclick: () => runGit(action, args, ask) }, label);
      const acts = [], why = [];
      const newBr = (from) => h('button', { class: 'btn', onclick: () => { const n = (prompt(`Name for the new branch, starting from here`) || '').trim(); if (n) runGit('newbranch', { name: n, from }); } }, 'New branch from here');
      const sync = () => {   // pull and push only make sense for the branch you are on
        if (!onBranch) { why.push('Push and pull need you to be on a branch.'); return; }
        if (!d.hasUpstream) acts.push(go('Push to GitHub (first time)', 'push', {}, `Send "${cur}" to GitHub for the first time?`));
        else {
          if (d.behind > 0) acts.push(go(`Pull ${d.behind} new save${d.behind > 1 ? 's' : ''}`, 'pull', {})); else why.push('Nothing new to pull. Use Fetch to look for news.');
          if (d.ahead > 0) acts.push(go(`Push ${d.ahead} save${d.ahead > 1 ? 's' : ''}`, 'push', {}, `Send ${d.ahead} save${d.ahead > 1 ? 's' : ''} on "${cur}" to GitHub?`)); else why.push('Nothing to push: GitHub already has everything.');
        }
      };
      const localActs = () => {   // everything about the copy you are standing in lives on the "you are here" circle
        acts.push(go('Status', 'status', {}), go('Fetch', 'fetch', {}));
        if (dirty) { acts.push(h('button', { class: 'btn', onclick: () => { const m = (prompt('Describe what changed, in one short line') || '').trim(); if (m) runGit('commit', { message: m }); } }, 'Save changes'), go('Set changes aside', 'stash', {}));
        } else acts.push(go('Bring set-aside changes back', 'stashpop', {}, 'Bring back the changes you set aside? If they clash with new changes, Git will tell you.'));
        if (!dirty) acts.push(h('button', { class: 'btn', onclick: () => { const n = (prompt('Name for the tag, for example v1.0') || '').trim(); if (n) runGit('tag', { name: n }); } }, 'Tag this save'));
      };
      let title, sub, isHere = false;
      if (p.kind === 'version') {
        title = p.label; sub = `${p.subject} (${p.name}) · ${when(p.when)}${p.tip ? ` · the latest save on ${base}` : ''}`; isHere = p.here;
        if (p.tip && d.current === base) sync();
        if (p.here) localActs();
        if (dirty) why.push('Going to a version or merging is not offered while you have unsaved changes. Save them or set them aside first.');
        else {
          if (!p.here) acts.push(go('Look at this version', 'checkout', { hash: p.name }, null, 'Moves your files back to this point without changing any branch'));
          if (onBranch && cur !== base && !p.here) acts.push(go(p.tip ? `Bring the latest ${base} into ${cur}` : `Merge this version into ${cur}`, 'merge', { branch: p.name }, `Merge ${p.tip ? `the latest "${base}"` : `version ${p.name}`} into "${cur}"?\n\nApiary changes "${cur}" on this computer. If they clash, Apiary undoes the merge and nothing is changed.`));
        }
        acts.push(newBr(p.name), go('Tag this version', 'tag', {}, null));
        acts[acts.length - 1] = h('button', { class: 'btn', onclick: () => { const n = (prompt('Name for the tag, for example v1.0') || '').trim(); if (n) runGit('tag', { name: n, at: p.name }); } }, 'Tag this version');
        acts.push(go('See what changed', 'show', { hash: p.name }));
      } else {
        const b = bs.find((x) => x.name === p.name), isCur = p.name === cur;
        title = p.name; isHere = isCur; sub = b && !b.isDefault ? `+${b.aheadDefault ?? '?'} / −${b.behindDefault ?? '?'} compared with ${base}` : (p.kind === 'merged' ? `Already merged into ${base}` : '');
        if (isCur) { sync(); localActs(); }
        if (!isCur) {
          if (dirty) why.push('Switching or merging is not offered while you have unsaved changes. Save them or set them aside first.');
          else {
            acts.push(go('Go to this branch', 'switch', { branch: p.name }));
            if (p.kind !== 'merged' && onBranch) acts.push(go(`Merge into ${cur}`, 'merge', { branch: p.name }, `Merge "${p.name}" into "${cur}"?\n\nApiary changes "${cur}" on this computer. If they clash, Apiary undoes the merge and nothing is changed.`));
          }
        }
        if (!dirty || isCur) acts.push(newBr(p.name));
        if (p.kind === 'merged' && !isCur) acts.push(go('Delete (already merged)', 'deletebranch', { branch: p.name }, `Delete the merged branch "${p.name}" from this computer? Its work is already in ${base}.`));
        else if (!isCur) why.push('Delete is only offered for branches that are already merged.');
      }
      pop.replaceChildren(h('div', { class: 'kv', style: 'justify-content:space-between;flex-wrap:wrap' },
        h('div', {}, h('b', {}, title), ' ', isHere ? h('span', { class: 'pill ok', style: 'height:18px;font-size:10px' }, 'you are here') : null, sub ? h('small', { class: 'hint', style: 'display:block' }, sub) : null),
        h('button', { class: 'btn rm-x', title: 'Close', 'aria-label': 'Close', onclick: () => { picked = null; drawMap(); drawPop(); } }, '✕')),
        h('div', { class: 'kv', style: 'margin-top:8px;flex-wrap:wrap' }, acts), why.length ? h('small', { class: 'hint', style: 'display:block;margin-top:8px' }, why.join(' ')) : null);
    };
    queueMicrotask(() => { drawPop(); if (d.map) drawMap(); });
    return h('div', {},
      here(d),
      d.projects?.length || d.uses?.length ? h('p', { class: 'hint' }, [...(d.projects?.length ? ['Used by: ' + d.projects.join(', ')] : []), ...(d.uses || [])].join('. ')) : null,
      (d.worktrees || []).length > 1 ? h('div', { class: 'card', style: 'margin-top:12px' }, h('h2', {}, 'Checkouts on this computer'), h('small', { class: 'hint' }, 'Each agent works in its own copy, so your own files are never touched.'),
        (d.worktrees || []).map((w) => h('div', { class: 'rm-commit' }, h('b', {}, w.branch || '?'), w.agentProject ? h('span', { class: 'pill work', style: 'height:18px;font-size:10px' }, w.agentProject) : null, h('small', { class: 'hint mono', style: 'word-break:break-all' }, w.path)))) : null,
      d.map ? h('div', { class: 'card', style: 'margin-top:12px' }, h('h2', {}, 'Map'), h('small', { class: 'hint' }, 'The main branch is the line. Dashed lines are other branches that have not been merged into it yet. Click a circle and its buttons appear right on it.'), (d.map && !(d.map.here?.onMain || (d.map.branches || []).some((b) => b.current || b.name === d.map.here?.branch)) && cur) ? h('button', { class: 'btn', style: 'margin-top:8px', onclick: () => { picked = { kind: 'branch', name: cur, at: { x: 200, y: 120, w: 700 } }; drawMap(); drawPop(); } }, 'Actions for where you are') : null, mapBox,
        d.map.mergedCount ? h('p', { class: 'hint', style: 'margin:8px 0 0' }, `Already merged into ${d.map.base}: `, d.map.merged.map((n) => h('button', { class: 'chip', onclick: () => { picked = { kind: 'merged', name: n, at: { x: 160, y: 40, w: 700 } }; drawMap(); drawPop(); }, title: 'Click for actions' }, n)), d.map.mergedCount > d.map.merged.length ? ` and ${d.map.mergedCount - d.map.merged.length} more` : '', '.') : null,
        d.map.hiddenBranches ? h('p', { class: 'hint', style: 'margin:4px 0 0' }, `${d.map.hiddenBranches} more unmerged branch${d.map.hiddenBranches > 1 ? 'es' : ''} are not drawn. Use Fetch and the buttons to work with them.`) : null) : null,
      h('details', { class: 'card', style: 'margin-top:12px' }, h('summary', {}, h('b', {}, 'Detailed history')), h('small', { class: 'hint', style: 'display:block;margin-top:6px' }, 'Newest at the top. A line leaving a save sideways is a branch splitting off (arrow shows where it goes). A line joining a ringed save is a merge. Each colour is one lane of work.'),
        (d.graph?.rows || []).length ? h('div', { class: 'rm-scroll' }, branchGraph(d.graph, when)) : h('p', { class: 'hint' }, 'No saves yet.')));
  };
  const copyRepo = guard(async (name) => { toast('Copying…'); await api('/api/repos', 'POST', { source: name }); await draw(); const hit = list.local.find((r) => r.name === name || r.name.endsWith('/' + name.split('/').pop())); if (hit) { choice = hit.id; sessionStorageSet('repomap', choice); sel.value = choice; await show(); } toast('Copied. The Git buttons are ready.'); });
  const remote = (d) => {
    let rp = null;
    const rpop = h('div', { class: 'rm-pop', 'aria-live': 'polite' }), rbox = h('div', { class: 'rm-scroll rm-anchor' });
    const rdraw = () => { rbox.style.paddingBottom = rp ? '260px' : ''; rbox.replaceChildren(simpleMap(d.map, true, when, (p) => { rp = (rp && rp.kind === p.kind && rp.name === p.name) ? null : p; rdraw(); rshow(); }, rp), rp ? rpop : null); };
    const rshow = () => {
      if (!rp) { rpop.replaceChildren(); return; }
      { const at = rp.at || { x: 160, y: 56, w: 700 }; rpop.style.left = Math.max(4, Math.min(at.x - 170, at.w - 350)) + 'px'; rpop.style.top = at.y + 'px'; }
      const base = d.defaultBranch, link = (label, href) => h('a', { class: 'btn', href, target: '_blank', rel: 'noopener' }, label);
      const name = (q) => (prompt(q) || '').trim(), acts = [];
      let title, sub = '';
      if (rp.kind === 'version') {
        title = rp.label; sub = `${rp.subject} (${rp.name}) · ${when(rp.when)}${rp.tip ? ` · the latest save on ${base}` : ''}`;
        acts.push(h('button', { class: 'btn', onclick: () => { const n = name('Name for the new branch on GitHub, starting from this version'); if (n) ghAct('branch', { name: n, from: rp.full }); } }, 'New branch from here'),
          h('button', { class: 'btn', onclick: () => { const n = name('Name for the tag, for example v1.0'); if (n) ghAct('tag', { name: n, sha: rp.full }); } }, 'Tag this version'), d.url ? link('See what changed', `${d.url}/commit/${rp.full}`) : null);
      } else {
        title = rp.name; sub = rp.kind === 'merged' ? `Already merged into ${base}` : '';
        if (rp.kind !== 'merged') acts.push(h('button', { class: 'btn', onclick: () => ghAct('merge', { head: rp.name, base }, `Merge "${rp.name}" into "${base}" on GitHub?\n\nThis changes "${base}" on GitHub right away. If they clash, GitHub refuses and nothing is changed.`) }, `Merge into ${base}`),
          h('button', { class: 'btn', onclick: () => { const t = name('Title for the pull request'); if (t) ghAct('pr', { head: rp.name, title: t }); } }, 'Open pull request'));
        acts.push(h('button', { class: 'btn', onclick: () => { const n = name('Name for the new branch on GitHub, starting from here'); if (n) ghAct('branch', { name: n, from: rp.name }); } }, 'New branch from here'));
        if (rp.kind === 'merged') acts.push(h('button', { class: 'btn', onclick: () => ghAct('deletebranch', { name: rp.name }, `Delete the merged branch "${rp.name}" on GitHub? Its work is already in ${base}.`) }, 'Delete (already merged)'));
        else if (d.url) acts.push(link('Compare on GitHub', `${d.url}/compare/${encodeURIComponent(base)}...${rp.name.split('/').map(encodeURIComponent).join('/')}`));
      }
      rpop.replaceChildren(h('div', { class: 'kv', style: 'justify-content:space-between;align-items:flex-start;flex-wrap:nowrap' }, h('div', {}, h('b', {}, title), sub ? h('small', { class: 'hint', style: 'display:block' }, sub) : null),
        h('button', { class: 'btn', 'aria-label': 'Close', title: 'Close', onclick: () => { rp = null; rdraw(); rshow(); } }, '✕')),
        h('div', { class: 'kv', style: 'margin-top:8px;flex-wrap:wrap' }, acts), h('small', { class: 'hint', style: 'display:block;margin-top:8px' }, 'These change GitHub directly. Pull, push and saving your own changes need a copy on this computer (Copy to this computer, at the top of the page).'));
    };
    queueMicrotask(() => { rshow(); if (d.map) rdraw(); });
    return h('div', {},
    h('div', { class: 'card rm-here' }, h('small', { class: 'hint' }, d.private ? 'On GitHub (private)' : 'On GitHub'), h('h2', { style: 'margin:2px 0' }, d.name), d.description ? h('p', { class: 'hint', style: 'margin:0' }, d.description) : null,
      h('p', { class: 'hint', style: 'margin:6px 0 0' }, `Main branch: ${d.defaultBranch}. Last push ${when(d.pushedAt)}. Not copied to this computer yet.`), h('div', { class: 'kv', style: 'margin-top:6px;flex-wrap:wrap' }, d.url ? h('a', { href: d.url, target: '_blank', rel: 'noopener' }, 'Open on GitHub') : null, h('button', { class: 'btn', title: 'Pull, push and saving your own changes need a copy on this computer', onclick: () => copyRepo(d.name) }, 'Copy to this computer'))),
    d.map ? h('div', { class: 'card', style: 'margin-top:12px' }, h('h2', {}, 'Map'), h('small', { class: 'hint' }, 'The main branch is the line. Dashed lines are other branches that have not been merged into it yet.'), rbox,
      d.map.mergedCount ? h('p', { class: 'hint', style: 'margin:8px 0 0' }, `Already merged into ${d.map.base}: `, d.map.merged.map((n) => h('button', { class: 'chip', onclick: () => { rp = { kind: 'merged', name: n, at: { x: 160, y: 40, w: 700 } }; rdraw(); rshow(); }, title: 'Click for actions' }, n)), d.map.mergedCount > d.map.merged.length ? ` and ${d.map.mergedCount - d.map.merged.length} more` : '', '.') : null,
      d.map.hiddenBranches ? h('p', { class: 'hint', style: 'margin:4px 0 0' }, `${d.map.hiddenBranches} more unmerged branch${d.map.hiddenBranches > 1 ? 'es' : ''} are not drawn. Use Fetch and the buttons to work with them.`) : null) : null,
    h('div', { class: 'card', style: 'margin-top:12px' }, h('h2', {}, `Open pull requests (${d.pulls.length})`),
      d.pulls.length ? d.pulls.map((p) => h('div', { class: 'rm-commit' }, h('b', {}, `#${p.number}`), h('span', {}, p.title), p.draft ? h('span', { class: 'pill' }, 'draft') : null, h('small', { class: 'hint' }, `${p.from} → ${p.into} · ${p.author} · ${when(p.updatedAt)}`), h('a', { href: p.url, target: '_blank', rel: 'noopener' }, 'Open'))) : h('p', { class: 'hint' }, 'None open.')),
    h('p', { class: 'hint' }, 'Copying it also lets agents work on it (it appears under Repositories).'));
  };
  const show = async () => {
    if (!choice) { body.replaceChildren(h('div', { class: 'card empty' }, 'Choose a repository above.')); return; }
    body.replaceChildren(h('div', { class: 'card empty' }, 'Looking…'));
    try {
      const d = choice.startsWith('l') ? await api('/api/repomap/local?id=' + encodeURIComponent(choice)) : await api('/api/repomap/github?repo=' + encodeURIComponent(choice.slice(2)));
      body.replaceChildren(choice.startsWith('l') ? local(d) : remote(d));
    } catch (e) { body.replaceChildren(h('div', { class: 'card empty' }, e.message)); }
  };
  const draw = async () => {
    list = await api('/api/repomap');
    const ids = new Set([...list.local.map((r) => r.id), ...list.remote.map((r) => 'g:' + r.name)]);
    if (!ids.has(choice)) choice = list.local[0]?.id || (list.remote[0] ? 'g:' + list.remote[0].name : '');
    sel.replaceChildren(
      list.local.length ? h('optgroup', { label: 'On this computer' }, list.local.map((r) => h('option', { value: r.id, selected: r.id === choice }, r.name))) : null,
      list.remote.length ? h('optgroup', { label: 'On your GitHub account' }, list.remote.map((r) => h('option', { value: 'g:' + r.name, selected: 'g:' + r.name === choice }, r.name + (r.private ? ' (private)' : '')))) : null);
    sel.value = choice;
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'GitHub repository map'), h('p', { class: 'sub-title' }, 'Pick a repository to see where you are: the branch, what is waiting to be saved, who is working on which branch, and what is open on GitHub. Nothing here changes anything.')),
      h('div', { class: 'kv' }, sel, h('button', { class: 'btn', onclick: guard(async () => { await draw(); }) }, 'Refresh'))),
      list.remoteError ? h('p', { class: 'hint' }, 'GitHub repositories are not shown: ' + list.remoteError) : null,
      !list.local.length && !list.remote.length ? h('div', { class: 'card empty' }, 'No repositories yet. Add one under Repositories, or connect GitHub under Connections.') : null, outBox, body);
    await show();
  };
  draw().catch((e) => toast(e.message, true));
  page = { shows: () => true, update: (ev) => {
    if (ev.type !== 'gitop' || ev.opId !== op) return;
    if (ev.start) outTitle.textContent = ev.title;
    else if (ev.line !== undefined) addLine(ev.line, ev.cmd ? 'cmd' : ev.note ? 'note' : '');
    else if (ev.done) { outTitle.textContent = ev.summary; outState.className = 'pill ' + (ev.ok ? 'ok' : 'err'); outState.textContent = ev.ok ? 'Done' : 'Did not work'; picked = null; show(); }
  } };
}
function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch { return null; } }
function sessionStorageSet(k, v) { try { sessionStorage.setItem(k, v); } catch { /* private mode */ } }

// ---------- support tickets ----------
const TICKET_LABEL = { open: ['info', 'Open'], working: ['work', 'An agent is working'], resolved: ['ok', 'Fixed. Please check'], closed: ['', 'Closed'] };
// "Ada is working on this" or "Ada and Bob are working on this": real names, never just "an agent".
function workerLine(ws) {
  const names = (ws || []).map((w) => w.name);
  if (!names.length) return 'Someone is working on this…';
  const who = names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
  return `${who} ${names.length === 1 && !(ws[0].name || '').startsWith('The ') ? 'is' : names.length === 1 ? 'is' : 'are'} working on this…`;
}
function pageTickets(focus = null) {
  crumbs('Workspace', 'Support tickets');
  let data = { tickets: [], handler: null }, openId = focus, jump = focus, loaded = false; const drafts = {};
  const load = async () => { data = await api('/api/tickets'); loaded = true; draw(); if (jump) { const el = document.getElementById('tk-' + jump); jump = null; el?.scrollIntoView({ block: 'start' }); } };
  let keepFocus = false;
  const draw = () => {
    const scrollY = view.scrollTop, typing = document.activeElement?.getAttribute?.('aria-label') === 'Your reply' || keepFocus, caret = typing && document.activeElement?.selectionStart != null ? document.activeElement.selectionStart : null;
    const one = focus && openId === focus ? data.tickets.find((x) => x.id === focus) : null;
    const team = S.agents.filter((a) => a.member || a.kind === 'general');
    const title = h('input', { type: 'text', placeholder: 'What is wrong? One short line', 'aria-label': 'Ticket title' }), desc = h('textarea', { rows: '3', placeholder: 'What happened, and what did you expect? The more detail, the faster the fix.', 'aria-label': 'Details' });
    const pri = h('select', { 'aria-label': 'How urgent' }, [['normal', 'Normal'], ['high', 'Urgent'], ['low', 'Can wait']].map(([v, t]) => h('option', { value: v }, t)));
    const who = h('select', { 'aria-label': 'Who should handle it' }, h('option', { value: '' }, data.handler ? `${data.handler} (decides who does it)` : 'Your CEO'), team.filter((a) => a.kind !== 'general').map((a) => h('option', { value: a.id }, `${a.name} (${a.title || a.role})`)));
    const send = h('button', { class: 'btn primary', onclick: guard(async () => { const t = await api('/api/tickets', 'POST', { title: title.value, description: desc.value, priority: pri.value, assignee: who.value }); openId = t.id; load(); }) }, 'Send ticket');
    const item = (t) => {
      const [tone, label] = TICKET_LABEL[t.status], isOpen = openId === t.id;
      const reply = h('textarea', { rows: '2', placeholder: t.status === 'resolved' ? 'Still broken? Tell the agent what you see.' : 'Reply to the agent', 'aria-label': 'Your reply' });
      reply.value = drafts[t.id] || ''; reply.addEventListener('input', () => { drafts[t.id] = reply.value; });
      const sendReply = guard(async () => {
        const text = reply.value.trim(); if (!text) return;
        // like the general chat: your message is on screen at once and the view is already at the bottom; the server catches up behind it
        drafts[t.id] = ''; t.comments.push({ at: Date.now(), who: 'You', text, kind: 'human' }); if (t.status !== 'working') t.status = 'working'; keepFocus = true; draw();
        try { await api(`/api/tickets/${t.id}/comment`, 'POST', { text }); } catch (er) { toast(er.message, true); }
        load();
      });
      reply.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendReply(); } });
      const bubble = (who, at, text, kind, mine) => h('div', { class: 'tk-msg ' + (mine ? 'you' : kind === 'error' ? 'bad' : 'them') }, h('small', {}, `${mine ? 'You' : who} · ${ago(at)}${kind === 'resolution' ? ' · fixed' : kind === 'question' ? ' · needs you' : ''}`), rich(text, '', true));
      const chat = isOpen ? h('div', { class: 'tk-chat', role: 'log', 'aria-live': 'polite', 'aria-label': 'Ticket conversation, newest message at the bottom', tabindex: '0' },
        t.description ? bubble('You', t.createdAt || t.updatedAt, t.description, 'note', true) : null,
        ...t.comments.map((c) => bubble(c.who, c.at, c.text, c.kind, c.kind === 'human')),
        ...(t.live?.approvals || []).map((id) => S.approvals.find((a) => a.id === id && a.status === 'pending')).filter(Boolean).map((ap) => h('div', { class: 'tk-approval' }, h('small', { class: 'hint' }, 'Needs your approval'), approvalCard(ap))),
        t.status === 'working' ? h('div', { class: 'tk-msg them tk-typing', role: 'status' }, h('small', {}, workerLine(t.live?.workers))) : null) : null;
      if (chat) { const down = () => { chat.scrollTop = chat.scrollHeight; }; requestAnimationFrame(down); setTimeout(down, 60); }
      return h('div', { class: 'card', id: 'tk-' + t.id, style: 'margin-bottom:10px' }, h('button', { class: 'tk-head', 'aria-expanded': String(isOpen), onclick: () => { openId = isOpen ? null : t.id; draw(); } }, h('b', {}, h('span', { class: 'mono', style: 'font-weight:600;opacity:.7;margin-right:8px' }, `TK-${String(t.num).padStart(4, '0')}`), t.title), h('span', { class: 'pill ' + tone }, label), t.priority === 'high' ? h('span', { class: 'pill err' }, 'Urgent') : null, t.reference ? h('span', { class: 'pill', title: 'Kept so the fix is tried first if this happens again' }, 'Reference') : null, t.live?.approvals?.length ? h('span', { class: 'pill warn' }, 'Needs your approval') : null, h('small', { class: 'hint', style: 'margin-left:auto' }, ago(t.updatedAt))),
        isOpen ? h('div', { style: 'margin-top:10px' }, chat,
          needBar((t.live?.approvals || []).map((id) => S.approvals.find((a) => a.id === id && a.status === 'pending')).filter(Boolean).map((ap) => ({ ap })), { scrollTo: (ap) => { const c = chat.querySelector(`[data-ap="${ap.id}"]`); if (c) c.scrollIntoView({ block: 'center', behavior: 'smooth' }); return c; } }),
          t.status !== 'closed' ? h('div', {}, reply, h('div', { class: 'kv', style: 'margin-top:8px' }, h('button', { class: 'btn primary', onclick: sendReply }, 'Send reply'), t.status !== 'working' ? h('button', { class: 'btn', onclick: guard(async () => { await api(`/api/tickets/${t.id}/status`, 'POST', { status: 'closed' }); load(); }) }, 'Close ticket') : null, h('button', { class: 'btn danger', onclick: guard(async () => { if (confirm('Delete this ticket?')) { await api('/api/tickets/' + t.id, 'DELETE'); load(); } }) }, 'Delete')))
            : h('div', { class: 'kv' }, h('button', { class: 'btn', onclick: guard(async () => { await api(`/api/tickets/${t.id}/status`, 'POST', { status: 'open' }); load(); }) }, 'Reopen'), h('button', { class: 'btn danger', onclick: guard(async () => { if (confirm('Delete this ticket?')) { await api('/api/tickets/' + t.id, 'DELETE'); load(); } }) }, 'Delete'))) : null);
    };
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Support tickets'), h('p', { class: 'sub-title' }, 'Something wrong? Describe it here. An agent looks into it, fixes what it can, and tells you what to check. If it needs you, it asks.'))),
      openId || (focus && !loaded) ? h('p', {}, h('a', { href: '#/tickets', onclick: (e) => { if (!focus) { e.preventDefault(); openId = null; draw(); } } }, '← All tickets')) : null,
      openId || (focus && !loaded) ? null : h('div', { class: 'card', style: 'margin-bottom:16px' }, h('div', { class: 'formrow' }, title, pri, who), h('div', { style: 'margin-top:8px' }, desc), h('div', { style: 'margin-top:8px' }, send)),
      one ? item(one) : data.tickets.length ? data.tickets.map(item) : h('div', { class: 'card empty' }, 'No tickets yet.'));
    // the new view is built from scratch: put the page and the conversation back where they were, with no scrolling to watch
    view.scrollTop = scrollY; view.querySelectorAll('.tk-chat').forEach((c) => { c.scrollTop = c.scrollHeight; });
    if (typing) { const r = view.querySelector('textarea[aria-label="Your reply"]'); if (r) { r.focus({ preventScroll: true }); if (caret != null && !keepFocus) r.setSelectionRange(caret, caret); } keepFocus = false; }
  };
  load().catch((e) => toast(e.message, true)); page = { keepsInput: true, shows: () => true, update: debounce((ev) => { if (['agent', 'message', 'approval', 'task', 'infra'].includes(ev.type)) load().catch(() => {}); }, 1000) };
}

// Settings: choose the best AI (Claude or Codex) and model for every agent from its role, after showing the person each change.
function matchCard() {
  const box = h('div', { class: 'card', style: 'max-width:760px;margin-top:16px' }), nm = (x) => `${x.provider === 'codex' ? 'Codex' : x.provider === 'claude' ? 'Claude' : x.provider}${x.model ? ` · ${x.model}` : ''}`;
  const intro = () => box.replaceChildren(h('h2', {}, 'Best AI for each role'),
    h('p', { class: 'hint' }, 'Looks at every agent\'s job and picks the AI (Claude or Codex) and the model that suit it: hands-on code and infrastructure work to Codex, planning, writing and judgement to Claude, and a stronger or lighter model depending on how demanding the work is. You see every change first and can untick any of them. Nothing changes until you apply.'),
    h('button', { class: 'btn', onclick: guard(async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try { show((await api('/api/model-match')).agents); }
      finally { button.disabled = false; }
    }) }, 'Review the team'));
  const show = (rows) => {
    const choices = rows.map((x) => ({ x, box: x.changes ? h('input', { type: 'checkbox', checked: !x.busy, disabled: x.busy, 'aria-label': `Change ${x.name}` }) : null }));
    const picks = choices.filter((choice) => choice.box);
    box.replaceChildren(h('h2', {}, 'Best AI for each role'),
      picks.length ? h('p', { class: 'hint' }, `${picks.length} agent${picks.length === 1 ? '' : 's'} would change. A changed agent starts a fresh conversation with its AI; what it remembers is kept. Using a stronger model can use more tokens.`) : h('p', {}, rows.length ? 'Every agent already has the best match for its role.' : 'There are no agents to match yet.'),
      !rows.length ? null : h('div', { class: 'tablewrap' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Agent'), h('th', {}, 'Now'), h('th', {}, 'Best match'), h('th', {}, 'Alternate AI'), h('th', {}, 'Why'))),
        h('tbody', {}, choices.map(({ x, box: cb }) => h('tr', {}, h('td', {}, cb), h('td', {}, h('b', {}, x.name), h('div', { class: 'hint' }, x.departmentLabel || x.role)), h('td', {}, nm(x.from)), h('td', {}, nm(x.to), x.busy && x.changes ? h('div', { class: 'hint' }, 'Busy now, skipped') : null),
          h('td', {}, x.alternate ? nm(x.alternate) + (x.alternate.model ? '' : ' · Default model') : null, x.alternate && !x.alternate.connected ? h('div', { class: 'hint' }, 'Not connected') : null), h('td', { class: 'hint' }, x.why)))))),
      h('div', { class: 'row', style: 'margin-top:10px;gap:8px' },
        picks.length ? h('button', { class: 'btn primary', onclick: guard(async (e) => {
          const ids = picks.filter((p) => p.box.checked).map((p) => p.x.id); if (!ids.length) { toast('Tick at least one agent', true); return; }
          const button = e.currentTarget;
          button.disabled = true;
          try {
            const r = await api('/api/model-match', 'POST', { ids });
            toast(`${r.done.length} agent${r.done.length === 1 ? '' : 's'} updated${r.skipped.length ? `, ${r.skipped.length} skipped` : ''}`); loadState().catch(() => {}); intro();
          } finally { button.disabled = false; }
        }) }, 'Apply selected') : null,
        h('button', { class: 'btn', onclick: intro }, picks.length ? 'Cancel' : 'Close')));
  };
  intro(); return box;
}
function providerFailoverPanel(panel) {
  const endpoint = '/api/provider-failover';
  const content = h('div');
  const notice = h('div', { role: 'status' });
  const name = (id) => PNAME[id] || id;
  const opposite = (id) => id === 'claude' ? 'codex' : 'claude';
  let destination, queuedTarget, submitting = false, reloadAfterSubmit = false, revision = 0;
  const draw = ({ connected, candidates, active, pending }) => {
    if (queuedTarget === destination && queuedTarget && !pending) destination = opposite(queuedTarget);
    queuedTarget = pending?.to;
    destination ||= queuedTarget || active?.from || connected.find((id) => candidates[opposite(id)].length) || connected[0] || 'codex';
    const selection = h('select', { 'aria-label': 'Failover direction', onchange: (e) => { destination = e.target.value; drawAction(); } },
      ['codex', 'claude'].map((id) => h('option', { value: id, selected: id === destination }, `${name(opposite(id))} → ${name(id)}`)));
    const action = h('div');
    const drawAction = () => {
      const target = destination, returning = active?.from === target;
      const agents = candidates[opposite(target)];
      const ready = agents.filter((a) => !a.busy);
      const busyNames = agents.filter((a) => a.busy).map((a) => a.name);
      const unavailable = !connected.includes(target) && (!returning || agents.length > 0);
      const button = h('button', { type: 'button', class: 'btn primary',
        disabled: unavailable || (!returning && !agents.length),
        onclick: async () => {
          submitting = true;
          revision++;
          button.disabled = true;
          selection.disabled = true;
          try {
            const result = await api(endpoint, 'POST', returning ? { restore: active.id } : { to: target, continuation: active?.id });
            notice.textContent = result.changed.length
              ? `${result.changed.length} ${result.changed.length === 1 ? 'agent' : 'agents'} moved to ${name(target)}.`
              : result.pending ? '' : returning ? 'Failback complete.' : 'No agents to switch.';
            if (!result.pending) destination = opposite(target);
            draw(result);
          } catch (e) {
            toast(e.message, true);
            reloadAfterSubmit = true;
          } finally {
            submitting = false;
            button.disabled = false;
            selection.disabled = false;
            if (reloadAfterSubmit) { reloadAfterSubmit = false; load(); }
          }
        } }, `${returning ? 'Fail back to' : 'Fail over to'} ${name(target)}`);
      action.replaceChildren(
        unavailable ? h('p', { class: 'hint' }, `Connect ${name(target)} first.`) : null,
        ready.length ? h('p', { class: 'hint' }, `Ready to move: ${ready.map((a) => a.name).join(', ')}.`) : null,
        busyNames.length ? h('p', { class: 'hint' }, `Busy now: ${busyNames.join(', ')}.`) : null,
        !agents.length ? h('p', { class: 'hint' }, `No active agents use ${name(opposite(target))}.`) : null,
        button);
    };
    content.replaceChildren(
      active ? h('p', {}, `Failover active · ${name(active.from)} → ${name(active.to)}`) : null,
      pending ? h('p', { class: 'hint', role: 'status' }, connected.includes(pending.to)
        ? `Will switch to ${name(pending.to)} after their work finishes: ${pending.names.join(', ')}.`
        : `Waiting for ${name(pending.to)} to reconnect before switching ${pending.names.join(', ')}.`) : null,
      h('label', { class: 'f' }, 'Direction', selection),
      action);
    drawAction();
  };
  const load = async () => {
    if (submitting) { reloadAfterSubmit = true; return; }
    const request = ++revision;
    try { const state = await api(endpoint); if (request === revision) draw(state); }
    catch (e) {
      if (request === revision) content.replaceChildren(h('p', { class: 'hint' }, e.message), h('button', { type: 'button', class: 'btn', onclick: load }, 'Retry'));
    }
  };
  const open = () => {
    if (!submitting) {
      destination = queuedTarget = undefined;
      notice.textContent = '';
      content.replaceChildren(h('p', { class: 'hint', role: 'status' }, 'Checking providers…'));
    }
    load();
  };
  panel.append(h('h2', { id: 'provider-switch-heading' }, 'Team provider failover'),
    h('p', { class: 'hint' }, 'Idle agents switch immediately. Agents who are working or waiting for approval switch when their current work finishes.'),
    content, notice);
  return { load, open };
}
// ---------- settings ----------
function pageAppearance() {
  crumbs('Settings', 'Appearance');
  const draw = () => view.replaceChildren(h('h1', {}, 'Appearance'), h('p', { class: 'sub-title' }, 'Pick a look. Apiary remembers your choice on this browser. You can also change it from the palette button at the top.'),
    h('div', { class: 'themegrid', role: 'radiogroup', 'aria-label': 'Theme' }, window.apiaryTheme.list.map((t) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(t.id === window.apiaryTheme.get()), onclick: () => { applyTheme(t.id); draw(); } },
      h('span', { class: 'prev', 'aria-hidden': 'true', style: `background:${t.sw[0]}` }, h('i', { style: `background:${t.sw[1]}` }), h('em', { style: `background:${t.sw[2]}` })), h('b', {}, t.name), h('small', {}, t.note)))),
    h('div', { class: 'card', style: 'max-width:560px;margin-top:16px' }, h('h2', {}, 'Spacing'), h('p', { class: 'hint' }, 'Comfortable has bigger text and more room. Compact fits more on the screen.'),
      h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Spacing' }, [['comfortable', 'Comfortable'], ['compact', 'Compact']].map(([id, name]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(window.apiaryDensity.get() === id), class: window.apiaryDensity.get() === id ? 'on' : '', onclick: () => { window.apiaryDensity.apply(id); draw(); } }, name)))));
  draw();
}
// How agents work: writing style, model suggestions, matching models to jobs and handover notes (moved here from Appearance).
function pageBehaviour() {
  crumbs('Settings', 'Agent behaviour');
  const draw = () => view.replaceChildren(h('h1', {}, 'Agent behaviour'), h('p', { class: 'sub-title' }, 'How your agents write, which models they use, and what they leave for each other.'),
    h('div', { class: 'card', style: 'max-width:560px' }, h('h2', {}, 'Writing style'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.plainEnglish, onchange: guard(async (e) => { await api('/api/settings', 'PUT', { plainEnglish: e.target.checked }); S.plainEnglish = e.target.checked; }) }), ' Agents write in plain, simple English'), h('p', { class: 'hint' }, 'On by default: short sentences and everyday words. Turn it off if you prefer technical language.')),
    h('div', { class: 'card', style: 'max-width:560px;margin-top:16px' }, h('h2', {}, 'Model suggestions'),
      h('p', { class: 'hint' }, 'Apiary watches how each agent is doing. If an agent keeps struggling, it suggests a stronger model, or the other AI. If an agent has done a long run of easy work on a very capable model, it suggests a cheaper one to save usage. Each suggestion appears under Approvals, and nothing changes until you approve it.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.modelAuto, onchange: guard(async (e) => {
        const want = e.target.checked;
        if (want && !confirm('Turn on automatic model changes?\n\nApiary will switch an agent to a more capable model, or to the other AI, WITHOUT asking you, when it thinks the work needs it. That can use more of your Claude or Codex allowance.\n\nIt can also switch an agent to a cheaper model when the work is easy, so there is no guarantee an agent keeps using the same model.\n\nEvery change is shown in the agent\'s chat and recorded in the audit log. You can turn this off at any time.')) { e.target.checked = false; return; }
        try { await api('/api/settings', 'PUT', { modelAuto: want, modelAutoAck: want ? true : undefined }); S.modelAuto = want; toast(want ? 'Automatic model changes are on' : 'Automatic model changes are off'); draw?.(); } catch (er) { e.target.checked = !want; throw er; }
      }) }), ' Let Apiary change models automatically, without asking'),
      S.modelAuto ? h('p', { class: 'warnbox' }, 'On. Apiary may use a more capable model without asking, which uses more tokens, and may move an agent to a cheaper model when the work is easy. There is no guarantee an agent keeps the same model. Every change is shown in the chat and the audit log.') : h('p', { class: 'hint' }, 'Off (recommended). You approve each suggestion yourself.')),
    matchCard(),
    h('div', { class: 'card', style: 'max-width:560px;margin-top:16px' }, h('h2', {}, 'Handover notes'), h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: S.handover, onchange: guard(async (e) => { await api('/api/settings', 'PUT', { handover: e.target.checked }); S.handover = e.target.checked; toast('Saved'); }) }), ' Agents keep a short handover note for multi-step work'), h('p', { class: 'hint' }, 'One small file per task, overwritten each time. If Claude and Codex swap because one hit its limit, the other reads it and carries on. Notes are deleted 7 days after their last update. Turn it off to save a little usage.')));
  draw();
}

// ---------- who is working right now ----------
const busy = () => S.agents.filter((a) => a.status === 'working' || a.status === 'waiting');
function openAgent(id) {
  const a = S.agents.find((x) => x.id === id); if (!a) return;
  const root = rootOf(a); S.sel = id; S.nextTab = 'chat';
  const target = root.kind === 'general' ? '#/chat' : `#/project/${root.id}`;
  if (location.hash === target) route(); else location.hash = target;
}

function pageActivity() {
  crumbs('Workspace', 'Live activity');
  let tails = {};
  const draw = () => {
    const list = busy();
    const card = (a) => {
      const root = rootOf(a), lines = (S.logs[a.id] || tails[a.id] || []).slice(-8);
      const where = a.member ? `${a.title || a.role || 'Specialist'}` : a.kind === 'general' ? 'CEO' : !a.parentId ? 'Project' : (a.role || 'Helper');
      return h('div', { class: 'card', style: 'margin-bottom:12px' },
        h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, h('div', {}, h('b', {}, a.name), ' ', h('span', { class: 'pill' }, where), root.id !== a.id ? h('small', { class: 'hint' }, ` in ${root.name}`) : null), pill(a.retired ? 'retired' : a.status)),
        h('p', { style: 'margin:6px 0;font-weight:600' }, h('span', { class: 'dot work pulse' }), ' ', S.activity[a.id] || (a.status === 'waiting' ? 'Waiting for the team…' : 'Working…')),
        lines.length ? h('pre', { class: 'mono', style: 'max-height:150px;overflow:auto;margin:6px 0;padding:8px;background:var(--bg);border:1px solid var(--line);border-radius:8px;white-space:pre-wrap' }, lines.join('\n')) : h('p', { class: 'hint' }, 'No terminal output yet.'),
        h('div', { class: 'formrow' }, h('button', { class: 'btn', onclick: () => openAgent(a.id) }, 'Open chat'), h('button', { class: 'btn', onclick: guard(() => api(`/api/agents/${a.id}/stop`, 'POST', {})) }, 'Stop')));
    };
    view.replaceChildren(h('h1', {}, 'Live activity'), h('p', { class: 'sub-title' }, 'Every agent that is working right now: your CEO, specialists and project helpers. This updates by itself.'),
      list.length ? list.map(card) : h('div', { class: 'card empty' }, 'Nobody is working right now. When you give a task or message to an agent, you will see them here, with what they are doing and their latest output.'));
  };
  const load = async () => { for (const a of busy()) { if (!tails[a.id]) { try { tails[a.id] = await api(`/api/agents/${a.id}/logs`); } catch { tails[a.id] = []; } } } draw(); };
  load();
  let queued = 0;   // redraw at most twice a second, so a busy agent's output cannot starve the page
  page = { shows: () => true, update: (ev) => {
    if (!['agent', 'removed', 'activity', 'log'].includes(ev.type)) return;
    if (ev.type === 'log') (tails[ev.agentId] ||= []).push(ev.line);
    if (!queued) queued = setTimeout(() => { queued = 0; if (cur() === '#/activity') load(); }, 400);
  } };
}

// ---------- machine usage in the top bar ----------
const GB = (b) => (b >= 1073741824 ? (b >= 10737418240 ? Math.round(b / 1073741824) : Math.round(b / 107374182.4) / 10) + ' GB' : b >= 1048576 ? Math.round(b / 104857.6) / 10 + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB');
let sysBusy = false;
const RATE = (b) => (b >= 1048576 ? (b >= 10485760 ? Math.round(b / 1048576) : Math.round(b / 104857.6) / 10) + ' MB/s' : b >= 1024 ? Math.round(b / 1024) + ' KB/s' : b + ' B/s');
async function pollSystem() {
  const el = document.getElementById('sys');
  if (!el || document.hidden || sysBusy) return;
  sysBusy = true;
  try {
    const s = await api('/api/system');
    const part = (label, pct, tip) => h('span', { class: 'm ' + (pct >= 90 ? 'bad' : pct >= 75 ? 'warn' : ''), title: tip }, label + ' ', h('b', {}, pct == null ? '–' : pct + '%'));
    const mp = s.mem ? Math.round(100 * s.mem.used / s.mem.total) : null, dp = s.disk ? Math.round(100 * s.disk.used / s.disk.total) : null;
    const worst = [['CPU', s.cpu], ['RAM', mp], ['Disk', dp]].filter(([, v]) => v != null).sort((a, b) => b[1] - a[1])[0];
    const tone = worst && worst[1] >= 90 ? 'err' : worst && worst[1] >= 75 ? 'warn' : 'ok', w = $('#srvw');
    $('#srvdot').className = 'dot ' + tone; $('#srvbox').dataset.tone = tone;
    w.hidden = tone === 'ok'; w.textContent = tone === 'ok' ? '' : `${worst[0]} ${worst[1]}%`;
    $('#srv').setAttribute('aria-label', tone === 'ok' ? 'Server: all fine. Show CPU, memory, disk and network' : `Server: ${worst[0]} at ${worst[1]}%. Show details`);
    el.replaceChildren(part('CPU', s.cpu, `${s.cores} cores. Load ${s.load.join(' / ')} (1, 5, 15 minutes)`), part('RAM', mp, s.mem ? `${GB(s.mem.used)} used of ${GB(s.mem.total)}` : ''), part('Disk', dp, s.disk ? `${GB(s.disk.total - s.disk.used)} free of ${GB(s.disk.total)}` : ''), s.net ? h('span', { class: 'm net', title: 'Network speed right now: received (down) and sent (up), across the real network cards' }, '↓ ', h('b', {}, RATE(s.net.rx)), ' ↑ ', h('b', {}, RATE(s.net.tx))) : null);
    el.hidden = false;
  } catch { /* the page is about to redirect or the server is restarting */ } finally { sysBusy = false; }
}
setInterval(pollSystem, 1000); document.addEventListener('visibilitychange', pollSystem); pollSystem();

// ---------- backups ----------
async function pageTelegram() {
  crumbs('Settings', 'Telegram');
  const draw = async () => {
    let d; try { d = await api('/api/telegram'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const c = d.config, st = d.status;
    const token = h('input', { type: 'password', autocomplete: 'off', spellcheck: 'false', placeholder: st.hasToken ? 'Saved in the vault. Paste a new one to replace it.' : '123456789:ABC…', 'aria-label': 'Bot token' });
    const on = h('input', { type: 'checkbox', checked: c.enabled, disabled: !st.linked }), ev = {};
    for (const k of ['approvals', 'health', 'tasks', 'tickets']) ev[k] = h('input', { type: 'checkbox', checked: c.events[k] });
    const two = h('input', { type: 'checkbox', checked: !!c.twoWay, disabled: !st.linked });
    const mins = h('input', { class: 'num-inline', type: 'number', min: '1', max: '600', value: c.longTaskMinutes, 'aria-label': 'Minutes' });
    const saveToken = guard(async () => { if (!token.value.trim()) return toast('Paste the bot token first'); await api('/api/telegram', 'PUT', { token: token.value }); toast('Token saved in the vault'); draw(); });
    const save = guard(async () => { await api('/api/telegram', 'PUT', { enabled: on.checked, twoWay: two.checked, events: Object.fromEntries(Object.entries(ev).map(([k, el]) => [k, el.checked])), longTaskMinutes: Number(mins.value) }); toast('Saved'); draw(); });
    const link = guard(async () => { await api('/api/telegram/link', 'POST', {}); draw(); });
    const test = guard(async () => { await api('/api/telegram/test', 'POST', {}); toast('Test alert sent'); draw(); });
    const unlink = guard(async () => { await api('/api/telegram/unlink', 'POST', {}); draw(); });
    view.replaceChildren(h('h1', {}, 'Telegram'), h('p', { class: 'sub-title' }, 'Alerts on your phone (approvals waiting, health warnings, support tickets, long tasks finishing) and, if you turn it on, a way to answer: talk to your CEO and reply to tickets from Telegram. Secrets are never sent.'),
      st.vaultLocked ? h('div', { class: 'card', role: 'alert', style: 'max-width:680px;margin-bottom:12px' }, 'The secrets vault is locked, so the bot token cannot be read and no alerts go out. Unlock it on the Secrets page.') : null,
      st.lastError ? h('p', { class: 'hint', role: 'alert', style: 'color:var(--err);max-width:680px' }, st.lastError) : null,
      h('div', { class: 'card', style: 'max-width:680px;margin-bottom:12px' }, h('h2', {}, '1. Your bot'),
        h('p', { class: 'hint' }, 'In Telegram, message @BotFather, send /newbot, follow the steps, and copy the token it gives you. The token is stored encrypted in your Secrets vault.'),
        h('div', { class: 'formrow' }, token, h('button', { class: 'btn primary', onclick: saveToken }, 'Save token'))),
      h('div', { class: 'card', style: 'max-width:680px;margin-bottom:12px' }, h('h2', {}, '2. Link your chat'),
        st.linked ? h('p', {}, h('span', { class: 'pill ok' }, 'Linked'), ' Only your chat is answered. Anyone else who finds the bot is ignored. ', h('button', { class: 'btn', onclick: unlink }, 'Unlink')) : st.linking ? h('div', {}, h('p', {}, 'Open your bot in Telegram and send it this code:'), h('p', { style: 'font-size:28px;letter-spacing:6px;font-weight:700' }, st.linking.code), h('p', { class: 'hint' }, 'It works for 10 minutes. This page updates when the chat is linked.'))
          : h('div', {}, h('p', { class: 'hint' }, 'Press the button, then send the code it shows to your bot. Nobody else can link a chat without that code.'), h('button', { class: 'btn', onclick: link, disabled: !st.hasToken }, 'Link my chat'))),
      h('div', { class: 'card', style: 'max-width:680px' }, h('h2', {}, '3. What to send'),
        h('label', { class: 'check' }, on, ' Send alerts', st.linked ? '' : ' (link your chat first)'),
        h('label', { class: 'check' }, ev.approvals, ' An approval is waiting for you'), h('label', { class: 'check' }, ev.health, ' A health warning appears'),
        h('label', { class: 'check' }, ev.tasks, ' A long task finishes, one that took more than ', mins, ' minutes'),
        h('label', { class: 'check' }, ev.tickets, ' A support ticket needs you, is solved, or was opened by itself'),
        h('h2', { style: 'margin-top:16px' }, '4. Answer from Telegram'),
        h('label', { class: 'check' }, two, ' Two-way: what I write to the bot goes to my CEO, and replies to a ticket message go to that ticket'),
        h('p', { class: 'hint' }, 'Off until you turn it on. Only your linked chat is listened to. Anyone holding your phone with Telegram open could then give your CEO work, so keep your phone locked. Approvals that need a secret are still only done in Apiary. Commands: /status, /tickets, /down, /help.'),
        h('div', { class: 'formrow', style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: save }, 'Save'), h('button', { class: 'btn', onclick: test, disabled: !st.linked }, 'Send a test alert')),
        h('p', { class: 'hint' }, 'In Telegram, send /status to the bot for a one-line summary.')));
    void 0;
  };
  await draw();
  page = { shows: () => true, update: (e) => e.type === 'telegram' && draw() };
}
function openSaveTemplate(p) {
  const name = h('input', { type: 'text', value: p.name, maxlength: '60', 'aria-label': 'Template name' }), desc = h('input', { type: 'text', maxlength: '300', placeholder: 'Optional: what is it for?', 'aria-label': 'Description' });
  const d = dlgOpen('Save as template', h('p', { class: 'hint' }, 'Keeps the goal, the plan phases and the team roles. Passwords, secrets, folders and specific servers (addresses, links, device names) are never saved.'),
    h('label', { class: 'f' }, 'Name', name), h('label', { class: 'f' }, 'Description', desc),
    h('div', { class: 'formrow' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn', value: 'c' }, 'Cancel'), h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { const t = await api('/api/templates', 'POST', { projectId: p.id, name: name.value, description: desc.value }); d.close(); toast(t.removed ? `Template saved. ${t.removed} specific detail${t.removed === 1 ? ' was' : 's were'} removed.` : 'Template saved'); })(); } }, 'Save')));
}
async function pageProjectTemplates() {
  crumbs('Workspace', 'Project templates');
  const draw = async () => {
    let list; try { list = await api('/api/templates'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const start = (t) => {
      const name = h('input', { type: 'text', value: t.name, maxlength: '48', 'aria-label': 'Project name' }), folder = h('input', { type: 'text', placeholder: 'Optional: a folder on this computer, for example /home/you/projects/app', 'aria-label': 'Folder' });
      const ps = S.providers.filter((p) => p.id !== 'mock' || S.providers.length === 1), prov = h('select', { 'aria-label': 'AI' }, ps.map((p) => h('option', { value: p.id, selected: p.id === S.defaultProvider }, p.label)));
      const d = dlgOpen(`Start from "${t.name}"`, h('label', { class: 'f' }, 'Project name', name), h('label', { class: 'f' }, 'AI to use', prov), h('label', { class: 'f' }, 'Folder', folder),
        h('p', { class: 'hint' }, `${t.members.length} team member${t.members.length === 1 ? '' : 's'} and ${t.phases.length} phase${t.phases.length === 1 ? '' : 's'} will be set up. Nothing is shared with the new project except what is in the template.`),
        h('div', { class: 'formrow' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn', value: 'c' }, 'Cancel'), h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { e.target.disabled = true; const a = await api(`/api/templates/${t.id}/start`, 'POST', { name: name.value, provider: prov.value, cwd: folder.value.trim() || undefined }); d.close(); location.hash = `#/project/${a.id}`; })().finally(() => { e.target.disabled = false; }); } }, 'Start project')));
    };
    const edit = (t) => {
      const name = h('input', { type: 'text', value: t.name }), desc = h('input', { type: 'text', value: t.description || '' }), goal = h('textarea', { rows: '4' }); goal.value = t.goal || '';
      const d = dlgOpen('Edit template', h('label', { class: 'f' }, 'Name', name), h('label', { class: 'f' }, 'Description', desc), h('label', { class: 'f' }, 'Goal', goal),
        h('div', { class: 'formrow' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn', value: 'c' }, 'Cancel'), h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { await api(`/api/templates/${t.id}`, 'PUT', { name: name.value, description: desc.value, goal: goal.value }); d.close(); draw(); })(); } }, 'Save')));
    };
    view.replaceChildren(h('h1', {}, 'Project templates'), h('p', { class: 'sub-title' }, 'Save a setup you repeat and start new projects from it. A template keeps the goal, plan phases and team roles, never passwords or specific servers. To make one, open a project and press Save as template.'),
      list.length ? h('div', { class: 'grid' }, list.map((t) => h('div', { class: 'card' }, h('h2', { style: 'margin:0 0 4px' }, t.name), t.description ? h('p', { class: 'hint' }, t.description) : null,
        h('p', { class: 'hint' }, `${t.phases.length} phase${t.phases.length === 1 ? '' : 's'} · ${t.members.length} team member${t.members.length === 1 ? '' : 's'}${t.fromProject ? ' · from ' + t.fromProject : ''}`),
        t.phases.length ? h('p', { class: 'hint' }, t.phases.map((p) => p.title).join(' → ')) : null,
        h('div', { class: 'formrow' }, h('button', { class: 'btn primary', onclick: () => start(t) }, 'Start project'), h('button', { class: 'btn', onclick: () => edit(t) }, 'Edit'),
          h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm(`Delete the template "${t.name}"? Projects already made from it are not affected.`)) return; await api(`/api/templates/${t.id}`, 'DELETE'); draw(); }) }, 'Delete'))))) : h('div', { class: 'card empty' }, 'No templates yet. Open a project that has a plan and a team, and press Save as template.'));
  };
  await draw(); page = { shows: () => false, update: () => {} };
}
// ---------- global search ----------
(function globalSearchBox() {
  const form = $('#gsearch'), input = $('#gq'), box = $('#gres'); if (!form) return;
  let seq = 0, first = null;
  const close = () => { box.hidden = true; };
  const run = debounce(async () => {
    const q = input.value.trim(), my = ++seq; if (!q) { close(); return; }
    let r; try { r = await api('/api/search?q=' + encodeURIComponent(q)); } catch { return; }
    if (my !== seq) return;
    first = r.groups[0]?.items[0] || null;
    box.replaceChildren(...(r.groups.length ? r.groups.map((g) => h('div', { class: 'gg' }, h('div', { class: 'gh' }, `${g.label}${g.total > g.items.length ? ` (${g.total})` : ''}`), ...g.items.map((it) => h('a', { class: 'gi', href: it.href, onclick: () => { close(); input.value = ''; } }, h('b', {}, it.title), it.sub ? h('small', {}, it.sub) : null)))) : [h('div', { class: 'gh' }, 'Nothing found')]), ...(r.note ? [h('div', { class: 'gh' }, r.note)] : []));
    box.hidden = false;
  }, 220);
  input.addEventListener('input', run);
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); input.blur(); } });
  form.addEventListener('submit', (e) => { e.preventDefault(); if (first) { location.hash = first.href; close(); input.value = ''; } });
  document.addEventListener('click', (e) => { if (!form.contains(e.target)) close(); });
  document.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); input.focus(); input.select(); } });
})();
const escHtml = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TOK = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(n >= 1e4 ? 0 : 1) + 'k' : String(n));
// Stacked bars, one per week, split by AI. A triangle marks weeks a usage limit was hit.
function usageChart(weeks) {
  const provs = [...new Set(weeks.flatMap((w) => Object.keys(w.byProvider)))].sort(), W = 640, H = 220, L = 46, B = 34, T = 18, bw = (W - L - 10) / weeks.length;
  const max = Math.max(1, ...weeks.map((w) => w.total)), y = (v) => T + (H - T - B) * (1 - v / max);
  let svgs = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Tokens used per week" class="uchart">`;
  for (let i = 0; i <= 3; i++) { const v = (max * i) / 3; svgs += `<line x1="${L}" x2="${W - 6}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 3}" text-anchor="end" class="ax">${TOK(Math.round(v))}</text>`; }
  weeks.forEach((w, i) => {
    let acc = 0; const x = L + i * bw + bw * 0.18, ww = bw * 0.64;
    provs.forEach((p, k) => { const v = w.byProvider[p] || 0; if (!v) return; svgs += `<rect x="${x}" y="${y(acc + v)}" width="${ww}" height="${Math.max(0.5, y(acc) - y(acc + v))}" class="c${k % 4}"><title>${escHtml(p)}: ${TOK(v)} tokens</title></rect>`; acc += v; });
    svgs += `<text x="${x + ww / 2}" y="${H - 16}" text-anchor="middle" class="ax">${escHtml(new Date(w.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }))}</text>`;
    if (w.limitHit.length) svgs += `<path d="M${x + ww / 2 - 5} ${H - 3} l5 -9 l5 9 z" class="hit"><title>Usage limit hit: ${escHtml(w.limitHit.join(', '))}</title></path>`;
  });
  svgs += '</svg>';
  const legend = provs.map((p, k) => `<span class="lg"><i class="sw c${k % 4}"></i>${escHtml(p)}</span>`).join('') + (weeks.some((w) => w.limitHit.length) ? '<span class="lg"><i class="tri"></i>a usage limit was hit that week</span>' : '');
  const box = h('div', { class: 'card', style: 'max-width:700px' }); box.innerHTML = `<h2 style="margin-top:0">Tokens per week</h2>${svgs}<div class="legend">${legend}</div>`;
  return box;
}
async function pageReports() {
  crumbs('Workspace', 'Weekly report');
  let sel = null;
  const draw = async () => {
    let d; try { d = await api('/api/reports'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const c = d.config, id = sel || d.list[0]?.id, rep = id ? await api('/api/reports/' + id) : null;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const on = h('input', { type: 'checkbox', checked: c.enabled }), day = h('select', { 'aria-label': 'Day' }, days.map((n, i) => h('option', { value: i, selected: c.weekday === i }, n))), time = h('input', { type: 'time', value: c.time, 'aria-label': 'Time' }), tg = h('input', { type: 'checkbox', checked: c.telegram });
    const save = guard(async () => { await api('/api/reports', 'PUT', { enabled: on.checked, weekday: Number(day.value), time: time.value, telegram: tg.checked }); toast('Saved'); draw(); });
    const run = guard(async (e) => { e.target.disabled = true; e.target.textContent = 'Making…'; try { const r = await api('/api/reports/run', 'POST', {}); sel = r.id; } finally { draw(); } });
    const pick = h('select', { 'aria-label': 'Past reports', onchange: (e) => { sel = e.target.value; draw(); } }, d.list.map((r) => h('option', { value: r.id, selected: r.id === id }, `Week ending ${new Date(r.weekEnd).toLocaleDateString()}`)));
    const u = rep?.usage;
    const provRow = (p) => { const a = u.byProvider[p] || 0, b = u.lastByProvider[p] || 0, ch = b ? Math.round(((a - b) / b) * 100) : null; return h('tr', {}, h('td', {}, p), h('td', {}, TOK(a)), h('td', {}, TOK(b)), h('td', {}, ch === null ? 'n/a' : `${ch >= 0 ? '+' : ''}${ch}%`)); };
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Weekly report'), h('p', { class: 'sub-title' }, 'A plain-English summary of the week and how many tokens were used compared with last week.')), h('div', { class: 'formrow' }, d.list.length ? pick : null, h('button', { class: 'btn primary', onclick: run }, 'Make one now'))),
      h('div', { class: 'card', style: 'max-width:700px;margin-bottom:12px' }, h('label', { class: 'check' }, on, ' Make a report every week and keep it here'),
        h('div', { class: 'formrow', style: 'margin:8px 0' }, day, time), h('label', { class: 'check' }, tg, ' Also send a short version to Telegram (counts and totals only)'), h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: save }, 'Save'))),
      rep ? h('div', { class: 'card', style: 'max-width:700px;margin-bottom:12px' }, h('h2', { style: 'margin-top:0' }, 'Summary'), ...rep.summary.map((l, i) => h('p', { style: i ? '' : 'font-weight:600' }, l))) : h('div', { class: 'card empty', style: 'max-width:700px' }, 'No report yet. Press Make one now, or switch on the weekly report.'),
      rep ? usageChart(u.weeks) : null,
      rep ? h('div', { class: 'card', style: 'max-width:700px;margin-top:12px;padding:0;overflow:auto' }, h('table', { class: 'tbl', style: 'min-width:0' }, h('thead', {}, h('tr', {}, ['AI', 'This week', 'Last week', 'Change'].map((t) => h('th', {}, t)))), h('tbody', {}, [...new Set([...Object.keys(u.byProvider), ...Object.keys(u.lastByProvider)])].map(provRow)),
        u.topAgents.length ? h('tfoot', {}, h('tr', {}, h('td', { colspan: 4, class: 'hint' }, 'Biggest users this week: ' + u.topAgents.map((a) => `${a.name} (${TOK(a.tokens)})`).join(', ')))) : null)) : null);
  };
  await draw(); page = { shows: () => false, update: (ev) => ev.type === 'report' && !document.querySelector('dialog[open]') && draw() };
}
async function pageRunbooks() {
  crumbs('Workspace', 'Runbooks');
  const q = h('input', { type: 'search', placeholder: 'Search runbooks', 'aria-label': 'Search runbooks', style: 'min-width:220px' });
  const box = h('div');
  let items = [];
  const edit = (r) => {
    const t = h('input', { type: 'text', value: r?.title || '', maxlength: '100' }), prob = h('textarea', { rows: '3', maxlength: '500', placeholder: 'Why is this runbook needed? A sentence or two.', 'aria-label': 'Why we need this runbook' }); prob.value = r?.problem || '';
    const steps = h('textarea', { rows: '9', placeholder: 'One step per line' }); steps.value = (r?.steps || []).join('\n'); const tags = h('input', { type: 'text', value: (r?.tags || []).join(', '), placeholder: 'For example: server, backup' });
    const d = dlgOpen(r ? 'Edit runbook' : 'New runbook', h('label', { class: 'f' }, 'Title', t), h('label', { class: 'f' }, 'Why we need this runbook', prob), h('label', { class: 'f' }, 'Steps', steps), h('label', { class: 'f' }, 'Tags (comma separated)', tags),
      h('p', { class: 'hint' }, 'Never put passwords or keys in a runbook. Name the secret to use instead.'),
      h('div', { class: 'formrow' }, h('span', { style: 'flex:1' }), h('button', { class: 'btn', value: 'c' }, 'Cancel'), h('button', { class: 'btn primary', value: 's', onclick: (e) => { e.preventDefault(); guard(async () => { const body = { title: t.value, problem: prob.value, steps: steps.value, tags: tags.value }; await (r ? api('/api/runbooks/' + r.id, 'PUT', body) : api('/api/runbooks', 'POST', body)); d.close(); load(); })(); } }, 'Save')));
  };
  const card = (r) => h('div', { class: 'card', style: 'max-width:760px;margin-bottom:10px' },
    h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px' }, h('b', {}, r.title), r.status === 'trusted' ? h('span', { class: 'pill ok' }, 'Approved') : h('span', { class: 'pill work' }, 'Draft: needs your review')),
    r.problem ? h('p', { class: 'hint' }, 'Why: ' + r.problem) : null, h('ol', { style: 'margin:6px 0 6px 18px' }, r.steps.map((x) => h('li', {}, x))),
    h('p', { class: 'hint' }, `By ${r.author}${r.project ? ' in ' + r.project : ''} · ${ago(r.updatedAt)}${r.tags?.length ? ' · ' + r.tags.join(', ') : ''}`),
    h('div', { class: 'formrow' }, r.status === 'trusted' ? h('button', { class: 'btn', onclick: guard(async () => { await api('/api/runbooks/' + r.id, 'PUT', { status: 'draft' }); load(); }) }, 'Stop trusting') : h('button', { class: 'btn primary', onclick: guard(async () => { await api('/api/runbooks/' + r.id, 'PUT', { status: 'trusted' }); load(); }) }, 'Approve'),
      h('button', { class: 'btn', onclick: () => edit(r) }, 'Edit'), h('button', { class: 'btn danger', onclick: guard(async () => { if (!confirm(`Delete the runbook "${r.title}"?`)) return; await api('/api/runbooks/' + r.id, 'DELETE'); load(); }) }, 'Delete')));
  const show = () => {
    const w = q.value.toLowerCase().split(/\s+/).filter(Boolean), list = items.filter((r) => w.every((x) => `${r.title} ${r.problem} ${r.steps.join(' ')} ${(r.tags || []).join(' ')}`.toLowerCase().includes(x)));
    box.replaceChildren(...(list.length ? [...list.filter((r) => r.status === 'draft'), ...list.filter((r) => r.status !== 'draft')].map(card) : [h('div', { class: 'card empty', style: 'max-width:760px' }, items.length ? 'Nothing matches.' : 'No runbooks yet. When an agent solves a problem it can save the steps here for you to review, or press New runbook to write one.')]));
  };
  const load = async () => { try { items = (await api('/api/runbooks')).items; } catch (e) { box.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; } show(); };
  q.oninput = show;
  view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Runbooks'), h('p', { class: 'sub-title' }, 'Steps for problems that were solved once, so they can be followed again. Agents save drafts. Only runbooks you approve are given to agents to follow.')), h('button', { class: 'btn primary', onclick: () => edit(null) }, 'New runbook')), h('div', { style: 'margin-bottom:10px' }, q), box);
  await load(); page = { shows: () => false, update: (ev) => ev.type === 'runbook' && !document.querySelector('dialog[open]') && load() };
}
async function pagePolicy() {
  crumbs('Settings', 'Approval rules');
  const draw = async () => {
    let d; try { d = await api('/api/policy'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const act = h('select', { 'aria-label': 'What to do' }, Object.entries(d.actions).map(([k, t]) => h('option', { value: k }, t))), kind = h('select', { 'aria-label': 'When an agent wants to' }, Object.entries(d.kinds).map(([k, t]) => h('option', { value: k }, k === 'any' ? 'do anything that needs approval' : t)));
    const roots = S.agents.filter((a) => !a.parentId && a.kind !== 'general'), proj = h('select', { 'aria-label': 'Project' }, h('option', { value: '' }, 'In any project'), roots.map((a) => h('option', { value: a.id }, a.name)));
    const secret = h('input', { type: 'text', placeholder: 'Secret name (empty = any secret)', 'aria-label': 'Secret name' }), words = h('input', { type: 'text', placeholder: 'Optional: the request must mention…', 'aria-label': 'Words in the request' });
    const agentSel = h('select', { 'aria-label': 'For which agent' }, h('option', { value: '' }, 'Any agent'), S.agents.map((a) => h('option', { value: a.id }, a.name)));
    const scope = h('select', { 'aria-label': 'Which commands' }, h('option', { value: 'exact' }, 'this exact command'), h('option', { value: 'program' }, 'any command that runs this program'), h('option', { value: 'readonly' }, 'read-only commands (status, lists, logs, GET-only web requests)'));
    const cmd = h('input', { type: 'text', placeholder: 'Command or program, e.g. curl or ls -la', 'aria-label': 'Command or program' });
    const sync = () => { secret.style.display = kind.value === 'secret' ? '' : 'none'; scope.style.display = cmd.style.display = kind.value === 'command' ? '' : 'none'; cmd.style.display = kind.value === 'command' && scope.value !== 'readonly' ? '' : 'none'; };
    kind.onchange = sync; scope.onchange = sync; sync();
    const add = guard(async () => { await api('/api/policy', 'POST', { action: act.value, kind: kind.value, project: proj.value, secret: secret.value, contains: words.value, scope: scope.value, command: cmd.value, agent: agentSel.value }); toast('Rule added'); draw(); });
    const word = { allow: 'ok', ask: 'info', deny: 'err' };
    view.replaceChildren(h('h1', {}, 'Approval rules'), h('p', { class: 'sub-title' }, 'Decide once instead of approving each request. When more than one rule fits, the most careful wins: block, then ask, then allow. Requests with no rule are asked as usual.'),
      h('div', { class: 'card', style: 'max-width:760px;margin-bottom:12px' }, h('h2', { style: 'margin-top:0' }, 'Add a rule'), h('div', { class: 'formrow', style: 'flex-wrap:wrap' }, act, h('span', {}, 'when an agent wants to'), kind), h('div', { class: 'formrow', style: 'flex-wrap:wrap;margin-top:8px' }, proj, agentSel, secret, words, scope, cmd), h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: add }, 'Add rule')),
        h('p', { class: 'hint' }, 'Examples: "Always ask me" when an agent wants to use the secret "Router password"; "Allow without asking" when an agent wants to accept a project plan in one project. Rules cover Apiary approvals (secrets, new agents, hires, plans, merges) and shell commands. A command rule can be limited to one agent. Commands that match no rule are asked about one by one, unless the agent has Full access. Destructive commands (deleting, rebooting, changing packages, services or containers) are always asked about, unless you allow everything for that agent. A secret still needs to be assigned to the agent and the vault unlocked.')),
      d.rules.length ? h('div', { style: 'max-width:760px' }, d.rules.map((r) => h('div', { class: 'card', style: 'margin-bottom:8px;display:flex;gap:10px;align-items:center;justify-content:space-between' }, h('span', {}, h('span', { class: 'pill ' + word[r.action] }, d.actions[r.action]), ' ', r.text.replace(/^[^:]*: /, '')), h('button', { class: 'btn danger', onclick: guard(async () => { await api('/api/policy/' + r.id, 'DELETE'); draw(); }) }, 'Remove')))) : h('div', { class: 'card empty', style: 'max-width:760px' }, 'No rules yet. Every request asks you.'));
  };
  await draw(); page = { shows: () => false, update: () => {} };
}
const HEALTH_GROUPS = [['devices', 'Devices', (i) => /^device-/.test(i.id)], ['storage', 'Storage and backups', (i) => i.id === 'disk' || /^backup-/.test(i.id)], ['logins', 'Logins', (i) => /^login-/.test(i.id)], ['security', 'Security and vault', (i) => /^vault/.test(i.id)]];
async function pageHealth() {
  crumbs('Infrastructure', 'Health');
  const openKeys = new Set(), seen = new Set();
  const draw = async (st) => {
    if (!st) { try { st = await api('/api/health'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; } }
    const real = st.items.filter((i) => i.level === 'warn' || i.level === 'err'), info = st.items.filter((i) => i.level === 'info');
    const run = guard(async (e) => { e.target.disabled = true; e.target.textContent = 'Checking…'; try { draw(await api('/api/health/check', 'POST', {})); } finally { e.target.disabled = false; } });
    const sev = (i) => (i.level === 'err' ? 'err' : i.level === 'warn' ? 'warn' : 'info');
    const worst = real.find((i) => i.level === 'err') || real[0];
    const row = (i) => {
      const key = 'i:' + i.id, first = worst && i.id === worst.id;
      if (!seen.has(key)) { seen.add(key); if (first) openKeys.add(key); }
      const snooze = i.level === 'info' ? h('button', { class: 'btn', title: 'Hide this suggestion for 30 days', onclick: guard(async () => { draw(await api('/api/health/snooze', 'POST', { id: i.id, days: 30 })); toast('Hidden for 30 days.'); }) }, 'Hide for 30 days') : null;
      return h('details', { class: 'hrow ' + sev(i), open: openKeys.has(key), ontoggle: (e) => { e.currentTarget.open ? openKeys.add(key) : openKeys.delete(key); } },
        h('summary', {}, h('span', { class: 'hdot ' + sev(i) }), h('b', {}, i.title), h('span', { class: 'pill ' + (i.level === 'err' ? 'err' : i.level === 'warn' ? 'work' : '') }, i.level === 'err' ? 'Needs attention' : i.level === 'warn' ? 'Warning' : 'Suggestion')),
        h('div', { class: 'hbody' }, h('p', {}, i.problem), h('p', {}, h('b', {}, 'What to do: '), i.fix), h('div', { class: 'kv', style: 'gap:8px' }, i.link ? h('a', { class: 'btn', href: i.link }, 'Go there') : null, snooze)));
    };
    const section = (key, title, list, hint) => {
      const worstLvl = list.some((i) => i.level === 'err') ? 'err' : list.some((i) => i.level === 'warn') ? 'warn' : 'ok';
      if (!seen.has('g:' + key)) { seen.add('g:' + key); if (list.length && worstLvl !== 'ok' && key !== 'suggestions') openKeys.add('g:' + key); }
      return h('details', { class: 'hgroup', open: openKeys.has('g:' + key), ontoggle: (e) => { e.currentTarget.open ? openKeys.add('g:' + key) : openKeys.delete('g:' + key); } },
        h('summary', {}, h('span', { class: 'hdot ' + (key === 'suggestions' ? 'info' : list.length ? worstLvl : 'ok') }), h('b', {}, title), h('span', { class: 'pill' }, list.length ? String(list.length) : 'OK'), hint ? h('span', { class: 'hint' }, hint) : null),
        list.length ? h('div', { class: 'hlist' }, list.map(row)) : h('p', { class: 'hint', style: 'margin:8px 12px' }, 'Nothing to report.'));
    };
    const groups = HEALTH_GROUPS.map(([k, t, f]) => [k, t, real.filter(f)]), other = real.filter((i) => !HEALTH_GROUPS.some((g) => g[2](i)));
    if (other.length) groups.push(['other', 'Other', other]);
    const nErr = real.filter((i) => i.level === 'err').length, nWarn = real.length - nErr;
    const summary = !st.at ? 'Not checked yet. Press Check now.' : !real.length ? 'All good.' : [nErr ? `${nErr} need${nErr === 1 ? 's' : ''} attention` : null, nWarn ? `${nWarn} warning${nWarn === 1 ? '' : 's'}` : null].filter(Boolean).join(', ');
    view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Health'), h('p', { class: 'sub-title' }, 'Warnings before things break. Checked every 5 minutes.')), h('button', { class: 'btn', onclick: run }, 'Check now')),
      h('div', { class: 'card', style: 'max-width:760px;margin-bottom:12px' }, h('span', { class: 'pill ' + (st.level === 'err' ? 'err' : st.level === 'warn' ? 'work' : 'ok') }, summary), ' ', st.at ? h('span', { class: 'hint' }, `Last checked ${ago(st.at)}.` + (info.length ? ` ${info.length} suggestion${info.length === 1 ? '' : 's'}.` : '') + (st.snoozed ? ` ${st.snoozed} hidden.` : '')) : null),
      h('div', { style: 'max-width:760px' }, groups.map(([k, t, l]) => section(k, t, l)), info.length ? section('suggestions', 'Suggestions', info, 'Not problems') : null));
  };
  await draw();
  page = { shows: () => true, update: (ev) => ev.type === 'health' && draw() };
}
const AUDIT_KINDS = { task: 'Task', command: 'Command', ssh: 'SSH', file: 'File change', tool: 'Tool', commit: 'Commit', secret: 'Secret used', approval: 'Approval', signin: 'Sign-in', vault: 'Vault', infra: 'Device', backup: 'Backup', system: 'System' };
async function pageAudit() {
  crumbs('Settings', 'Audit log');
  const q = h('input', { type: 'search', placeholder: 'Search (for example: ssh, deploy, vault)', 'aria-label': 'Search the audit log', style: 'min-width:240px' });
  const kind = h('select', { 'aria-label': 'What happened' }), actor = h('select', { 'aria-label': 'Who' }), range = h('select', { 'aria-label': 'When' }, [['0', 'Last 30 days'], ['1', 'Last 24 hours'], ['7', 'Last 7 days']].map(([v, t]) => h('option', { value: v }, t)));
  const list = h('div', { class: 'card', style: 'padding:0;overflow:auto' }), count = h('p', { class: 'hint' });
  let facetsDone = false, limit = 100;
  const load = async () => {
    const days = Number(range.value), p = new URLSearchParams({ q: q.value, kind: kind.value, actor: actor.value, limit });
    if (days) p.set('from', Date.now() - days * 86400000);
    let d; try { d = await api('/api/audit?' + p); } catch (e) { list.replaceChildren(h('div', { class: 'empty' }, e.message)); return; }
    if (!facetsDone) {
      facetsDone = true;
      kind.replaceChildren(h('option', { value: '' }, 'Everything'), ...Object.entries(d.facets.kinds).map(([k, n]) => h('option', { value: k }, `${AUDIT_KINDS[k] || k} (${n})`)));
      actor.replaceChildren(h('option', { value: '' }, 'Everyone'), ...Object.keys(d.facets.actors).sort().map((a) => h('option', { value: a }, a)));
    }
    count.textContent = `${d.total} entr${d.total === 1 ? 'y' : 'ies'}${d.total > d.items.length ? `, showing the newest ${d.items.length}` : ''}. Entries are kept for ${d.retentionDays} days. Secret values and command output are never recorded.`;
    list.replaceChildren(d.items.length ? h('table', { class: 'tbl', style: 'width:100%' }, h('thead', {}, h('tr', {}, ['When', 'Who', 'What', 'Details'].map((t) => h('th', {}, t)))),
      h('tbody', {}, d.items.map((e) => h('tr', {}, h('td', { style: 'white-space:nowrap', title: new Date(e.t).toLocaleString() }, new Date(e.t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' })),
        h('td', {}, e.actor, e.project ? h('div', { class: 'hint' }, e.project) : null), h('td', {}, h('span', { class: 'pill' }, AUDIT_KINDS[e.kind] || e.kind)),
        h('td', { style: 'word-break:break-word' }, h('code', {}, e.action), e.detail ? rich(e.detail, 'hint') : null))))) : h('div', { class: 'empty' }, 'Nothing matches.'),
      d.total > d.items.length ? h('div', { style: 'padding:10px' }, h('button', { class: 'btn', onclick: () => { limit += 200; load(); } }, 'Show more')) : null);
  };
  const go = debounce(load, 250);
  q.oninput = go; kind.onchange = actor.onchange = range.onchange = load;
  view.replaceChildren(h('h1', {}, 'Audit log'), h('p', { class: 'sub-title' }, 'Who did what: commands the agents ran, files they changed, secrets they used (by name only), approvals, sign-ins and more.'),
    h('div', { class: 'formrow', style: 'margin-bottom:10px;flex-wrap:wrap' }, q, kind, actor, range, h('button', { class: 'btn', onclick: load }, 'Refresh')), count, list);
  await load();
  page = { shows: () => false, update: () => {} };
}
async function pageBackups() {
  crumbs('Settings', 'Backups');
  if(S.previewEnabled){view.replaceChildren(h('h1',{},'Backups'),h('div',{class:'card',role:'status'},"Automatic file-only backups are disabled because they do not include PostgreSQL execution records. Use a stopped VM backup and a coordinated backup of any external PostgreSQL database."));return;}
  const draw = async () => {
    let d; try { d = await api('/api/backups'); } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const c = d.config, st = d.status;
    const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const on = h('input', { type: 'checkbox', checked: c.enabled });
    const every = h('select', {}, [['daily', 'Every day'], ['weekly', 'Every week']].map(([k, t]) => h('option', { value: k, selected: c.every === k }, t)));
    const day = h('select', { 'aria-label': 'Day of the week' }, days.map((n, i) => h('option', { value: i, selected: c.weekday === i }, n)));
    const time = h('input', { type: 'time', value: c.time, 'aria-label': 'Time' });
    const keep = h('input', { class: 'num-inline', type: 'number', min: '1', max: '60', value: c.keep, 'aria-label': 'How many to keep' });
    const vault = h('input', { type: 'checkbox', checked: c.vault }), files = h('input', { type: 'checkbox', checked: c.files });
    const dir = h('input', { type: 'text', value: c.dir, spellcheck: 'false', autocapitalize: 'none', 'aria-label': 'Backup folder' });
    const dir2 = h('input', { type: 'text', value: c.dir2, placeholder: 'Optional, for example /mnt/nas/apiary-backups', spellcheck: 'false', autocapitalize: 'none', 'aria-label': 'Second folder' });
    const sync = () => { day.style.display = every.value === 'weekly' ? '' : 'none'; }; every.onchange = sync; sync();
    const save = guard(async () => { await api('/api/backups', 'PUT', { enabled: on.checked, every: every.value, weekday: Number(day.value), time: time.value, keep: Number(keep.value), vault: vault.checked, files: files.checked, dir: dir.value, dir2: dir2.value }); toast('Saved'); draw(); });
    const run = guard(async (e) => { e.target.disabled = true; e.target.textContent = 'Backing up…'; try { const r = await api('/api/backups/run', 'POST', {}); toast(`Backup saved (${GB(r.size)})`); } finally { draw(); } });
    const when = (t) => (t ? new Date(t).toLocaleString() : 'never');
    view.replaceChildren(h('h1', {}, 'Backups'), h('p', { class: 'sub-title' }, 'A copy of everything, made for you on a schedule. Restore one with Export and import.'),
      h('div', { class: 'card', style: 'max-width:680px' },
        h('p', {}, st.lastError ? h('span', { class: 'pill err' }, 'Last backup failed') : st.lastOk ? h('span', { class: 'pill ok' }, 'Last backup worked') : h('span', { class: 'pill' }, 'No backup yet'), ' ', st.lastOk ? `${when(st.lastOk)} (${GB(st.lastSize)}, checked after saving)` : ''),
        st.lastError ? h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' }, st.lastError) : null, st.lastCopyError ? h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' }, st.lastCopyError) : null,
        h('label', { class: 'check' }, on, ' Back up automatically'),
        h('div', { class: 'formrow', style: 'margin:10px 0' }, every, day, time, h('label', { class: 'hint' }, 'Keep the newest ', keep)),
        h('label', { class: 'check' }, vault, ' Include the Secrets vault', d.vaultExists ? '' : ' (none yet)'), h('p', { class: 'hint', style: 'margin:2px 0 8px 24px' }, 'It stays encrypted. Restoring it needs your passphrase, and without the passphrase the backup copy of the vault is useless.'),
        h('label', { class: 'check' }, files, ' Include project folders and repositories'), h('p', { class: 'hint', style: 'margin:2px 0 8px 24px' }, 'Bigger backups, but everything comes back. Turn off to save only settings, chats, agents and the map.'),
        h('label', { class: 'f' }, 'Save to this folder', dir), h('label', { class: 'f' }, 'Also copy to (a second place, such as a network share)', dir2),
        h('p', { class: 'hint' }, 'A backup on the same disk does not help if the disk fails, so a second place is recommended.'),
        h('div', { class: 'formrow' }, h('button', { class: 'btn primary', onclick: save }, 'Save settings'), h('button', { class: 'btn', onclick: run }, 'Back up now'))),
      h('div', { class: 'card', style: 'max-width:680px;margin-top:12px' }, h('h2', {}, 'Saved backups'),
        d.files.length ? d.files.map((f) => h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;margin:4px 0' }, h('span', {}, `${new Date(f.at).toLocaleString()} · ${GB(f.size)}`), h('a', { class: 'btn', href: `/api/backups/${f.name}`, download: f.name }, 'Download'))) : h('p', { class: 'hint' }, 'None yet.'),
        h('p', { class: 'hint', style: 'margin-top:8px' }, 'To restore: Settings > Export and import > Import, and choose a downloaded file. A factory reset does not delete these backups.')));
  };
  await draw(); page = { shows: () => true, update: (ev) => ev.type === 'backup' && !document.querySelector('dialog[open]') && draw() };
}

// ---------- infrastructure: devices and the map ----------
const INFRA_COLORS = { ok: 'var(--ok)', bad: 'var(--err)', none: 'var(--line)' };
// ---------- the Library: ready-made connectors, with their vendor icons ----------
const TYPE_ICON = { proxmox: 'proxmox' };
const iconIdOf = (i) => i.lib || TYPE_ICON[i.type] || '';
// The icon is fetched from the public internet by Apiary the first time, then kept. A letter shows if it cannot be had.
function libIcon(id, px = 28, label = '') {
  const letter = () => h('span', { class: 'libicon fb', 'aria-hidden': 'true', style: `width:${px}px;height:${px}px;font-size:${Math.round(px * 0.5)}px` }, (label || id || '?')[0].toUpperCase());
  const img = h('img', { class: 'libicon', src: `/api/library/icon/${id}`, alt: '', width: String(px), height: String(px), loading: 'lazy' });
  img.addEventListener('error', () => img.replaceWith(letter()));
  return img;
}
async function pageLibrary() {
  crumbs('Library');
  const lib = await api('/api/library');
  const q = h('input', { type: 'search', placeholder: 'Search, for example Proxmox or Home Assistant', 'aria-label': 'Search the Library', style: 'max-width:380px' });
  const grid = h('div', { class: 'libgrid' });
  const draw = () => {
    const t = q.value.trim().toLowerCase();
    const list = lib.entries.filter((e) => !t || `${e.name} ${e.blurb}`.toLowerCase().includes(t));
    grid.replaceChildren(...(list.length ? list.map((e) => h('div', { class: 'libcell' }, h('button', { class: 'libcard', type: 'button', onclick: () => openLibraryForm(e, lib.vault, () => { location.hash = '#/infrastructure'; }) }, e.hasIcon ? libIcon(e.id, 36, e.name) : h('span', { class: 'libicon fb', style: 'width:36px;height:36px;font-size:18px', 'aria-hidden': 'true' }, e.name[0].toUpperCase()), h('span', { class: 'libname' }, e.name), h('small', {}, e.blurb), h('small', { class: 'libway' }, e.mcp ? 'Official MCP server' : e.methods[0].secret === 'token' ? 'Official API key' : e.methods[0].secret === 'ssh' ? 'SSH login' : e.methods[0].secret === 'login' ? 'Admin login' : 'No login needed')), e.guide ? guideChip(e.guide) : null))
      : [h('p', { class: 'hint' }, 'Nothing matches that.')]));
  };
  q.addEventListener('input', draw); draw();
  view.replaceChildren(h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, 'Library'), h('p', { class: 'sub-title' }, 'Pick what you want to connect. Apiary uses the official API key or token wherever one exists and puts it in the Secrets vault. SSH is only used where there is nothing else.'))), h('div', { class: 'kv', style: 'margin-bottom:14px;gap:10px;flex-wrap:wrap' }, q, h('span', { class: 'kv hint', style: 'gap:6px' }, 'How the official MCP connections work:', guideChip('mcp'))), grid);
}
function openLibraryForm(e, vault, done, { test = true } = {}) {
  let m = e.methods[0];
  const name = h('input', { type: 'text', value: e.name, maxlength: '60' });
  const address = h('input', { type: 'text', placeholder: e.id === 'website' ? 'https://example.com' : '10.0.0.5 or server.local', autocapitalize: 'none', spellcheck: 'false' });
  const port = h('input', { type: 'number', min: '1', max: '65535' });
  const user = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none' });
  const auth = h('select', {}, h('option', { value: 'key' }, 'Private key (safest)'), h('option', { value: 'password' }, 'Password'));
  const pass = h('input', { type: 'password', autocomplete: 'new-password' }), key = h('textarea', { rows: '5', spellcheck: 'false', placeholder: '-----BEGIN OPENSSH PRIVATE KEY-----' });
  const methodSel = h('select', { 'aria-label': 'How to connect' }, e.methods.map((x) => h('option', { value: x.id }, x.label)));
  const f = (label, el) => h('label', { class: 'f' }, label, el);
  const err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' }), note = h('p', { class: 'hint' });
  const body = h('div', {});
  const draw = () => {
    port.value = m.port || ''; user.value = m.user || ''; note.textContent = m.note || '';
    const secretLabel = m.secret === 'token' ? (e.id === 'google' ? 'Service-account key (paste the whole JSON file)' : 'Token') : 'Password';
    body.replaceChildren(
      e.methods.length > 1 ? f('Connect with', methodSel) : null,
      f('Name', name), e.fixed ? null : f(e.id === 'website' ? 'Web address' : 'Address (name or IP)', address),
      m.secret && e.id !== 'website' && !e.fixed ? f('Port', port) : null,
      m.secret && m.secret !== 'token' ? f('Username', user) : null,
      m.secret === 'ssh' ? f('Sign in with', auth) : null,
      m.secret ? (m.secret === 'ssh' && auth.value === 'key' ? f('Private key', key) : f(secretLabel, pass)) : null,
      note);
  };
  methodSel.addEventListener('change', () => { m = e.methods.find((x) => x.id === methodSel.value) || m; draw(); });
  auth.addEventListener('change', draw);
  draw();
  const blocked = m.secret && (!vault.exists ? 'Create the Secrets vault first (Security, Secrets vault), then come back.' : !vault.unlocked ? 'Unlock the Secrets vault first (Security, Secrets vault), then come back.' : '');
  const add = h('button', { class: 'btn primary', value: 'save', onclick: (ev) => { ev.preventDefault(); (async () => {
    err.textContent = '';
    try {
      const payload = { method: m.id, name: name.value, address: address.value, port: port.value, username: user.value, auth: auth.value, secret: m.secret === 'ssh' && auth.value === 'key' ? key.value : pass.value };
      const it = await api(`/api/library/${e.id}/add`, 'POST', payload);
      dlg.close();
      toast(test ? `${e.name} added. Testing…` : `${e.name} added`);
      if (test) {
        try { await api(`/api/infra/${it.id}/test`, 'POST', {}); } catch { /* the result shows on the card */ }
      }
      done();
    } catch (x) { err.textContent = x.message; }
  })(); } }, test ? 'Add and test' : 'Add connection');
  if (blocked && m.secret) add.disabled = true;
  const dlg = h('dialog', {}, h('form', { method: 'dialog' }, h('div', { class: 'kv', style: 'gap:10px;margin-bottom:6px' }, e.hasIcon ? libIcon(e.id, 36, e.name) : null, h('h2', { style: 'margin:0' }, `Connect ${e.name}`), e.guide ? guideChip(e.guide) : null),
    h('p', { class: 'hint', style: blocked ? 'color:var(--err)' : '' }, blocked || 'The login goes into the encrypted Secrets vault. Only its name is kept on the device.'),
    body, err, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), add)));
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); (e.fixed ? name : address).focus();
}
async function deleteInfraDevice(item) {
  if (!confirm(`Delete "${item.name}" and its links from Apiary’s map?`)) return false;
  await api(`/api/infra/${item.id}`, 'DELETE');
  return true;
}

async function openInfraForm(types, items, secrets, item, done) {
  const cur = item || {};
  const f = (label, el) => h('label', { class: 'f' }, label, el);
  const name = h('input', { type: 'text', value: cur.name || '', maxlength: '60' });
  const type = h('select', {}, Object.entries(types).map(([k, t]) => h('option', { value: k, selected: (cur.type || 'server') === k }, t)));
  const address = h('input', { type: 'text', value: cur.address || '', placeholder: '10.0.0.5 or nas.local', autocapitalize: 'none', spellcheck: 'false' });
  const port = h('input', { type: 'number', value: cur.port || '', placeholder: 'Default for its type', min: '1', max: '65535' });
  const url = h('input', { type: 'text', value: cur.url || '', placeholder: 'https://example.com', autocapitalize: 'none', spellcheck: 'false' });
  const others = items.filter((i) => i.id !== cur.id);
  const parent = h('select', {}, h('option', { value: '' }, 'Nothing (it is its own thing)'), others.map((i) => h('option', { value: i.id, selected: cur.parentId === i.id }, i.name)));
  const linked = new Map((cur.links || []).map((l) => [l.to, l.label || '']));
  const links = others.map((i) => { const cb = h('input', { type: 'checkbox', checked: linked.has(i.id) }); const lab = h('input', { type: 'text', value: linked.get(i.id) || '', placeholder: 'how (optional)', 'aria-label': `How it connects to ${i.name}`, style: 'flex:1;min-width:0' }); return { id: i.id, cb, lab, row: h('div', { class: 'kv', style: 'gap:8px;margin:3px 0' }, h('label', { class: 'check', style: 'flex:1' }, cb, ' ', i.name), lab) }; });
  const secret = h('select', {}, h('option', { value: '' }, 'None'), secrets.map((x) => h('option', { value: x.name, selected: cur.secret === x.name }, x.name)), cur.secret && !secrets.some((x) => x.name === cur.secret) ? h('option', { value: cur.secret, selected: true }, cur.secret) : null);
  const os = h('input', { type: 'text', value: cur.os || '', placeholder: 'For example Debian 12' });
  const where = h('input', { type: 'text', value: cur.location || '', placeholder: 'For example rack in the garage' });
  const notes = h('textarea', { rows: '3', maxlength: '1000' }); notes.value = cur.notes || '';
  // Trust this device's own certificate (self-signed home devices). Shown when updating, because the certificate is read from the saved address.
  const certLine = (c) => `Issued to ${c.subject || 'an unnamed device'} by ${c.issuer || 'an unnamed issuer'}${c.validTo ? `, valid until ${new Date(c.validTo).toLocaleDateString()}` : ''}. SHA-256 fingerprint: ${c.fp}`;
  const trustBox = h('input', { type: 'checkbox', checked: !!cur.tlsPin });
  const trustInfo = h('p', { class: 'hint', style: 'overflow-wrap:anywhere' }, cur.tlsPin ? certLine(cur.tlsPin) : 'For your own devices that use a self-signed certificate, such as UniFi, Proxmox or Portainer. Apiary then accepts only that exact certificate from this address.');
  let shownFp = cur.tlsPin?.fp || null;
  trustBox.addEventListener('change', async () => {
    if (!trustBox.checked) { shownFp = null; trustInfo.textContent = cur.tlsPin ? 'Apiary will stop trusting this certificate when you save.' : 'Not trusted.'; return; }
    trustInfo.textContent = 'Reading the certificate the device shows…';
    try {
      const c = await api(`/api/infra/${cur.id}/cert`); shownFp = c.fp;
      trustInfo.textContent = `${certLine(c)}.${c.trustedAnyway ? ' This certificate is already trusted normally, so you do not need this.' : ' Check this is your device, then Save to trust it.'}`;
    } catch (x) { trustBox.checked = false; shownFp = null; trustInfo.textContent = x.message; }
  });
  const trustRow = cur.id ? h('div', { class: 'f' }, h('label', { class: 'kv', style: 'gap:8px;font-weight:600' }, trustBox, "Trust this device's own certificate"), trustInfo) : null;
  const err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
  const setBusy = (busy) => {
    save.disabled = busy;
    if (remove) remove.disabled = busy;
  };
  const remove = item ? h('button', { class: 'btn danger', type: 'button', style: 'margin-right:auto', onclick: async () => {
    setBusy(true);
    err.textContent = '';
    try {
      if (!await deleteInfraDevice(cur)) return;
      dlg.close();
      toast('Device deleted from the map');
      await done();
    } catch (x) { err.textContent = x.message; }
    finally { setBusy(false); }
  } }, 'Delete') : null;
  const save = h('button', { class: 'btn primary', value: 'save', onclick: async (e) => {
    e.preventDefault();
    setBusy(true);
    err.textContent = '';
    try {
      const body = { name: name.value, type: type.value, address: address.value, port: port.value, url: url.value, parentId: parent.value, links: links.filter((l) => l.cb.checked).map((l) => ({ to: l.id, label: l.lab.value })), secret: secret.value, os: os.value, location: where.value, notes: notes.value };
      const saved = await (item ? api(`/api/infra/${cur.id}`, 'PUT', body) : api('/api/infra', 'POST', body));
      if (item && trustBox.checked && shownFp && saved?.tlsPin?.fp !== shownFp) await api(`/api/infra/${cur.id}/cert`, 'POST', { trust: true, fp: shownFp });
      else if (item && !trustBox.checked && saved?.tlsPin) await api(`/api/infra/${cur.id}/cert`, 'POST', { trust: false });
      if (item && (trustBox.checked !== !!cur.tlsPin || shownFp !== (cur.tlsPin?.fp || null))) await api(`/api/infra/${cur.id}/test`, 'POST', {}).catch(() => {});
      dlg.close(); toast(item ? 'Updated' : 'Added'); await done();
    } catch (x) { err.textContent = x.message; }
    finally { setBusy(false); }
  } }, item ? 'Save' : 'Add');
  const dlg = h('dialog', { 'aria-labelledby': 'infra-form-title' }, h('form', { method: 'dialog' }, h('h2', { id: 'infra-form-title' }, item ? `Update ${cur.name}` : 'Add something new'),
    f('Name', name), f('What is it?', type), f('Address (name or IP)', address), f('Port (optional)', port), f('Web address (for websites and web tools)', url), trustRow,
    f('Runs on', parent), others.length ? h('div', { class: 'f' }, h('b', { style: 'font-weight:600' }, 'Connects to'), links.map((l) => l.row)) : null,
    f('Login to use (from the Secrets vault)', secret), h('p', { class: 'hint' }, 'Only the name is kept here. The password stays encrypted in the vault.'),
    f('Operating system (optional)', os), f('Where it is (optional)', where), f('Notes (optional)', notes), err,
    h('div', { class: 'dlg-actions' }, remove, h('button', { class: 'btn', value: 'cancel' }, 'Cancel'), save)));
  document.body.append(dlg); dlg.addEventListener('close', () => dlg.remove()); dlg.showModal(); name.focus();
}

function infraMap(items, types, onOpen) { return buildInfraMap(items, types, onOpen, { h, iconIdOf, colors: INFRA_COLORS }); }

// What Discovery found, in plain words.
function discoveryDialog(r, after) {
  const li = (t) => h('li', {}, t), n = r.added.length;
  const dlg = h('dialog', { 'aria-labelledby': 'disc-title' }, h('div', {},
    h('h2', { id: 'disc-title' }, `Discovery on ${r.host}`),
    r.nothing ? h('p', {}, 'Nothing recognised on this host. Apiary looked for Proxmox, KVM and libvirt, VMware ESXi, XCP-ng, Hyper-V, Docker, LXC, Incus and LXD. If you expected something, check the login is allowed to list it.')
      : h('p', { style: 'font-weight:600' }, n ? `${n} new ${n === 1 ? 'thing' : 'things'} found. Each one is waiting on this page for your Yes or No.` : 'Nothing new found.'),
    r.detected.length ? h('ul', {}, ...r.detected.map((d) => li(d.ok ? `${d.label}: ${d.count} found` : `${d.label}: could not list (${d.note || 'unknown reason'})`))) : null,
    n ? h('p', { class: 'hint' }, `New: ${r.added.slice(0, 12).join(', ')}${n > 12 ? ` and ${n - 12} more` : ''}`) : null,
    r.known || r.waiting.length ? h('p', { class: 'hint' }, `${r.known} already on your map${r.waiting.length ? `, ${r.waiting.length} still waiting for your answer` : ''}.`) : null,
    r.missing.length ? h('p', { class: 'hint' }, `Not found this time (nothing was removed): ${r.missing.join(', ')}`) : null,
    ...r.notes.map((x) => h('p', { class: 'hint' }, x)),
    h('p', { class: 'hint' }, 'Discovery only reads. Nothing was changed on the host. Anything you answer No to will show up again the next time you press Discover.'),
    h('div', { class: 'dlg-actions' }, h('button', { class: 'btn primary', type: 'button', onclick: () => dlg.close() }, 'Done'))));
  dlg.addEventListener('close', () => { dlg.remove(); after(); });
  document.body.append(dlg); dlg.showModal();
}

async function pageInfra(tab) {
  crumbs('Infrastructure', tab === 'map' ? 'Map' : 'Devices');
  const draw = async () => {
    let data, secrets = [];
    try { data = await api('/api/infra'); const v = await api('/api/vault').catch(() => null); secrets = v?.secrets || []; } catch (e) { view.replaceChildren(h('div', { class: 'card empty' }, e.message)); return; }
    const { items, types } = data, byId = new Map(items.map((i) => [i.id, i]));
    const edit = (it) => openInfraForm(types, items, secrets, it, draw);
    const askCeo = guard(async () => {
      const g = await api('/api/chat');
      await api(`/api/agents/${g.id}/messages`, 'POST', { text: `Let's build the map of my infrastructure. Ask me one or two short questions at a time about my devices, servers, VMs, websites and how they connect. Guess what you can from what you know and from the map so far, and propose each thing with an apiary-infra block so I can confirm it.${items.length ? '' : ' The map is empty, so start by asking what I run.'}` });
      location.hash = '#/chat';
    });
    const head = h('div', { class: 'head-row' }, h('div', {}, h('h1', {}, tab === 'map' ? 'Infrastructure map' : 'Devices and connections'), h('p', { class: 'sub-title' }, 'Everything Apiary can reach or manage: servers, VMs, websites and how they connect. Passwords stay in the Secrets vault; only the name of the login is kept here.')),
      h('div', { class: 'formrow' }, h('button', { class: 'btn', onclick: askCeo }, 'Help me map it'),
        h('button', { class: 'btn', onclick: guard(async () => {
          const request = await api('/api/proxmox/vm-requests', 'POST', {});
          location.hash = '#/proxmox/vm-requests/' + request.id;
        }) }, 'Create Proxmox VM'), h('button', { class: 'btn primary', onclick: () => edit(null) }, 'Add new')));
    const tabs = h('div', { class: 'tabs', role: 'tablist' }, [['devices', 'Devices', '#/infrastructure'], ['map', 'Map', '#/infrastructure/map']].map(([k, t, href]) => h('a', { role: 'tab', 'aria-selected': String(tab === k), class: 'btn', style: 'text-decoration:none', href }, t)));
    const proposed = items.filter((i) => i.state === 'proposed'), real = items.filter((i) => i.state !== 'proposed');
    const fromDisc = proposed.filter((i) => i.by === 'Discovery');
    const allBar = fromDisc.length >= 3 ? [h('div', { class: 'card', style: 'border-style:dashed' }, h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, h('b', {}, `${fromDisc.length} things found by Discovery are waiting`), h('button', { class: 'btn primary', onclick: guard(async () => { if (!confirm(`Add all ${fromDisc.length} to your map?`)) return; for (const i of fromDisc) await api(`/api/infra/${i.id}/confirm`, 'POST', { ok: true }); draw(); }) }, 'Yes to all')), h('p', { class: 'hint' }, 'Or answer each one below. Anything you say No to comes back the next time you press Discover.'))] : [];
    const cards = proposed.map((i) => {
      const ans = h('input', { type: 'text', placeholder: 'Your answer', 'aria-label': `Answer about ${i.name}`, onkeydown: (e) => { if (e.key === 'Enter') send(); } });
      const send = guard(async () => { await api(`/api/infra/${i.id}/answer`, 'POST', { text: ans.value }); draw(); });
      return h('div', { class: 'card', style: 'border-style:dashed' }, h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, h('b', {}, `Is this right? ${i.name}`), h('span', { class: 'pill info' }, `Suggested by ${i.by || 'an agent'}`)),
        h('p', { style: 'margin:6px 0' }, `${types[i.type] || i.type}${i.address ? ' at ' + i.address : ''}${i.parentId && byId.get(i.parentId) ? ', running on ' + byId.get(i.parentId).name : ''}${(i.links || []).length ? ', connected to ' + i.links.map((l) => byId.get(l.to)?.name).filter(Boolean).join(', ') : ''}`),
        i.why ? h('p', { class: 'hint' }, i.why) : null,
        i.question ? h('div', { class: 'formrow' }, h('span', { style: 'flex:1 1 100%;font-weight:600' }, i.question), ans, h('button', { class: 'btn', onclick: send }, 'Answer')) : null,
        h('div', { class: 'formrow', style: 'margin-top:8px' }, h('button', { class: 'btn primary', onclick: guard(async () => { await api(`/api/infra/${i.id}/confirm`, 'POST', { ok: true }); draw(); }) }, 'Yes, add it'), h('button', { class: 'btn', onclick: () => edit(i) }, 'Edit first'), h('button', { class: 'btn danger', onclick: guard(async () => { await api(`/api/infra/${i.id}/confirm`, 'POST', { ok: false }); draw(); }) }, 'No')));
    });
    if (tab === 'map') {
      const m = items.length ? infraMap(items, types, edit) : null;
      if (m && S.mapFocus) { const f = S.mapFocus; S.mapFocus = null; requestAnimationFrame(() => setTimeout(() => m.focus?.(f), 250)); }
      view.replaceChildren(head, tabs, ...cards, items.length ? h('div', { class: 'card' }, m.el, h('p', { class: 'hint', style: 'margin-top:8px' }, 'Boxes inside another box run on it. Arrows are connections; where two cross, one hops over the other with a small bump. Hover a box to follow its arrows. A green or red dot shows the last connection test; dashed boxes are waiting for you to confirm. Click a box to edit or delete it.')) : h('div', { class: 'card empty' }, 'Nothing here yet. Press Add new, or Help me map it and answer a few questions.'));
      return;
    }
    const rows = real.map((i) => {
      const st = i.status ? h('span', { class: 'pill ' + (i.status.ok ? 'ok' : 'err'), title: `${ago(i.status.at)}` }, i.status.ok ? 'Reachable' : 'Not reachable') : h('span', { class: 'pill' }, 'Not tested');
      const discover = i.secret && i.via !== 'token' && i.secretKind !== 'token' ? h('button', { class: 'btn', title: 'Reads which virtual machines and containers this device runs. It never changes anything.', onclick: guard(async (e) => { const b = e.currentTarget; b.disabled = true; b.textContent = 'Looking…'; try { discoveryDialog(await api(`/api/infra/${i.id}/discover`, 'POST', {}), draw); } finally { b.disabled = false; b.textContent = 'Discover'; } }) }, 'Discover') : null;
      const test = h('button', { class: 'btn', onclick: guard(async (e) => { e.target.disabled = true; e.target.textContent = 'Testing…'; try { await api(`/api/infra/${i.id}/test`, 'POST', {}); } finally { draw(); } }) }, 'Test connection');
      const tr = i.trouble, working = tr?.state === 'working';
      const fixBtn = i.ticket ? h('a', { class: 'btn primary', href: `#/tickets/${i.ticket.id}`, title: 'Open the support ticket for this' }, `TK-${String(i.ticket.num).padStart(4, '0')}`) : (i.status && !i.status.ok) || (tr && !tr.healthy) ? h('button', { class: 'btn primary', disabled: working, title: 'Checks it itself with the logins it has, starts it again if it is simply stopped, and tells you only what it could not do', onclick: guard(async (e) => { e.currentTarget.disabled = true; try { await api(`/api/infra/${i.id}/troubleshoot`, 'POST', {}); } finally { draw(); } }) }, working ? 'Troubleshooting…' : 'Troubleshoot') : null;
      const rep = tr?.report, panel = tr && (rep || working) ? h('div', { class: 'trouble' },
        h('b', {}, tr.healthy ? 'All good' : 'Troubleshooting'),
        tr.ticketNum ? h('p', { class: 'hint', style: 'margin:4px 0' }, 'Support ticket ', h('a', { href: `#/tickets/${tr.ticketId}` }, `TK-${String(tr.ticketNum).padStart(4, '0')}`), ' logs every step. Once solved it is kept as reference.') : null,
        working && !rep ? h('p', { class: 'hint' }, 'Looking at it…') : null,
        rep?.basic?.summary ? h('p', { style: 'margin:6px 0' }, rep.basic.summary) : null,
        rep?.rootCause || rep?.permanentFix?.length ? h('div', { class: 'rootcause' },
          h('p', { class: 'rc-head' }, svg('M12 2v4M12 18v4M2 12h4M18 12h4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 16, 2), rep.recurring?.count ? ` This keeps happening: ${rep.recurring.count} times in ${rep.recurring.days} days` : ' Root cause'),
          rep.rootCause ? h('p', {}, h('b', {}, 'Real cause: '), rep.rootCause) : null,
          rep.permanentFix?.length ? h('div', {}, h('p', { style: 'margin:6px 0 2px;font-weight:600' }, 'To fix it for good:'), h('ol', {}, ...rep.permanentFix.map((c) => h('li', {}, c)))) : null,
          h('p', { class: 'hint', style: 'margin:6px 0 0' }, 'A restart only helps for a while. The ticket stays open until you have made this change.')) : null,
        rep?.by ? h('p', { class: 'hint', style: 'margin:6px 0' }, working && !rep.ai ? `${rep.by} is investigating. ${rep.byWhy || ''}` : `Investigated by ${rep.by}. ${rep.byWhy || ''}`) : null,
        rep?.tried?.length ? h('div', {}, h('p', { class: 'hint', style: 'margin:6px 0 2px' }, 'What was checked and tried:'), h('ul', {}, ...rep.tried.map((c) => h('li', {}, c)))) : null,
        rep?.ai ? rich(rep.ai) : null,
        rep?.aiNote ? h('p', { class: 'hint' }, rep.aiNote) : null,
        working && rep && rep.ai ? h('p', { class: 'hint' }, 'If a repair is possible, it is waiting for your yes on the Approvals page. You are asked once for this problem.') : null,
        tr.log?.length ? h('div', {}, h('p', { class: 'hint', style: 'margin:6px 0 2px' }, 'Commands it ran:'), h('ul', {}, ...tr.log.map((l) => h('li', {}, h('code', {}, l.cmd), l.code === 0 ? ' ✓' : ` (failed, code ${l.code})`)))) : null,
        rep?.couldnt?.length ? h('div', {}, h('p', { class: 'hint', style: 'margin:6px 0 2px' }, 'What it could not do:'), h('ul', {}, ...rep.couldnt.map((c) => h('li', {}, c)))) : null,
        rep?.needYou?.length ? h('div', {}, h('p', { style: 'margin:6px 0 2px;font-weight:600' }, 'What you need to do:'), h('ol', {}, ...rep.needYou.map((c) => h('li', {}, c)))) : null,
        !rep?.structured && rep?.basic?.checks?.length && !working ? h('div', {}, h('p', { class: 'hint', style: 'margin:6px 0 2px' }, rep.ai ? 'Things to check yourself:' : 'Nothing more could be checked automatically. Things to check yourself:'), h('ol', {}, ...rep.basic.checks.map((c) => h('li', {}, c)))) : null,
        rep?.manual?.length ? h('div', {}, h('p', { class: 'hint', style: 'margin:6px 0 2px' }, 'For you to do yourself (Apiary will not run these):'), h('ul', {}, ...rep.manual.map((c) => h('li', {}, h('code', {}, c))))) : null,
        rep?.note ? h('p', { class: 'hint' }, rep.note) : null,
        rep?.outcome ? h('p', { style: 'font-weight:600;margin:6px 0' }, rep.outcome) : null,
        tr.approved ? h('p', { class: 'hint' }, 'You approved repairs for this problem. This ends once it has been back up for 15 minutes.') : null,
        !working ? h('div', { style: 'margin-top:8px' }, h('button', { class: 'btn', title: 'Wipes these steps and the report', onclick: guard(async () => { await api(`/api/infra/${i.id}/troubleshoot/clear`, 'POST', {}); draw(); }) }, 'Clear')) : null) : null;
      return h('div', { class: 'card' }, h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;flex-wrap:wrap' }, h('div', { class: 'kv', style: 'gap:8px' }, iconIdOf(i) ? libIcon(iconIdOf(i), 26, i.name) : null, h('b', {}, i.name), ' ', h('span', { class: 'pill' }, types[i.type] || i.type), i.guide ? guideChip(i.guide) : null), st),
        h('p', { class: 'hint', style: 'margin:6px 0' }, [i.address ? `${i.address}${i.port ? ':' + i.port : ''}` : '', i.url, i.parentId && byId.get(i.parentId) ? `runs on ${byId.get(i.parentId).name}` : '', (i.links || []).length ? `connects to ${i.links.map((l) => byId.get(l.to)?.name).filter(Boolean).join(', ')}` : '', i.secret ? `login: ${i.secret}` : '', i.os, i.location].filter(Boolean).join(' · ')),
        i.status ? h('p', { class: 'hint' }, `${i.status.detail} (${ago(i.status.at)})`) : null, i.notes ? rich(i.notes) : null,
        deviceHistory(i), autoTroubleToggle(i, draw),
        i.url ? h('button', { class: 'btn', onclick: () => editServiceMonitor(i, draw) }, i.monitor ? 'Edit service health check' : 'Set up service health check') : null,
        panel, h('div', { class: 'formrow', style: 'margin-top:6px' }, fixBtn, test, discover, h('button', { class: 'btn', onclick: () => edit(i) }, 'Update'), h('button', { class: 'btn danger', onclick: guard(async () => { if (await deleteInfraDevice(i)) await draw(); }) }, 'Remove')));
    });
    view.replaceChildren(head, tabs, ...allBar, ...cards, rows.length ? rows : (cards.length ? [] : h('div', { class: 'card empty' }, 'Nothing here yet. Add your Proxmox host, Raspberry Pi, VMs or websites, or press Help me map it and the CEO will ask you a few questions.')));
  };
  await draw(); page = { shows: () => true, update: (ev) => ev.type === 'infra' && !document.querySelector('dialog[open]') && draw() };
}

// Device history: a strip of the last 14 days (green = working all day, amber = some time down, red = mostly down,
// grey = not watched yet), the last 30 days in words, and every outage when you open it.
const dur = (ms) => { const m = Math.round(ms / 60000); if (m < 1) return 'under a minute'; if (m < 60) return `${m} min`; const h = Math.floor(m / 60); if (h < 48) return `${h} h ${m % 60 ? (m % 60) + ' min' : ''}`.trim(); return `${Math.round(h / 24)} days`; };
function deviceHistory(i) {
  const hi = i.hist; if (!hi) return null;
  const tone = (u) => (u === null ? 'none' : u >= 99.9 ? 'ok' : u >= 90 ? 'warn' : 'err');
  const strip = h('div', { class: 'hist-strip', role: 'img', 'aria-label': `Last 14 days: ${hi.days.map((u) => (u === null ? 'not watched' : u + '% working')).join(', ')}` }, hi.days.map((u, k) => h('i', { class: tone(u), title: `${new Date(Date.now() - (hi.days.length - 1 - k) * 864e5).toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}: ${u === null ? 'not watched yet' : u + '% working'}` })));
  const words = hi.last30.count ? `${hi.last30.count} outage${hi.last30.count === 1 ? '' : 's'} in the last 30 days, ${dur(hi.last30.downMs)} down in total` : 'No outages in the last 30 days';
  const list = h('div', {}, h('p', { class: 'hint' }, 'Loading…'));
  const box = h('details', { class: 'hist' }, h('summary', {}, strip, h('small', { class: 'hint' }, words)), list);
  box.addEventListener('toggle', guard(async () => {
    if (!box.open) return;
    const v = await api(`/api/infra/${i.id}/history?days=30`);
    list.replaceChildren(h('p', { class: 'hint', style: 'margin:6px 0' }, v.watchingSince ? `Watched since ${new Date(v.watchingSince).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}.` : ''),
      v.outages.length ? h('ul', { class: 'hist-list' }, v.outages.map((o) => h('li', {}, h('b', {}, new Date(o.from).toLocaleString([], { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })), ` · ${o.to ? dur(o.ms) : `down for ${dur(o.ms)} so far`}`, o.why ? h('small', { class: 'hint', style: 'display:block' }, o.why) : null))) : h('p', { class: 'hint' }, 'It has not been down since Apiary started watching it.'));
  }));
  return box;
}
// Opt-in, per device: when the regular check finds it down, Apiary opens the ticket and starts troubleshooting by itself.
function editServiceMonitor(item, redraw) {
  const prior = item.monitor || {};
  const kinds = [['proxmox','Proxmox VE'],['kubernetes','Kubernetes'],['portainer','Portainer'],['github','GitHub'],['esxi','VMware ESXi'],['vsphere','VMware vCenter'],['pbs','Proxmox Backup Server'],['veeam','Veeam Backup & Replication'],['tailscale','Tailscale'],['prometheus','Prometheus'],['authentik','Authentik'],['vaultwarden','Vaultwarden'],['nextcloud','Nextcloud'],['jellyfin','Jellyfin'],['frigate','Frigate']];
  const type = h('select', {}, ...kinds.map(([id,label]) => h('option',{ value:id, selected:id === (prior.type || item.lib) },label)));
  const endpoint = h('input', { type:'number', min:1, value:prior.endpointId || '' });
  const repository = h('input', { placeholder:'owner/repository', value:prior.repository || '' });
  const expected = h('input', { value:[...(prior.expectedGuests || []), ...(prior.expectedContainers || [])].join(', ') });
  const hostId = h('input', { value:prior.hostId || 'ha-host' });
  const scope = h('input', { value:prior.scope || '' });
  const maxAge = h('input', { type:'number', min:1, max:720, value:prior.maxAgeHours || 24 });
  const rows = [
    ['pbs veeam tailscale', h('label',{class:'f'},'Datastore, Veeam API version, or tailnet',scope)],
    ['pbs veeam', h('label',{class:'f'},'Maximum backup age in hours',maxAge)],
    ['esxi', h('label',{class:'f'},'ESXi host object ID',hostId)],
    ['portainer', h('label',{class:'f'},'Portainer endpoint ID',endpoint)],
    ['github', h('label',{class:'f'},'GitHub repository',repository)],
    ['proxmox vsphere esxi portainer', h('label',{class:'f'},'Expected running guest IDs or container names, comma separated',expected)],
  ];
  const show = () => { for (const [types, row] of rows) row.hidden = !types.split(' ').includes(type.value); };
  type.onchange = show;
  show();
  const dlg = h('dialog',{},h('h2',{},'Service health check'),h('p',{class:'hint'},'Checks use the HTTPS address and saved credential on this device. Use a monitoring-only credential.'),
    h('label',{class:'f'},'Service API',type),...rows.map(([,row])=>row));
  const save = async body => { await api('/api/infra/' + item.id + '/monitor','PUT',body); dlg.close(); redraw(); };
  dlg.append(h('div',{class:'dlg-actions'},
    h('button',{class:'btn',onclick:()=>dlg.close()},'Cancel'),
    prior.type ? h('button',{class:'btn',onclick:guard(()=>save({enabled:false}))},'Disable') : null,
    h('button',{class:'btn primary',onclick:guard(()=> {
      const entries = expected.value.split(',').map(value=>value.trim()).filter(Boolean);
      return save({ type:type.value, endpointId:Number(endpoint.value), repository:repository.value.trim(), expectedGuests:entries, expectedContainers:entries, hostId:hostId.value.trim(), scope:scope.value.trim(), maxAgeHours:Number(maxAge.value) });
    })},'Save health check')));
  dlg.addEventListener('close',()=>dlg.remove(),{once:true});
  document.body.append(dlg);
  dlg.showModal();
}

function autoTroubleToggle(i, redraw) {
  return h('label', { class: 'check', style: 'margin:6px 0', title: 'Repairs still need your yes once per outage' }, h('input', { type: 'checkbox', checked: !!i.autoTrouble, onchange: guard(async (e) => { await api(`/api/infra/${i.id}`, 'PUT', { autoTrouble: e.target.checked }); toast(e.target.checked ? `Apiary will troubleshoot ${i.name} by itself when it goes down` : 'Automatic troubleshooting is off'); redraw(); }) }), ' Troubleshoot by itself when it goes down');
}

// ---------- factory reset ----------
function pageReset() {
  crumbs('Settings', 'Factory reset');
  if(S.previewEnabled){view.replaceChildren(h('h1',{},'Factory reset'),h('div',{class:'card',role:'status'},"To reset the isolated developer preview, use the supplied reset script on the disposable VM. The old file-only factory reset would leave PostgreSQL records behind. Back up anything you need first."));return;}
  const removeAcc = h('input', { type: 'checkbox' });
  const begin = guard(async () => {
    let q = await api('/api/reset', 'POST', { action: 'start' });
    const ans = h('input', { type: 'text', autocomplete: 'off', spellcheck: 'false', autocapitalize: 'off', 'aria-label': 'Your answer' });
    const title = h('h2', {}), prompt = h('p', { style: 'font-weight:600' }), err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
    const go = h('button', { class: 'btn danger', type: 'submit', value: 'go' }, 'Continue');
    const paint = () => { title.textContent = `Factory reset: check ${q.step} of ${q.of}`; prompt.textContent = q.prompt; ans.value = ''; ans.inputMode = q.step === 3 ? 'numeric' : 'text'; go.textContent = q.step === 3 ? 'Delete everything' : 'Continue'; ans.focus(); };
    const dlg = h('dialog', {}, h('form', { method: 'dialog' }, title, prompt, ans, err, h('div', { class: 'dlg-actions' }, h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, 'Cancel'), go)));
    let finished = false;
    dlg.addEventListener('close', () => { if (!finished) api('/api/reset', 'POST', { action: 'cancel' }).catch(() => {}); dlg.remove(); });
    go.addEventListener('click', async (e) => {
      e.preventDefault(); err.textContent = ''; go.disabled = true;
      try {
        const r = await api('/api/reset', 'POST', { id: q.id, answer: ans.value, removeAccount: removeAcc.checked });
        if (r.done) { finished = true; dlg.close(); resetOverlay(); return; }
        q = r; paint();
      } catch (x) { finished = true; dlg.close(); toast(x.message, true); }
      go.disabled = false;
    });
    document.body.append(dlg); dlg.showModal(); paint();
  });
  view.replaceChildren(h('h1', {}, 'Factory reset'), h('p', { class: 'sub-title' }, 'Delete everything Apiary holds and start again from the setup wizard.'),
    h('div', { class: 'card', style: 'max-width:640px;border-color:var(--err)' },
      h('h2', {}, 'This cannot be undone'),
      h('p', {}, h('b', {}, 'Deleted: '), 'every project, chat, task and agent, the CEO and your team, memory, meetings, the infrastructure map, the Secrets vault and its auto-unlock key, saved connections (including the GitHub token), settings, and the project folders and repository copies Apiary created.'),
      h('p', {}, h('b', {}, 'Kept: '), 'Apiary itself, the access link, your sign-in account (unless you tick the box below), Claude Code and Codex sign-ins, and any folder on your computer that a project merely pointed at. Those are your own files.'),
      h('p', { class: 'hint' }, 'Want a copy first? Use Export and import before you start. To keep your secrets, include the vault in the export.'),
      h('label', { class: 'check' }, removeAcc, ' Also remove my sign-in account'),
      h('p', { class: 'hint' }, 'It takes three checks: type YES, type YES again, then answer a simple sum. A wrong answer cancels everything.'),
      h('div', { class: 'formrow', style: 'margin-top:12px' }, h('button', { class: 'btn danger', onclick: begin }, 'Start factory reset'))));
}
function resetOverlay() {
  const o = h('div', { class: 'wizard', role: 'alert', 'aria-live': 'assertive' }, h('div', { class: 'card', style: 'max-width:420px;margin:20vh auto;text-align:center' }, h('h2', {}, 'Everything was deleted'), h('p', {}, 'Apiary is restarting. This page reloads by itself and opens the setup wizard.')));
  document.body.append(o);
  const tryLoad = async () => { try { const r = await fetch('/api/state', { cache: 'no-store' }); if (r.ok) { location.hash = '#/chat'; location.reload(); return; } } catch { /* still restarting */ } setTimeout(tryLoad, 1500); };
  setTimeout(tryLoad, 2500);
}

// ---------- sign-in account ----------
async function pageSignin() {
  crumbs('Settings', 'Sign-in');
  const info = await api('/api/account');
  S.account = info; renderSignOut();
  const field = (label, type, ac, name) => { const i = h('input', { type, autocomplete: ac, name, spellcheck: 'false', autocapitalize: 'none' }); return [h('label', { class: 'f' }, label, i), i]; };
  const [uL, u] = field('Username', 'text', 'username', 'username'); u.value = info.username || '';
  const [cL, cur] = field('Current password', 'password', 'current-password', 'current');
  const [pL, pw] = field(info.exists ? 'New password' : 'Password', 'password', 'new-password', 'password');
  const [qL, pw2] = field('Type the password again', 'password', 'new-password', 'again');
  const save = guard(async () => {
    if (pw.value !== pw2.value) throw new Error('The two passwords are not the same.');
    await api('/api/account', 'POST', { username: u.value, password: pw.value, current: cur.value });
    toast(info.exists ? 'Password changed. Other devices are signed out.' : 'Sign-in is on. Other devices will now ask for it.'); pageSignin(); loadState();
  });
  const del = guard(async () => {
    if (!cur.value) throw new Error('Type your current password first.');
    await api('/api/account', 'DELETE', { current: cur.value }); toast('Sign-in removed.'); pageSignin(); loadState();
  });
  const out = guard(async () => { await api('/api/logout', 'POST', {}); location.replace('/login'); });
  view.replaceChildren(h('h1', {}, 'Sign-in'), h('p', { class: 'sub-title' }, 'A username and password, so you can open Apiary from any laptop on your network.'),
    h('div', { class: 'card', style: 'max-width:520px' },
      info.exists ? h('p', {}, h('span', { class: 'pill ok' }, 'On'), ' Signed-in username: ', h('b', {}, info.username)) : h('p', {}, h('span', { class: 'pill' }, 'Off'), ' Only this computer (or someone with the access link) can open Apiary.'),
      !info.secure ? h('p', { class: 'hint', role: 'alert' }, '⚠ You are on plain http. On a trusted home network that is usually fine, but the password travels unencrypted. For use outside your home, go through an SSH tunnel, Tailscale, or an https reverse proxy.') : null,
      h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); save(); } },
        uL, info.exists ? cL : null, pL, qL,
        h('p', { class: 'hint' }, 'At least 10 characters. Three or four random words works well.'),
        h('div', { class: 'formrow' }, h('button', { class: 'btn primary', type: 'submit' }, info.exists ? 'Change password' : 'Turn on sign-in'),
          info.exists ? h('button', { class: 'btn', type: 'button', onclick: out }, 'Sign out here') : null,
          info.exists ? h('button', { class: 'btn danger', type: 'button', onclick: del }, 'Remove sign-in') : null)),
      h('p', { class: 'hint', style: 'margin-top:12px' }, 'Forgot it? On the machine running Apiary, run: apiary user set <name>')));
}
function renderSignOut() {
  let b = $('#signout');
  if (!S.account?.exists) { b?.remove(); return; }
  if (!b) { b = h('button', { id: 'signout', class: 'btn', style: 'padding:4px 12px;font-size:12px', onclick: guard(async () => { await api('/api/logout', 'POST', {}); location.replace('/login'); }) }, 'Sign out'); $('#theme').before(b); }
}
async function pageAccess() {
  crumbs('Settings', 'Access and safety');
  view.replaceChildren(h('h1', {}, 'Access and safety'), h('p', { class: 'sub-title' }, 'Agents can run commands on this computer, so Apiary is careful about who can reach it.'),
    h('div', { class: 'card', style: 'max-width:720px' }, h('h2', {}, 'Who can open Apiary'), h('p', {}, 'By default it only listens on this computer (127.0.0.1). To use it from another device, run ', h('code', {}, 'apiary start --lan'), ' and then turn on a username and password under ', h('a', { href: '#/signin' }, 'Sign-in'), '.'),
      h('h2', { style: 'margin-top:20px' }, 'Safe and Full access'), h('p', {}, 'Safe lets an agent edit files in its own folder. Full access lets it run any command without asking. Choose per project when you create it.'),
      h('h2', { style: 'margin-top:20px' }, 'Git projects'), h('p', {}, 'In a git repository every agent works on its own branch and checkout, so your own working copy is never touched. Nothing is pushed until you open a pull request.')));
  view.append(await trustCard());
  const keep = h('select', { 'aria-label': 'How long to keep attachments', onchange: guard(async (e) => { await api('/api/settings', 'PUT', { imageKeepDays: Number(e.target.value) }); S.imageKeepDays = Number(e.target.value); toast('Saved'); }) },
    [[30, '30 days (recommended)'], [90, '90 days'], [180, '180 days'], [365, '365 days'], [0, 'Never delete']].map(([v, n]) => h('option', { value: String(v), selected: v === S.imageKeepDays }, n)));
  view.append(h('div', { class: 'card', style: 'max-width:720px;margin-top:16px' }, h('h2', {}, 'Attachments'), h('p', {}, 'Apiary stores chat and task attachments on this computer and deletes them after the time you choose. Chats and tasks stay in your history.'), h('label', { class: 'f' }, 'Keep attachments for', keep)));
}
// The six slider positions. Keep in step with TRUST_LEVELS in src/command-rules.js.
const TRUST_LABELS = ['Ask me for every command', 'Read-only commands run; everything else asks', 'Simple commands run; chains, scripts and changes ask', 'Chains run too; scripts, changes and destructive commands ask', 'Everything runs except deleting, rebooting and destroying', 'Everything runs without asking'];
async function trustCard() {
  const agents = S.agents.filter((agent) => !isProjectLead(agent));
  const pol = await api('/api/policy').catch(() => ({ rules: [] }));
  const rulesFor = (id) => (pol.rules || []).filter((r) => r.agent === id);
  const levels = agents.map((a) => Math.trunc(Number(a.trust)) || 0);
  const common = levels.length && levels.every((l) => l === levels[0]) ? levels[0] : null;
  const rows = [];   // one per agent, so the master slider can move them all
  const paint = (label, level) => { label.textContent = `${level}: ${TRUST_LABELS[level]}`; };
  const masterLabel = h('small', { class: 'hint', 'aria-live': 'polite' }, common !== null ? `All agents: ${common}: ${TRUST_LABELS[common]}` : 'Agents are at different positions. Move this to set them all.');
  const refreshMaster = () => {
    const vals = rows.map((x) => Number(x.slider.value));
    if (vals.length && vals.every((v) => v === vals[0])) { master.value = String(vals[0]); masterLabel.textContent = `All agents: ${vals[0]}: ${TRUST_LABELS[vals[0]]}`; }
    else masterLabel.textContent = 'Agents are at different positions. Move this to set them all.';
  };
  const master = h('input', { type: 'range', min: '0', max: '5', step: '1', value: String(common ?? 0), style: 'width:100%', 'aria-label': 'How much all agents may do without asking',
    oninput: (e) => { masterLabel.textContent = `All agents: ${e.target.value}: ${TRUST_LABELS[Number(e.target.value)]}`; },
    onchange: guard(async (e) => {
      const level = Number(e.target.value);
      const r = await api('/api/agents/trust-all', 'POST', { level });
      for (const x of rows) { x.slider.value = String(level); paint(x.label, level); }
      for (const a of agents) a.trust = level;
      masterLabel.textContent = `All agents: ${level}: ${TRUST_LABELS[level]}`;
      toast(`All ${r.count} agents: ${r.text}`);
    }) });
  const card = h('div', { class: 'card', style: 'max-width:720px;margin-top:16px' }, h('h2', { style: 'margin-top:0' }, 'How much may each agent do without asking?'),
    h('p', { class: 'hint' }, 'Move the slider all the way left and every command asks you. Move it all the way right and everything runs. Deny rules on Approval rules always win. An agent on Full access runs everything, whatever its slider says.'),
    h('p', { class: 'hint' }, 'Projects inherit their owner’s command approvals by default. You can set an override in the project’s details.'),
    agents.length ? h('div', { style: 'margin:14px 0;padding-bottom:12px;border-bottom:1px solid var(--line, #ddd)' }, h('b', {}, 'All agents at once'), master, masterLabel) : null);
  for (const a of agents) {
    const level = Math.trunc(Number(a.trust)) || 0;
    const label = h('small', { class: 'hint', 'aria-live': 'polite' }, `${level}: ${TRUST_LABELS[level]}`);
    const slider = h('input', { type: 'range', min: '0', max: '5', step: '1', value: String(level), 'aria-label': `How much ${a.name} may do without asking`, style: 'width:100%',
      oninput: (e) => { label.textContent = `${e.target.value}: ${TRUST_LABELS[Number(e.target.value)]}`; },
      onchange: guard(async (e) => { const r = await api(`/api/agents/${a.id}/trust`, 'POST', { level: Number(e.target.value) }); a.trust = r.trust; toast(`${a.name}: ${r.text}`); refreshMaster(); }) });
    rows.push({ slider, label });
    const mine = rulesFor(a.id);
    card.append(h('div', { style: 'margin:14px 0' }, h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px' }, h('b', {}, a.name), a.title ? h('small', { class: 'hint' }, a.title) : null,
      a.access === 'full' ? h('span', { class: 'pill work' }, 'Full access') : null), slider, h('div', { class: 'kv', style: 'justify-content:space-between' }, h('small', { class: 'hint' }, 'Ask me'), h('small', { class: 'hint' }, 'Run everything')), label,
      mine.length ? h('div', { style: 'margin-top:8px' }, h('small', { class: 'hint' }, 'Approval rules that decide for this agent:'), mine.map((r) => h('div', { class: 'kv', style: 'justify-content:space-between;gap:8px;margin:4px 0' }, h('small', {}, r.text),
        h('button', { class: 'btn danger', onclick: guard(async () => { await api('/api/policy/' + r.id, 'DELETE'); toast('Rule removed'); pageAccess(); }) }, 'Remove')))) : null));
  }
  return card;
}
function pageFolders() {
  crumbs('Settings', 'Folders');
  view.replaceChildren(h('h1', {}, 'Folders'), h('p', { class: 'sub-title' }, 'Where Apiary keeps things on this machine.'),
    h('div', { class: 'card', style: 'max-width:720px' }, h('table', { class: 'tbl', style: 'min-width:0' }, h('tbody', {}, [['~/.apiary/state.json', 'Projects, chats and settings (private to your user)'], ['~/.apiary/workspaces/', 'Folders for projects that are not tied to a repository'], ['~/.apiary/repos/', 'Repositories cloned from GitHub'], ['~/.apiary/worktrees/', 'One checkout per agent working on a repository']].map(([p, d]) => h('tr', {}, h('td', { class: 'mono' }, p), h('td', { class: 'hint' }, d))))),
      h('p', { class: 'hint', style: 'margin-top:12px' }, 'Set APIARY_HOME to move all of this.')));
}

// ---------- first-run setup wizard ----------
const settle = (ms) => new Promise((r) => setTimeout(r, ms));
async function openSetup(startAt = 0) {
  document.querySelector('.wizard')?.remove();
  await refreshConns();
  try { S.account = await api('/api/account'); } catch { /* keep what we have */ }   // never trust an old copy: the installer may have created the sign-in
  const W = { step: startAt, iv: { answers: [], cur: null, busy: false, result: null, err: '' }, ceoName: S.agents.find((a) => a.kind === 'general' && S.orgDone)?.name || '', meet: { frequency: S.meeting?.frequency && S.meeting.frequency !== 'off' ? S.meeting.frequency : 'daily', time: S.meeting?.time || '00:00', weekday: S.meeting?.weekday ?? 0 }, tests: {}, models: {}, pick: {}, other: {}, defAI: S.defaultProvider, svc: null, svcWant: true, startNow: false, github: null };
  const root = h('div', { class: 'wizard', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Set up Apiary' });
  document.body.append(root);
  const NAMES = ['Welcome', 'Connect your AI', 'Default models', 'Your team', 'Your CEO', 'Meetings', 'GitHub', 'Secrets', 'Sign-in', 'Startup', 'All set'];
  const conn = (id) => S.conns.find((c) => c.id === id);
  const okAI = () => ['claude', 'codex'].filter((id) => W.tests[id]?.ok);
  const liveConnectionPanels=new Map();
  const notifyConnection=id=>{const panel=liveConnectionPanels.get(id);if(root.isConnected&&panel)panel();};
  const finish = guard(async () => {
    await api('/api/settings', 'PUT', { onboardingDone: true, ...(W.defAI ? { defaultProvider: W.defAI } : {}) });
    S.onboardingDone = true; if (W.defAI) S.defaultProvider = W.defAI;
    root.remove(); await loadState(); await refreshConns(); location.hash = '#/chat'; route();
  });
  // One panel per service: shows if it works; if not, how to sign in (terminal) or paste a key (web).
  function connPanel(id, onChange) {
    const box = h('div', { class: 'card wiz-card' });
    const isGh = id === 'github', webM = isGh ? 'token' : 'api', info = CINFO[id];
    const test = async () => {
      if(W.tests[id]?.state==='checking')return;
      const checking={state:'checking'};W.tests[id]=checking;notifyConnection(id);
      try { const r = await api(`/api/connections/${id}/test`, 'POST', {}, {signal:AbortSignal.timeout(40000)}); if(W.tests[id]===checking)W.tests[id] = r.ok ? { ok: true, detail: r.detail } : { ok: false, error: r.error }; }
      catch (e) { if(W.tests[id]===checking)W.tests[id] = { ok: false, error: e.name==='TimeoutError'||e.name==='AbortError'?'Connection test timed out. Check provider sign-in and network, then try again.':e.message }; }
      finally { notifyConnection(id); void refreshConns(); }
    };
    const setMethod = async (m) => { await api('/api/connections/' + id, 'PUT', { method: m }); await refreshConns(); W.tests[id] = { ok: false, error: '' }; notifyConnection(id); };
    function draw() {
      const c = conn(id), t = W.tests[id] || { ok: false, error: '' };
      const head = h('div', { class: 'kv', style: 'justify-content:space-between;margin-bottom:10px' }, h('h2', { style: 'margin:0' }, info.title),
        t.state === 'checking' ? h('span', { class: 'pill info' }, 'Checking…') : h('span', { class: 'pill ' + (t.ok ? 'ok' : 'err') }, t.ok ? 'Connected' : 'Not connected'));
      if (t.state === 'checking') { box.replaceChildren(head, h('p', { class: 'hint' }, 'Making a small test request to verify sign-in. This check can take up to 40 seconds.')); return; }
      // A stored result can be out of date (for example after signing out on the server), so it says how old it is and offers a fresh check.
      if (t.ok) { box.replaceChildren(head, h('p', {}, `✔ ${t.detail || 'Works'}`, h('span', { class: 'hint' }, ` · via ${c.method === 'cli' ? 'terminal' : 'web'}`)), h('div', { class: 'kv' }, t.stored ? h('button', { class: 'btn', onclick: () => test() }, 'Check again') : null, h('button', { class: 'btn', onclick: () => { W.tests[id] = { ok: false, error: '' }; notifyConnection(id); } }, 'Change how it connects'))); return; }
      const key = h('input', { type: 'password', autocomplete: 'off', placeholder: isGh ? 'ghp_… or github_pat_…' : 'Paste your key', 'aria-label': info.key });
      const ghTerminal = () => h('div', {},
        !c.cli.found
          ? h('div', {}, h('p', {}, 'Apiary needs the free GitHub tool to sign in. It installs for this user only.'), h('div', { class: 'kv' }, installBtn('gh', () => { refreshConns().then(draw); }, 'Install GitHub tool for me')))
          : ghSignIn(c, test),
        h('details', { style: 'margin-top:10px' }, h('summary', { class: 'hint' }, 'Prefer the terminal?'), h('p', { class: 'hint' }, 'Run this once, then press Check again:'), cmdBox(info.login),
          h('div', { class: 'kv', style: 'margin-top:8px' }, h('button', { class: 'btn', onclick: guard(test) }, 'I have signed in. Check again'))));
      const terminal = isGh ? ghTerminal() : h('div', {}, c.cli.found ? null : h('div', {}, isGh || (id !== 'gh' && W.nothingYet) ? null : h('div', { class: 'kv', style: 'margin-bottom:6px' }, installBtn(id, () => { refreshConns().then(() => go(1)); })), h('p', { class: 'hint' }, `${info.title.replace(' Code', '')} is not installed. ${isGh ? 'Install it:' : (W.nothingYet ? 'Use the buttons at the top, or run it yourself:' : 'Or run it yourself:')}`), cmdBox(info.install)),
        c.cli.found ? h('div', { style: 'margin-bottom:10px' }, aiSignIn(c, test)) : null,
        h('p', { class: 'hint' }, c.cli.found ? 'Or sign in once in a terminal (Apiary then reuses that login):' : 'Sign in once in a terminal (Apiary then reuses that login):'), cmdBox(info.login),
        h('div', { class: 'kv', style: 'margin-top:10px' }, h('button', { class: 'btn primary', onclick: guard(test) }, 'I have signed in. Check again')));
      const web = h('div', {}, h('label', { class: 'f' }, info.key, key, h('small', {}, isGh ? 'Needs “repo” access. Stored only on this machine in a private file.' : 'Stored only on this machine in a private file. Web agents can chat but cannot edit files.')),
        h('button', { class: 'btn primary', onclick: guard(async () => { if (!key.value.trim()) { toast('Paste the key first', true); return; } await api('/api/connections/' + id, 'PUT', { method: webM, [isGh ? 'token' : 'apiKey']: key.value }); await refreshConns(); await test(); }) }, 'Save and check'));
      box.replaceChildren(head,
        t.error ? h('p', { class: 'hint', style: 'color:var(--err)' }, t.error) : null,
        h('div', { class: 'seg', role: 'group', 'aria-label': 'Connection method', style: 'margin-bottom:14px' },
          h('button', { 'aria-pressed': String(c.method === 'cli'), onclick: guard(() => setMethod('cli')) }, isGh ? 'Sign in' : 'Terminal'),
          h('button', { 'aria-pressed': String(c.method === webM), onclick: guard(() => setMethod(webM)) }, isGh ? 'Web · token' : 'Web · API key')),
        c.method === 'cli' ? (isGh ? terminal : h('div', {}, c.cli.found ? h('div', { style: 'margin-bottom:10px' }, aiSignIn(c, test)) : null, c.cli.found ? h('button', { class: 'btn', onclick: guard(test) }, 'Check connection') : null, c.cli.found ? h('details',{},h('summary',{class:'hint'},'Already signed in?'),cmdBox(info.login),h('p',{class:'hint'},'Run the command as the same Linux user as Apiary, then check again.')):null)) : web);
    }
    liveConnectionPanels.set(id,()=>{draw();if(box.isConnected)onChange?.();});
    draw();
    box.recheck = test;
    return box;
  }

  const steps = [
    // 0 Welcome
    () => h('div', {}, h('img', { class: 'wiz-logo', src: '/brand/logo-512.webp', alt: 'Apiary', width: 120, height: 120 }), h('h1', {}, 'Welcome to Apiary'), h('p', { class: 'sub-title' }, 'A short setup: connect your AI, create your CEO and team through a few questions, choose when your team meets, and decide whether Apiary starts automatically.'),
      h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: guard(async () => { await api('/api/settings', 'PUT', { onboardingDone: true }); S.onboardingDone = true; root.remove(); toast('You can run setup again from Settings → Setup guide'); if (cur() === '#/setup') location.hash = '#/projects'; }) }, 'Skip for now'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: () => go(1) }, 'Start setup'))),
    // 1 Connect AI
    () => {
      const ids = ['claude', 'codex'];
      const missing = ids.filter((id) => !conn(id).cli.found);
      const visible = ids.filter((id) => conn(id).cli.found || conn(id).method === 'api');
      const afterInstall = (event) => {
        if(event?.result?.ok&&ids.includes(event.provider)){
          W.tests[event.provider]={ok:true,detail:event.result.detail};
          notifyConnection(event.provider);
        }
        return refreshConns().then(()=>{if(root.isConnected&&W.step===1)go(1);});
      };
      // A fresh persisted test is sufficient; do not make a second AI request
      // just because the browser was refreshed. Failed checks are manual retries.
      for(const id of visible){const c=conn(id);if(!W.tests[id]&&c.readiness?.status==='verified')W.tests[id]={ok:true,stored:true,detail:`Last connection test passed${c.readiness.at?` ${ago(c.readiness.at)}`:''}`};}
      const panels = visible.map((id) => connPanel(id, () => { cont.disabled = !okAI().length; }));
      const install = missing.length ? h('div', { class: 'card start-card' }, h('h2', {}, 'Install AI providers'), h('div', { class: 'kv' }, ...missing.map((id) => installBtn(id, afterInstall)), missing.length === 2 ? h('button', { class: 'btn', onclick: () => installOverlay(missing, afterInstall) }, 'Install both') : null)) : null;
      const cont = h('button', { class: 'btn primary big', disabled: !okAI().length, onclick: () => go(2) }, 'Continue');
      // Detect what is already set up: anything that looks configured gets a real test right away.
      for (const [i, id] of visible.entries()) { const c = conn(id); if (c.ready && !W.tests[id]) panels[i].recheck(); else if (!W.tests[id]) W.tests[id] = { ok: false, error: '' }; }
      return h('div', {}, h('h1', {}, 'Connect your AI'), h('p', { class: 'sub-title' }, 'Connect at least one AI provider.'), install, ...panels, h('p', { class: 'hint' }, 'Already have an API key? ', ...ids.filter((id) => !visible.includes(id)).map((id) => h('button', { class: 'btn', onclick: guard(async () => { await api('/api/connections/' + id, 'PUT', { method: 'api' }); await refreshConns(); go(1); }) }, CINFO[id].title + ' API key'))),
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(0) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn', onclick: () => go(3) }, 'Skip'), cont));
    },
    // 2 Default models
    () => {
      const ids = okAI();
      const box = h('div', {});
      const load = async () => {
        box.replaceChildren(h('p', { class: 'hint' }, 'Looking up available models…'));
        const parts = [];
        for (const id of ids) {
          if (!W.models[id]) W.models[id] = await api(`/api/connections/${id}/models`).catch(() => ({ source: 'suggestions', models: [] }));
          const m = W.models[id], cur = W.pick[id] ?? conn(id).api.model ?? '';
          const known = m.models.some((x) => x.id === cur);
          const other = h('input', { type: 'text', placeholder: 'Model name', value: known ? '' : cur, 'aria-label': `${CINFO[id].title} model name`, style: known || !cur ? 'display:none;margin-top:8px' : 'margin-top:8px' });
          const sel = h('select', { 'aria-label': `Default model for ${CINFO[id].title}`, onchange: (e) => { W.pick[id] = e.target.value === '__other' ? other.value : e.target.value; other.style.display = e.target.value === '__other' ? '' : 'none'; if (e.target.value === '__other') other.focus(); } },
            h('option', { value: '', selected: !cur }, 'Default (let it choose)'), m.models.map((x) => h('option', { value: x.id, selected: x.id === cur }, x.label)), h('option', { value: '__other', selected: !!cur && !known }, 'Other…'));
          other.oninput = () => { W.pick[id] = other.value.trim(); };
          W.pick[id] = cur;
          parts.push(h('div', { class: 'card wiz-card' }, h('h2', {}, CINFO[id].title), h('label', { class: 'f' }, 'Default model', sel, other, h('small', {}, m.source === 'provider' ? 'Listed by your account.' : id === 'codex' ? 'Leave on Default to use whatever Codex is set to, or type a model name.' : 'Suggestions. Choose Other to type any model name your plan allows.'))));
        }
        if (ids.length > 1) {
          W.defAI ||= ids[0];
          const dd = () => ddBox.replaceChildren(h('h2', {}, 'Which AI should lead new projects?'), h('div', { class: 'choice' }, ids.map((id) => h('button', { type: 'button', 'aria-pressed': String(W.defAI === id), onclick: () => { W.defAI = id; dd(); } }, h('b', {}, CINFO[id].title), h('small', {}, 'You can change it per project')))));
          const ddBox = h('div', { class: 'card wiz-card' }); dd(); parts.push(ddBox);
        } else if (ids.length === 1) W.defAI = ids[0];
        box.replaceChildren(...(parts.length ? parts : [h('p', { class: 'hint' }, 'No AI connected yet. Go back and connect one, or continue and do it later in Connections.')]));
      };
      load();
      return h('div', {}, h('h1', {}, 'Choose default models'), h('p', { class: 'sub-title' }, 'The model each AI uses unless a project says otherwise.'), box,
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(1) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: guard(async () => {
          for (const id of ids) await api('/api/connections/' + id, 'PUT', { model: W.pick[id] || '' });
          await api('/api/settings', 'PUT', { defaultProvider: W.defAI || '' }); S.defaultProvider = W.defAI || ''; await refreshConns(); go(3);
        }) }, 'Continue')));
    },
    // 3 Your team: naming preferences, workforce choice and editable profiles.
    () => {
      const t = W.teamSetup ||= { stage: 'themes', answers: [], round: null, busy: false, error: '', mode: 'ceo', roles: new Set(['research','networking','marketing']), profiles: null };
      const box = h('div', {});
      const roles = [['research','Research'],['networking','Networking'],['marketing','Marketing'],['engineering','Software development'],['security','Cybersecurity'],['operations','Operations'],['finance','Finance'],['data','Data and analytics'],['design','Design'],['product','Product'],['legal','Legal']];
      const round = async () => {
        t.busy = true; t.error = ''; paint();
        try { const r = await api('/api/name-themes', 'POST', {answers:t.answers}); t.round = r; if (r.done) t.stage = 'roles'; }
        catch (e) { t.error = e.message; }
        finally { t.busy = false; paint(); }
      };
      const generate = async () => {
        t.busy = true; t.error = ''; paint();
        try {
          t.profiles = await api('/api/starter-profiles', 'POST', {roles:t.mode === 'ceo' ? [] : [...t.roles], titles:t.answers.map(a => a.answer)});
          W.ceoName = t.profiles.ceo.name; W.team = t.profiles.team.map(p => ({...p,on:true})); t.stage = 'profiles';
        } catch(e) { t.error = e.message; }
        finally { t.busy = false; paint(); }
      };
      function paint() {
        const err = t.error ? h('p',{class:'pill err',role:'alert'},t.error) : null;
        if(t.busy) { box.replaceChildren(h('p',{class:'hint',role:'status'},'Working with your AI…')); return; }
        if(t.stage === 'themes') {
          const picked = new Set(), free = h('input',{type:'text',placeholder:'Your own answer, separated by commas','aria-label':'Custom naming theme'});
          const next = h('button',{class:'btn primary',disabled:true,onclick:()=>{t.answers.push({question:t.round.question,answer:[...picked,free.value.trim()].filter(Boolean).join('; ')}); t.round=null; round();}},'Continue');
          const sync = () => {next.disabled = !picked.size && !free.value.trim();}; free.oninput=sync;
          box.replaceChildren(h('h2',{},t.round?.question || 'What should your agents be called?'), t.round ? h('div',{class:'choice',role:'group','aria-label':'Naming choices'},t.round.choices.map(c=>{const b=h('button',{type:'button','aria-pressed':'false',onclick:()=>{if(picked.has(c))picked.delete(c);else picked.add(c);b.setAttribute('aria-pressed',String(picked.has(c)));sync();}},c);return b;})) : h('button',{class:'btn',onclick:round},'Load naming choices'),
            t.round ? h('label',{class:'f'},'Or type your own',free) : null, t.round?.source==='list' ? h('p',{class:'hint'},'AI choices unavailable; using built-in categories.') : null,err,
            h('div',{class:'wiz-actions'},h('button',{class:'btn',onclick:()=>go(2)},'Back'),h('span',{style:'flex:1'}),h('button',{class:'btn',onclick:()=>{if(t.round && (picked.size||free.value.trim()))t.answers.push({question:t.round.question,answer:[...picked,free.value.trim()].filter(Boolean).join('; ')});t.stage='roles';paint();}},'Finish naming choices'),t.round?next:null));
        } else if(t.stage === 'roles') {
          box.replaceChildren(h('h2',{},'How would you like to start?'),h('div',{class:'choice'},[['ceo','CEO only'],['starter','CEO and starter workforce']].map(([id,label])=>h('button',{type:'button','aria-pressed':String(t.mode===id),onclick:()=>{t.mode=id;paint();}},label))),
            t.mode==='starter'?h('div',{class:'card wiz-card'},roles.map(([id,label])=>h('label',{class:'check'},h('input',{type:'checkbox',checked:t.roles.has(id),onchange:e=>{if(e.target.checked)t.roles.add(id);else t.roles.delete(id);paint();}}),label))):null,err,
            h('div',{class:'wiz-actions'},h('button',{class:'btn',onclick:()=>{t.stage='themes';paint();}},'Back'),h('span',{style:'flex:1'}),h('button',{class:'btn primary',disabled:t.mode==='starter'&&(!t.roles.size||t.roles.size>8),onclick:generate},'Generate names and profiles')),t.roles.size>8&&t.mode==='starter'?h('p',{class:'hint'},'Choose up to eight specialists in this release.'):null);
        } else {
          const profiles=[t.profiles.ceo,...W.team];
          box.replaceChildren(h('h2',{},'Review your workforce'),h('p',{class:'hint'},t.profiles.source==='ai'?'Names were suggested by your AI.':'AI suggestions were incomplete or unavailable. Review the fallback names; edit any name to match your theme.'),...profiles.map((p,i)=>h('div',{class:'card wiz-card'},h('h3',{},p.title),h('label',{class:'f'},i===0?'Name your CEO':'Agent name',h('input',{type:'text',value:p.name,'aria-label':i===0?'Name your CEO':p.title+' name',oninput:e=>{p.name=e.target.value;if(i===0)W.ceoName=p.name;}})),h('p',{},p.role),h('details',{},h('summary',{},'Profile and guardrails'),h('pre',{class:'diffstat mono',style:'white-space:pre-wrap'},p.instructions)))),err,
            h('div',{class:'wiz-actions'},h('button',{class:'btn',onclick:()=>{t.stage='roles';paint();}},'Back'),h('button',{class:'btn',onclick:generate},'Suggest the names again'),h('span',{style:'flex:1'}),h('button',{class:'btn primary',onclick:()=>{const names=profiles.map(p=>p.name.trim().toLowerCase());if(names.some(n=>!n)||new Set(names).size!==names.length){t.error='Enter a different name for every agent.';paint();return;}W.iv={answers:[],cur:null,busy:false,result:null,err:''};go(4);}},'Continue to interview')));
        }
      }
      paint(); if(!t.round&&!t.answers.length&&!t.busy&&!t.error&&t.stage==='themes')round();
      return h('div',{},h('h1',{},'Your team'),h('p',{class:'sub-title'},'Choose naming themes and your starting workforce before the CEO interview.'),box);
    },
    // 4 Your CEO: adaptive questions, then final review and creation.
    () => {
      const iv=W.iv,box=h('div',{});
      const next=async(finishNow=false)=>{
        iv.busy=true;iv.err='';paint();
        try {
          const r=await api('/api/interview','POST',{answers:iv.answers,ceoName:W.ceoName,workforce:W.team||[],finish:finishNow});
          if(r.done)iv.result=r;else iv.cur=r;
        }catch(e){iv.err=e.message;}
        finally{iv.busy=false;paint();}
      };
      function paint(){
        const err=iv.err?h('p',{class:'pill err',role:'alert'},iv.err):null;
        if(iv.result){
          const overview=h('textarea',{rows:'5','aria-label':'Setup overview',value:W.ovText??iv.result.overview,oninput:e=>{W.ovText=e.target.value;}});
          box.replaceChildren(h('h2',{},'Review your setup'),h('label',{class:'f'},'What we understood',overview),h('p',{},W.ceoName+' will lead '+(W.team?.length||0)+' selected specialists.'),err,h('div',{class:'wiz-actions'},h('button',{class:'btn',onclick:()=>go(3)},'Back to team'),h('span',{style:'flex:1'}),h('button',{class:'btn primary',onclick:guard(async()=>{try{W.created=await api('/api/org','POST',{ceoName:W.ceoName,ceoProfile:W.teamSetup?.profiles?.ceo?.custom||'',overview:overview.value,team:W.team||[]});await loadState();go(5);}catch(e){iv.err=e.message;paint();}})},'Create my CEO and team')));return;
        }
        const picked=new Set(),free=h('textarea',{rows:'2',placeholder:'Your own answer or extra detail','aria-label':'Your answer'});
        const send=h('button',{class:'btn primary',disabled:true,onclick:()=>{iv.answers.push({q:iv.cur.question,a:[...picked,free.value.trim()].filter(Boolean).join('; ')});iv.cur=null;next();}},'Send answer');
        const sync=()=>{send.disabled=!picked.size&&!free.value.trim();};free.oninput=sync;
        box.replaceChildren(...iv.answers.map(a=>h('div',{class:'card wiz-card'},h('b',{},a.q),h('p',{},a.a))),iv.busy?h('p',{class:'hint',role:'status'},'Preparing your interview…'):iv.cur?h('div',{class:'card wiz-card'},h('small',{class:'hint'},'Question '+iv.cur.asked),h('h2',{},iv.cur.question),h('div',{class:'choice'},iv.cur.choices.map(c=>{const b=h('button',{type:'button','aria-pressed':'false',onclick:()=>{if(picked.has(c))picked.delete(c);else picked.add(c);b.setAttribute('aria-pressed',String(picked.has(c)));sync();}},c);return b;})),free,send):h('button',{class:'btn',onclick:()=>next()},'Retry interview'),err,h('div',{class:'wiz-actions'},h('button',{class:'btn',disabled:iv.busy,onclick:()=>go(3)},'Back'),h('span',{style:'flex:1'}),h('button',{class:'btn',disabled:iv.busy,onclick:()=>next(true)},'Finish interview')));
      }
      paint();if(!iv.cur&&!iv.busy&&!iv.result&&!iv.err)next();
      return h('div',{},h('h1',{},'Your CEO: '+W.ceoName),h('p',{class:'sub-title'},'Answer only the questions needed to clarify your goals. Never enter passwords or keys here.'),box);
    },
    // 5 Meetings
    () => {
      const m = W.meet, box = h('div');
      const draw3 = () => box.replaceChildren(h('div', { class: 'choice' }, [['off', 'Never', 'No automatic meetings'], ['daily', 'Every day', 'A daily catch-up'], ['weekly', 'Every week', 'A weekly review']].map(([v, t, sub]) => h('button', { type: 'button', 'aria-pressed': String(m.frequency === v), onclick: () => { m.frequency = v; draw3(); } }, h('b', {}, t), h('small', {}, sub)))),
        m.frequency !== 'off' ? h('div', { class: 'kv', style: 'margin-top:12px' }, m.frequency === 'weekly' ? h('select', { 'aria-label': 'Day of the week', onchange: (e) => (m.weekday = Number(e.target.value)) }, ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].map((d, i) => h('option', { value: i, selected: m.weekday === i }, d))) : null, h('label', { class: 'f', style: 'margin:0' }, 'At what time?', h('input', { type: 'time', value: m.time, 'aria-label': 'Meeting time', onchange: (e) => (m.time = e.target.value || '00:00') }))) : null);
      draw3();
      return h('div', {}, h('h1', {}, 'Team meetings'), h('p', { class: 'sub-title' }, 'Your agents can meet to stay in sync: each one says what they did and what changed, then everyone hears everyone else, so nobody works with out-of-date information. The minutes are saved as Markdown. When should they meet? (Midnight is a good time.)'), box,
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(4) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: guard(async () => { await api('/api/settings', 'PUT', { meeting: { frequency: m.frequency, time: m.time, weekday: m.weekday } }); m.saved = true; go(6); }) }, 'Continue')));
    },
    // 6 GitHub
    () => {
      const nextBtn = h('button', { class: 'btn primary big', onclick: () => go(7) }, W.tests.github?.ok ? 'Continue' : 'Skip for now');
      const p = connPanel('github', () => { nextBtn.textContent = W.tests.github?.ok ? 'Continue' : 'Skip for now'; }); if (!W.tests.github) { const c = conn('github'); if (c.status?.ok || c.cli.found) p.recheck(); }
      return h('div', {}, h('h1', {}, 'Connect GitHub (optional)'), h('p', { class: 'sub-title' }, 'Lets agents work on your repositories and open pull requests. You can do this later.'), p,
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(5) }, 'Back'), h('span', { style: 'flex:1' }), nextBtn));
    },
    // 7 Secrets vault
    () => {
      const box = h('div'), pass = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Passphrase (8+ characters)', 'aria-label': 'Vault passphrase' }), again = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'Repeat it', 'aria-label': 'Repeat the passphrase' }), err = h('p', { class: 'hint', style: 'color:var(--err)', role: 'alert' });
      const made = S.vault?.exists || W.vaultMade;
      return h('div', {}, h('h1', {}, 'Secrets vault (optional)'), h('p', { class: 'sub-title' }, 'Passwords and keys never go in plain text. The vault encrypts them with a passphrase only you know. You then choose which agent may use which secret, and approve each use: once, or always.'),
        made ? h('div', { class: 'card wiz-card' }, h('p', {}, W.vaultMade ? '✔ Vault created successfully. Your encrypted vault is ready. Add secrets under Settings → Secrets.' : '✔ A vault already exists. Add secrets under Settings → Secrets.'))
          : h('div', { class: 'card wiz-card' }, h('label', { class: 'f' }, 'Passphrase', pass), h('label', { class: 'f' }, 'Repeat passphrase', again), h('small', { class: 'hint' }, 'If you forget it, the secrets cannot be recovered. After Apiary restarts you unlock the vault again with it.'), err,
            h('button', { class: 'btn primary', onclick: guard(async () => { err.textContent = ''; if (pass.value !== again.value) { err.textContent = 'The two passphrases differ.'; return; } try { await api('/api/vault/init', 'POST', { passphrase: pass.value }); W.vaultMade = true; await loadState(); draw(); } catch (e) { err.textContent = e.message; } }) }, 'Create the vault')),
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(6) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: () => go(8) }, made ? 'Continue' : 'Skip for now')));
    },
    // 8 Sign-in (optional)
    () => {
      const have = !!S.account?.exists, f = (label, type, ac) => { const i = h('input', { type, autocomplete: ac, spellcheck: 'false', autocapitalize: 'none' }); return [h('label', { class: 'f' }, label, i), i]; };
      const [uL, u] = f('Username', 'text', 'username'), [pL, pw] = f('Password', 'password', 'new-password'), [qL, pw2] = f('Type the password again', 'password', 'new-password');
      const next = h('button', { class: 'btn primary big', onclick: () => go(9) }, have ? 'Continue' : 'Skip for now');
      const make = guard(async () => {
        if (pw.value !== pw2.value) throw new Error('The two passwords are not the same.');
        const r = await api('/api/account', 'POST', { username: u.value, password: pw.value });
        S.account = r; renderSignOut(); W.step = 8; draw(); toast('Sign-in created.');
      });
      return h('div', {}, h('h1', {}, 'Create your sign-in'), h('p', { class: 'sub-title' }, 'A username and password so only you can open Apiary, from this computer or any other on your network. This step is optional. If you skip it, any existing network access token still applies.'),
        h('div', { class: 'card wiz-card' }, have ? h('p', {}, h('span', { class: 'pill ok' }, 'Created'), ' You will sign in as ', h('b', {}, S.account.username), '. You can change the password later under Security > Sign-in.')
          : h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); make(); } }, uL, pL, qL, h('p', { class: 'hint' }, 'At least 10 characters. Three or four random words works well. Forgot it later? On this machine run: apiary user set <name>'), h('button', { class: 'btn primary', type: 'submit' }, 'Create sign-in'))),
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(7) }, 'Back'), h('span', { style: 'flex:1' }), next));
    },
    // 9 Startup
    () => {
      const box = h('div', {});
      const draw = () => {
        const sv = W.svc;
        if (!sv) { box.replaceChildren(h('p', { class: 'hint' }, 'Checking this machine…')); return; }
        if (!sv.supported) { box.replaceChildren(h('div', { class: 'card wiz-card' }, h('p', {}, sv.reason), h('p', { class: 'hint' }, 'You can start Apiary yourself with the command: apiary')));
          return; }
        box.replaceChildren(h('div', { class: 'choice' },
          h('button', { type: 'button', 'aria-pressed': String(W.svcWant), onclick: () => { W.svcWant = true; draw(); } }, h('b', {}, 'Yes, start it automatically'), h('small', {}, 'Runs in the background when you log in')),
          h('button', { type: 'button', 'aria-pressed': String(!W.svcWant), onclick: () => { W.svcWant = false; draw(); } }, h('b', {}, 'No, I will start it myself'), h('small', {}, 'Run “apiary” whenever you need it'))),
          sv.enabled ? h('p', { class: 'hint' }, '✔ It is already set to start automatically.') : null,
          W.svcWant && !sv.enabled ? h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: W.startNow, onchange: (e) => (W.startNow = e.target.checked), 'aria-label': 'Switch to the background service now' }), h('span', {}, h('b', {}, 'Switch to the background service now'), h('small', { class: 'hint', style: 'display:block' }, 'Apiary restarts in a few seconds; this page reloads on its own.'))) : null);
      };
      api('/api/service').then((s) => { W.svc = s; W.svcWant = s.supported ? (s.enabled || W.svcWant) : false; draw(); }).catch((e) => { W.svc = { supported: false, reason: e.message }; draw(); });
      draw();
      return h('div', {}, h('h1', {}, 'Run Apiary automatically?'), h('p', { class: 'sub-title' }, 'Apiary can start by itself whenever you log in, so it is always ready at its address.'), box,
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(8) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: guard(async () => {
          const sv = W.svc;
          if (sv?.supported) {
            if (W.svcWant && !sv.enabled) {
              if (W.startNow) { await api('/api/settings', 'PUT', { onboardingDone: true, ...(W.defAI ? { defaultProvider: W.defAI } : {}) }); }
              await api('/api/service', 'POST', { enabled: true, startNow: W.startNow });
              if (W.startNow) { root.replaceChildren(h('div', { class: 'wiz-body' }, h('h1', {}, 'Restarting as a service…'), h('p', { class: 'sub-title' }, 'This page will reload in a few seconds.'))); await settle(3500); for (let i = 0; i < 20; i++) { try { await api('/api/state'); break; } catch { await settle(1000); } } location.hash = '#/projects'; location.reload(); return; }
              W.svc = await api('/api/service');
            } else if (!W.svcWant && sv.enabled) W.svc = await api('/api/service', 'POST', { enabled: false });
          }
          go(10);
        }) }, 'Continue')));
    },
    // 10 Done
    () => {
      const rows = [];
      for (const id of ['claude', 'codex']) { const c = conn(id); rows.push(h('li', {}, h('b', {}, CINFO[id].title), W.tests[id]?.ok ? ` connected (${c.method === 'cli' ? 'terminal' : 'web'}), model: ${c.api.model || 'default'}${W.defAI === id ? ', leads new projects' : ''}` : ' not connected yet')); }
      rows.push(h('li', {}, h('b', {}, 'Your CEO'), S.orgDone || W.created ? ` ${W.ceoName} leads ${W.created ? W.created.hired : 'your'} team${W.created ? ` (${W.created.hired} hired)` : ''}` : ' not created yet (you can do this from the Chat page)'));
      rows.push(h('li', {}, h('b', {}, 'Team meetings'), W.meet.saved ? (W.meet.frequency === 'off' ? ' off' : ` ${W.meet.frequency === 'daily' ? 'every day' : 'every week'} at ${W.meet.time}`) : ' not set'));
      rows.push(h('li', {}, h('b', {}, 'GitHub'), W.tests.github?.ok ? ` connected${W.tests.github.detail ? ': ' + W.tests.github.detail : ''}` : ' not connected (optional)'));
      rows.push(h('li', {}, h('b', {}, 'Startup'), W.svc?.enabled ? ' starts automatically at login' : ' you start it yourself'));
      return h('div', {}, h('h1', {}, 'You are all set'), h('p', { class: 'sub-title' }, 'You can change any of this later under Connections and Settings.'), h('div', { class: 'card wiz-card' }, h('ul', { class: 'summary' }, rows)),
        h('div', { class: 'wiz-actions' }, h('button', { class: 'btn', onclick: () => go(9) }, 'Back'), h('span', { style: 'flex:1' }), h('button', { class: 'btn primary big', onclick: finish }, 'Open Apiary')));
    },
  ];
  function go(n) { W.step = n; draw(); }
  function draw() {
    liveConnectionPanels.clear();
    root.replaceChildren(h('div', { class: 'wiz-body' },
      W.step > 0 && W.step < 10 ? h('ol', { class: 'stepper', 'aria-label': 'Progress' }, NAMES.slice(1, 10).map((n, i) => h('li', { 'aria-current': W.step === i + 1 ? 'step' : null, class: W.step > i + 1 ? 'done' : '' }, n))) : null,
      steps[W.step]()));
    root.scrollTop = 0;
  }
  draw();
}

function pageStartup() {
  crumbs('Settings', 'Startup');
  const box = h('div', { class: 'card', style: 'max-width:640px' }, h('p', { class: 'hint' }, 'Checking…'));
  view.replaceChildren(h('h1', {}, 'Startup'), h('p', { class: 'sub-title' }, 'Start Apiary automatically when you log in.'), box);
  const draw = (s) => {
    if (!s.supported) { box.replaceChildren(h('p', {}, s.reason), h('p', { class: 'hint' }, S.previewEnabled ? 'Use the guided preview installer or systemctl --user status apiary-preview.service for an existing service.' : 'Start it yourself with: apiary')); return; }
    box.replaceChildren(h('div', { class: 'kv', style: 'justify-content:space-between' }, h('div', {}, h('b', {}, 'Run automatically at login'), h('p', { class: 'hint', style: 'margin:2px 0 0' }, s.enabled ? `On${s.active ? ' (running as a service now)' : ''}` : 'Off')),
      h('button', { class: s.enabled ? 'btn' : 'btn primary', onclick: guard(async () => { draw(await api('/api/service', 'POST', { enabled: !s.enabled })); toast(s.enabled ? 'Turned off' : 'Turned on. It starts at your next login'); }) }, s.enabled ? 'Turn off' : 'Turn on')),
      h('p', { class: 'hint', style: 'margin-top:14px' }, 'Uses a systemd user service. Turning it on does not interrupt this running copy.'));
  };
  api('/api/service').then(draw).catch((e) => box.replaceChildren(h('p', {}, e.message)));
}

// ---------- what's new after an update ----------
// Words in the notes that become links to the matching page. They always open in a new tab, so the notes stay on screen.
const NEWS_LINKS = [[/\bLibrary\b/, '#/library'], [/\bDashboard\b/, '#/home'], [/\bHealth\b/, '#/health'], [/\bApprovals?\b/, '#/approvals'], [/\bTroubleshoot\b/, '#/infrastructure'], [/\bDevices\b/, '#/infrastructure'], [/\bUpdates page\b|\bUpdate now!/, '#/updates'], [/\bAgents list\b|\bAll agents\b/, '#/agents'], [/\bProjects\b/, '#/projects'], [/\bTasks\b/, '#/tasks'], [/\bLive activity\b/, '#/activity'], [/\baudit log\b/i, '#/audit'], [/\bSecrets vault\b|\bvault\b/, '#/secrets'], [/\bTelegram\b/, '#/telegram'], [/\bBackups\b/, '#/backups'], [/\bMemory\b/, '#/memory'], [/\bOrganisation\b/, '#/organisation'], [/\bRunbooks\b/, '#/runbooks'], [/\bWeekly report\b/, '#/reports'], [/\bTeam meetings\b/, '#/meetings'], [/\bTeams\b/, '#/teams'], [/\bUsage\b/, '#/usage'], [/\b(GitHub )?[Rr]epository map\b/, '#/repomap'], [/\bRepositories\b/, '#/repositories'], [/\bTerminal sessions\b/, '#/terminal'], [/\bChat\b/, '#/chat'], [/\bAppearance\b/, '#/appearance'], [/\bSetup guide\b/, '#/setup']];
// A changelog line that starts with "Fixed:" is a fix. Older lines without it are sorted by wording.
const isFix = (t) => /^fix(ed)?:/i.test(t) || /\b(fixed|no longer|stopped|wrongly|bug|crash|twice|stuck|stale|could not|couldn't|used to)\b/i.test(t);
const noFixTag = (t) => { const r = t.replace(/^(fix(ed)?|new|changed|removed):\s*/i, ''); return r.charAt(0).toUpperCase() + r.slice(1); };
// Each note goes under one heading, always in this order. A "New:", "Changed:", "Fixed:" or "Removed:" start decides it; older lines are sorted by wording.
const NEWS_KINDS = [
  ['new', 'New', 'M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8z'],
  ['changed', 'Changed', 'M21 12a9 9 0 0 1-15.5 6.2L3 16 M3 12a9 9 0 0 1 15.5-6.2L21 8 M21 3v5h-5 M3 21v-5h5'],
  ['fixed', 'Fixed', 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z'],
  ['removed', 'Removed', 'M3 6h18 M8 6V4h8v2 M6 6l1 14h10l1-14 M10 11v6 M14 11v6'],
];
const newsKind = (t) => { const m = /^(new|changed|fix(?:ed)?|removed):/i.exec(t); if (m) return { new: 'new', changed: 'changed', fix: 'fixed', fixed: 'fixed', removed: 'removed' }[m[1].toLowerCase()]; return isFix(t) ? 'fixed' : 'new'; };
function newsLine(text) {
  text = noFixTag(text);
  const used = new Set(), hits = [];
  for (const [re, hash] of NEWS_LINKS) { const m = re.exec(text); if (m && !used.has(hash)) { used.add(hash); hits.push({ i: m.index, len: m[0].length, hash }); } }
  hits.sort((a, b) => a.i - b.i); const out = []; let at = 0;
  for (const x of hits) { if (x.i < at) continue; if (x.i > at) out.push(...inlineCode(text.slice(at, x.i))); out.push(h('a', { href: `${location.origin}/${x.hash}`, target: '_blank', rel: 'noopener' }, text.slice(x.i, x.i + x.len))); at = x.i + x.len; }
  if (at < text.length) out.push(...inlineCode(text.slice(at)));
  return h('li', {}, ...out);
}
function openWhatsNew(data) {
  const sections = [];
  for (const e of data.entries) {
    const by = {}; for (const t of e.items) (by[newsKind(t)] ||= []).push(t);
    sections.push(h('div', { class: 'news-ver' }, h('h3', {}, `Version ${e.version}`),
      NEWS_KINDS.filter(([k]) => by[k]?.length).map(([k, label, icon]) => h('div', { class: 'news-kind ' + k }, h('h4', {}, svg(icon, 16, 2), label), h('ul', {}, by[k].map(newsLine))))));
  }
  const ok = h('button', { class: 'btn primary big', type: 'button' }, 'OK');
  const dlg = h('dialog', { class: 'news', 'aria-label': `What is new in Apiary ${data.version}` }, h('div', {}, h('h2', { style: 'font-size:20px;margin:0 0 4px' }, `Apiary is now version ${data.version}`), h('p', { class: 'hint', style: 'margin:0 0 10px' }, 'Here is what is new. Links open in a new tab, so you can come back to this list.'), h('div', { class: 'news-body' }, sections), h('div', { class: 'dlg-actions' }, ok)));
  dlg.addEventListener('cancel', (e) => e.preventDefault()); // only OK closes it
  ok.onclick = guard(async () => { await api('/api/whatsnew/seen', 'POST', {}); dlg.close(); dlg.remove(); });
  document.body.append(dlg); dlg.showModal(); ok.focus();
}
async function checkWhatsNew() { try { const d = await api('/api/whatsnew'); if (d.entries?.length) openWhatsNew(d); } catch { /* not important */ } }

// ---------- boot ----------
(async () => {
  try { await loadState(); } catch (e) { toast(e.message, true); }
  connectEvents(); drawWip(); route(); refreshConns(); loadUsage(); if (S.update?.state === 'installing') updateOverlay(S.version);
  api('/api/tools').then((t) => { if (t.install.state === 'running') installOverlay(t.install.tools); }).catch(() => {});
  if (!S.onboardingDone && cur() !== '#/setup') openSetup();
  checkWhatsNew();
})();
