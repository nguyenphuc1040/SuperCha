// Spawns agent CLIs as child processes and streams unified events.
const spawn = require('cross-spawn');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const { runAcp } = require('./acpClient.cjs');
const { classify } = require('./permissionServer.cjs');
const { killTree } = require('../core/exec.cjs');

class CliRunner extends EventEmitter {
  constructor() {
    super();
    this.runs = new Map(); // runId -> { child, agentName }
  }

  /**
   * @param {object} opts { agentName, adapter, prompt, ctx, env, runId? }
   * @returns {Promise<{runId, ok, code, text, sessionId}>} resolves when the process exits
   */
  start({ agentName, adapter, prompt, ctx, env = {}, runId = randomUUID(), meta = {}, onPermission }) {
    const { command, args, stdin } = adapter.build(prompt, ctx);
    const emit = (ev) => this.emit('event', { runId, agentName, ts: Date.now(), ...meta, ...ev });
    if (adapter.protocol === 'acp') return this.startAcp({ agentName, command, args, prompt, ctx, env, runId, emit, onPermission });

    emit({ kind: 'status', status: 'running', command: `${command} ${args.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}` });

    let child;
    try {
      child = spawn(command, args, {
        cwd: ctx.cwd,
        env: { ...process.env, ...env, SUPERCHA_RUN_ID: runId, SUPERCHA_AGENT: agentName, FORCE_COLOR: '0', NO_COLOR: '1' },
        windowsHide: true,
      });
    } catch (err) {
      emit({ kind: 'error', text: `Failed to start ${command}: ${err.message}` });
      emit({ kind: 'status', status: 'failed' });
      return Promise.resolve({ runId, ok: false, code: -1, text: '' });
    }
    this.runs.set(runId, { child, agentName });

    let finalText = '';
    let streamedText = '';
    let sessionId = null;
    let ok = null;

    const handleLine = (line) => {
      emit({ kind: 'raw-line', stream: 'stdout', text: line });
      for (const ev of adapter.parse(line)) {
        if (ev.kind === 'session' && ev.sessionId) sessionId = ev.sessionId;
        if (ev.kind === 'text') streamedText += ev.delta ? ev.text : (streamedText ? '\n' : '') + ev.text;
        if (ev.kind === 'result') {
          if (ev.text) finalText = ev.text;
          if (ev.sessionId) sessionId = ev.sessionId;
          ok = ev.ok;
        }
        emit(ev);
      }
    };

    lineSplitter(child.stdout, handleLine);
    const stderrTail = [];
    lineSplitter(child.stderr, (line) => {
      emit({ kind: 'raw-line', stream: 'stderr', text: line });
      if (line.trim()) { stderrTail.push(line); if (stderrTail.length > 12) stderrTail.shift(); }
    });

    if (stdin != null) {
      child.stdin.on('error', () => {});
      child.stdin.end(stdin);
    } else {
      child.stdin.end();
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (code, errMsg) => {
        if (settled) return;
        settled = true;
        this.runs.delete(runId);
        if (errMsg) emit({ kind: 'error', text: errMsg });
        const success = ok ?? code === 0;
        // Surface why a CLI died (auth expired, bad flag, …) instead of failing silently.
        if (!success && !errMsg && !finalText && !streamedText && stderrTail.length) {
          const useful = stderrTail.filter((l) => !/^\s+at\s|^\s*[\]{}]/.test(l)).slice(-4).join('\n');
          emit({ kind: 'error', text: useful || stderrTail.slice(-4).join('\n') });
        }
        if (!success && !errMsg && finalText && ok === false) emit({ kind: 'error', text: finalText });
        emit({ kind: 'status', status: success ? 'done' : 'failed', code });
        resolve({ runId, ok: success, code, text: finalText || streamedText, sessionId });
      };
      child.on('error', (err) => {
        const hint = err.code === 'ENOENT' ? ` — is "${command}" installed and on PATH?` : '';
        finish(-1, `${err.message}${hint}`);
      });
      child.on('close', (code) => finish(code));
    });
  }

  /** Long-lived JSON-RPC agents (ACP), e.g. Antigravity CLI. */
  async startAcp({ agentName, command, args, prompt, ctx, env, runId, emit, onPermission }) {
    emit({ kind: 'status', status: 'running', command: `${command} ${args.join(' ')}  (ACP)` });
    const run = runAcp({
      command, args, cwd: ctx.cwd, prompt, sessionId: ctx.sessionId, model: ctx.model, systemAppend: ctx.systemAppend, images: ctx.images, mcpServers: ctx.mcpServers, emit, classify,
      env: { ...process.env, ...env, SUPERCHA_RUN_ID: runId, SUPERCHA_AGENT: agentName, NO_COLOR: '1' },
      onPermission: onPermission ?? (async () => 'deny'),
    });
    this.runs.set(runId, { child: run.child, acp: run, agentName });
    const res = await run.done;
    this.runs.delete(runId);
    emit({ kind: 'status', status: res.ok ? 'done' : 'failed', code: res.code });
    return { runId, ...res };
  }

  cancel(runId) {
    const r = this.runs.get(runId);
    if (!r) return false;
    if (r.acp) {
      r.acp.cancel(); // polite ACP cancel first, then make sure the process tree is gone
      setTimeout(() => { if (r.child.exitCode == null) killTree(r.child); }, 1500);
    } else {
      killTree(r.child);
    }
    return true;
  }

  cancelAll() {
    for (const id of [...this.runs.keys()]) this.cancel(id);
  }
}

function lineSplitter(stream, onLine) {
  let buf = '';
  stream.setEncoding('utf8');
  stream.on('data', (chunk) => {
    buf += chunk;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      onLine(buf.slice(0, i).replace(/\r$/, ''));
      buf = buf.slice(i + 1);
    }
  });
  stream.on('end', () => { if (buf) onLine(buf); buf = ''; });
}

module.exports = { CliRunner };
