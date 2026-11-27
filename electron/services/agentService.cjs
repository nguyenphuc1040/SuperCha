// Everything about the CLIs themselves: availability, accounts, models, quota,
// and running install / update / login / logout inside the app.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { shell } = require('electron');
const { AGENTS } = require('../agents/index.cjs');
const { which, killTree } = require('../core/exec.cjs');

const MAX_LOG = 400; // lines kept per task

class AgentService {
  constructor({ store, bus }) {
    this.store = store;
    this.bus = bus;
    this.models = new Map(); // agent -> model list
    this.tasks = new Map();  // taskId -> { child, agent, action, log, done, code }
  }

  isEnabled(agent) { return this.store.data.prefs?.cliEnabled?.[agent] !== false; }

  assertEnabled(agent) {
    if (!this.isEnabled(agent)) throw new Error('CLI disabled in Settings: ' + agent);
  }

  setEnabled(agent, enabled) {
    if (!Object.hasOwn(AGENTS, agent) || typeof enabled !== 'boolean') throw new Error('Invalid CLI setting');
    this.store.data.prefs.cliEnabled = { ...this.store.data.prefs.cliEnabled, [agent]: enabled };
    this.store.save();
    return enabled;
  }

  /** What the UI needs to know about each CLI. */
  async list() {
    return Promise.all(Object.entries(AGENTS).map(async ([name, a]) => ({
      name, enabled: this.isEnabled(name), label: a.label, approvalUi: a.supportsApprovalUi, hasQuota: !!a.fetchQuota, path: await which(a.command),
      setup: Object.fromEntries(Object.entries(a.setup ?? {}).map(([k, v]) => [k, { label: v.label, command: v.command, url: v.url }])),
    })));
  }

  /** The CLI's own models plus any model names the user typed in ("Model khác…"). */
  async listModels(agent, refresh = false) {
    this.assertEnabled(agent);
    if (refresh || !this.models.has(agent)) {
      const a = AGENTS[agent];
      this.models.set(agent, a?.listModels ? await a.listModels() : [{ id: '', name: 'Mặc định' }]);
    }
    const builtIn = this.models.get(agent);
    // Custom names get the effort levels of the CLI's default entry.
    const efforts = builtIn[0]?.efforts;
    const custom = (this.store.data.prefs.customModels?.[agent] ?? [])
      .filter((id) => !builtIn.some((m) => m.id === id))
      .map((id) => ({ id, name: id, desc: 'Model bạn tự thêm', custom: true, ...(efforts ? { efforts } : {}) }));
    return [...builtIn, ...custom];
  }

  addCustomModel(agent, id) {
    const name = String(id ?? '').trim();
    if (!/^[\w.:/@-]{2,80}$/.test(name)) throw new Error('Tên model chỉ gồm chữ, số và . - _ : / @');
    const prefs = this.store.data.prefs;
    prefs.customModels = { ...(prefs.customModels ?? {}) };
    prefs.customModels[agent] = [...new Set([...(prefs.customModels[agent] ?? []), name])];
    this.store.save();
    return this.listModels(agent);
  }

  removeCustomModel(agent, id) {
    const prefs = this.store.data.prefs;
    if (prefs.customModels?.[agent]) prefs.customModels[agent] = prefs.customModels[agent].filter((x) => x !== id);
    this.store.save();
    return this.listModels(agent);
  }

  /** Model + effort as picked in the UI -> what the CLI takes (agy folds effort into the model id). */
  resolveModel(agent, model, effort) {
    const a = AGENTS[agent];
    // Custom agy names may already include an effort suffix; resolveModel leaves unknown names untouched.
    if (a?.resolveModel) return { model: a.resolveModel(this.models.get(agent), model, effort), effort: '' };
    return { model, effort };
  }

  async refreshQuota(agent) {
    this.assertEnabled(agent);
    const a = AGENTS[agent];
    if (!a?.fetchQuota) throw new Error('CLI này không cung cấp hạn mức');
    const quota = await a.fetchQuota();
    this.setQuota(agent, quota);
    return quota;
  }

  setQuota(agent, quota) {
    this.store.data.quota[agent] = quota;
    this.store.save();
    this.bus.send('quota', { agent, quota });
  }

