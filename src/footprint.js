// A plain list of the things Apiary itself put on this machine (as opposed to things the person installed).
// The uninstaller (uninstall.sh) reads it so it removes only what Apiary added, and never someone else's Claude Code.
// One line per item: "<what> <date>", for example "claude 2026-12-03T10:00:00.000Z". Names: claude, codex, gh, linger.
import { appendFileSync, readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { HOME } from './store.js';

export const markerFile = () => path.join(process.env.APIARY_HOME || HOME, 'installed-by-apiary');

export function installedByApiary(file = markerFile()) {
  try { return new Set(readFileSync(file, 'utf8').split('\n').map((l) => l.trim().split(/\s+/)[0]).filter(Boolean)); } catch { return new Set(); }
}

export function note(what, file = markerFile()) {
  try {
    if (installedByApiary(file).has(what)) return;
    mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    appendFileSync(file, `${what} ${new Date().toISOString()}\n`, { mode: 0o600 });
  } catch { /* a missing note only makes the uninstaller ask instead of assume */ }
}
