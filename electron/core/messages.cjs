// Folds the unified agent event stream into compact, persistable chat messages.
const MAX_OUT = 4000;

function summarize(input) {
  if (input == null) return '';
  if (typeof input === 'string') return input;
  const v = input.command ?? input.CommandLine ?? input.file_path ?? input.path ?? input.Path ?? input.AbsolutePath
    ?? input.pattern ?? input.url ?? input.Url ?? input.query ?? input.Query ?? input.description ?? input.title;
  if (v != null) return String(v);
  const s = JSON.stringify(input);
  return s.length > 300 ? s.slice(0, 300) + '…' : s;
}

// ---------------------------------------------------------------- plans / progress
// SuperCha's update_plan (any MCP naming), Claude's TodoWrite, Antigravity's update_steps.
const PLAN_TOOL = /(^|[_/])update_plan$|^update_plan$|^TodoWrite$|todo_?write|^update_steps$/i;
const STATUS = { completed: 'completed', done: 'completed', complete: 'completed', in_progress: 'in_progress', inprogress: 'in_progress', active: 'in_progress', running: 'in_progress', pending: 'pending', todo: 'pending' };

/** Find the step list anywhere in a tool input (agy wraps MCP calls; some send JSON strings). */
function findSteps(v, depth = 0) {
  if (v == null || depth > 4) return null;
  if (typeof v === 'string') { try { return findSteps(JSON.parse(v), depth + 1); } catch { return null; } }
  if (Array.isArray(v)) return v.length && typeof v[0] === 'object' ? v : null;
  if (typeof v !== 'object') return null;
  for (const k of ['steps', 'todos', 'items', 'entries', 'plan']) { const s = findSteps(v[k], depth + 1); if (s) return s; }
  for (const k of ['arguments', 'Arguments', 'args', 'input', 'params']) { const s = findSteps(v[k], depth + 1); if (s) return s; }
  return null;
}

/** Any tool input / plan payload -> [{ title, status }] or null. */
function normalizePlan(input) {
  const steps = findSteps(input);
  if (!steps) return null;
  const out = steps.map((s) => ({
    title: String(s.title ?? s.content ?? s.text ?? s.step ?? s.description ?? s.activeForm ?? '').trim(),
    status: STATUS[String(s.status ?? '').toLowerCase()] ?? (s.completed === true ? 'completed' : 'pending'),
    ...(s.activeForm && s.activeForm !== s.content ? { active: s.activeForm } : {}),
  })).filter((s) => s.title);
  return out.length ? out : null;
}

/** Is this tool call a plan update? (SuperCha update_plan, Claude TodoWrite, agy's MCP bridge) */
function planFromToolCall(ev) {
  const name = String(ev.tool ?? '');
  const raw = JSON.stringify(ev.input ?? '');
  const viaBridge = /mcp/i.test(name) && /update_plan/.test(raw) && /supercha/i.test(raw);
  if (!PLAN_TOOL.test(name) && !viaBridge) return null;
  // A plan tool without a readable list (e.g. agy's update_steps, whose plan arrives as ACP
  // plan updates) is still hidden from the tool lines: [] means "plan tool, nothing to show".
  return normalizePlan(ev.input) ?? [];
}

/** Keep one plan block per answer, updated in place. */
function setPlan(msg, steps, note) {
  const block = msg.blocks.find((x) => x.type === 'plan');
  if (block) { block.steps = steps; if (note) block.note = note; }
  else msg.blocks.push({ type: 'plan', steps, ...(note ? { note } : {}) });
}

function newRunMessage({ id, agent, model, runId, label }) {
  return { id, role: 'assistant', kind: 'run', agent, model, runId, label, status: 'running', blocks: [], ts: Date.now() };
}

