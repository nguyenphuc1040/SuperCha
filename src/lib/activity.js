// Live "who is doing what" for every thread, folded from the thread:message stream (which the
// backend sends for all threads, not just the open one). Feeds the office view and UI effects.

const TOOL_KIND = [
  [/^(read|view|cat|open|get_file|read_file|notebookread)/i, 'read'],
  [/(edit|write|patch|apply|replace|create_file|str_replace|multiedit|notebookedit)/i, 'write'],
  [/(bash|shell|exec|command|run|terminal|powershell)/i, 'run'],
  [/(grep|glob|search|find|list|ls)/i, 'search'],
  [/(web|fetch|browser|url|http)/i, 'web'],
  [/(task|agent|delegate)/i, 'delegate'],
];
export const toolKind = (name) => TOOL_KIND.find(([re]) => re.test(String(name ?? '')))?.[1] ?? 'tool';

/** Short, human description of the newest thing in a run's blocks. */
function fromBlocks(blocks = []) {
  const plan = blocks.find((b) => b.type === 'plan');
  const step = plan?.steps?.find((s) => s.status === 'in_progress')?.title ?? null;
  const done = plan?.steps?.filter((s) => s.status === 'completed').length ?? 0;
  const total = plan?.steps?.length ?? 0;
  const last = [...blocks].reverse().find((b) => b.type === 'tool' || b.type === 'text' || b.type === 'thought');
  let phase = 'thinking'; let tool = null; let detail = '';
  if (last?.type === 'tool') { phase = last.status === 'running' ? 'working' : 'thinking'; tool = last.tool; detail = String(last.input ?? ''); }
  else if (last?.type === 'text') { phase = 'writing'; detail = last.text.slice(-140); }
  else if (last?.type === 'thought') { phase = 'thinking'; detail = last.text.slice(-140); }
  const tools = blocks.filter((b) => b.type === 'tool').length;
  return { phase, tool, kind: tool ? toolKind(tool) : null, detail: detail.replace(/\s+/g, ' ').trim(), step, done, total, tools };
}

/** One message -> activity entries keyed by agent (a team message can have several agents at once). */
export function activityFrom(threadId, message) {
  const out = [];
  if (message.kind === 'run') {
    out.push({ threadId, agent: message.agent, model: message.resolvedModel ?? message.model, status: message.status, ts: Date.now(), msgId: message.id, ...fromBlocks(message.blocks) });
  } else if (message.kind === 'pipeline') {
    for (const run of message.runs ?? []) {
      if (!run.agent) continue;
      out.push({ threadId, agent: run.agent, label: run.label, status: run.status ?? message.status, ts: Date.now(), msgId: message.id, ...fromBlocks(run.blocks) });
    }
  }
  return out;
}

/** Merge new entries into the map { [threadId]: { [agent]: entry } }. */
export function mergeActivity(map, entries) {
  if (!entries.length) return map;
  const next = { ...map };
  for (const e of entries) {
    const prev = next[e.threadId]?.[e.agent];
    // A finished run keeps its result visible; a newer run replaces it.
    if (prev && prev.status === 'running' && e.status === 'running' && prev.msgId !== e.msgId && prev.ts > e.ts) continue;
    next[e.threadId] = { ...next[e.threadId], [e.agent]: { ...e, startedAt: prev?.msgId === e.msgId ? prev.startedAt : e.ts } };
  }
  return next;
}
