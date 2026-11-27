// The brain of SuperCha: single runs, auto-routing, and the
// Plan → Parallel execute → Cross-review pipeline. Stateless about projects:
// every call says which folder (cwd) and which agent session to use.
const path = require('node:path');
const fsp = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const { execFile } = require('node:child_process');
const { adaptersFor } = require('../agents/index.cjs');
const ws = require('../core/workspace.cjs');
const { writeContextFile } = require('../core/context.cjs');
const { WORK_GUIDE } = require('../core/guide.cjs');

/** SuperCha's own MCP server: the update_plan tool behind the progress checklist in the chat. */
const progressServer = () => ({
  supercha: {
    command: process.execPath,
    args: [path.join(__dirname, '..', 'progress-server.cjs')],
    env: { ELECTRON_RUN_AS_NODE: '1' }, // when SuperCha runs inside Electron, run the script as plain Node
  },
});

const ROUTES = [
  { agent: 'claude', re: /\b(plan|architect|design|review|refactor|explain|why|audit|security|kế hoạch|kiến trúc|giải thích|review)\b/i },
  { agent: 'codex', re: /\b(test|implement|fix|bug|write code|function|script|viết code|sửa lỗi|unit test)\b/i },
  { agent: 'antigravity', re: /\b(search|browser|web|docs|summari[sz]e|translate|tìm|dịch|tóm tắt|trình duyệt)\b/i },
];

/** Cheap keyword router; falls back to the first available agent. */
function route(prompt, available) {
  for (const r of ROUTES) if (available.includes(r.agent) && r.re.test(prompt)) return r.agent;
  return available[0];
}

function git(cwd, args) {
  return new Promise((resolve) => execFile('git', args, { cwd, maxBuffer: 20 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) =>
    resolve({ ok: !err, stdout: stdout ?? '', stderr: stderr ?? (err?.message || '') })));
}

class Orchestrator {
  /** contextFor(cwd, agent, extraDirs) -> Promise<string|null>: project context for the agent (core/context.cjs). */
  constructor({ runner, permissions, hookSettingsPath, hookEnv, contextFor, extensions, isAgentEnabled = () => true, accountEnv = () => ({}) }) {
    this.accountEnv = accountEnv; // (agent, accountId?) -> env selecting that account's config folder
    this.isAgentEnabled = isAgentEnabled;
    this.extensions = extensions;
    this.contextVersions = new Map();
    this.contextFor = contextFor ?? (async () => null);
    this.runner = runner;
    this.permissions = permissions;
    this.hookSettingsPath = hookSettingsPath;
    this.hookEnv = hookEnv;
    this.pipelines = new Map(); // id -> { cancelled, runIds:Set }
  }

  /**
   * Attach project context the way each CLI supports best (adapter.contextMode):
   *   'file'    Claude: --append-system-prompt-file (re-sent every turn, survives compaction)
   *   'acp'     Antigravity: ACP _meta.antigravity.systemPrompt.append
   *   'prepend' others: versioned snapshot on first use or context changes
   */
  async applyContext(agentName, adapter, ctx, prompt, context) {
    if (!context) return prompt;
    const mode = adapter.contextMode ?? (adapter.protocol === 'acp' ? 'acp' : 'prepend');
    if (mode === 'file') { ctx.systemPromptFile = await writeContextFile(ctx.cwd, agentName, context); return prompt; }
    if (mode === 'acp') { ctx.systemAppend = context; return prompt; }
    ctx.contextVersion = createHash('sha256').update(context).digest('hex');
    const key = this.contextKey(agentName, ctx.cwd, ctx.sessionId);
    const knownVersion = ctx.knownContextVersion || this.contextVersions.get(key);
    if (ctx.sessionId && knownVersion === ctx.contextVersion) return prompt;
    return `# Current SuperCha context snapshot\nThis replaces earlier SuperCha context snapshots. Use current rules and enabled skills; verify background facts.\n\n${context}\n\n---\n\n# Current task\n${prompt}`;
  }

  contextKey(agent, cwd, sessionId) {
    return JSON.stringify([path.resolve(cwd), agent, sessionId]);
  }

  /**
   * Images go to the model natively where the CLI supports it (adapter.images !== false);
   * other files (and images for CLIs without image input) are listed by path, and their
   * folders are added to the directories the agent may read. Not scanned into context.
   */
  applyAttachments(adapter, ctx, prompt, attachments) {
    if (!attachments?.length) return prompt;
    const native = adapter.images !== false;
    const images = native ? attachments.filter((a) => a.kind === 'image') : [];
    const listed = attachments.filter((a) => !images.includes(a));
    if (images.length) ctx.images = images;
    if (!listed.length) return prompt;
    // Folders are granted as-is; for files, the folder that holds the copy.
    ctx.extraDirs = [...new Set([...(ctx.extraDirs ?? []), ...listed.map((a) => (a.kind === 'folder' ? a.path : path.dirname(a.path)))])];
    const lines = listed.map((a) => `- ${a.kind === 'folder' ? '[folder] ' : ''}${a.name}: ${a.path}`).join('\n');
    return `${prompt}\n\n---\nThe user attached these files/folders (use your file tools to read them; they may be outside the project folder, and you have access to them):\n${lines}`;
  }

