// Files attached to chat messages. Stored in the app's data folder (never in the project),
// referenced by absolute path from messages.
//   images -> handed to each CLI natively (Claude image blocks, Codex -i, ACP image blocks)
//   other  -> agents get read access to the attachments folder and the file paths in the prompt
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
const EXT = Object.fromEntries(Object.entries(MIME).map(([e, m]) => [m, e]));
const MAX_IMAGE = 10 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
const MAX_PER_MESSAGE = 10;

const safeName = (n) => String(n || 'file').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 120);

class Attachments {
  constructor(dir) { this.dir = path.join(dir, 'attachments'); }

  /** Save bytes. Images keep an image extension; other files keep their own name. */
  async saveBuffer(buf, { mime, name } = {}) {
    const ext = path.extname(name ?? '').toLowerCase();
    const imageMime = EXT[mime] ? mime : MIME[ext];
    const isImage = !!imageMime;
    if (buf.length > (isImage ? MAX_IMAGE : MAX_FILE)) throw new Error(isImage ? 'Ảnh lớn hơn 10 MB' : 'File lớn hơn 25 MB');
    // One folder per attachment so the original file name can be kept.
    const folder = path.join(this.dir, randomUUID());
    await fsp.mkdir(folder, { recursive: true });
    const fileName = isImage && !MIME[ext] ? `image${EXT[imageMime]}` : safeName(name || `file${ext}`);
    const file = path.join(folder, fileName);
    await fsp.writeFile(file, buf);
    return { path: file, kind: isImage ? 'image' : 'file', mime: imageMime ?? mime ?? 'application/octet-stream', name: name || fileName, size: buf.length };
  }

  /** From the renderer (paste / drop): a data URL plus the original name. */
  async saveDataUrl(dataUrl, name) {
    const m = /^data:([\w/+.-]*);base64,(.*)$/s.exec(String(dataUrl));
    if (!m) throw new Error('Dữ liệu file không hợp lệ');
    return this.saveBuffer(Buffer.from(m[2], 'base64'), { mime: m[1] || undefined, name });
  }

  /** From the file picker: copy the files in, so later edits or deletes don't change the chat. */
  async saveFiles(files) {
    const out = [];
    for (const f of files.slice(0, MAX_PER_MESSAGE)) out.push(await this.saveBuffer(await fsp.readFile(f), { name: path.basename(f) }));
    return out;
  }

  /** Only accept attachments that live in our folder and still exist. */
  validate(list) {
    const root = path.resolve(this.dir).toLowerCase() + path.sep;
    return (list ?? []).slice(0, MAX_PER_MESSAGE)
      .filter((a) => a?.path && path.resolve(a.path).toLowerCase().startsWith(root) && fs.existsSync(a.path))
      .map((a) => {
        const mime = MIME[path.extname(a.path).toLowerCase()];
        return { path: a.path, kind: mime ? 'image' : 'file', mime: mime ?? 'application/octet-stream', name: a.name ?? path.basename(a.path) };
      });
  }
}

/** { path } -> base64 (adapters call this when building the request). */
const toBase64 = (a) => fs.readFileSync(a.path).toString('base64');

module.exports = { Attachments, toBase64, MIME, MAX_PER_MESSAGE };
