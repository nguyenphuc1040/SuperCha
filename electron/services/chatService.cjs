// Chat threads: turns a user message into an agent run (or an agent-team pipeline),
// folds the streamed events into persisted messages and pushes them to the UI.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { applyEvent, newRunMessage, transcript, findImagePaths } = require('../core/messages.cjs');
const { AGENTS } = require('../agents/index.cjs');

const STAGE_LABEL = { plan: 'Lập kế hoạch', review: 'Review chéo' };

class ChatService {
  constructor({ store, bus, orchestrator, agents, attachments }) {
    this.attachments = attachments; // core/attachments.cjs (validates paths sent by the window)
    this.store = store;
    this.bus = bus;
    this.orchestrator = orchestrator;
    this.agents = agents;
    this.runs = new Map();      // runId -> { threadId, msg, parent? }
    this.pipelines = new Map(); // pipelineId -> { threadId, msg }
  }

  publishThreads() { this.bus.send('threads:changed', this.store.summaries()); }

  /** Who started a run (for permission prompts). */
  ownerOf(runId) {
    const o = this.runs.get(runId);
    const thread = o && this.store.thread(o.threadId);
    const project = thread && this.store.project(thread.projectId);
    return { thread, project };
  }

  /** Project folders for a thread: primary must exist; missing extra folders are skipped. */
  foldersFor(thread) {
    const project = this.store.project(thread.projectId);
    if (!project) throw new Error('Dự án không còn tồn tại');
    if (!fs.existsSync(project.path)) throw new Error(`Không tìm thấy thư mục ${project.path}`);
    return { project, cwd: project.path, extraDirs: project.folders.slice(1).filter((d) => fs.existsSync(d)) };
  }

  /** Runner event -> message update. Called for every event of every run. */
  onAgentEvent(ev) {
    if (ev.kind === 'raw-line') return;
    if (ev.kind === 'quota') { this.agents.setQuota(ev.agentName, ev.quota); return; }
    let owner = this.runs.get(ev.runId);
    if (!owner && ev.pipelineId) {
      // First event of a pipeline child run: attach a sub-message to the pipeline card.
      const pl = this.pipelines.get(ev.pipelineId);
      if (!pl) return;
      const label = ev.stage === 'execute' ? `Task ${ev.task + 1}` : STAGE_LABEL[ev.stage] ?? ev.stage;
      const child = newRunMessage({ id: ev.runId, agent: ev.agentName, model: '', runId: ev.runId, label });
      pl.msg.runs.push(child);
      owner = { threadId: pl.threadId, msg: child, parent: pl.msg };
      this.runs.set(ev.runId, owner);
    }
    if (owner && applyEvent(owner.msg, ev)) this.bus.publishMessage(owner.threadId, owner.parent ?? owner.msg);
  }

  isBusy(threadId) {
    for (const o of this.runs.values()) if (o.threadId === threadId) return true;
    for (const p of this.pipelines.values()) if (p.threadId === threadId) return true;
    return false;
  }

  stop(threadId) {
    for (const [id, p] of this.pipelines) if (p.threadId === threadId) this.orchestrator.cancelPipeline(id);
    for (const [runId, o] of this.runs) if (o.threadId === threadId) { o.msg.status = 'stopped'; this.orchestrator.cancelRun(runId); }
    return true;
  }

  /**
   * opts: { threadId, text, display?, attachments?, agent, model, effort, autonomy, mode: 'single'|'team', team }
   * Returns immediately; progress arrives through the bus.
   */
  async send({ threadId, text, display, attachments: rawAttachments = [], agent, model = '', effort = '', autonomy = 'ask', mode = 'single', team = {} }) {
    const thread = this.store.thread(threadId);
    if (!thread) throw new Error('Không tìm thấy cuộc trò chuyện');
    const folders = this.foldersFor(thread);
    if (this.isBusy(threadId)) throw new Error('Cuộc trò chuyện đang chạy, hãy chờ hoặc bấm Dừng');

    const selected = mode === 'team' ? [team.planner, ...(team.executors ?? []), team.reviewer] : [agent];
    for (const name of selected) this.agents.assertEnabled(name);
    const attachments = this.attachments?.validate(rawAttachments) ?? [];
    if (!text?.trim() && attachments.length) text = 'Xem các file đính kèm.';
    if (!text?.trim()) throw new Error('Tin nhắn trống');
    const hadHistory = thread.messages.length > 0;
    const userMsg = { id: randomUUID(), role: 'user', text: display ?? text, ts: Date.now(), agent, model, effort, mode, attachments };
    thread.messages.push(userMsg);
    if (!hadHistory) thread.title = (display ?? text).replace(/\s+/g, ' ').trim().slice(0, 60) || thread.title;
    Object.assign(thread, { agent, model, effort, updatedAt: Date.now() });
    this.store.data.prefs = { ...this.store.data.prefs, agent, model, effort, autonomy };
    this.bus.send('thread:message', { threadId, message: userMsg });

    if (mode === 'team') {
      // The team uses the model picked in the composer for that agent; others use their defaults.
      const models = { [agent]: this.agents.resolveModel(agent, model, effort).model };
      return this.runTeam(thread, folders, text, { autonomy, attachments, team: { ...team, models } });
    }

    // Agents that have not seen this thread yet get the recent transcript as context.
    const sessionId = thread.sessions[agent] ?? null;
    let prompt = text;
    if (!sessionId && hadHistory) {
      const history = transcript(thread.messages.slice(0, -1));
      if (history) prompt = `Earlier conversation in this chat (some replies may come from other AI agents):\n\n${history}\n\n---\nNew message from the user:\n${text}`;
    }

    const runId = randomUUID();
    const msg = newRunMessage({ id: randomUUID(), agent, model, runId });
    msg.effort = effort;
    thread.messages.push(msg);
    this.runs.set(runId, { threadId, msg });
    this.bus.publishMessage(threadId, msg);
    this.publishThreads();

    (async () => {
      try {
        const res = await this.orchestrator.runAgent(agent, prompt, {
          cwd: folders.cwd, extraDirs: folders.extraDirs, attachments, autonomy, ...this.agents.resolveModel(agent, model, effort), sessionId, runId,
        });
        if (res.sessionId) thread.sessions[agent] = res.sessionId;
        if (!res.ok && sessionId && /no conversation|not found|session/i.test(JSON.stringify(msg.blocks.slice(-2)))) {
          delete thread.sessions[agent]; // stale session: next message starts fresh
        }
      } catch (err) {
        applyEvent(msg, { kind: 'error', text: err.message });
        msg.status = 'failed';
      } finally {
        if (msg.status === 'running') msg.status = 'failed';
        this.addMentionedImages(msg, folders);
        this.runs.delete(runId);
        thread.updatedAt = Date.now();
        this.bus.publishMessage(threadId, msg);
        this.publishThreads();
        // CLIs whose usage can be read for free get a fresh reading after every run.
        if (AGENTS[agent]?.freeQuota) this.agents.refreshQuota(agent).catch(() => {});
      }
    })();
    return { ok: true };
  }

