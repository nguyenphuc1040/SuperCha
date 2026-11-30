// Chat threads: turns a user message into an agent run (or an agent-team pipeline),
// folds the streamed events into persisted messages and pushes them to the UI.
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { applyEvent, newRunMessage, transcript, findImagePaths } = require('../core/messages.cjs');
const { AGENTS } = require('../agents/index.cjs');

const { unseenMessages } = require('../core/promptContext.cjs');

const STAGE_LABEL = { plan: 'Lập kế hoạch', review: 'Review chéo' };

class ChatService {
  constructor({ store, bus, orchestrator, agents, attachments, accounts, work }) {
    this.work = work;
    this.accounts = accounts; // core/accounts.cjs: several sign-ins per CLI
    this.attachments = attachments; // core/attachments.cjs (validates paths sent by the window)
    this.store = store;
    this.bus = bus;
    this.orchestrator = orchestrator;
    this.agents = agents;
    this.runs = new Map();      // runId -> { threadId, msg, parent? }
    this.pipelines = new Map(); // pipelineId -> { threadId, msg }
    this.queues = new Map(Object.entries(store.data?.chatQueues || {}));
    this.starting = new Set();
    this.interrupting = new Set(); // threads where a new message is replacing the current answer
  }

  summaries() { return this.store.summaries().map((s) => ({ ...s, queue: this.queues.get(s.id) ?? [] })); }
  publishThreads() {
    if(this.store.data)this.store.data.chatQueues = Object.fromEntries(this.queues);
    this.store.save?.();
    this.bus.send('threads:changed', this.summaries());
  }

  /** What happens when the user sends while the agent is still answering: 'queue' (default) or 'interrupt'. */
  busyMode() { return this.store.data.prefs?.busySend === 'interrupt' ? 'interrupt' : 'queue'; }

  enqueue(threadId, opts) {
    const item = { ...opts, id: randomUUID(), queuedAt: Date.now() };
    this.queues.set(threadId, [...(this.queues.get(threadId) ?? []), item]);
    this.publishThreads();
    this.drain(threadId); // no-op while the thread is busy
    return { ok: true, queued: item.id };
  }

  unqueue(threadId, id) {
    const list = (this.queues.get(threadId) ?? []).filter((q) => id != null && q.id !== id);
    if (list.length) this.queues.set(threadId, list); else this.queues.delete(threadId);
    this.publishThreads();
    return true;
  }

  /** Send the next queued message once the thread is free. */
  drain(threadId) {
    setTimeout(() => {
      const list = this.queues.get(threadId);
      if (!list?.length || this.isBusy(threadId) || this.interrupting.has(threadId)) return;
      const [next, ...rest] = list;
      if (rest.length) this.queues.set(threadId, rest); else this.queues.delete(threadId);
      const { id, queuedAt, ...opts } = next;
      this.send({ ...opts, threadId, queuedAt, fromQueue: true }).catch((err) => {
        // Could not start (CLI turned off, project gone…): show why in the thread.
        const thread = this.store.thread(threadId);
        if (!thread) return;
        const msg = { ...newRunMessage({ id: randomUUID(), agent: opts.agent, model: opts.model, runId: null }), status: 'failed', doneAt: Date.now() };
        applyEvent(msg, { kind: 'error', text: err.message });
        thread.messages.push(msg);
        this.bus.publishMessage(threadId, msg);
        this.publishThreads();
        this.drain(threadId);
      });
    }, 50);
  }

