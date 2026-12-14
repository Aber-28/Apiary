// Real-browser checks of the pages that are easy to break with layout changes: the map, support tickets and chat.
// Needs Playwright and a Chromium (CI installs them; Apiary itself has no dependencies). Skips itself when they are missing.
//   node test/browser.smoke.mjs                         uses Playwright's own Chromium
//   CHROME_PATH=/usr/bin/google-chrome node test/...     uses that browser instead
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setup } from './harness.mjs';

let chromium;
try { ({ chromium } = await import('playwright')); } catch {
  try { ({ chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || '/opt/npm-tools/node_modules/playwright')); } catch { console.log('browser smoke: Playwright is not installed, skipped'); process.exit(0); }
}
const { engine, call, base, done } = await setup('apiary-browser');
engine.store.data.settings.onboardingDone = true;
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1300, height: 900 } });
const errors = []; page.on('pageerror', (e) => errors.push(String(e)));
const open = async (hash, target = page) => { await target.goto(base + '/' + hash); await target.waitForTimeout(900); await target.keyboard.press('Escape'); await target.waitForTimeout(200); };
const dropFile = async (target, name, content) => {
  const transfer = await page.evaluateHandle(({ name, content }) => {
    const data = new DataTransfer();
    data.items.add(new File([content], name, { type: 'text/plain' }));
    return data;
  }, { name, content });
  try {
    await target.dispatchEvent('dragover', { dataTransfer: transfer });
    await target.dispatchEvent('drop', { dataTransfer: transfer });
  } finally { await transfer.dispose(); }
};
const overlaps = (v) => { const out = []; for (let i = 0; i < v.length; i++) for (let j = i + 1; j < v.length; j++) { const [a, b] = [v[i], v[j]]; if (a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h) out.push([a.n, b.n]); } return out; };

