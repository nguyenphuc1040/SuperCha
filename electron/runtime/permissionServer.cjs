// Local HTTP bridge between Claude Code's PreToolUse hook and the SuperCha UI.
// The hook script (hooks/permission-hook.cjs) POSTs the tool call here and
// blocks until the user clicks Allow / Deny in the app.
const http = require('node:http');
const { randomUUID, randomBytes } = require('node:crypto');

const READ_ONLY_TOOLS = new Set(['Read', 'Glob', 'Grep', 'LS', 'TodoWrite', 'Task', 'WebSearch', 'NotebookRead', 'BashOutput', 'ToolSearch']);
const EDIT_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit']);
const DANGER = [
  /\brm\s+(-\w*[rf]\w*\s+)/i, /\bRemove-Item\b.*-Recurse/i, /\bdel\s+\/[sq]/i, /\brmdir\b/i,
  /\bgit\s+push\b/i, /\bgit\s+reset\s+--hard/i, /\bgit\s+clean\b/i, /--force\b/i,
  /\bnpm\s+publish\b/i, /\bcurl\b.*\|\s*(sh|bash)/i, /\bformat\b\s+[a-z]:/i, /\bshutdown\b/i,
];

/** SuperCha's own progress tool never needs approval. */
const isProgressTool = (name) => /(^|[_/])supercha[_/]+update_plan$/i.test(String(name ?? '')) || String(name ?? '') === 'update_plan';

function classify(tool, input) {
  if (READ_ONLY_TOOLS.has(tool) || isProgressTool(tool) || /^mcp__supercha_pipelines__(project_get_context|analytics_get_report|pipeline_list|pipeline_status|setup_get_capabilities|setup_list_changes|setup_get_change|store_get_listing|iap_list_products|iap_convert_region_prices|remote_config_get|admob_list_ad_units)$/.test(tool)) return 'read';
  if (EDIT_TOOLS.has(tool)) return 'edit';
  if (tool === 'Bash' || tool === 'PowerShell') {
    const cmd = String(input?.command ?? '');
    return DANGER.some((re) => re.test(cmd)) ? 'danger' : 'exec';
  }
  return 'other';
}

class PermissionServer {
  /** @param {(req) => void} onRequest  called with a pending request; resolve via decide() */
  constructor(onRequest) {
    this.onRequest = onRequest;
    this.pending = new Map(); // id -> { res, timer }
    this.token = randomBytes(16).toString('hex');
    this.port = 0;
    this.policy = { autoAllowEdits: false, autoAllowExec: false };
    this.runAutonomy = new Map(); // runId -> 'ask' | 'edits' | 'full'
  }

  listen() {
    this.server = http.createServer((req, res) => this.handle(req, res));
    return new Promise((resolve) => this.server.listen(0, '127.0.0.1', () => {
      this.port = this.server.address().port;
      resolve(this.port);
    }));
  }

  handle(req, res) {
    if (req.method !== 'POST' || req.url !== '/permission' || req.headers['x-supercha-token'] !== this.token) {
      res.writeHead(403).end();
      return;
    }
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 1e6) req.destroy(); });
    req.on('end', () => {
      let payload;
      try { payload = JSON.parse(body); } catch { res.writeHead(400).end(); return; }
      const { runId, agentName, hook } = payload;
      const tool = hook?.tool_name ?? 'unknown';
      const input = hook?.tool_input ?? {};
      const risk = classify(tool, input);

      const reply = (decision, reason) => res.writeHead(200, { 'content-type': 'application/json' })
        .end(JSON.stringify({ decision, reason }));

      // The setup service enforces its own desktop-approved digest before any provider write.
      if (tool === 'mcp__supercha_pipelines__setup_apply_change') return reply('allow', 'SuperCha setup service checks the approved preview before writing');
      // Headless Claude denies MCP tools that are not allowed explicitly: allow our progress tool.
      if (isProgressTool(tool)) return reply('allow', 'SuperCha progress tool');
      const auto = this.autoDecision(runId, risk);
      if (auto) return reply(auto.decision, auto.reason);

      const id = this.enqueue({ runId, agentName, tool, input, risk, cwd: hook?.cwd }, reply);
      // Hook process died (run cancelled / CLI timed out): drop the request from the UI.
      res.on('close', () => { if (!res.writableEnded && this.pending.has(id)) { this.cancel(id); this.onCancel?.(id); } });
    });
  }

  /** Policy shortcut; null means "ask the user". 'passthrough' lets the CLI apply its own rules. */
  autoDecision(runId, risk) {
    const autonomy = this.runAutonomy.get(runId) ?? 'ask';
    if (risk === 'read') return { decision: 'passthrough', reason: 'read-only' };
    if (autonomy === 'full') return { decision: 'passthrough', reason: 'full autonomy' };
    if (risk === 'edit' && (autonomy === 'edits' || this.policy.autoAllowEdits)) return { decision: 'allow', reason: 'edits auto-approved' };
    if (risk === 'exec' && this.policy.autoAllowExec) return { decision: 'allow', reason: 'commands auto-approved' };
    return null;
  }

  enqueue(req, reply) {
    const id = randomUUID();
    const timer = setTimeout(() => this.decide(id, 'deny', 'No answer within 10 minutes'), 10 * 60 * 1000);
    this.pending.set(id, { reply, timer, runId: req.runId });
    this.onRequest({ id, ...req });
    return id;
  }

  /** In-process permission request (ACP agents). Resolves to 'allow' | 'deny'. */
  ask(req) {
    const auto = this.autoDecision(req.runId, req.risk);
    if (auto) return Promise.resolve(auto.decision === 'deny' ? 'deny' : 'allow');
    return new Promise((resolve) => this.enqueue(req, (decision) => resolve(decision === 'allow' ? 'allow' : 'deny')));
  }

  /** Drop the pending prompts of one run (its process ended). */
  cancelRun(runId) {
    for (const [id, p] of [...this.pending]) {
      if (p.runId === runId) { this.decide(id, 'deny', 'Run ended'); this.onCancel?.(id); }
    }
  }

  decide(id, decision, reason) {
    const p = this.pending.get(id);
    if (!p) return false;
    clearTimeout(p.timer);
    this.pending.delete(id);
    p.reply(decision, reason ?? (decision === 'allow' ? 'Approved in SuperCha' : 'Denied in SuperCha'));
    return true;
  }

  cancel(id) {
    const p = this.pending.get(id);
    if (p) { clearTimeout(p.timer); this.pending.delete(id); }
  }

  denyAll() {
    for (const id of [...this.pending.keys()]) this.decide(id, 'deny', 'Run cancelled');
  }

  close() { this.denyAll(); this.server?.close(); }
}

module.exports = { PermissionServer, classify, isProgressTool };