  /**
   * Run one agent on one prompt in a project.
   * opts: { cwd (primary folder), extraDirs, attachments, autonomy, model, effort, sessionId, meta, runId, context=true }
   *   attachments: [{ path, kind: 'image'|'file', mime, name }] (validated by core/attachments.cjs)
   * Resolves with { ok, code, text, sessionId }.
   */
  async runAgent(agentName, prompt, { cwd, extraDirs = [], attachments = [], autonomy = 'ask', model = '', effort = '', sessionId = null, knownContextVersion = null, meta = {}, runId = randomUUID(), context = true, workGuide = true, account = null } = {}) {
    if (!this.isAgentEnabled(agentName)) throw new Error('CLI disabled in Settings: ' + agentName);
    if (!cwd) throw new Error('No project folder');
    const adapter = (await adaptersFor(cwd))[agentName];
    if (!adapter) throw new Error(`Unknown agent: ${agentName}`);
    await ws.ensure(cwd);
    // Project MCP servers (.supercha/mcp.json) + enabled plugins + computer use.
    const mcp = await ws.readMcp(cwd);
    mcp.mcpServers = { ...this.extensions?.servers(), ...mcp.mcpServers, ...progressServer() };
    const mergedMcp = path.join(ws.paths(cwd).dir, 'cache', 'runtime-mcp.json');
    await fsp.mkdir(path.dirname(mergedMcp), { recursive: true });
    await fsp.writeFile(mergedMcp, JSON.stringify(mcp, null, 2));
    const ctx = {
      cwd, extraDirs, autonomy, model, effort, sessionId, knownContextVersion,
      mcpConfigPath: Object.keys(mcp.mcpServers ?? {}).length ? mergedMcp : null,
      mcpServers: mcp.mcpServers,
      hookSettingsPath: this.hookSettingsPath,
    };
    let contextText = null;
    if (context) {
      try { contextText = await this.contextFor(cwd, agentName, extraDirs); } catch { /* run without context rather than fail */ }
    }
    // Discover enabled skills by compact metadata; load full instructions only as needed.
    const skills = this.extensions?.prepareContext ? await this.extensions.prepareContext(cwd) : this.extensions?.context();
    if (skills) {
      const block = skills.startsWith('#') ? skills : `## Enabled SuperCha skills\n${skills}`;
      contextText = contextText ? `${contextText}\n\n${block}` : block;
    }
    // The working guide is available even with
    // project context switched off. Turned off per run with workGuide:false.
    if (workGuide !== false) contextText = contextText ? `${WORK_GUIDE}\n\n${contextText}` : WORK_GUIDE;
    prompt = await this.applyContext(agentName, adapter, ctx, prompt, contextText);
    prompt = this.applyAttachments(adapter, ctx, prompt, attachments);
    if (meta.pipelineId) this.pipelines.get(meta.pipelineId)?.runIds.add(runId);
    this.permissions.runAutonomy.set(runId, autonomy);
    try {
      if (!this.isAgentEnabled(agentName)) throw new Error('CLI disabled in Settings: ' + agentName);
      const result = await this.runner.start({
        agentName, adapter, prompt, ctx, runId, meta,
        env: { ...this.hookEnv, ...this.accountEnv(agentName, account) },
        // ACP agents ask in-process; Claude asks through its PreToolUse hook instead.
        onPermission: (req) => this.permissions.ask({ ...req, runId, agentName, cwd }),
      });
      if (result.ok && ctx.contextVersion && (result.sessionId || sessionId)) {
        this.contextVersions.set(this.contextKey(agentName, cwd, result.sessionId || sessionId), ctx.contextVersion);
        if (this.contextVersions.size > 400) this.contextVersions.delete(this.contextVersions.keys().next().value);
      }
      return ctx.contextVersion ? { ...result, contextVersion: ctx.contextVersion } : result;
    } finally {
      this.permissions.cancelRun(runId);
      this.permissions.runAutonomy.delete(runId);
    }
  }

  cancelRun(runId) {
    this.permissions.cancelRun(runId);
    return this.runner.cancel(runId);
  }