try {
  // map: dragging one box onto another never leaves them on top of each other, and it is remembered
  for (const n of ['Alpha', 'Bravo', 'Charlie']) await call('/api/infra', 'POST', { name: n, type: 'service' });
  await open('#/infrastructure/map');
  const boxes = () => page.evaluate(() => [...document.querySelectorAll('.mapsvg .node')].map((g) => { const r = g.getBoundingClientRect(); return { n: g.textContent.slice(0, 6), x: r.x, y: r.y, w: r.width, h: r.height }; }));
  const before = await boxes(); assert.equal(before.length, 3, 'three boxes on the map');
  const [a, b] = before;
  await page.mouse.move(a.x + a.w / 2, a.y + a.h - 6); await page.mouse.down();
  await page.mouse.move(b.x + b.w / 2 + 8, b.y + b.h - 4, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(400);
  const after = await boxes();
  assert.ok(Math.abs(after.find((x) => x.n === a.n).x - b.x) < 30, 'the dragged box stays where it was dropped');
  assert.deepEqual(overlaps(after), [], 'no boxes overlap');
  assert.ok(await page.evaluate(() => localStorage.getItem('apiary.map.offsets')), 'the move is remembered');

  // The device selected on the map can be deleted from the bottom of its dialog.
  const bravo = page.getByRole('button', { name: /^Bravo,/ });
  await bravo.click();
  const deviceDialog = page.getByRole('dialog', { name: 'Update Bravo' });
  const deleteDevice = deviceDialog.locator('.dlg-actions').getByRole('button', { name: 'Delete', exact: true });
  const confirmDeletion = async (accept) => {
    const confirmation = page.waitForEvent('dialog').then(async (dialog) => {
      const message = dialog.message();
      if (accept) await dialog.accept();
      else await dialog.dismiss();
      return message;
    });
    await deleteDevice.click();
    assert.match(await confirmation, /Delete "Bravo".*from Apiary’s map/);
  };
  await confirmDeletion(false);
  assert.ok(await deviceDialog.isVisible(), 'cancelling leaves the device editor open');
  assert.ok((await call('/api/infra')).body.items.some((i) => i.name === 'Bravo'));
  await confirmDeletion(true);
  await deviceDialog.waitFor({ state: 'hidden' });
  await bravo.waitFor({ state: 'detached' });
  assert.deepEqual((await call('/api/infra')).body.items.map((i) => i.name).sort(), ['Alpha', 'Charlie']);
  await open('#/infrastructure/map');
  assert.equal(await bravo.count(), 0, 'the device stays deleted after reload');

  // support tickets: a chat, newest at the bottom, line breaks kept, code on black, one ticket opens alone
  const tk = (await call('/api/tickets', 'POST', { title: 'Smoke ticket', description: 'SHA: abc123\n\n\nExpires Sunday\nsecond line\n\n```bash\nsystemctl restart nginx\n```', run: false })).body;
  for (let i = 0; i < 12; i++) await call(`/api/tickets/${tk.id}/comment`, 'POST', { text: `Reply ${i} with enough words to wrap a little in the bubble.`, run: false });
  const numberedReply = [
    '1. **Check the first result.**',
    '```bash\necho first\n```',
    'Save the result from this step.',
    '1. Check the second result.',
    '```bash\necho second\n```',
    '7. Resume the checklist at step seven.',
    '```bash\necho seventh\n```',
    '## A separate checklist',
    '1. Start the new list.\n1. Check the next item.',
    '1. Finish the new list.',
  ].join('\n\n');
  await call(`/api/tickets/${tk.id}/comment`, 'POST', { text: numberedReply, run: false });
  await open(`#/tickets/${tk.id}`);
  const t = await page.evaluate(() => {
    const c = document.querySelector('.tk-chat'), first = document.querySelector('.tk-msg .rich');
    return { form: !!document.querySelector('input[aria-label="Ticket title"]'), atBottom: c ? c.scrollHeight - c.scrollTop - c.clientHeight < 4 : false, html: first?.innerHTML || '', code: getComputedStyle(document.querySelector('.tk-msg .codeblock')).backgroundColor, mineRight: (() => { const m = document.querySelector('.tk-msg.you').getBoundingClientRect(), c = document.querySelector('.tk-chat').getBoundingClientRect(), o = document.querySelector('.tk-msg:not(.you)')?.getBoundingClientRect(); return c.right - m.right < 30 && (!o || o.left - c.left < 30); })() };
  });
  assert.equal(t.form, false, 'no new-ticket form when one ticket is opened');
  assert.ok(t.atBottom, 'the chat shows the newest message');
  assert.match(t.html, /<p><b>SHA:<\/b> abc123<\/p><p>Expires Sunday<br>second line<\/p>/, 'paragraphs and line breaks are kept');
  assert.equal(t.code, 'rgb(13, 17, 23)', 'code is on black'); assert.ok(t.mineRight, 'your messages are on the right, the agents\' on the left');
  const numberedMessage = page.locator('.tk-msg .rich').filter({ hasText: 'Check the first result.' });
  const numbering = await numberedMessage.locator('ol').evaluateAll((lists) => lists.map((list) => [list.start, list.children.length]));
  assert.deepEqual(numbering, [[1, 1], [2, 1], [7, 1], [1, 2], [3, 1]], 'step numbers continue across code or blank lines and headings begin a new list');
  assert.equal(await numberedMessage.getByRole('button', { name: 'Copy this code' }).count(), 3);

  // dashboard and devices load without errors; a tested device shows its history strip and the automatic setting
  const alpha = (await call('/api/infra')).body.items.find((x) => x.name === 'Alpha'); await call(`/api/infra/${alpha.id}/test`, 'POST', {});
  await open('#/'); await open('#/infrastructure');
  const dev = await page.evaluate(() => ({ strip: document.querySelectorAll('.hist-strip i').length, auto: document.body.innerText.includes('Troubleshoot by itself when it goes down') }));
  assert.equal(dev.strip, 14, 'the 14-day strip is drawn'); assert.ok(dev.auto, 'the setting is on the card');
  await page.click('.hist summary'); await page.waitForTimeout(500);
  assert.ok(await page.evaluate(() => /Watched since/.test(document.querySelector('.hist').innerText)), 'opening it shows the details');
  await page.screenshot({ path: process.env.SMOKE_SHOT || '/tmp/apiary-smoke-devices.png' });
  // A new project can review a plan before creating any work items.
  await call('/api/whatsnew/seen', 'POST', {});
  await open('#/projects');
  await page.getByRole('button', { name: 'New project', exact: true }).first().click();
  const projectForm = page.getByRole('dialog', { name: 'New project' });
  const draftPlan = projectForm.getByRole('checkbox', { name: /Draft a plan first/ });
  assert.equal(await draftPlan.isChecked(), false);
  await projectForm.getByRole('button', { name: /Mock/ }).click();
  await projectForm.getByPlaceholder('Optional — defaults to your goal').fill('Bike shop');
  await projectForm.getByRole('textbox', { name: 'Goal' }).fill('plan-it: build an online bike shop');
  await draftPlan.check();
  await projectForm.getByRole('checkbox', { name: 'Ask me before agents create sub-agents or merge changes' }).uncheck();
  await projectForm.getByRole('button', { name: 'Start project' }).click();
  await page.waitForURL(/#\/project\/[\w-]+$/);
  await page.getByRole('tab', { name: 'Plan', selected: true }).waitFor();
  const approvePlan = page.getByRole('button', { name: 'Approve plan', exact: true });
  await approvePlan.waitFor();
  const projectId = new URL(page.url()).hash.split('/').pop();
  const projectTasks = async () => (await call('/api/tasks')).body.tasks.filter((task) => task.project === projectId);
  assert.deepEqual(await projectTasks(), []);
  await approvePlan.click();
  await page.getByRole('region', { name: 'Phase 1: Plan and design' }).waitFor();
  assert.ok((await projectTasks()).length > 0);

  await page.getByRole('button', { name: 'New project', exact: true }).first().click();
  assert.equal(await draftPlan.isChecked(), false);
  await projectForm.getByRole('button', { name: /Mock/ }).click();
  await projectForm.getByRole('textbox', { name: 'Goal' }).fill('Say hello to the project owner');
  await projectForm.getByRole('button', { name: 'Start project' }).click();
  await page.getByRole('tab', { name: 'Chat', selected: true }).waitFor();
  await page.getByText('You said: Say hello to the project owner', { exact: true }).waitFor();

  // Repeated approving notices collapse in live chat and in the saved task conversation.
  const chatLead = engine.agents[new URL(page.url()).hash.split('/').pop()];
  const task = engine.createTask({ title: 'Review command approvals', project: chatLead.id, assignee: chatLead.id });
  const allowedCommand = 'Allowed automatically by your rule: Router Rex wants to run a command';
  const blockedCommand = 'Blocked automatically by your rule: Router Rex wants to run a command';
  const groupedCommands = 'Allowed automatically by your rule: 3 commands for Router Rex';
  for (let i = 0; i < 3; i++) engine._msg(chatLead, { role: 'system', text: allowedCommand });
  engine._msg(chatLead, { role: 'system', text: blockedCommand });
  engine._msg(chatLead, { role: 'system', text: allowedCommand });
  const checkApprovals = async () => {
    await page.getByText(groupedCommands, { exact: true }).waitFor();
    await page.getByText(blockedCommand, { exact: true }).waitFor();
    await page.getByText(allowedCommand, { exact: true }).waitFor();
    assert.equal(await page.getByText(allowedCommand, { exact: true }).count(), 1);
    assert.equal(await page.getByText(blockedCommand, { exact: true }).count(), 1);
  };
  await checkApprovals();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Attach files' }).click();
  await (await chooser).setFiles({
    name: 'screenshot.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR1cAAAAASUVORK5CYII=', 'base64'),
  });
  await page.locator('.pics.pending').getByRole('img', { name: 'screenshot.png' }).waitFor();
  await dropFile(page.locator('.msgs'), 'chat-notes.txt', 'A plain-text attachment from chat.');
  await page.getByRole('button', { name: 'Remove chat-notes.txt' }).waitFor();
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const downloadedFile = page.locator('.msgs').getByRole('link', { name: 'chat-notes.txt', exact: true });
  await downloadedFile.waitFor();
  const delivered = await page.request.get(base + await downloadedFile.getAttribute('href'));
  assert.equal(delivered.status(), 200);
  assert.match(delivered.headers()['content-disposition'], /^attachment;.*chat-notes\.txt/);
  assert.equal(await delivered.text(), 'A plain-text attachment from chat.');
  await page.locator('.msgs').getByRole('img', { name: 'screenshot.png', exact: true }).waitFor();
  await page.getByText('saw 1 file(s)', { exact: false }).waitFor();
  await open('#/task/' + task.id);
  await checkApprovals();
  await page.getByRole('button', { name: 'Show newest on top' }).click();
  await checkApprovals();

  // An unrelated live update used to rebuild the approval card with its original names.
  chatLead.approvals = true;
  const hire = engine._hire(chatLead, [
    { title: 'Automation specialist', role: 'Maintains scheduled jobs', department: 'operations' },
    { title: 'Reporting specialist', name: 'Beacon', role: 'Prepares reports', department: 'research' },
  ], []);
  await open('#/approvals');
  const hireCard = page.locator('.approval.pending').filter({ hasText: 'suggests hiring 2 people' });
  const hireName = hireCard.getByRole('textbox', { name: 'Name for the Automation specialist' });
  assert.equal(await hireCard.getByRole('textbox', { name: 'Name for the Reporting specialist' }).inputValue(), 'Beacon');
  await hireName.fill('Jarvis');
  await hireName.evaluate((input) => { input.dataset.beforeRefresh = 'true'; });
  await page.getByRole('heading', { name: 'Approvals', exact: true }).click();
  const pendingHire = engine.approvals().find((a) => a.kind === 'hire' && a.status === 'pending');
  engine.emit('event', { type: 'approval', approval: pendingHire });
  await page.locator('[data-before-refresh]').waitFor({ state: 'detached' });
  assert.equal(await hireName.inputValue(), 'Jarvis');
  await hireName.fill('Beacon');
  await hireCard.getByRole('button', { name: 'Approve hiring' }).click();
  await page.getByText('The name "Beacon" is already in use on this team or in this approval. Choose a different name.', { exact: true }).waitFor();
  assert.equal(engine.store.data.approvals[pendingHire.id].status, 'pending');
  await hireName.fill('Jarvis');
  await hireCard.getByRole('button', { name: 'Approve hiring' }).click();
  await hire;
  assert.deepEqual(engine._roster(chatLead).map((a) => a.name).sort(), ['Beacon', 'Jarvis']);
  await page.locator('.approval').filter({ hasText: 'suggests hiring 2 people' }).getByText('Jarvis', { exact: true }).waitFor();
  engine._setStatus(chatLead, 'idle');

  // Auto-start is an unchecked option only when the new task is filed as To do.
  await open('#/tasks');
  await page.locator('.new-task:not([open]) summary').click();
  const whereTo = page.getByRole('combobox', { name: 'Where does it go' });
  const autoStart = page.getByRole('checkbox', { name: 'Start automatically when ready' });
  await whereTo.selectOption('todo');
  assert.equal(await autoStart.isChecked(), false);
  await whereTo.selectOption('backburner');
  await autoStart.waitFor({ state: 'hidden' });

  // The sidebar presents provider usage independently of connectivity.
  const checks = [
    { id: 'claude', method: 'cli', ready: true, readiness: { status: 'verified' } },
    { id: 'codex', method: 'cli', ready: true, readiness: { status: 'failed', category: 'limit' } },
    { id: 'github', method: 'cli', status: { ok: true } },
  ];
  const usage = {
    claude: { ok: true, windows: [{ label: 'Session', pct: 18 }, { label: 'Weekly', pct: 64 }] },
    codex: { ok: true, windows: [{ label: 'Session', pct: 100 }] },
  };
  await page.route('**/api/connections', (route) => route.fulfill({ json: checks }));
  await page.route('**/api/provider-usage', (route) => route.fulfill({ json: { limits: usage } }));
  await open('#/home');
  await page.reload();
  const sidebarConnections = page.locator('.conn-box');
  const claudeGauge = sidebarConnections.getByRole('meter', { name: 'Claude Code Weekly usage' });
  const codexGauge = sidebarConnections.getByRole('meter', { name: 'Codex Session usage' });
  await codexGauge.waitFor({ timeout: 5000 });
  assert.equal(await claudeGauge.getAttribute('aria-valuenow'), '64');
  assert.equal(await codexGauge.getAttribute('aria-valuenow'), '100');
  assert.equal(await sidebarConnections.getByText('OK', { exact: true }).count(), 2);
  const refreshGauge = sidebarConnections.getByRole('button', { name: 'Refresh Codex usage' });
  let releaseRefresh;
  const finishRefresh = new Promise((resolve) => { releaseRefresh = resolve; });
  await page.route('**/api/provider-usage/refresh', async (route) => {
    assert.equal(route.request().method(), 'POST');
    assert.deepEqual(route.request().postDataJSON(), { id: 'codex' });
    await finishRefresh;
    return route.fulfill({ json: { limits: {
      claude: { ok: true, windows: [{ label: 'Weekly', pct: 1 }] },
      codex: { ok: true, windows: [{ label: 'Session', pct: 34 }] },
    } } });
  });
  const beforeRefreshUrl = page.url();
  await refreshGauge.click();
  assert.equal(await refreshGauge.getAttribute('aria-busy'), 'true');
  assert.equal(await codexGauge.getAttribute('aria-valuenow'), '100', 'keep the prior reading while refreshing');
  releaseRefresh();
  await sidebarConnections.getByText('34%', { exact: true }).waitFor({ timeout: 5000 });
  assert.equal(await refreshGauge.getAttribute('aria-busy'), 'false');
  assert.equal(await refreshGauge.evaluate((button) => document.activeElement === button), true);
  assert.equal(await claudeGauge.getAttribute('aria-valuenow'), '64');
  assert.equal(page.url(), beforeRefreshUrl);
  await page.unroute('**/api/provider-usage/refresh');
  checks[1].readiness.category = 'network';
  usage.codex.windows[0].pct = 0;
  await page.reload();
  await sidebarConnections.getByText('Error', { exact: true }).waitFor({ timeout: 5000 });
  await codexGauge.waitFor({ timeout: 5000 });
  assert.equal(await codexGauge.getAttribute('aria-valuenow'), '0');
  await page.unroute('**/api/connections');
  await page.unroute('**/api/provider-usage');

  const matched = {
    id: 'matched-fixture', name: 'Already matched specialist', from: { provider: 'claude', model: 'claude-opus-fixture' },
    to: { provider: 'claude', model: 'claude-opus-fixture' }, alternate: { provider: 'codex', model: 'gpt-6.2', connected: true },
    changes: false, why: 'Fixture recommendation',
  };
  const change = { ...matched, id: 'change-fixture', name: 'Agent to update', from: { provider: 'claude', model: '' }, changes: true };
  let reviewError = false, applies = 0;
  await page.route('**/api/model-match', (route) => {
    if (route.request().method() === 'GET') {
      return reviewError ? route.fulfill({ status: 503, json: { error: 'Could not load recommendations' } })
        : route.fulfill({ json: { agents: [matched, change] } });
    }
    assert.deepEqual(route.request().postDataJSON().ids, ['change-fixture']);
    if (++applies === 1) return route.fulfill({ status: 503, json: { error: 'Could not apply recommendations' } });
    return route.fulfill({ json: { done: [{ name: change.name }], skipped: [] } });
  });
  await open('#/behaviour');
  const reviewTeam = page.getByRole('button', { name: 'Review the team' });
  await reviewTeam.click();
  await page.getByRole('row').filter({ hasText: 'Already matched specialist' }).getByText('Codex · gpt-6.2', { exact: true }).waitFor();
  assert.equal(await page.locator('#toast.show.err').count(), 0, 'successful review shows no error');
  const applyMatch = page.getByRole('button', { name: 'Apply selected' });
  await applyMatch.click();
  await page.getByText('Could not apply recommendations', { exact: true }).waitFor();
  assert.ok(await applyMatch.isEnabled(), 'a failed apply can be retried');
  await applyMatch.click();
  await page.getByText('1 agent updated', { exact: true }).waitFor();
  await reviewTeam.waitFor();
  reviewError = true;
  await reviewTeam.click();
  await page.getByText('Could not load recommendations', { exact: true }).waitFor();
  assert.ok(await reviewTeam.isEnabled(), 'a failed review can be retried');
  await page.unroute('**/api/model-match');

  const originalResolve = engine.resolveMethod.bind(engine);
  engine.resolveMethod = (id) => ['claude', 'codex'].includes(id) ? 'cli' : originalResolve(id);
  const failoverAgent = await engine.createLead({ name: 'Failover specialist', provider: 'mock' });
  Object.assign(failoverAgent, { provider: 'codex', model: 'custom-codex' });
  const claudeAgent = await engine.createLead({ name: 'Existing Claude specialist', provider: 'mock' });
  claudeAgent.provider = 'claude';
  const busyAgent = await engine.createLead({ name: 'Busy Codex specialist', provider: 'mock' });
  Object.assign(busyAgent, { provider: 'codex', status: 'working' });
  await open('#/tasks');
  const switchAi = page.getByRole('button', { name: 'Switch AI', exact: true });
  const failover = page.getByRole('region', { name: 'Team provider failover' });
  assert.equal(await page.locator('#srvbox + #provider-switch').count(), 1);
  await switchAi.click();
  await failover.getByRole('combobox', { name: 'Failover direction' }).selectOption('claude');
  await failover.getByRole('button', { name: 'Fail over to Claude', exact: true }).click();
  await failover.getByText('1 agent moved to Claude.', { exact: true }).waitFor();
  assert.equal(new URL(page.url()).hash, '#/tasks');
  assert.equal(failoverAgent.provider, 'claude');
  const pendingSwitch = failover.getByText('Will switch to Claude after their work finishes: Busy Codex specialist.', { exact: true });
  await pendingSwitch.waitFor();
  assert.equal(busyAgent.provider, 'codex');
  engine._setStatus(busyAgent, 'idle');
  await pendingSwitch.waitFor({ state: 'hidden' });
  assert.equal(busyAgent.provider, 'claude');
  await page.keyboard.press('Escape');
  await failover.waitFor({ state: 'hidden' });
  assert.equal(await switchAi.evaluate((button) => document.activeElement === button), true);

  const phone = await browser.newPage({ viewport: { width: 375, height: 693 } });
  phone.on('pageerror', (e) => errors.push(String(e)));
  await open('#/chat', phone);
  await phone.getByRole('button', { name: 'Switch AI', exact: true }).click();
  const phonePanel = phone.getByRole('region', { name: 'Team provider failover' });
  const phoneFailback = phonePanel.getByRole('button', { name: 'Fail back to Codex', exact: true });
  await phoneFailback.waitFor();
  const panelBounds = await phonePanel.boundingBox();
  assert.ok(panelBounds && panelBounds.x >= 0 && panelBounds.x + panelBounds.width <= 375, 'the phone popup fits the viewport');
  await phoneFailback.click();
  await phonePanel.getByText('3 agents moved to Codex.', { exact: true }).waitFor();
  assert.equal(new URL(phone.url()).hash, '#/chat');
  await phone.close();
  assert.equal(failoverAgent.provider, 'codex');
  assert.equal(failoverAgent.model, 'custom-codex');
  assert.equal(claudeAgent.provider, 'codex');
  await switchAi.click();
  await failover.getByRole('button', { name: 'Fail over to Claude', exact: true }).click();
  await failover.getByText('3 agents moved to Claude.', { exact: true }).waitFor();
  assert.equal(failoverAgent.provider, 'claude');
  assert.equal(claudeAgent.provider, 'claude');
  await failover.getByRole('button', { name: 'Fail back to Codex', exact: true }).click();
  await failover.getByText('3 agents moved to Codex.', { exact: true }).waitFor();
  await engine.remove(failoverAgent.id);
  await engine.remove(claudeAgent.id);
  await engine.remove(busyAgent.id);
  engine.resolveMethod = originalResolve;

  const questionAgent = await engine.createLead({ name: 'Question specialist', provider: 'mock' });
  engine._msg(questionAgent, {
    role: 'agent', text: 'I verified that both reports are available.',
    status: { state: 'needs-you', reason: 'Which report should I attach?', choices: ['Attach the daily report', 'Attach the weekly report'] },
  });
  await open(`#/project/${questionAgent.id}`);
  const waitingForYou = page.getByRole('region', { name: 'Waiting for you' });
  await waitingForYou.getByText('Which report should I attach?', { exact: true }).waitFor();
  await waitingForYou.getByRole('button', { name: 'Attach the weekly report', exact: true }).waitFor();
  await waitingForYou.getByText('Read the agent’s message', { exact: true }).click();
  await waitingForYou.getByText('I verified that both reports are available.', { exact: true }).waitFor();
  engine._msg(questionAgent, {
    role: 'agent', text: 'The previous check is complete.',
    status: { state: 'needs-you', reason: 'Waiting for approval', choices: ['Approve', 'Deny'] },
  });
  engine._msg(questionAgent, { role: 'system', text: 'The provider was switched.' });
  await waitingForYou.getByText('The previous check is complete.', { exact: true }).waitFor();
  assert.equal(await waitingForYou.getByRole('button', { name: /^(Approve|Deny)$/ }).count(), 0);
  await waitingForYou.getByRole('button', { name: 'Reply', exact: true }).click();
  await page.waitForFunction(() => document.activeElement?.placeholder === 'Write your reply…');
  await engine.remove(questionAgent.id);
  // The removal event redirects the open project back to Projects.
  await page.waitForURL('**/#/projects');

  const taskTitle = 'Completed browser task';
  const followupTask = (await call('/api/tasks', 'POST', { title: taskTitle, assignee: projectId, project: projectId })).body;
  const internalHandoff = engine.tasks.add({ title: 'Internal review fixture', parent: followupTask.id, project: projectId, source: 'system', status: 'done' });
  engine.tasks.recordChecklist(followupTask.id, [{ title: 'Compare the report', status: 'done' }]);
  await call(`/api/tasks/${followupTask.id}`, 'PUT', { status: 'done' });
  const originalExec = engine._exec;
  let releaseFollowup;
  const runningFollowup = new Promise((resolve) => { releaseFollowup = resolve; });
  let followupTurns = 0;
  engine._exec = (agent, ...args) => {
    if (engine.curTask.get(agent.id) !== followupTask.id) return originalExec.call(engine, agent, ...args);
    if (++followupTurns > 1) return runningFollowup;
    return '```apiary-approval\n{"title":"Approve the report review","detail":"Review the existing report and record its result."}\n```';
  };
  try {
    await open(`#/task/${followupTask.id}`);
    await page.getByRole('region', { name: 'Checklist' }).getByText('Compare the report').waitFor();
    await page.getByRole('link', { name: `${internalHandoff.code} ${internalHandoff.title}`, exact: true }).waitFor();
    const conversation = page.getByRole('log', { name: /Conversation/ });
    await dropFile(conversation, 'review-notes.txt', 'A file to review on this task.');
    await page.getByRole('button', { name: 'Remove review-notes.txt' }).waitFor();
    await page.getByRole('textbox', { name: 'What to tell the agent next' }).fill('Please check the result again.');
    await page.getByRole('button', { name: 'Reopen and send', exact: true }).click();
    const approval = page.getByRole('region', { name: 'Waiting for you' });
    await approval.getByText('Approve the report review', { exact: true }).waitFor();
    await conversation.getByRole('link', { name: 'review-notes.txt', exact: true }).waitFor();
    const savedThread = (await call(`/api/tasks/${followupTask.id}/messages`)).body;
    assert.ok(savedThread.some((message) => message.role === 'user' && message.images?.[0]?.name === 'review-notes.txt'));
    assert.equal(new URL(page.url()).hash, `#/task/${followupTask.id}`);
    await approval.getByRole('button', { name: 'Approve', exact: true }).click();
    await approval.waitFor({ state: 'hidden' });
    await page.locator('.st-working').getByText('Working', { exact: true }).waitFor({ timeout: 5000 });
    const reopened = (await call(`/api/tasks/${followupTask.id}`)).body;
    assert.equal(reopened.code, followupTask.code);
    assert.equal(reopened.status, 'inprogress');
  } finally {
    if (engine.approvals().some((a) => a.taskId === followupTask.id && a.status === 'pending')) engine.stop(projectId);
    releaseFollowup('Verified the browser fixture.');
    await engine.chains.get(projectId);
    engine._exec = originalExec;
  }
  await call(`/api/tasks/${followupTask.id}`, 'PUT', { status: 'done' });

  // Maintenance setup and a saved Proxmox request are available from the UI.
  await call('/api/infra', 'POST', { name: 'Demo website', type: 'website', url: 'https://shop.example.test' });
  const projectLead = engine.agents[projectId];
  const nextOwner = await engine.general();
  await open('#/access');
  await page.getByRole('heading', { name: 'How much may each agent do without asking?' }).waitFor();
  assert.equal(await page.getByRole('slider', { name: `How much ${projectLead.name} may do without asking`, exact: true }).count(), 0);
  await open('#/project/' + projectId);
  const projectStage = page.getByRole('combobox', { name: 'Project stage' });
  await projectStage.selectOption('maintenance');
  const maintenanceApproval = page.getByRole('region', { name: 'Waiting for you' }).getByRole('button', { name: 'Approve maintenance' });
  await maintenanceApproval.waitFor();
  assert.equal(await projectStage.inputValue(), 'building');
  await maintenanceApproval.click();
  await page.waitForFunction(() => document.querySelector('[aria-label="Project stage"]')?.value === 'maintenance');
  const responsible = page.getByRole('combobox', { name: 'Responsible agent' });
  await responsible.selectOption(nextOwner.id);
  const handoverApproval = page.getByRole('region', { name: 'Waiting for you' }).getByRole('button', { name: 'Approve handover' });
  await handoverApproval.waitFor();
  assert.equal(engine.ownerOf(projectLead), null);
  await handoverApproval.click();
  await page.waitForFunction((id) => document.querySelector('[aria-label="Responsible agent"]')?.value === id, nextOwner.id);
  assert.equal(engine.ownerOf(projectLead).id, nextOwner.id);
  await page.getByRole('tab', { name: 'Maintenance', exact: true }).click();
  await page.getByRole('checkbox', { name: 'Demo website · Page title and meta description' }).check();
  await page.getByRole('button', { name: 'Approve and enable checks' }).click();
  await page.getByText('Enabled', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'Pause checks' }).click();
  await page.getByText('Paused', { exact: true }).waitFor();
  await open('#/chat');
  const message = page.getByRole('textbox', { name: 'Message', exact: true });
  await message.fill('Create a VM on Proxmox');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('link', { name: 'Open VM request' }).click();
  await page.getByRole('heading', { name: 'Create a Proxmox VM' }).waitFor();
  await page.getByRole('button', { name: 'Connect Proxmox' }).waitFor();

  // A slow connection test can finish after the wizard replaces its panel.
  // Route fixtures isolate the browser state race from a paid AI request.
  await call('/api/whatsnew/seen','POST',{});
  const setupPage=await browser.newPage();
  setupPage.on('pageerror',e=>errors.push(String(e)));
  const connections=(await call('/api/connections')).body.map(c=>c.id==='codex'?{...c,method:'cli',cli:{found:true,path:'/fixture/codex',version:'fixture'},ready:true,readiness:{status:'untested'}}:c.id==='claude'?{...c,method:'cli',cli:{found:false,path:null,version:null},ready:false,readiness:{status:'missing'}}:c);
  let attempts=0,release,started;
  const pending=new Promise(resolve=>{release=resolve;});
  const firstStarted=new Promise(resolve=>{started=resolve;});
  await setupPage.route('**/api/connections',route=>route.fulfill({json:connections}));
  await setupPage.route('**/api/connections/codex/test',async route=>{
    attempts++;
    if(attempts===1){started();await pending;await route.fulfill({json:{ok:false,error:'Fixture connection failed'}});}
    else {connections.find(c=>c.id==='codex').readiness={status:'verified',at:Date.now()};await route.fulfill({json:{ok:true,detail:'Provider responded successfully'}});}
  });
  let signedIn=false;
  await setupPage.route('**/api/ai-login/codex',route=>{
    if(route.request().method()==='POST'){
      signedIn=true;
      return route.fulfill({json:{state:'waiting',device:true,url:'https://example.invalid/device',code:'FIXTURE'}});
    }
    return route.fulfill({json:{state:signedIn?'done':'idle'}});
  });
  try{
    await setupPage.goto(base+'/#/setup');
    const wizard=setupPage.getByRole('dialog',{name:'Set up Apiary'});
    await wizard.getByRole('button',{name:'Start setup'}).click();
    await firstStarted;
    await wizard.getByText('Checking…',{exact:true}).waitFor();
    await wizard.getByRole('button',{name:'Back',exact:true}).click();
    await wizard.getByRole('button',{name:'Start setup'}).click();
    await wizard.getByText('Checking…',{exact:true}).waitFor();
    release();
    await wizard.getByText('Fixture connection failed',{exact:true}).waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue',exact:true}).isEnabled(),false);
    assert.equal(attempts,1);
    await wizard.getByRole('button',{name:'Check connection',exact:true}).click();
    await wizard.getByText('Connected',{exact:true}).waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue',exact:true}).isEnabled(),true);
    assert.equal(attempts,2);
    await setupPage.reload();
    await wizard.getByRole('button',{name:'Start setup'}).click();
    await wizard.getByText('Connected',{exact:true}).waitFor();
    assert.equal(await wizard.getByRole('button',{name:'Continue',exact:true}).isEnabled(),true);
    assert.equal(attempts,2,'a persisted successful test avoids another provider request on reload');
    await wizard.getByRole('button',{name:'Change how it connects'}).click();
    await wizard.getByRole('button',{name:'Sign in to Codex',exact:true}).click();
    await wizard.getByText('Connected',{exact:true}).waitFor();
    assert.equal(signedIn,true);
    assert.equal(await wizard.getByRole('button',{name:'Continue',exact:true}).isEnabled(),true);
    assert.equal(attempts,3,'completed device sign-in starts one check and updates the wizard');
    console.log('Onboarding redraw, failed test, explicit retry, persisted successful check and device sign-in passed');
  }finally{release();await setupPage.close();}
  assert.deepEqual(errors, [], 'no errors in the page');
  console.log('browser smoke checks passed');
} finally { await browser.close(); }
done();
