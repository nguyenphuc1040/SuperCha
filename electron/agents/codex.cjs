// OpenAI Codex CLI adapter: `codex exec --json -`, prompt on stdin.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execCapture } = require('../core/exec.cjs');

const DEFAULT_EFFORTS = ['low', 'medium', 'high'];

/**
 * Ask `codex app-server` (the JSON-RPC server Codex Desktop uses) a few read-only questions.
 * No model call, no quota used. Returns { [method]: result | { error } }.
 */
function appServer(methods, { timeout = 30000, env = {} } = {}) {
  const spawn = require('cross-spawn');
  return new Promise((resolve, reject) => {
    let child;
    try { child = spawn('codex', ['app-server'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: { ...process.env, ...env } }); }
    catch (err) { reject(err); return; }
    const results = {};
    const pending = new Map();
    let buf = '';
    let nextId = 0;
    const timer = setTimeout(() => { child.kill(); reject(new Error('codex app-server không phản hồi')); }, timeout);
    const send = (msg) => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
    const call = (method, params) => new Promise((r) => { const id = ++nextId; pending.set(id, r); send({ id, method, params }); });
    child.on('error', (err) => { clearTimeout(timer); reject(err); });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (d) => {
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 1);
        let m; try { m = JSON.parse(line); } catch { continue; }
        if (m.id != null && !m.method && pending.has(m.id)) { pending.get(m.id)(m.error ? { error: m.error.message } : m.result); pending.delete(m.id); }
      }
    });
    (async () => {
      await call('initialize', { clientInfo: { name: 'supercha', title: 'SuperCha', version: '0.1.0' } });
      send({ method: 'initialized' });
      for (const [method, params] of methods) results[method] = await call(method, params);
      clearTimeout(timer);
      child.kill();
      resolve(results);
    })().catch((err) => { clearTimeout(timer); child.kill(); reject(err); });
  });
}

/**
 * Images Codex generated in a session (its image tool writes to ~/.codex/generated_images/<session>/).
 * Returned when created between `since` and `until`, so each answer gets its own images even if
 * Codex failed to copy them into the project.
 */
function generatedImages(sessionId, since, until = Infinity, env = {}) {
  if (!sessionId) return [];
  const dir = path.join(env.CODEX_HOME || process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'generated_images', sessionId);
  let files;
  try { files = fs.readdirSync(dir); } catch { return []; }
  return files.filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f)).map((f) => path.join(dir, f))
    .map((p) => ({ p, t: fs.statSync(p).mtimeMs })).filter(({ t }) => t >= since - 2000 && t <= until)
    .sort((a, b) => a.t - b.t).map(({ p }) => p);
}

/** "300" minutes -> "5 giờ", "10080" -> "7 ngày" (the UI translates these). */
const windowName = (mins) => (mins % 1440 === 0 ? `${mins / 1440} ngày` : `${Math.round(mins / 60)} giờ`);

/** app-server rateLimits -> SuperCha quota shape. */
function codexQuota(rl) {
  const toBucket = (w) => w && ({
    name: windowName(w.windowDurationMins),
    remaining: Math.max(0, 1 - (w.usedPercent ?? 0) / 100),
    resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null,
  });
  const groups = Object.values(rl?.rateLimitsByLimitId ?? { codex: rl?.rateLimits }).filter(Boolean).map((l) => ({
    name: l.limitName ?? 'Codex',
    buckets: [toBucket(l.primary), toBucket(l.secondary)].filter(Boolean),
  })).filter((g) => g.buckets.length);
  if (!groups.length) throw new Error('Codex không trả về thông tin hạn mức');
  return { groups, checkedAt: Date.now() };
}

/**
 * Codex keeps the model catalog it fetched from OpenAI in ~/.codex/models_cache.json
 * (written once the CLI is installed and signed in). Read it rather than hardcoding
 * names that change every few weeks. The format has varied between versions, so parse loosely.
 */
