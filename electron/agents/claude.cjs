// Claude Code adapter: `claude -p --output-format stream-json`, prompt on stdin.
const { execCapture } = require('../core/exec.cjs');
const { safeJson, contentToText, lastLine, addDirArgs } = require('./util.cjs');

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'];
const MODELS = [
  { id: '', name: 'Mặc định', desc: 'Model mặc định của Claude Code', efforts: EFFORTS },
  { id: 'claude-fable-5-2', name: 'Fable 5.2', desc: 'Mạnh nhất cho việc khó', efforts: EFFORTS },
  { id: 'claude-opus-5-5', name: 'Opus 5.5', desc: 'Lập trình phức tạp, suy luận dài', efforts: EFFORTS },
  { id: 'claude-sonnet-5-5', name: 'Sonnet 5.5', desc: 'Cân bằng tốc độ và chất lượng', efforts: EFFORTS },
  { id: 'claude-haiku-5-5', name: 'Haiku 5.5', desc: 'Nhanh, tiết kiệm hạn mức', efforts: EFFORTS },
];

const WINDOW_LABEL = { five_hour: '5 giờ', seven_day: '7 ngày', seven_day_opus: '7 ngày (Opus)', seven_day_sonnet: '7 ngày (Sonnet)' };

/** Normalize Claude's rate_limit_info into SuperCha's quota shape. */
function claudeQuota(info) {
  const windows = info?.unifiedWindows ?? {};
  const buckets = Object.entries(windows).map(([key, w]) => ({
    name: WINDOW_LABEL[key] ?? key,
    remaining: Math.max(0, 1 - (w.utilization ?? 0)),
    resetsAt: w.resetsAt ? new Date(w.resetsAt * 1000).toISOString() : null,
    status: w.status,
  }));
  if (!buckets.length && info?.resetsAt) {
    buckets.push({ name: WINDOW_LABEL[info.rateLimitType] ?? 'Giới hạn', remaining: null, resetsAt: new Date(info.resetsAt * 1000).toISOString(), status: info.status });
  }
  return { groups: [{ name: 'Claude', buckets }], checkedAt: Date.now() };
}

/** One stream-json line -> unified events. */
function parseClaude(line) {
  const ev = safeJson(line);
  if (!ev) return line.trim() ? [{ kind: 'raw', text: line }] : [];
  const out = [];
  switch (ev.type) {
    case 'system':
      if (ev.subtype === 'init') out.push({ kind: 'session', sessionId: ev.session_id, model: ev.model });
      break;
    case 'stream_event': {
      // --include-partial-messages: token-level deltas for text and thinking.
      const d = ev.event?.type === 'content_block_delta' ? ev.event.delta : null;
      if (d?.type === 'text_delta' && d.text) out.push({ kind: 'text', text: d.text, delta: true });
      else if (d?.type === 'thinking_delta' && d.thinking) out.push({ kind: 'thought', text: d.thinking, delta: true });
      else if (ev.event?.type === 'content_block_start' && ['text', 'thinking'].includes(ev.event.content_block?.type)) {
        // New block: start a fresh paragraph instead of gluing onto the previous one.
        out.push({ kind: ev.event.content_block.type === 'text' ? 'text' : 'thought', text: '', delta: false, boundary: true });
      }
      break;
    }
    case 'assistant':
      for (const part of ev.message?.content ?? []) {
        // Text/thinking already arrived as deltas; full blocks only matter for tool calls.
        if (part.type === 'tool_use') out.push({ kind: 'tool_call', id: part.id, tool: part.name, input: part.input });
      }
      break;
    case 'rate_limit_event':
      out.push({ kind: 'quota', quota: claudeQuota(ev.rate_limit_info) });
      break;
    case 'user':
      for (const part of ev.message?.content ?? []) {
        if (part.type === 'tool_result') out.push({ kind: 'tool_result', id: part.tool_use_id, output: contentToText(part.content), isError: !!part.is_error });
      }
      break;
    case 'result':
      out.push({ kind: 'result', ok: ev.subtype === 'success' && !ev.is_error, text: ev.result ?? '', costUsd: ev.total_cost_usd, durationMs: ev.duration_ms, sessionId: ev.session_id });
      break;
    default:
      break;
  }
  return out;
}