  /** Installed? version? signed in as whom? */
  async status(agent) {
    const a = AGENTS[agent];
    if (!a) throw new Error('Unknown CLI');
    if (!this.isEnabled(agent)) return { name: agent, enabled: false };
    const where = await which(a.command);
    const running = [...this.tasks.entries()].find(([, t]) => t.agent === agent && !t.done);
    const base = { name: agent, installed: !!where, path: where, task: running ? this.taskView(running[0]) : null };
    if (!where) return base;
    try { return { ...base, ...(await a.status?.()) }; }
    catch (e) { return { ...base, error: e.message }; }
  }

  // ---------------------------------------------------------------- setup tasks
  /**
   * Run install / update / login / logout. Commands run inside the app (hidden PowerShell)
   * with their output streamed to the UI; interactive prompts get answers via taskInput().
   * Download-only steps (url) open the browser instead.
   */
  async action(agent, action) {
    this.assertEnabled(agent);
    const step = AGENTS[agent]?.setup?.[action];
    if (!step) throw new Error('Không có thao tác này');
    if (step.url) { await shell.openExternal(step.url); return { opened: step.url }; }
    for (const t of this.tasks.values()) if (t.agent === agent && !t.done) throw new Error('Đang có một thao tác khác cho CLI này');

    const id = randomUUID();
    const child = cp.spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', step.command], {
      cwd: os.homedir(), windowsHide: true, env: { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0', CI: '' },
    });
    const task = { id, child, agent, action, label: step.label, command: step.command, log: [], done: false, code: null, startedAt: Date.now() };
    this.tasks.set(id, task);

    const push = (text, stream) => {
      for (const line of text.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').split(/\r?\n/)) {
        if (!line.trim()) continue;
        task.log.push({ stream, line });
        if (task.log.length > MAX_LOG) task.log.shift();
        // Login flows print a URL: open it so the user does not have to copy it.
        const url = line.match(/https:\/\/\S+/)?.[0];
        if (url && action === 'login' && !task.openedUrl && /oauth|login|auth|authorize|device/i.test(url)) {
          task.openedUrl = url;
        }
      }
      this.bus.send('cli:task', this.taskView(id));
    };
    child.stdout.on('data', (d) => push(String(d), 'out'));
    child.stderr.on('data', (d) => push(String(d), 'err'));
    child.on('error', (err) => { push(err.message, 'err'); finish(-1); });
    child.on('close', (code) => finish(code));
    const finish = (code) => {
      if (task.done) return;
      task.done = true;
      task.code = code;
      task.endedAt = Date.now();
      this.bus.send('cli:task', this.taskView(id));
    };
    this.bus.send('cli:task', this.taskView(id));
    return this.taskView(id);
  }

  taskView(id) {
    const t = this.tasks.get(id);
    if (!t) return null;
    return { id, agent: t.agent, action: t.action, label: t.label, command: t.command, log: t.log, done: t.done, code: t.code, url: t.openedUrl ?? null, startedAt: t.startedAt };
  }

  /** Type a line into a running task (e.g. the code a login page shows). */
  taskInput(id, text) {
    const t = this.tasks.get(id);
    if (!t || t.done) throw new Error('Thao tác đã kết thúc');
    t.child.stdin.write(`${text}\n`);
    t.log.push({ stream: 'in', line: '› (đã gửi)' });
    this.bus.send('cli:task', this.taskView(id));
    return true;
  }

  taskCancel(id) {
    const t = this.tasks.get(id);
    if (!t || t.done) return false;
    killTree(t.child);
    return true;
  }

  cancelAll() { for (const id of this.tasks.keys()) this.taskCancel(id); }

  /** Warm caches at startup. Antigravity's /usage is answered locally, so reading it is free. */
  warmUp() {
    for (const name of Object.keys(AGENTS)) if (this.isEnabled(name)) this.listModels(name).catch(() => {});
    // Usage that can be read for free (Antigravity /usage, Codex app-server) is loaded right away.
    for (const [name, a] of Object.entries(AGENTS)) {
      if (this.isEnabled(name) && a.freeQuota) which(a.command).then((p) => p && setTimeout(() => this.refreshQuota(name).catch(() => {}), 1500));
    }
  }
}

module.exports = { AgentService };
