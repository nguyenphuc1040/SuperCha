// Project context as seen by the UI: what agents receive, editing PROJECT.md/MEMORY.md,
// rescans, the on/off switch, and the "deep analysis" run.
const fs = require('node:fs');
const path = require('node:path');
const ws = require('../core/workspace.cjs');
const ctx = require('../core/context.cjs');
const { AGENTS } = require('../agents/index.cjs');
const { WORK_GUIDE } = require('../core/guide.cjs');

class ContextService {
  constructor({ store }) {
    this.store = store;
    this.chat = null; // set after ChatService exists (deep analysis sends a chat message)
  }

  project(id) {
    const p = this.store.project(id);
    if (!p) throw new Error('Không tìm thấy dự án');
    return p;
  }

  extraDirs(p) { return p.folders.slice(1).filter((d) => fs.existsSync(d)); }

  /** Orchestrator hook: the context text for one run, or null when switched off. */
  async contextFor(cwd, agent, extraDirs = []) {
    const project = this.store.projectByFolder(cwd);
    if (project?.contextEnabled === false) return null;
    return (await ctx.buildContext(cwd, agent, extraDirs)).text;
  }

  async get(projectId) {
    const p = this.project(projectId);
    const extra = this.extraDirs(p);
    await ws.ensure(p.path);
    const dir = ws.paths(p.path);
    const read = (f) => fs.promises.readFile(f, 'utf8').catch(() => '');
    const [built, projectMd, memoryMd, scans, rules] = await Promise.all([
      ctx.buildContext(p.path, 'claude', extra),
      read(path.join(dir.dir, 'PROJECT.md')), read(dir.memory), ctx.getScans(p.path, extra), ctx.ruleFiles(p.path, extra),
    ]);
    return {
      enabled: p.contextEnabled !== false,
      // What the agent really gets: the working guide (always) + project context.
      preview: `${WORK_GUIDE}

${built.text}`, chars: built.chars, guideChars: WORK_GUIDE.length, parts: built.parts,
      scanMd: scans.map((s) => s.md).join('\n\n'), scanAt: scans[0].at, projectMd, memoryMd,
      rules: rules.map((r) => ({ path: r.path, chars: r.text.length, readsItself: Object.keys(AGENTS).filter((a) => ctx.readsItself(a, r)) })),
    };
  }

  async save(projectId, { projectMd, memoryMd }) {
    const dir = ws.paths(this.project(projectId).path);
    if (projectMd != null) await fs.promises.writeFile(path.join(dir.dir, 'PROJECT.md'), projectMd);
    if (memoryMd != null) await fs.promises.writeFile(dir.memory, memoryMd);
    return true;
  }

  async rescan(projectId) {
    const p = this.project(projectId);
    return (await ctx.getScans(p.path, this.extraDirs(p), { force: true }))[0];
  }

  toggle(projectId, enabled) {
    const p = this.project(projectId);
    p.contextEnabled = !!enabled;
    this.store.save();
    return p.contextEnabled;
  }

  /** Start a chat in which an agent writes .supercha/PROJECT.md. */
  async deep(projectId, { agent, model = '', effort = '' }) {
    const t = this.store.createThread(projectId, { agent, model });
    this.chat.publishThreads();
    await this.chat.send({ threadId: t.id, text: ctx.DEEP_PROMPT, display: 'Phân tích sâu dự án → .supercha/PROJECT.md', agent, model, effort, autonomy: 'edits' });
    return t;
  }
}

module.exports = { ContextService };