module.exports = {
  name: 'claude',
  label: 'Claude Code',
  command: 'claude',
  strengths: 'planning, architecture, long context, review',
  supportsApprovalUi: true,
  // Context goes in via --append-system-prompt-file (see runtime/orchestrator.cjs).
  contextMode: 'file',
  ownRuleFiles: ['CLAUDE.md', '.claude/CLAUDE.md', 'CLAUDE.local.md'],

  build(prompt, ctx) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
    if (ctx.model) args.push('--model', ctx.model);
    if (ctx.effort) args.push('--effort', ctx.effort);
    if (ctx.systemPromptFile) args.push('--append-system-prompt-file', ctx.systemPromptFile);
    if (ctx.sessionId) args.push('--resume', ctx.sessionId);
    if (ctx.mcpConfigPath) args.push('--mcp-config', ctx.mcpConfigPath);
    args.push(...addDirArgs(ctx.extraDirs));
    if (ctx.autonomy === 'full') args.push('--permission-mode', 'bypassPermissions');
    else if (ctx.autonomy === 'edits') args.push('--permission-mode', 'acceptEdits');
    // In every mode the PreToolUse hook reports to SuperCha; in 'ask' mode it blocks for a decision.
    if (ctx.hookSettingsPath) args.push('--settings', ctx.hookSettingsPath);
    // SuperCha's progress tool (progress-server.cjs) is always allowed.
    const allowed=[];if(ctx.mcpServers?.supercha)allowed.push('mcp__supercha__update_plan');
    if(ctx.mcpServers?.supercha_pipelines)allowed.push(...['project_get_context','analytics_get_report','pipeline_list','pipeline_status'].map(t=>'mcp__supercha_pipelines__'+t));
    if(ctx.mcpServers?.supercha_pipelines)allowed.push(...require('../services/setupService.cjs').setupTools.map(t=>'mcp__supercha_pipelines__'+t.name));
    if(allowed.length)args.push('--allowedTools',...allowed);
    if (ctx.images?.length) {
      // Images need a structured message: one stream-json user turn with text + image blocks.
      const { toBase64 } = require('../core/attachments.cjs');
      args.splice(1, 0, '--input-format', 'stream-json');
      const content = [{ type: 'text', text: prompt }, ...ctx.images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.mime, data: toBase64(im) } }))];
      return { command: 'claude', args, stdin: JSON.stringify({ type: 'user', message: { role: 'user', content } }) + '\n' };
    }
    return { command: 'claude', args, stdin: prompt };
  },
  parse: parseClaude,
  listModels: async () => MODELS,

  setup: {
    install: { label: 'Cài đặt', command: 'irm https://claude.ai/install.ps1 | iex' },
    update: { label: 'Cập nhật', command: 'claude update' },
    login: { label: 'Đăng nhập', command: 'claude auth login' },
    logout: { label: 'Đăng xuất', command: 'claude auth logout' },
  },
  // env: the account's config folder (CLAUDE_CONFIG_DIR), {} for the default account.
  async status(env = {}) {
    const v = await execCapture('claude', ['--version'], { timeout: 30000, env });
    const a = await execCapture('claude', ['auth', 'status'], { timeout: 30000, env });
    const j = safeJson(a.stdout.trim().replace(/\s+/g, ' ')) ?? {};
    const plan = j.subscriptionType ? `gói ${j.subscriptionType}` : j.authMethod === 'console' ? 'API key' : null;
    return {
      version: v.stdout.trim().split(/\s/)[0] || null,
      loggedIn: !!j.loggedIn,
      account: j.email ?? (j.loggedIn ? 'Tài khoản Claude' : null),
      detail: [j.orgName, plan].filter(Boolean).join(' · ') || null,
    };
  },
  // Headless /usage prints nothing, but every turn emits rate_limit_event:
  // a one-token Haiku ping is the cheapest way to read it.
  async fetchQuota(env = {}) {
    const r = await execCapture('claude', ['-p', '--output-format', 'stream-json', '--verbose', '--model', 'claude-haiku-5-5', '--max-turns', '1'], { input: 'Reply with a single dot.', timeout: 90000, env });
    for (const line of r.stdout.split(/\r?\n/)) {
      const ev = safeJson(line);
      if (ev?.type === 'rate_limit_event') return claudeQuota(ev.rate_limit_info);
    }
    throw new Error(lastLine(r.stdout) || r.stderr.trim() || 'Claude không trả về thông tin hạn mức');
  },

  // exported for tests
  parseClaude, claudeQuota,
};