function readModelCache(file = path.join(process.env.CODEX_HOME || path.join(os.homedir(), '.codex'), 'models_cache.json')) {
  let raw;
  try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return []; }
  const list = Array.isArray(raw) ? raw : raw.models ?? raw.data ?? raw.items ?? [];
  return list.filter((m) => m && (m.slug || m.id || m.model) && m.visibility !== 'hide' && m.hidden !== true).map((m) => {
    const id = m.slug ?? m.id ?? m.model;
    const efforts = (m.supported_reasoning_levels ?? m.supported_reasoning_efforts ?? m.reasoning_efforts ?? [])
      .map((x) => (typeof x === 'string' ? x : x.effort ?? x.level)).filter(Boolean);
    return { id, name: m.display_name ?? m.displayName ?? m.name ?? id, desc: m.description ?? undefined, efforts: efforts.length ? efforts : DEFAULT_EFFORTS };
  });
}
const { safeJson, shortJson, contentToText } = require('./util.cjs');

// Config warnings (e.g. an outdated key in ~/.codex/config.toml) are not failures.
const warningOrError = (text) => (/ignoring .*configuration setting|is ignored|deprecated/i.test(text) ? { kind: 'raw', text } : { kind: 'error', text });

/** `codex exec --json` emits thread/turn/item events. */
function parseCodex(line) {
  const ev = safeJson(line);
  if (!ev) return line.trim() ? [{ kind: 'raw', text: line }] : [];
  const out = [];
  if (ev.type === 'thread.started') out.push({ kind: 'session', sessionId: ev.thread_id });
  else if (ev.type === 'item.started' || ev.type === 'item.updated' || ev.type === 'item.completed') {
    const it = ev.item ?? {};
    const done = ev.type === 'item.completed';
    switch (it.type) {
      case 'agent_message': if (done) out.push({ kind: 'text', text: it.text ?? '' }); break;
      case 'reasoning': if (done) out.push({ kind: 'thought', text: it.text ?? '' }); break;
      case 'command_execution':
        if (!done) out.push({ kind: 'tool_call', id: it.id, tool: 'shell', input: { command: it.command } });
        else out.push({ kind: 'tool_result', id: it.id, output: it.aggregated_output ?? '', isError: it.exit_code ? it.exit_code !== 0 : false });
        break;
      case 'file_change':
        if (done) out.push({ kind: 'tool_call', id: it.id, tool: 'file_change', input: it.changes });
        break;
      case 'mcp_tool_call':
        if (!done) out.push({ kind: 'tool_call', id: it.id, tool: `${it.server}/${it.tool}`, input: it.arguments });
        else out.push({ kind: 'tool_result', id: it.id, output: contentToText(it.result?.content ?? it.result), isError: it.status === 'failed' });
        break;
      case 'error': out.push(warningOrError(it.message ?? '')); break;
      // Codex's own plan tool: { items: [{ text, completed }] } (started / updated / completed).
      case 'todo_list': out.push({ kind: 'plan', steps: (it.items ?? []).map((x, i, all) => ({ title: x.text, status: x.completed ? 'completed' : all.findIndex((y) => !y.completed) === i ? 'in_progress' : 'pending' })).filter((s) => s.title) }); break;
      default: break;
    }
  } else if (ev.type === 'turn.completed') out.push({ kind: 'result', ok: true, text: '', usage: ev.usage });
  else if (ev.type === 'turn.failed' || ev.type === 'error') out.push(warningOrError(ev.error?.message ?? ev.message ?? shortJson(ev)));
  return out;
}