/** Mutates msg with one unified event. Returns true if something visible changed. */
function applyEvent(msg, ev) {
  const b = msg.blocks;
  const last = b[b.length - 1];
  if (ev.boundary) {
    // Start of a new text/thinking block: open a fresh paragraph if the last one has content.
    const type = ev.kind === 'text' ? 'text' : 'thought';
    if (last?.type === type && last.text) b.push({ type, text: '' });
    return false;
  }
  switch (ev.kind) {
    case 'image':
      if (ev.src) b.push({ type: 'image', src: ev.src });
      return !!ev.src;
    case 'text':
      if (!ev.text) return false;
      if (ev.delta && last?.type === 'text') last.text += ev.text;
      else if (!ev.delta && last?.type === 'text' && last.text === ev.text) return false;
      else b.push({ type: 'text', text: ev.text });
      return true;
    case 'thought':
      if (!ev.text) return false;
      if (ev.delta && last?.type === 'thought') last.text += ev.text;
      else b.push({ type: 'thought', text: ev.text });
      return true;
    case 'plan':
      if (!ev.steps?.length) return false;
      setPlan(msg, ev.steps, ev.note);
      return true;
    case 'tool_call': {
      // Plan updates become the progress checklist, not a tool line.
      const steps = planFromToolCall(ev);
      if (steps) {
        if (steps.length) setPlan(msg, steps, ev.input?.note);
        if (ev.id) msg.planToolIds = [...new Set([...(msg.planToolIds ?? []), ev.id])];
        return true;
      }
      const existing = ev.id && b.find((x) => x.type === 'tool' && x.id === ev.id);
      if (existing) return false;
      b.push({ type: 'tool', id: ev.id, tool: ev.tool, input: summarize(ev.input), status: 'running' });
      return true;
    }
    case 'tool_result': {
      if (msg.planToolIds?.includes(ev.id)) return false;
      const t = b.find((x) => x.type === 'tool' && x.id === ev.id);
      if (!t) return false;
      t.status = ev.isError ? 'error' : 'ok';
      for (const m of String(ev.output ?? '').matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
        if (!b.some(x => x.type === 'image' && x.src === m[1])) b.push({ type: 'image', src: m[1] });
      }
      const out = String(ev.output ?? '');
      t.output = out.length > MAX_OUT ? out.slice(0, MAX_OUT) + '\n…' : out;
      return true;
    }
    case 'error':
      b.push({ type: 'error', text: ev.text });
      return true;
    case 'result':
      if (ev.costUsd != null) msg.costUsd = ev.costUsd;
      if (ev.durationMs != null) msg.durationMs = ev.durationMs;
      // Claude repeats the final answer in result.text; only use it if nothing streamed.
      if (ev.text && !b.some((x) => x.type === 'text')) b.push({ type: 'text', text: ev.text });
      return true;
    case 'session':
      if (ev.model) msg.resolvedModel = ev.model;
      return false;
    case 'status':
      if (ev.status === 'running') return false;
      if (msg.status !== 'stopped') msg.status = ev.status; // user pressed Stop: keep that label
      for (const x of b) if (x.type === 'tool' && x.status === 'running') x.status = ev.status === 'done' ? 'ok' : 'error';
      return true;
    default:
      return false;
  }
}

const IMAGE_EXT = '(?:png|jpe?g|gif|webp)';
/**
 * Image file paths mentioned in an agent's answer, so they can be shown in the chat:
 * `path/in/backticks.png`, [links](to/file.png), bare C:\abs\or/relative/paths.png.
 * Markdown images ![..](..) are skipped (they already render). Returns raw strings; the caller
 * resolves them against the project folders and keeps the ones that exist.
 */
function findImagePaths(text) {
  const out = new Set();
  const src = String(text ?? '').replace(/!\[[^\]]*\]\([^)]*\)/g, ' ');
  const patterns = [
    new RegExp('`([^`\\n]+?\\.' + IMAGE_EXT + ')`', 'gi'),
    new RegExp('\\]\\(([^)\\s]+?\\.' + IMAGE_EXT + ')\\)', 'gi'),
    new RegExp('(?:^|[\\s("\'])((?:file:\\/\\/\\/?)?(?:[A-Za-z]:[\\\\/]|\\.{0,2}[\\\\/])?[\\w.\\-\\\\/]+\\.' + IMAGE_EXT + ')(?=$|[\\s)"\',.:;])', 'gim'),
  ];
  for (const re of patterns) {
    for (const m of src.matchAll(re)) {
      // URL-style local paths: file:///C:/x.png, /C:/x.png (Codex writes links this way), %20 for spaces.
      let p = m[1].replace(/^file:\/\/\/?/i, '').replace(/^\/([A-Za-z]:[\\/])/, '$1');
      try { p = decodeURI(p); } catch { /* keep as is */ }
      out.add(p);
    }
  }
  return [...out].filter((p) => !/^https?:/i.test(p)).slice(0, 12);
}