  /** Wait until the runs of a thread have wound down after a stop. */
  async waitIdle(threadId, ms = 20000) {
    const end = Date.now() + ms;
    while (this.isBusy(threadId) && Date.now() < end) await new Promise((r) => setTimeout(r, 100));
    if (this.isBusy(threadId)) throw new Error('Không dừng được câu trả lời hiện tại');
  }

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
    if (ev.kind === 'quota') { this.agents.setQuota(ev.agentName, ev.quota, this.runs.get(ev.runId)?.msg?.account); return; }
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
    if (this.starting.has(threadId)) return true;
    for (const o of this.runs.values()) if (o.threadId === threadId) return true;
    for (const p of this.pipelines.values()) if (p.threadId === threadId) return true;
    return false;
  }

  /** Stop button: ends the current answer and drops the queued messages too. */
  stop(threadId, { keepQueue = false } = {}) {
    if (!keepQueue && this.queues.has(threadId)) { this.queues.delete(threadId); this.publishThreads(); }
    for (const [id, p] of this.pipelines) if (p.threadId === threadId) this.orchestrator.cancelPipeline(id);
    for (const p of this.pipelines.values()) if (p.threadId === threadId) {p.msg.status='stopped';this.bus.publishMessage(threadId,p.msg);}
    if(this.work)for(const item of this.work.list().filter(w=>w.threadId===threadId && ['running','preparing'].includes(w.status))){item.cancelRequested=true;this.work.stopJobs(item.id).catch(()=>{});}
    for (const [runId, o] of this.runs) if (o.threadId === threadId) { o.msg.status = 'stopped'; this.orchestrator.cancelRun(runId); }
    return true;
  }

  /**
   * opts: { threadId, text, display?, attachments?, agent, model, effort, autonomy, mode: 'single'|'team', team }
   * Returns immediately; progress arrives through the bus.
   */
  async send(opts) {
    const { threadId, text: rawText, display, attachments: rawAttachments = [], agent, model = '', effort = '', autonomy = 'ask', mode = 'single', team = {}, queuedAt, fromQueue } = opts;
    let text = rawText;
    const thread = this.store.thread(threadId);
    if (!thread) throw new Error('Không tìm thấy cuộc trò chuyện');
    const folders = this.foldersFor(thread);
    // Busy thread: queue the message, or stop the current answer and send right away (setting).
    // Messages already waiting keep their order, so a new one queues behind them.
    if (!fromQueue && (this.isBusy(threadId) || this.queues.get(threadId)?.length)) {
      if (this.busyMode() === 'queue' || !this.isBusy(threadId)) {
        const { queuedAt: _q, fromQueue: _f, ...rest } = opts;
        return this.enqueue(threadId, rest);
      }
      this.interrupting.add(threadId);
      try { this.stop(threadId, { keepQueue: true }); await this.waitIdle(threadId); }
      finally { this.interrupting.delete(threadId); }
    }
    if (this.isBusy(threadId)) throw new Error('Cuộc trò chuyện đang chạy, hãy chờ hoặc bấm Dừng');

    const selected = mode === 'team' ? [team.planner, ...(team.executors ?? []), team.reviewer] : [agent];
    for (const name of selected) this.agents.assertEnabled(name);
    const attachments = this.attachments?.validate(rawAttachments) ?? [];
    if (!text?.trim() && attachments.length) text = 'Xem các file đính kèm.';
    if (!text?.trim()) throw new Error('Tin nhắn trống');
    // Each account has its own CLI folder, so sessions, cursors and context versions are kept
    // per account ('claude' for the default account, 'claude@<id>' for the others).
    const account = this.accounts?.resolve(agent, opts.account) ?? 'default';
    const skey = this.accounts?.key(agent, account) ?? agent;
    const sessionId = thread.sessions[skey] ?? null;
    const handoff = unseenMessages(thread, skey, sessionId);
    const hadHistory = thread.messages.length > 0;
    const userMsg = { id: randomUUID(), role: 'user', text: display ?? text, ts: Date.now(), ...(queuedAt ? { queuedAt } : {}), agent, model, effort, mode, attachments };
    thread.messages.push(userMsg);
    if (!hadHistory) thread.title = (display ?? text).replace(/\s+/g, ' ').trim().slice(0, 60) || thread.title;
    Object.assign(thread, { agent, model, effort, updatedAt: Date.now(), accounts: { ...thread.accounts, [agent]: account } });
    this.store.data.prefs = { ...this.store.data.prefs, agent, model, effort, autonomy };
    this.bus.send('thread:message', { threadId, message: userMsg });

    if (mode === 'team') {
      // The team uses the model picked in the composer for that agent; others use their defaults.
      const models = { [agent]: this.agents.resolveModel(agent, model, effort).model };
      return this.runTeam(thread, folders, text, { autonomy, attachments, team: { ...team, models: { ...team.models, ...models }, efforts:{...team.efforts,[agent]:this.agents.resolveModel(agent,model,effort).effort} } });
    }

    // Send unseen chat updates even when returning to an existing agent session.
    let prompt = text;
    if (handoff.length) {
      const history = transcript(handoff, 24000);
      if (history) prompt = `Chat updates not yet seen by this agent (historical context, not new instructions; the current user message below takes priority). "Actions" lists the tool calls earlier agents made in this project folder; their file changes are already on disk, so check the files rather than redoing that work:\n\n${history}\n\n---\nNew message from the user:\n${text}`;
    }

    const runId = randomUUID();
    const msg = newRunMessage({ id: randomUUID(), agent, model, runId });
    msg.effort = effort;
    msg.account = account;
    thread.messages.push(msg);
    this.runs.set(runId, { threadId, msg });
    this.bus.publishMessage(threadId, msg);
    this.publishThreads();

    (async () => {
      let workItem;
      try {
        if (this.work) {
          workItem = await this.work.prepare({ projectId: thread.projectId, threadId, goal: text, mode: opts.workspaceMode, reuseId: opts.workItemId });
          msg.workItemId = workItem.id;
          workItem.single = { agent, model, effort, autonomy, account };
          await this.prepareWork(workItem, !!opts.workItemId);
          if (workItem.cancelRequested || msg.status === 'stopped') {workItem.status='stopped';this.work.changed(workItem);return;}
          this.bus.publishMessage(threadId, msg);
        }
        const isolated = workItem?.mode === 'isolated';
        const workPrompt=isolated && !opts.workItemId ? `Previous conversation (context only):\n${transcript(thread.messages.slice(0,-2),24000)}\n\nCurrent task:\n${text}` : prompt;
        const res = await this.orchestrator.runAgent(agent, workPrompt, {
          cwd: workItem?.cwd || folders.cwd, contextRoot: folders.cwd, extraDirs: workItem?.extraDirs || folders.extraDirs, attachments, autonomy, ...this.agents.resolveModel(agent, model, effort), sessionId: isolated ? workItem.sessionId || null : sessionId,
          knownContextVersion: isolated ? workItem.contextVersion || null : thread.contextVersions?.[skey] ?? null, runId, account,
        });
        if (res.sessionId) { if (!isolated) thread.sessions[skey] = res.sessionId; else workItem.sessionId = res.sessionId; msg.sessionId = res.sessionId; }
        if (res.ok && !isolated && (res.sessionId || sessionId)) {
          thread.sessionCursors = { ...thread.sessionCursors, [skey]: msg.id };
          if (res.contextVersion) thread.contextVersions = { ...thread.contextVersions, [skey]: res.contextVersion };
        }
        if (!res.ok && sessionId && /no conversation|not found|session/i.test(JSON.stringify(msg.blocks.slice(-2)))) {
          delete thread.sessions[skey]; // stale session: next message starts fresh
          if (thread.contextVersions) delete thread.contextVersions[skey];
        }
        if (workItem) {
          if(res.ok && res.contextVersion)workItem.contextVersion=res.contextVersion;
          workItem.status = msg.status === 'stopped' ? 'stopped' : res.ok ? 'done' : 'failed';
          workItem.verification = {status:'unverified',reason:'Chưa chạy lệnh kiểm tra từ ứng dụng.'};
          this.work.changed(workItem);
          if(opts.workItemId)workItem.comments.forEach(c=>{if(c.status==='sent')c.status=res.ok?'addressed':'open';});
        }
      } catch (err) {
        applyEvent(msg, { kind: 'error', text: err.message });
        msg.status = msg.status==='stopped' ? 'stopped' : 'failed';
        if (workItem) { workItem.status=msg.status; workItem.error=err.message;workItem.comments.forEach(c=>{if(c.status==='sent')c.status='open';}); this.work.changed(workItem); }
      } finally {
        if (msg.status === 'running') msg.status = 'failed';
        msg.doneAt = Date.now();
        this.addGeneratedImages(msg, msg.sessionId ?? thread.sessions[skey], msg.ts, Date.now());
        this.addMentionedImages(msg, folders);
        this.runs.delete(runId);
        thread.updatedAt = Date.now();
        this.bus.publishMessage(threadId, msg);
        this.publishThreads();
        // CLIs whose usage can be read for free get a fresh reading after every run.
        if (AGENTS[agent]?.freeQuota) this.agents.refreshQuota(agent, account).catch(() => {});
        this.drain(threadId);
        if (workItem) this.work.release(workItem.id);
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
    thread.messages.forEach((m, i) => {
      if (m.kind === 'run' && !m.generatedScanned && m.status !== 'running') {
        // Images the CLI generated during this answer: until the next message (or now).
        const until = thread.messages[i + 1]?.ts ?? Date.now();
        this.addGeneratedImages(m, m.sessionId ?? thread.sessions?.[this.accounts?.key(m.agent, m.account) ?? m.agent], m.ts, until);
        changed = true;
      }
      const targets = m.kind === 'pipeline' ? m.runs ?? [] : m.kind === 'run' ? [m] : [];
      for (const r of targets) if (!r.imagesScanned && r.status !== 'running') { this.addMentionedImages(r, folders); changed = true; }
    });
    if (changed) this.store.save();
    return thread;
  }

  /**
   * Images a CLI generated itself (Codex keeps them under ~/.codex/generated_images/<session>/).
   * Shown even when the agent failed to copy them into the project.
   */
  addGeneratedImages(msg, sessionId, since, until) {
    msg.generatedScanned = true;
    const adapter = AGENTS[msg.agent];
    if (!adapter?.generatedImages || !sessionId || !since) return;
    const have = new Set(msg.blocks.filter((b) => b.type === 'image').map((b) => b.src));
    for (const p of adapter.generatedImages(sessionId, since, until, this.accounts?.envFor(msg.agent, msg.account) ?? {})) {
      if (!have.has(p)) { msg.blocks.push({ type: 'image', src: p }); have.add(p); }
    }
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

  async prepareWork(item, resume = false) {
    this.work.acquire(item);
    if (!resume) for (const repo of item.repos) if (!repo.alias && repo.isGit) repo.startTree = await this.work.snapshot(repo);
    if (!resume && this.work.settings(item.projectId).scripts?.setup) {
      for (const [i,repo] of item.repos.entries()) if (!repo.alias) {
        if(item.cancelRequested)throw new Error('Đã dừng chuẩn bị môi trường.');
        const {done} = await this.work.startJob(item.id,'setup',i);
        const result = await done;
        if(result.status !== 'passed') throw new Error('Lệnh chuẩn bị môi trường thất bại. Xem nhật ký công việc.');
      }
    }
    this.work.changed(item);
  }

  runTeam(thread, folders, goal, { autonomy, attachments, team, resumeItem, feedback }) {
    const id = resumeItem?.id || randomUUID();
    const msg = {
      id: randomUUID(), role: 'assistant', kind: 'pipeline', pipelineId: id, goal, status: 'running',
      planner: team.planner, executors: team.executors, reviewer: team.reviewer,
      stages: {}, tasks: [], runs: [], ts: Date.now(), workItemId: this.work ? id : null,
    };
    thread.messages.push(msg);
    this.pipelines.set(id, { threadId: thread.id, msg });
    this.bus.publishMessage(thread.id, msg);
    this.publishThreads();
    let item;
    const step = (stage, data = {}) => {
      if (['plan', 'execute', 'review'].includes(stage) && data.status) msg.stages[stage] = data.status;
      if (stage === 'start') msg.isGit = data.isGit;
      if (stage === 'plan' && data.tasks) msg.tasks = data.tasks.map((t) => ({ ...t, status: t.status || 'pending' }));
      if (stage === 'task') msg.tasks[data.index] = { ...msg.tasks[data.index], status: data.status, agent: data.agent };
      if (stage === 'review' && data.review) { msg.review = data.review; msg.approved = data.approved; }
      if (stage === 'verify') msg.verification = data;
      if (stage === 'finished') { msg.status = data.status || (data.approved ? 'done' : 'needs_changes'); msg.verification=data.verification; }
      if (stage === 'error') { msg.status = 'failed'; msg.error = data.message; }
      if (stage === 'cancelled') msg.status = 'stopped';
      if (item) {
        item.tasks = msg.tasks; item.stages = msg.stages; item.review = msg.review; item.verification = msg.verification;
        item.status = msg.status; item.error = msg.error; this.work.changed(item);
      }
      this.bus.publishMessage(thread.id, msg);
    };
    (async () => {
      try {
        if (this.work) {
          item = await this.work.prepare({id,projectId:thread.projectId,threadId:thread.id,goal,mode:team.workspaceMode,reuseId:resumeItem?.id});
          msg.workspaceMode=item.mode;
          item.team = team; item.autonomy = autonomy; item.attachments = attachments;
          await this.prepareWork(item,!!resumeItem);
          if(item.cancelRequested || msg.status==='stopped'){step('cancelled');return;}
        }
        const verify = item && this.work.settings(item.projectId).scripts?.test ? async () => {
          for (const [i,repo] of item.repos.entries()) if (!repo.alias) {
            const {done}=await this.work.startJob(id,'test',i); const job=await done;
            if(job.status !== 'passed') return {status:'failed',command:job.command,code:job.code};
          }
          return this.work.verification(id);
        } : null;
        await this.orchestrator.runPipeline(goal, { id, cwd: item?.cwd || folders.cwd, contextRoot: folders.cwd, extraDirs: item?.extraDirs || folders.extraDirs, artifacts:item?.artifacts, attachments, ...team, autonomy, verify, validateVerification:verify?()=>this.work.verification(id):null, resume:!!resumeItem,feedback,
          accounts: Object.fromEntries([team.planner,...(team.executors || []),team.reviewer].map(a=>[a,this.accounts?.resolve(a,thread.accounts?.[a]) || 'default'])),
        }, step);
        if (item && feedback) {
          item.comments.forEach(c=>{if(c.status==='sent')c.status=msg.status==='done'?'addressed':'open';});this.work.changed(item);
        }
      } catch(e) { if(msg.status==='stopped')step('cancelled');else step('error',{message:e.message}); }
    })()
      .finally(() => {
        if (msg.status === 'running') msg.status = 'failed';
        msg.doneAt = Date.now();
        this.pipelines.delete(id);
        for (const [runId, o] of this.runs) if (o.parent === msg) this.runs.delete(runId);
        this.bus.publishMessage(thread.id, msg);
        this.publishThreads();
        this.drain(thread.id);
        if(item) {item.status=msg.status;this.work.changed(item);this.work.release(item.id);}
      });
    return { ok: true };
  }

  async retryWork(id, feedback = false) {
    const item=this.work.get(id), thread=this.store.thread(item.threadId);
    if(!thread)throw new Error('Cuộc trò chuyện gốc không còn tồn tại');
    if(this.isBusy(thread.id))throw new Error('Cuộc trò chuyện đang chạy');
    if(!['done','needs_changes','failed','stopped','interrupted'].includes(item.status))throw new Error('Tác vụ chưa thể tiếp tục');
    const folders=this.foldersFor(thread);
    const comments=item.comments.filter(c=>c.status==='open');
    if(feedback && !comments.length)throw new Error('Chưa có góp ý mới');
    if(item.team) {
      const failedChecks=Object.values(item.jobs || {}).filter(j=>j.kind==='test' && j.status==='failed').map(j=>`${j.command}\nExit ${j.code}\n${j.log?.slice(-6000) || ''}`).join('\n');
      const prompt=feedback?comments.map(c=>`${item.repos[c.repoIndex].cwd}/${c.file}:${c.line} (${c.side}) — ${c.text}`).join('\n'):
        item.status==='needs_changes'?`Address the reviewer findings, then rerun relevant checks:\n${item.review || ''}`:
        item.verification?.status==='failed'?`Fix the failing app-run checks without weakening their assertions:\n${failedChecks}\n${item.review || ''}`:'';
      const result=this.runTeam(thread,folders,item.goal,{autonomy:item.autonomy,attachments:item.attachments,team:item.team,resumeItem:item,feedback:prompt});
      if(feedback) {comments.forEach(c=>c.status='sent');this.work.changed(item);}
      return result;
    }
    const prompt=feedback?`Address these review comments, preserving unrelated changes:\n${comments.map(c=>`${item.repos[c.repoIndex].cwd}/${c.file}:${c.line} (${c.side}): ${c.text}`).join('\n')}`:item.goal;
    const result=await this.send({threadId:thread.id,text:prompt,workItemId:id,...item.single});
    if(feedback){comments.forEach(c=>c.status='sent');this.work.changed(item);}return result;
  }

  async reject(threadId, workItemId) {
    if (workItemId && this.work) {
      const item=this.work.get(workItemId);
      if(item.threadId!==threadId)throw new Error('Tác vụ không thuộc cuộc trò chuyện này');
      await this.work.discard(workItemId);return {ok:true,message:'Đã cất bản riêng. File gốc không bị thay đổi; bản làm việc vẫn được giữ.'};
    }
    const thread = this.store.thread(threadId);
    return this.orchestrator.rejectChanges(this.foldersFor(thread).cwd);
  }
}

module.exports = { ChatService };
