// Minimal Agent Client Protocol (ACP) client over stdio JSON-RPC.
// Used for Antigravity CLI (`agy acp`): gives SuperCha real permission requests
// (session/request_permission) instead of guessing from stdout.
const spawn = require('cross-spawn');

/** Map an ACP tool call to SuperCha's risk classes. */
function acpRisk(toolCall, classify) {
  const kind = toolCall?.kind;
  // SuperCha's own update_plan tool (reached through the agent's MCP bridge) never needs approval.
  if (/update_plan/i.test(JSON.stringify([toolCall?.name, toolCall?.title, toolCall?.rawInput ?? toolCall?.args]))
    && /supercha/i.test(JSON.stringify([toolCall?.title, toolCall?.rawInput ?? toolCall?.args, toolCall?.name]))) return 'read';
  if (kind === 'execute') return classify('Bash', { command: commandOf(toolCall) });
  if (kind === 'edit' || kind === 'delete' || kind === 'move') return 'edit';
  if (kind === 'read' || kind === 'search' || kind === 'think') return 'read';
  return 'other';
}

function commandOf(tc) {
  const i = tc?.rawInput ?? tc?.args ?? {};
  return i.CommandLine ?? i.command ?? tc?.title ?? '';
}

function contentText(c) {
  if (!c) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(contentText).filter(Boolean).join('\n');
  if (c.type === 'image' && c.data) return `![Image](data:${c.mimeType || 'image/png'};base64,${c.data})`;
  if (c.type === 'text') return c.text ?? '';
  if (c.type === 'content') return contentText(c.content);
  if (c.type === 'diff') return `--- ${c.path}\n${c.newText ?? ''}`;
  return '';
}

/** Translate one session/update into unified events. */
function mapUpdate(u) {
  switch (u?.sessionUpdate) {
    case 'agent_message_chunk': return [{ kind: 'text', text: contentText(u.content), delta: true }];
    case 'agent_thought_chunk': return [{ kind: 'thought', text: contentText(u.content), delta: true }];
    case 'tool_call': {
      const out = [{ kind: 'tool_call', id: u.toolCallId, tool: u.name ?? u.kind ?? 'tool', input: u.rawInput ?? u.args ?? { title: u.title } }];
      if (u.status === 'failed' || u.status === 'completed') out.push(toolResult(u));
      return out;
    }
    case 'tool_call_update':
      return u.status === 'completed' || u.status === 'failed' ? [toolResult(u)] : [];
    case 'plan':
      // ACP's own plan updates feed the same progress checklist as update_plan.
      return [{ kind: 'plan', steps: (u.entries ?? []).map((e) => ({ title: e.content, status: e.status === 'completed' ? 'completed' : e.status === 'in_progress' ? 'in_progress' : 'pending' })).filter((s) => s.title) }];
    default: return [];
  }
}

function toolResult(u) {
  const raw = u.rawOutput;
  const output = typeof raw === 'string' ? raw : raw != null ? JSON.stringify(raw) : contentText(u.content);
  return { kind: 'tool_result', id: u.toolCallId, output, isError: u.status === 'failed' };
}

/**
 * Run one prompt through an ACP agent process.
 * opts: { command, args, cwd, env, prompt, sessionId, mcpServers, emit, onPermission, autonomy, classify }
 * onPermission({ tool, input, risk, title }) -> Promise<'allow'|'deny'>
 * Returns { handle: { cancel() }, done: Promise<{ ok, code, text, sessionId }> }
 */
