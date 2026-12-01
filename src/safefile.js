// Reading Apiary's own data files safely.
//
// A file that cannot be read (for example after a power cut in the middle of a write) is never thrown away:
// it is moved aside as "<name>.damaged-<time>" and the last good copy ("<name>.bak", refreshed each time the
// file loads cleanly) is used instead. Without this, Apiary would start empty and its next save would
// overwrite everything.
import { readFileSync, existsSync, renameSync, copyFileSync, chmodSync } from 'node:fs';
import path from 'node:path';

export const damaged = [];   // { file, kept, restored } for the Health page

export function loadJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'));
    try { copyFileSync(file, file + '.bak'); chmodSync(file + '.bak', 0o600); } catch { /* best effort */ }
    return data;
  } catch (e) {
    const kept = `${file}.damaged-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    try { renameSync(file, kept); } catch { /* leave it where it is */ }
    let restored = false, data = fallback;
    try { if (existsSync(file + '.bak')) { data = JSON.parse(readFileSync(file + '.bak', 'utf8')); restored = true; } } catch { data = fallback; }
    damaged.push({ file: path.basename(file), kept: path.basename(kept), restored, at: Date.now() });
    console.error(`Could not read ${path.basename(file)} (${e.message}). Kept it as ${path.basename(kept)}; ${restored ? 'using the last good copy' : 'no good copy found, starting empty'}.`);
    return data;
  }
}
