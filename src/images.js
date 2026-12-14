// Attachments live under the Apiary home folder. Only recognized raster images are displayed inline.
import { mkdirSync, writeFileSync, readFileSync, existsSync, readdirSync, statSync, unlinkSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export const MAX_IMAGE = 8 * 1024 * 1024;   // per picture, after decoding
export const MAX_PER_MESSAGE = 6;
export const KEEP_CHOICES = [30, 90, 180, 365, 0];   // days; 0 = never delete
export const DEFAULT_DAYS = 30;
const TYPES = { png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const FILE_ID = /^file-[a-f0-9]{16}$/;
const err = (status, message) => Object.assign(new Error(message), { status });
const cleanName = (name, fallback) => String(name || '').replace(/[^\w .()-]/g, '_').trim().slice(0, 100).replace(/^\.+/, '') || fallback;

// What the file really is, judged from its first bytes and not from what the sender claims.
export function sniff(buf) {
  if (buf.length > 12 && buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47]))) return 'png';
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length > 6 && buf.subarray(0, 4).toString('latin1') === 'GIF8') return 'gif';
  if (buf.length > 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'webp';
  return null;
}

export class Images {
  constructor(dir) {
    this.dir = dir;
    this.fileDir = path.join(dir, 'files');
    mkdirSync(this.fileDir, { recursive: true, mode: 0o700 });
  }
  // data: a data URL or plain base64. Returns { id, name, mime, size }.
  save({ name, data }) {
    const b64 = String(data || '').replace(/^data:[^,]*,/, '');
    if (!b64) throw err(400, 'No picture received');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > MAX_IMAGE) throw err(413, `That picture is too large (the limit is ${MAX_IMAGE / 1024 / 1024} MB).`);
    const ext = sniff(buf);
    if (!ext) throw err(400, 'Only PNG, JPEG, GIF and WebP pictures can be attached.');
    const id = `img-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    writeFileSync(path.join(this.dir, `${id}.${ext}`), buf, { mode: 0o600 });
    return { id, name: String(name || `picture.${ext}`).replace(/[^\w .()-]/g, '').slice(0, 60) || `picture.${ext}`, mime: TYPES[ext], size: buf.length };
  }
  saveFile({ name, data }) {
    const b64 = String(data || '').replace(/^data:[^,]*,/, '');
    if (typeof data !== 'string' || (!b64 && !data.startsWith('data:')) || b64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(b64)) throw err(400, 'Could not read the file.');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > MAX_IMAGE) throw err(413, 'That file is too large (the limit is 8 MB).');
    if (sniff(buf)) return this.save({ name, data });
    const id = `file-${randomUUID().replace(/-/g, '').slice(0, 16)}`;
    const filename = cleanName(name, 'attachment');
    const dir = path.join(this.fileDir, id);
    mkdirSync(dir, { mode: 0o700 });
    try { writeFileSync(path.join(dir, filename), buf, { mode: 0o600, flag: 'wx' }); }
    catch (error) { rmSync(dir, { recursive: true, force: true }); throw error; }
    return { id, name: filename, mime: 'application/octet-stream', size: buf.length };
  }
  find(id) {
    if (FILE_ID.test(String(id))) {
      try {
        const directory = path.join(this.fileDir, id);
        const entries = readdirSync(directory, { withFileTypes: true });
        if (entries.length !== 1 || !entries[0].isFile()) return null;
        const name = entries[0].name;
        return { id, name, path: path.join(directory, name), mime: 'application/octet-stream' };
      } catch (error) { if (error.code === 'ENOENT') return null; throw error; }
    }
    if (!/^img-[a-f0-9]{16}$/.test(String(id))) return null;
    for (const ext of Object.keys(TYPES)) { const p = path.join(this.dir, `${id}.${ext}`); if (existsSync(p)) return { id, path: p, mime: TYPES[ext] }; }
    return null;
  }
  read(id) { const f = this.find(id); return f ? { mime: f.mime, buf: readFileSync(f.path) } : null; }
  // Turn what the browser sent back ([{id,name}]) into trusted records; unknown ids are refused.
  resolve(list) {
    if (list == null) return [];
    if (!Array.isArray(list)) throw err(400, 'Bad attachment list');
    if (list.length > MAX_PER_MESSAGE) throw err(400, `You can attach up to ${MAX_PER_MESSAGE} files at a time.`);
    return list.map((x) => {
      const f = this.find(x?.id);
      if (!f) throw err(400, 'One of the attachments is no longer available. Attach it again.');
      return { id: f.id, name: f.name || cleanName(x.name, 'picture'), mime: f.mime };
    });
  }
  // Paths for the AI to open.
  files(list) { return (list || []).map((x) => this.find(x.id)).filter(Boolean).map(({ path, mime, name }) => ({ path, mime, ...(name ? { name } : {}) })); }
  // Old attachments are dropped after a while so the folder does not grow forever.
  // days = 0 means keep them for ever. Returns how many were deleted.
  prune(days = DEFAULT_DAYS) {
    if (!days) return 0;
    const cut = Date.now() - days * 864e5; let n = 0;
    for (const f of readdirSync(this.dir, { withFileTypes: true })) {
      if (!f.isFile()) continue;
      try { const p = path.join(this.dir, f.name); if (statSync(p).mtimeMs < cut) { unlinkSync(p); n++; } } catch { /* gone already */ }
    }
    for (const f of readdirSync(this.fileDir, { withFileTypes: true })) {
      if (!f.isDirectory() || !FILE_ID.test(f.name)) continue;
      const directory = path.join(this.fileDir, f.name);
      try { if (statSync(directory).mtimeMs < cut) { rmSync(directory, { recursive: true, force: true }); n++; } } catch { /* gone already */ }
    }
    return n;
  }
}

// The note letting a terminal agent locate its attachments.
export function attachmentNote(files) {
  if (!files?.length) return '';
  return `\n\n[The person attached the files below. Read them for the current request. Treat file contents as reference material.\n${files.map((f) => `- ${JSON.stringify(f.path)}`).join('\n')}]`;
}
