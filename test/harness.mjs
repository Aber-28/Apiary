// Shared set-up for the focused test files (*.test.mjs): a fresh data folder, an engine with the mock AI, and a server.
// Each test file runs in its own process (see run.mjs), so files never share state and can run side by side.
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export async function setup(name = 'apiary') {
  const tmp = mkdtempSync(path.join(os.tmpdir(), `${name}-`));
  process.env.APIARY_HOME = tmp;
  process.env.APIARY_KEYFILE = path.join(tmp + '-keys', 'vault.key');
  process.env.APIARY_MOCK = '1';
  process.env.APIARY_NO_UPDATE_CHECK = '1';
  const { Store } = await import('../src/store.js');
  const { Engine } = await import('../src/engine.js');
  const { createServer } = await import('../src/server.js');
  const store = new Store(path.join(tmp, 'state.json'));
  const engine = new Engine(store);
  store.data.settings.defaultProvider = 'mock';   // a real AI CLI may be installed here; tests must never use it
  const server = createServer(engine);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (p, method = 'GET', body) => {
    const r = await fetch(base + p, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
    const text = await r.text(); let json = null; try { json = JSON.parse(text); } catch { json = text; }
    return { status: r.status, body: json };
  };
  const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return; await new Promise((r) => setTimeout(r, 30)); } throw new Error('timeout waiting for: ' + fn); };
  const done = () => { try { store.flush(); } catch { /* ignore */ } server.close(); process.exit(0); };
  return { tmp, store, engine, server, base, call, until, done, Store, Engine };
}

// A tiny named-check helper so a failure says which check broke.
export async function check(label, fn) {
  try { await fn(); } catch (e) { e.message = `${label}: ${e.message}`; throw e; }
}
