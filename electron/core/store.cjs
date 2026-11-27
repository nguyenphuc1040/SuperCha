// Persistent app data: projects, chat threads, last known quota.
// One JSON file in Electron's userData; writes are debounced.
//
// A project is { id, name, folders: [absPath, …], path, contextEnabled, createdAt }.
// folders[0] is the primary folder: agents run there and .supercha/ lives there;
// the others are handed to the CLIs as additional directories. `path` mirrors folders[0].
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const norm = (p) => path.resolve(p);
const same = (a, b) => norm(a).toLowerCase() === norm(b).toLowerCase();

/** Clean a folder list: absolute, de-duplicated, order kept. */
function cleanFolders(folders) {
  const out = [];
  for (const f of folders ?? []) if (f && !out.some((x) => same(x, f))) out.push(norm(f));
  return out;
}

class Store {
  constructor(file) {
    this.file = file;
    this.data = { projects: [], threads: [], quota: {}, prefs: {} };
    try { Object.assign(this.data, JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { /* first run */ }
    // v1 projects had a single `path`.
    for (const p of this.data.projects) {
      if (!Array.isArray(p.folders)) p.folders = p.path ? [p.path] : [];
      p.path = p.folders[0];
    }
    // Runs interrupted by a crash/quit are not running any more.
    for (const t of this.data.threads) for (const m of t.messages ?? []) if (m.status === 'running') m.status = 'stopped';
    this.timer = null;
  }

  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    clearTimeout(this.timer);
    const tmp = this.file + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.data));
    fs.renameSync(tmp, this.file);
  }

  // ------------------------------------------------------------ projects
  createProject({ name, folders }) {
    const list = cleanFolders(folders);
    if (!list.length) throw new Error('Chọn ít nhất một thư mục');
    const p = {
      id: randomUUID(), name: name?.trim() || path.basename(list[0]) || list[0],
      folders: list, path: list[0], createdAt: Date.now(),
    };
    this.data.projects.push(p);
    this.save();
    return p;
  }

  updateProject(id, { name, folders }) {
    const p = this.project(id);
    if (!p) throw new Error('Không tìm thấy dự án');
    if (folders) {
      const list = cleanFolders(folders);
      if (!list.length) throw new Error('Dự án cần ít nhất một thư mục');
      p.folders = list;
      p.path = list[0];
    }
    if (name != null) p.name = name.trim() || path.basename(p.path);
    this.save();
    return p;
  }

  /** Project whose primary folder is `dir` (used to find settings for a run's cwd). */
  projectByFolder(dir) { return this.data.projects.find((p) => same(p.path, dir)); }

  removeProject(id) {
    this.data.projects = this.data.projects.filter((p) => p.id !== id);
    this.data.threads = this.data.threads.filter((t) => t.projectId !== id);
    this.flush(); // destructive: write now, not after the debounce
  }

  project(id) { return this.data.projects.find((p) => p.id === id); }

  // ------------------------------------------------------------ threads
  createThread(projectId, { agent, model } = {}) {
    const t = {
      id: randomUUID(), projectId, title: 'Cuộc trò chuyện mới', agent: agent ?? 'claude', model: model ?? '',
      sessions: {}, messages: [], createdAt: Date.now(), updatedAt: Date.now(),
    };
    this.data.threads.push(t);
    this.save();
    return t;
  }

  thread(id) { return this.data.threads.find((t) => t.id === id); }

  updateThread(id, patch) {
    const t = this.thread(id);
    if (!t) return null;
    Object.assign(t, patch, { updatedAt: Date.now() });
    this.save();
    return t;
  }

  deleteThread(id) {
    this.data.threads = this.data.threads.filter((t) => t.id !== id);
    this.flush();
  }

  /** Thread list without messages, newest first. */
  summaries() {
    return this.data.threads
      .map(({ messages, ...rest }) => ({ ...rest, running: messages.some((m) => m.status === 'running') }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }
}

module.exports = { Store };