const clip = (v, n) => { const t = String(v ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n) + '…' : t; };
const TOOLS_PER_RUN = 30;

/** What an agent did besides talking: tool calls (errors with a short excerpt), errors, the plan. */
function activity(blocks = []) {
  const lines = [];
  const tools = blocks.filter((x) => x.type === 'tool');
  for (const t of tools.slice(-TOOLS_PER_RUN)) {
    const mark = t.status === 'error' ? ' [FAILED]' : t.status === 'running' ? ' [interrupted]' : '';
    lines.push(`  - ${t.tool}: ${clip(t.input, 160)}${mark}${t.status === 'error' && t.output ? ` -> ${clip(t.output, 200)}` : ''}`);
  }
  if (tools.length > TOOLS_PER_RUN) lines.unshift(`  - (${tools.length - TOOLS_PER_RUN} earlier tool calls omitted)`);
  for (const e of blocks.filter((x) => x.type === 'error')) lines.push(`  - error: ${clip(e.text, 200)}`);
  const plan = blocks.find((x) => x.type === 'plan');
  if (plan?.steps?.length) lines.push('  - plan: ' + plan.steps.map((st) => `[${st.status === 'completed' ? 'x' : st.status === 'in_progress' ? '~' : ' '}] ${clip(st.title, 60)}`).join('; '));
  return lines.length ? 'Actions:\n' + lines.join('\n') : '';
}

function runEntry(name, blocks, status) {
  const text = (blocks ?? []).filter((x) => x.type === 'text').map((x) => x.text).join('\n').trim();
  const acts = activity(blocks);
  if (!text && !acts) return null;
  const state = status === 'stopped' ? ' (stopped by user)' : status === 'failed' ? ' (failed)' : '';
  return `${name}${state}:${text ? ' ' + text : ''}${acts ? '\n' + acts : ''}`;
}

/**
 * Plain-text transcript of recent messages, for handing context to an agent joining mid-thread.
 * Includes what earlier agents did (tool calls, failures, plan), not just what they said. When it is
 * too long, whole old entries are dropped (newest kept); the thread's first user message stays as the goal.
 */
function transcript(messages, maxChars = 6000) {
  const entries = [];
  for (const m of messages) {
    if (m.role === 'user') entries.push(`USER: ${m.text}${m.attachments?.length ? ` [attached: ${m.attachments.map((a) => a.name).join(', ')}]` : ''}`);
    else if (m.kind === 'pipeline') {
      for (const run of m.runs ?? []) { const e = runEntry(`${run.agent} (${run.label ?? 'team'})`, run.blocks, run.status); if (e) entries.push(e); }
      if (m.review) entries.push(`TEAM REVIEW: ${m.review}`);
    }
    else if (m.kind === 'run') { const e = runEntry(m.agent.toUpperCase(), m.blocks, m.status); if (e) entries.push(e); }
  }
  const full = entries.join('\n\n');
  if (full.length <= maxChars) return full;

  const goal = entries.findIndex((e) => e.startsWith('USER: '));
  const head = goal >= 0 ? clip(entries[goal], Math.floor(maxChars / 5)) : '';
  let budget = maxChars - head.length - 60;
  const kept = [];
  for (let i = entries.length - 1; i > goal; i--) {
    const e = entries[i];
    if (e.length + 2 > budget) {
      if (!kept.length) kept.unshift('…' + e.slice(-Math.max(0, budget - 1))); // newest entry alone is too long
      break;
    }
    kept.unshift(e); budget -= e.length + 2;
  }
  const omitted = entries.length - kept.length - (goal >= 0 ? 1 : 0);
  return [head && `${head.replace(/^USER: /, 'USER (first message): ')}`, omitted > 0 && `(… ${omitted} earlier entries omitted …)`, ...kept].filter(Boolean).join('\n\n');
}

module.exports = { applyEvent, newRunMessage, transcript, summarize, findImagePaths, normalizePlan, planFromToolCall };