  /**
   * A thread for the window. Answers saved before image detection existed (or before a fix
   * to it) are scanned once when the thread is opened.
   */
  getThread(id) {
    const thread = this.store.thread(id);
    if (!thread) return thread;
    let folders = null;
    try { folders = this.foldersFor(thread); } catch { return thread; }
    let changed = false;
    for (const m of thread.messages) {
      const targets = m.kind === 'pipeline' ? m.runs ?? [] : m.kind === 'run' ? [m] : [];
      for (const r of targets) if (!r.imagesScanned && r.status !== 'running') { this.addMentionedImages(r, folders); changed = true; }
    }
    if (changed) this.store.save();
    return thread;
  }

  /** Show images the answer talks about (files the agent created or points to) under the reply. */
  addMentionedImages(msg, folders) {
    msg.imagesScanned = true;
    const text = msg.blocks.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
    const have = new Set(msg.blocks.filter((b) => b.type === 'image').map((b) => b.src));
    const roots = [folders.cwd, ...folders.extraDirs];
    for (const p of findImagePaths(text)) {
      const candidates = path.isAbsolute(p) ? [p] : roots.map((r) => path.resolve(r, p));
      const hit = candidates.find((c) => { try { return fs.statSync(c).isFile(); } catch { return false; } });
      if (hit && !have.has(hit)) { msg.blocks.push({ type: 'image', src: hit }); have.add(hit); }
    }
  }

  runTeam(thread, folders, goal, { autonomy, attachments, team }) {
    const id = randomUUID();
    const msg = {
      id: randomUUID(), role: 'assistant', kind: 'pipeline', pipelineId: id, goal, status: 'running',
      planner: team.planner, executors: team.executors, reviewer: team.reviewer,
      stages: {}, tasks: [], runs: [], ts: Date.now(),
    };
    thread.messages.push(msg);
    this.pipelines.set(id, { threadId: thread.id, msg });
    this.bus.publishMessage(thread.id, msg);
    this.publishThreads();

    const step = (stage, data = {}) => {
      if (['plan', 'execute', 'review'].includes(stage) && data.status) msg.stages[stage] = data.status;
      if (stage === 'start') msg.isGit = data.isGit;
      if (stage === 'plan' && data.tasks) msg.tasks = data.tasks.map((t) => ({ title: t.title, status: 'pending' }));
      if (stage === 'task') msg.tasks[data.index] = { ...msg.tasks[data.index], status: data.status, agent: data.agent };
      if (stage === 'review' && data.review) { msg.review = data.review; msg.approved = data.approved; }
      if (stage === 'finished') msg.status = 'done';
      if (stage === 'error') { msg.status = 'failed'; msg.error = data.message; }
      if (stage === 'cancelled') msg.status = 'stopped';
      this.bus.publishMessage(thread.id, msg);
    };
    this.orchestrator.runPipeline(goal, { id, cwd: folders.cwd, extraDirs: folders.extraDirs, attachments, ...team, autonomy, models: team.models ?? {} }, step)
      .finally(() => {
        if (msg.status === 'running') msg.status = 'failed';
        this.pipelines.delete(id);
        for (const [runId, o] of this.runs) if (o.parent === msg) this.runs.delete(runId);
        this.bus.publishMessage(thread.id, msg);
        this.publishThreads();
      });
    return { ok: true };
  }

  reject(threadId) {
    const thread = this.store.thread(threadId);
    return this.orchestrator.rejectChanges(this.foldersFor(thread).cwd);
  }
}

module.exports = { ChatService };