  /**
   * Plan → Execute (parallel) → Review.
   * opts = { id, cwd, planner, executors: [names], reviewer, models: {agent: model}, autonomy, concurrency }
   * step(stage, data) is called for progress.
   */
  async runPipeline(goal, opts, step) {
    const id = opts.id ?? randomUUID();
    const cwd = opts.cwd;
    const state = { cancelled: false, runIds: new Set() };
    this.pipelines.set(id, state);
    const meta = (stage, task) => ({ pipelineId: id, stage, task });
    const model = (agent) => opts.models?.[agent] ?? '';
    const executors = opts.executors?.length ? opts.executors : [opts.planner];
    const concurrency = Math.max(1, opts.concurrency ?? 2);

    try {
      await ws.ensure(cwd);
      const p = ws.paths(cwd);
      const isGit = (await git(cwd, ['rev-parse', '--is-inside-work-tree'])).ok;
      step('start', { goal, isGit, planner: opts.planner, executors, reviewer: opts.reviewer });

      // 1. Plan
      step('plan', { status: 'running' });
      const planPrompt = `You are the planner in a multi-agent team. Study this codebase and write an implementation plan for the goal below.

GOAL:
${goal}

Write the plan to .supercha/PLAN.md (overwrite it). Format: a short context section, then a checklist where every task is one line "- [ ] <task title>" followed by indented lines with the exact files to touch and acceptance criteria. Make tasks independent of each other so different agents can do them in parallel without editing the same files. Keep it to at most 8 tasks. Do not implement anything yourself.`;
      const planRun = await this.runAgent(opts.planner, planPrompt, { cwd, extraDirs: opts.extraDirs, autonomy:'edits', model: model(opts.planner), attachments: opts.attachments, meta: meta('plan') });
      if (state.cancelled) return step('cancelled');
      let planMd = '';
      try { planMd = await fsp.readFile(p.plan, 'utf8'); } catch { planMd = planRun.text; }
      const tasks = ws.parsePlan(planMd);
      step('plan', { status: planRun.ok ? 'done' : 'failed', tasks });
      if (!tasks.length) return step('error', { message: 'Planner không tạo được task nào trong .supercha/PLAN.md' });

      // 2. Execute in parallel (bounded), round-robin across executors.
      step('execute', { status: 'running' });
      const results = new Array(tasks.length);
      let next = 0;
      const worker = async () => {
        while (!state.cancelled && next < tasks.length) {
          const i = next++;
          const t = tasks[i];
          const agent = executors[i % executors.length];
          step('task', { index: i, agent, status: 'running' });
          const prompt = `You are an implementer on a multi-agent team. The overall plan is in .supercha/PLAN.md. Do ONLY this task, touch only the files it names, and run any relevant tests:

TASK ${i + 1}: ${t.title}
${t.detail}
When done, reply with a short summary of what you changed.`;
          const r = await this.runAgent(agent, prompt, { cwd, extraDirs: opts.extraDirs, autonomy:opts.autonomy ?? 'edits', model: model(agent), meta: meta('execute', i) });
          results[i] = { ...t, agent, ok: r.ok, summary: r.text };
          step('task', { index: i, agent, status: r.ok ? 'done' : 'failed' });
        }
      };
      await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
      if (state.cancelled) return step('cancelled');
      step('execute', { status: 'done' });

      // 3. Cross-review
      step('review', { status: 'running' });
      const diff = isGit ? (await git(cwd, ['diff', '--stat'])).stdout : '';
      const reviewPrompt = `You are the reviewer on a multi-agent team. Other agents just implemented the plan in .supercha/PLAN.md.
Task results:
${results.map((r, i) => `${i + 1}. [${r?.ok ? 'ok' : 'FAILED'}] ${r?.title} (by ${r?.agent})\n   ${(r?.summary || '').slice(0, 600).replace(/\n/g, '\n   ')}`).join('\n')}
${diff ? `\nChanged files (git diff --stat):\n${diff}` : ''}
Review the actual changes for bugs, security problems and logic errors${isGit ? ' (use git diff)' : ''}. Fix only clear, small defects yourself. Write your verdict to .supercha/REVIEW.md: first line "VERDICT: APPROVE" or "VERDICT: CHANGES NEEDED", then findings.`;
      const rev = await this.runAgent(opts.reviewer, reviewPrompt, { cwd, extraDirs: opts.extraDirs, autonomy:'edits', model: model(opts.reviewer), meta: meta('review') });
      let reviewMd = rev.text;
      try { reviewMd = await fsp.readFile(p.review, 'utf8'); } catch { /* use text */ }
      const approved = /VERDICT:\s*APPROVE/i.test(reviewMd);
      step('review', { status: rev.ok ? 'done' : 'failed', review: reviewMd, approved });
      step('finished', { approved, isGit });
    } catch (err) {
      step('error', { message: err.message });
    } finally {
      this.pipelines.delete(id);
    }
    return id;
  }

  cancelPipeline(id) {
    const s = this.pipelines.get(id);
    if (!s) return false;
    s.cancelled = true;
    for (const runId of s.runIds) this.cancelRun(runId);
    return true;
  }

  /** Reject = stash every change (tracked + untracked). Recoverable with `git stash pop`. */
  async rejectChanges(cwd) {
    const r = await git(cwd, ['stash', 'push', '-u', '-m', `supercha-rejected-${new Date().toISOString()}`]);
    return { ok: r.ok, message: r.ok ? r.stdout.trim() || 'Đã cất các thay đổi vào git stash' : r.stderr };
  }
}

module.exports = { Orchestrator, route, git };