function runAcp(opts) {
  const { command, args, cwd, env, prompt, emit, onPermission, classify } = opts;
  const child = spawn(command, args, { cwd, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  let nextId = 0;
  const pending = new Map();
  let buf = '';
  let text = '';
  let sessionId = opts.sessionId ?? null;
  let replaying = false; // ignore history replayed by session/load
  const stderrTail = [];

  const send = (m) => { try { child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n'); } catch { /* closed */ } };
  const call = (method, params) => new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    send({ id, method, params });
  });

  const onMessage = async (m) => {
    if (m.id != null && !m.method) {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
      else p.resolve(m.result);
      return;
    }
    if (m.method === 'session/update') {
      if (replaying) return;
      for (const ev of mapUpdate(m.params?.update)) {
        if (ev.kind === 'text') text += ev.text;
        emit(ev);
      }
      return;
    }
    if (m.method === 'session/request_permission') {
      const tc = m.params?.toolCall ?? {};
      const options = m.params?.options ?? [];
      const risk = acpRisk(tc, classify);
      let decision = 'deny';
      try {
        decision = await onPermission({ tool: tc.name ?? tc.kind ?? 'tool', input: tc.rawInput ?? tc.args ?? { title: tc.title }, risk, title: tc.title });
      } catch { decision = 'deny'; }
      const want = decision === 'allow' ? ['allow_once', 'allow_always'] : ['reject_once', 'reject_always'];
      const opt = options.find((o) => o.kind === want[0]) ?? options.find((o) => o.kind === want[1]);
      send({ id: m.id, result: opt ? { outcome: { outcome: 'selected', optionId: opt.optionId } } : { outcome: { outcome: 'cancelled' } } });
      return;
    }
    // Client-side capabilities we did not advertise (fs, terminal): refuse politely.
    if (m.id != null) send({ id: m.id, error: { code: -32601, message: `SuperCha does not implement ${m.method}` } });
  };

  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      emit({ kind: 'raw-line', stream: 'stdout', text: line.length > 2000 ? line.slice(0, 2000) + '…' : line });
      let msg;
      try { msg = JSON.parse(line); } catch { continue; }
      onMessage(msg);
    }
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (d) => {
    for (const line of String(d).split(/\r?\n/)) {
      if (!line.trim()) continue;
      emit({ kind: 'raw-line', stream: 'stderr', text: line });
      stderrTail.push(line); if (stderrTail.length > 8) stderrTail.shift();
    }
  });

  const exited = new Promise((resolve) => {
    child.on('error', (err) => resolve({ code: -1, err }));
    child.on('close', (code) => resolve({ code }));
  });

  const done = (async () => {
    const work = (async () => {
      const init = await call('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'SuperCha', version: '0.1.0' },
      });
      const caps = init?.agentCapabilities ?? {};
      const mcpServers = Object.entries(opts.mcpServers ?? {})
        .filter(([, s]) => s.command)
        .map(([name, s]) => ({ name, command: s.command, args: s.args ?? [], env: Object.entries(s.env ?? {}).map(([k, v]) => ({ name: k, value: String(v) })) }));

      // Antigravity takes extra system instructions via _meta (advertised in initialize).
      const _meta = opts.systemAppend && (caps._meta ?? init?._meta)?.antigravity?.systemPrompt?.append
        ? { antigravity: { systemPrompt: { append: opts.systemAppend } } } : undefined;
      let resumed = false;
      if (sessionId) {
        try {
          if (caps.sessionCapabilities?.resume) await call('session/resume', { sessionId, cwd, mcpServers, _meta });
          else if (caps.loadSession) { replaying = true; await call('session/load', { sessionId, cwd, mcpServers, _meta }); }
          resumed = true;
        } catch { /* fall through to a new session */ }
        replaying = false;
      }
      if (!resumed) {
        const s = await call('session/new', { cwd, mcpServers, _meta });
        sessionId = s.sessionId;
      }
      if (opts.model) {
        try { await call('session/set_model', { sessionId, modelId: opts.model }); }
        catch (err) { emit({ kind: 'error', text: `Không đổi được model sang ${opts.model}: ${err.message}` }); }
      }
      emit({ kind: 'session', sessionId, model: opts.model || undefined });
      const { toBase64 } = require('../core/attachments.cjs');
      const turnPrompt = opts.systemAppend && !_meta ? `${opts.systemAppend}\n\n---\n# Current task\n${prompt}` : prompt;
      const blocks = [{ type: 'text', text: turnPrompt }, ...(opts.images ?? []).map((im) => ({ type: 'image', mimeType: im.mime, data: toBase64(im) }))];
      const r = await call('session/prompt', { sessionId, prompt: blocks });
      const ok = r?.stopReason === 'end_turn' || r?.stopReason === 'max_turn_requests';
      emit({ kind: 'result', ok, text: '', stopReason: r?.stopReason, usage: r?.usage });
      return { ok };
    })();

    const outcome = await Promise.race([work.then((v) => ({ ...v, finished: true }), (err) => ({ ok: false, err })), exited.then((e) => ({ ok: false, exited: e }))]);
    if (outcome.err) emit({ kind: 'error', text: outcome.err.message });
    if (outcome.exited) {
      const hint = outcome.exited.err?.code === 'ENOENT' ? ` — is "${command}" installed and on PATH?` : '';
      emit({ kind: 'error', text: (outcome.exited.err?.message ?? `${command} exited (${outcome.exited.code})`) + hint + (stderrTail.length ? '\n' + stderrTail.slice(-4).join('\n') : '') });
    }
    try { child.stdin.end(); } catch { /* ignore */ }
    child.kill();
    for (const p of pending.values()) p.reject(new Error('closed'));
    return { ok: !!outcome.ok, code: outcome.exited?.code ?? 0, text, sessionId };
  })();

  return {
    child,
    cancel() {
      if (sessionId) send({ method: 'session/cancel', params: { sessionId } });
    },
    done,
  };
}

module.exports = { runAcp, mapUpdate, acpRisk };
