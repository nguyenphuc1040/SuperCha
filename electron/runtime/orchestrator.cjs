// The brain of SuperCha: single runs, auto-routing, and the
// Plan → Parallel execute → Cross-review pipeline. Stateless about projects:
// every call says which folder (cwd) and which agent session to use.
const path = require('node:path');
const fsp = require('node:fs/promises');
const fs = require('node:fs');
const { parseTasks, overlaps } = require('../core/plan.cjs');
const { createHash, randomUUID } = require('node:crypto');
const { adaptersFor } = require('../agents/index.cjs');
const ws = require('../core/workspace.cjs');
const { writeContextFile } = require('../core/context.cjs');
const { WORK_GUIDE } = require('../core/guide.cjs');

/** SuperCha's own MCP server: the update_plan tool behind the progress checklist in the chat. */
const progressServer = (runtime = process.execPath) => ({
  supercha: {
    command: runtime,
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
function route(prompt, available, { preferred, unavailable = [], load = {} } = {}) {
  const ready = available.filter(a => !unavailable.includes(a));
  if (ready.includes(preferred)) return preferred;
  const matching = ROUTES.filter(r => ready.includes(r.agent) && r.re.test(prompt)).map(r => r.agent);
  return (matching.length ? matching : ready).slice().sort((a,b)=>(load[a]||0)-(load[b]||0))[0];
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

  mcpRevision(cwd,projectId) {
    const server=this.extensions?.pipelineServers?.(cwd,projectId)?.supercha_pipelines;
    if(!server)return null;
    const {tools}=require('../services/pipelineService.cjs');const {reportTools}=require('../services/analyticsService.cjs');const {setupTools}=require('../services/setupService.cjs');
    return createHash('sha256').update(JSON.stringify({server,tools:[...tools,...reportTools,...setupTools]})).digest('hex');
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
  async runAgent(agentName, prompt, { cwd, contextRoot = cwd, projectId = null, extraDirs = [], attachments = [], autonomy = 'ask', model = '', effort = '', sessionId = null, knownContextVersion = null, meta = {}, runId = randomUUID(), context = true, workGuide = true, pipelineAccess = true, account = null } = {}) {
    if (!this.isAgentEnabled(agentName)) throw new Error('CLI disabled in Settings: ' + agentName);
    if (!cwd) throw new Error('No project folder');
    const adapter = (await adaptersFor(cwd))[agentName];
    if (!adapter) throw new Error(`Unknown agent: ${agentName}`);
    await ws.ensure(cwd);
    // Project MCP servers (.supercha/mcp.json) + enabled plugins + computer use.
    const mcp = await ws.readMcp(cwd);
    mcp.mcpServers = { ...this.extensions?.servers(contextRoot,projectId), ...mcp.mcpServers, ...this.extensions?.pipelineServers?.(contextRoot,projectId), ...progressServer(this.extensions?.mcpRuntime) };
    if (!pipelineAccess) delete mcp.mcpServers.supercha_pipelines;
    const mergedMcp = path.join(ws.paths(cwd).dir, 'cache', pipelineAccess ? (projectId ? 'runtime-mcp-'+createHash('sha256').update(projectId).digest('hex').slice(0,12)+'.json' : 'runtime-mcp.json') : `analysis-mcp-${runId}.json`);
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
      try { contextText = await this.contextFor(contextRoot, agentName, extraDirs); } catch { /* run without context rather than fail */ }
    }
    // Discover enabled skills by compact metadata; load full instructions only as needed.
    const skills = this.extensions?.prepareContext ? await this.extensions.prepareContext(cwd) : this.extensions?.context();
    if (skills) {
      const block = skills.startsWith('#') ? skills : `## Enabled SuperCha skills\n${skills}`;
      contextText = contextText ? `${contextText}\n\n${block}` : block;
    }
    if (mcp.mcpServers.supercha_pipelines) {
      const connected = '## SuperCha project MCP tools\nThis run is configured with the supercha_pipelines MCP server, bound to project '+(projectId||'by its connection')+'. For DAU/MAU/revenue use project_get_context then analytics_get_report (CLI may prefix tool names with mcp__supercha_pipelines__). If the tools are unavailable, report an MCP connection failure and ask to reconnect; do not switch to browser/computer-use or read credential files unless the user explicitly requests that fallback.';
      contextText = (contextText ? contextText+'\n\n' : '')+connected;
    }
    // The working guide is available even with
    // project context switched off. Turned off per run with workGuide:false.
    if (workGuide !== false) contextText = contextText ? `${WORK_GUIDE}\n\n${contextText}` : WORK_GUIDE;
    prompt = await this.applyContext(agentName, adapter, ctx, prompt, contextText);
    prompt = this.applyAttachments(adapter, ctx, prompt, attachments);
    if (meta.pipelineId) this.pipelines.get(meta.pipelineId)?.runIds.add(runId);
    if (meta.pipelineId && this.pipelines.get(meta.pipelineId)?.cancelled) return {ok:false,text:'Cancelled'};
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
    const state = { cancelled: false, runIds: new Set(), promises: new Set() };
    this.pipelines.set(id, state);
    const meta = (stage, task) => ({ pipelineId: id, stage, task });
    const model = (agent) => opts.models?.[agent] ?? '';
    const executors = opts.executors?.length ? opts.executors : [opts.planner];
    const concurrency = Math.min(4, Math.max(1, Number(opts.concurrency) || 2));
    const artifacts = opts.artifacts || path.join(ws.paths(cwd).dir, 'runs', id);
    const checkpoint = path.join(artifacts, 'checkpoint.json');
    let saved = { id, goal, tasks: [], results: [], attempt: 0 };
    const persist = () => {
      fs.mkdirSync(artifacts, { recursive: true });
      fs.writeFileSync(checkpoint + '.tmp', JSON.stringify(saved, null, 2));
      fs.renameSync(checkpoint + '.tmp', checkpoint);
    };
    const run = (agent, prompt, stage, task) => this.runAgent(agent, prompt, {
      cwd, contextRoot: opts.contextRoot, projectId: opts.projectId, extraDirs: opts.extraDirs, autonomy: opts.autonomy ?? 'ask',
      model: model(agent), effort: opts.efforts?.[agent] || '', account: opts.accounts?.[agent],
      attachments: stage === 'plan' ? opts.attachments : [], meta: meta(stage, task),
    });
    try {
      await ws.ensure(cwd);
      await fsp.mkdir(artifacts, { recursive: true });
      if (opts.resume) {
        try {saved = JSON.parse(await fsp.readFile(checkpoint, 'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
        if (saved.id !== id || saved.goal !== goal) throw new Error('Checkpoint không thuộc tác vụ này');
        // Completed tasks stay completed. Failed/running/blocked work is eligible again.
        saved.tasks.forEach(t => { if (t.status !== 'done') t.status = 'pending'; });
      }
      saved.attempt++; persist();
      step('start', { goal, planner: opts.planner, executors, reviewer: opts.reviewer });
      const planFile = path.join(artifacts, 'plan.json');
      if (!saved.tasks.length) {
        step('plan', { status: 'running' });
        // A fresh attempt has a fresh path; a failed planner never reuses an older report.
        const output = path.join(artifacts, `plan-${saved.attempt}.json`);
        const planRun = await run(opts.planner, `You are the planner. Study this codebase. Do not implement the goal.\nGOAL:\n${goal}\nWrite JSON to ${JSON.stringify(output)} with this schema:\n{"tasks":[{"id":"task-1","title":"...","files":["src/file.js"],"dependsOn":[],"acceptance":"specific acceptance criteria"}]}\nUse at most 8 tasks. List exact file scopes. Use dependsOn IDs when work needs an earlier task. Include test work as appropriate. Unknown file scopes will be serialized.`, 'plan');
        if (state.cancelled) return step('cancelled');
        if (!planRun.ok) throw new Error('Planner thất bại; chưa chạy phần triển khai.');
        let planText = planRun.text || '';
        try { planText = await fsp.readFile(output, 'utf8'); } catch { /* parse this run's output only */ }
        saved.tasks = parseTasks(planText); saved.results = []; persist();
        await fsp.writeFile(planFile, JSON.stringify({ tasks: saved.tasks }, null, 2));
      }
      const tasks = saved.tasks;
      step('plan', { status: 'done', tasks });
      step('execute', { status: 'running' });
      const active = new Map();
      const launch = (t, i) => {
        const agent = executors[i % executors.length];
        t.status = 'running'; t.agent = agent; persist(); step('task', { index: i, agent, status: 'running' });
        const promise = (async () => {
          let result;
          try {
            result = await run(agent, `You are an implementer. Overall plan: ${planFile}\nGOAL: ${goal}\nTASK: ${t.title}\nFile scope: ${JSON.stringify(t.files)}\nAcceptance criteria: ${t.detail}\nImplement only this task. Other agents may be running. Do not edit .supercha orchestration artifacts. Run relevant checks and distinguish actual results from assumptions. Finish with a short summary.`, 'execute', i);
          } catch (e) { result = { ok: false, text: e.message }; }
          t.status = state.cancelled ? 'stopped' : result.ok ? 'done' : 'failed';
          saved.results[i] = { title: t.title, agent, ok: result.ok, summary: String(result.text || '').slice(-12000) };
          persist(); step('task', { index: i, agent, status: t.status });
        })().finally(() => {active.delete(i);state.promises.delete(promise);});
        active.set(i, { task: t, promise });
        state.promises.add(promise);
      };
      while (!state.cancelled && (tasks.some(t => t.status === 'pending') || active.size)) {
        const pendingBefore=tasks.filter(t=>t.status==='pending').length;
        for (const [i,t] of tasks.entries()) {
          if (state.cancelled || active.size >= concurrency) break;
          if (t.status !== 'pending') continue;
          const dependencies = t.dependsOn.map(id => tasks.find(x => x.id === id));
          if (dependencies.some(d => ['failed','blocked','stopped'].includes(d.status))) {
            t.status = 'blocked'; persist(); step('task', { index: i, status: 'blocked' }); continue;
          }
          if (dependencies.some(d => d.status !== 'done') || [...active.values()].some(a => overlaps(t,a.task))) continue;
          launch(t,i);
        }
        if (active.size) await Promise.race([...active.values()].map(a => a.promise));
        else if (tasks.some(t => t.status === 'pending') && tasks.filter(t=>t.status==='pending').length===pendingBefore) throw new Error('Không thể xếp lịch các tác vụ còn lại.');
      }
      await Promise.all([...active.values()].map(a=>a.promise));
      if (state.cancelled) return step('cancelled');
      if (opts.feedback) {
        const repaired = await run(executors[0], `Address these user review comments in the current working files. Inspect the actual code; keep unrelated changes.\n${opts.feedback}\nRun relevant checks and summarize the fixes.`, 'feedback');
        if (!repaired.ok) throw new Error('Agent chưa sửa được các góp ý.');
      }
      if(state.cancelled)return step('cancelled');
      const failed = tasks.some(t => t.status !== 'done');
      step('execute', { status: failed ? 'failed' : 'done' });
      let verification = { status: 'unverified', reason: 'Chưa cấu hình lệnh kiểm tra của dự án.' };
      if (!failed && opts.verify) {
        step('verify', { status: 'running' });
        verification = await opts.verify();
      }
      saved.verification = verification; persist(); step('verify', verification);
      if (state.cancelled) return step('cancelled');
      step('review', { status: 'running' });
      const reviewFile = path.join(artifacts, `review-${saved.attempt}.md`);
      const rev = await run(opts.reviewer, `You are the reviewer. Read ${planFile} and inspect ALL actual changes, including staged and untracked files. Do not implement fixes; report findings for the next repair pass.\nGoal: ${goal}\nTask results: ${JSON.stringify(saved.results)}\nApp-run checks: ${JSON.stringify(verification)}\nWrite your verdict to ${JSON.stringify(reviewFile)}. First line must be exactly "VERDICT: APPROVE" or "VERDICT: CHANGES NEEDED", followed by findings and limitations. An implementation/test failure prevents approval.`, 'review');
      if (state.cancelled) return step('cancelled');
      let reviewMd = rev.text || '';
      if(verification.status==='passed' && opts.validateVerification){verification=await opts.validateVerification();step('verify',verification);}
      try { reviewMd = await fsp.readFile(reviewFile, 'utf8'); } catch { /* only current run output */ }
      const valid = /^VERDICT:\s*(APPROVE|CHANGES NEEDED)\s*$/i.test(reviewMd.trim().split(/\r?\n/)[0]);
      const approved = rev.ok && valid && /^VERDICT:\s*APPROVE\s*$/i.test(reviewMd.trim().split(/\r?\n/)[0]) && !failed && !['failed','stopped'].includes(verification.status);
      step('review', { status: rev.ok ? 'done' : 'failed', review: reviewMd, approved });
      const status = failed || !rev.ok || !valid || ['failed','stopped'].includes(verification.status) ? 'failed' : approved ? 'done' : 'needs_changes';
      saved.status = status; saved.review = reviewMd; persist();
      step('finished', { approved, status, verification });
    } catch (err) {
      const wasCancelled=state.cancelled;
      this.cancelPipeline(id);
      saved.error = err.message; saved.status = 'failed';
      try { persist(); } catch { /* preserve the original error */ }
      if(wasCancelled)step('cancelled');else step('error', { message: err.message });
    } finally {
      await Promise.allSettled([...state.promises]);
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

  /** Legacy callers cannot identify ownership, so never stash the whole project. */
}

module.exports = { Orchestrator, route };