module.exports = {
  name: 'codex',
  label: 'Codex CLI',
  command: 'codex',
  strengths: 'fast implementation, running tests',
  supportsApprovalUi: false,
  // No system-prompt flag: versioned context is prepended when new or changed.
  contextMode: 'prepend',
  freeQuota: true, // app-server answers rate limits without a model call
  ownRuleFiles: ['AGENTS.md'],

  /**
   * New turn:    codex exec [OPTIONS] -
   * Continue:    codex exec resume [OPTIONS] <SESSION_ID> -
   * `exec resume` rejects --sandbox / --add-dir, so sandbox and extra folders go through
   * -c config overrides, which both forms accept.
   */
  build(prompt, ctx) {
    const args = ['exec'];
    if (ctx.sessionId) args.push('resume');
    args.push('--json', '--skip-git-repo-check');
    if (ctx.model) args.push('-m', ctx.model);
    if (ctx.effort) args.push('-c', `model_reasoning_effort=${JSON.stringify(ctx.effort)}`);
    if (ctx.autonomy === 'full') args.push('--dangerously-bypass-approvals-and-sandbox');
    else {
      // Headless exec cannot prompt: let it write inside the workspace (and extra folders), sandboxed.
      args.push('-c', 'sandbox_mode="workspace-write"');
      if (ctx.extraDirs?.length) args.push('-c', `sandbox_workspace_write.writable_roots=${JSON.stringify(ctx.extraDirs)}`);
    }
    for (const [name, srv] of Object.entries(ctx.mcpServers ?? {})) {
      if (!srv.command) continue;
      if(['supercha','supercha_pipelines'].includes(name))args.push('-c',`mcp_servers.${name}.enabled=true`,'-c',`mcp_servers.${name}.required=true`,'-c',`mcp_servers.${name}.startup_timeout_sec=30`,'-c',`mcp_servers.${name}.omit_tools_from=[]`);
      args.push('-c', `mcp_servers.${name}.command=${JSON.stringify(srv.command)}`);
      args.push('-c', `mcp_servers.${name}.args=${JSON.stringify(srv.args ?? [])}`);
      for (const [key, value] of Object.entries(srv.env ?? {})) args.push('-c', `mcp_servers.${name}.env.${JSON.stringify(key)}=${JSON.stringify(String(value))}`);
    }
    for (const im of ctx.images ?? []) args.push('-i', im.path); // accepted by exec and exec resume
    if (ctx.sessionId) args.push(ctx.sessionId);
    args.push('-');
    return { command: 'codex', args, stdin: prompt };
  },
  parse: parseCodex,
  listModels: async () => [
    { id: '', name: 'Mặc định', desc: 'Model mặc định trong cấu hình Codex', efforts: DEFAULT_EFFORTS },
    ...readModelCache(),
  ],
  defaultEfforts: DEFAULT_EFFORTS,
  readModelCache,

  setup: {
    install: { label: 'Cài đặt', command: 'npm install -g @openai/codex' },
    update: { label: 'Cập nhật', command: 'npm install -g @openai/codex@latest' },
    login: { label: 'Đăng nhập', command: 'codex login' },
    logout: { label: 'Đăng xuất', command: 'codex logout' },
  },
  // env: the account's config folder (CODEX_HOME), {} for the default account.
  async status(env = {}) {
    const v = await execCapture('codex', ['--version'], { timeout: 30000, env });
    const a = await execCapture('codex', ['login', 'status'], { timeout: 30000, env });
    const line = (a.stdout || a.stderr).trim().split(/\r?\n/).find((l) => /logged|not/i.test(l)) || '';
    const version = v.stdout.trim().split(/\s/).pop() || null;
    if (a.code !== 0) return { version, loggedIn: false, account: null, error: line || null };
    // Signed in: ask app-server who (email, workspace, plan); fall back to the login status line.
    try {
      const acc = (await appServer([['account/read', { refreshToken: false }]], { env }))['account/read']?.account;
      if (acc) {
        return {
          version, loggedIn: true,
          account: acc.email ?? (acc.type === 'apiKey' ? 'API key' : 'Tài khoản ChatGPT'),
          detail: [acc.workspaceName, acc.planType && `gói ${acc.planType}`].filter(Boolean).join(' · ') || null,
        };
      }
    } catch { /* older Codex without app-server */ }
    return { version, loggedIn: true, account: /api key/i.test(line) ? 'API key' : 'Tài khoản ChatGPT' };
  },

  // Rate limits come from app-server (account/rateLimits/read): read-only, no quota used.
  async fetchQuota(env = {}) {
    const r = await appServer([['account/rateLimits/read', undefined]], { env });
    const rl = r['account/rateLimits/read'];
    if (!rl || rl.error) throw new Error(rl?.error ?? 'Codex không trả về thông tin hạn mức');
    return codexQuota(rl);
  },

  generatedImages,
  parseCodex, codexQuota,
};
