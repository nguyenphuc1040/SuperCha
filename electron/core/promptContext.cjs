// Small, deterministic context selection helpers. No model calls or extra quota.
function recentMemory(text, budget = 3000) {
  budget = Math.max(0, budget);
  if (!budget) return '';
  const entries = String(text ?? '').trim().split(/\n(?=[-*] +)/).map(x => x.trim()).filter(Boolean);
  const seen = new Set(), kept = [];
  let used = 0;
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i], key = entry.replace(/\s+/g, ' ');
    if (seen.has(key)) continue;
    seen.add(key);
    const room = budget - used - (kept.length ? 1 : 0);
    if (room <= 0) break;
    if (entry.length > room) {
      // An oversized newest entry must not hide all newer knowledge behind old text.
      if (!kept.length) kept.unshift(entry.slice(0, Math.max(0, room - 16)) + '\n[entry clipped]');
      break;
    }
    kept.unshift(entry); used += entry.length + (kept.length > 1 ? 1 : 0);
  }
  return kept.join('\n').slice(0, budget);
}

function unseenMessages(thread, agent, sessionId) {
  if (!sessionId) return thread.messages.slice(); // a copy: the new message is pushed right after
  const cursor = thread.sessionCursors?.[agent];
  let at = cursor ? thread.messages.findIndex(m => m.id === cursor) : -1;
  // Migration for existing chats: the last successful run is the last known boundary.
  if (at < 0) for (let i = thread.messages.length - 1; i >= 0; i--) {
    const m = thread.messages[i];
    if (m.role === 'assistant' && m.agent === agent && m.status === 'done') { at = i; break; }
  }
  return thread.messages.slice(at + 1);
}
module.exports = { recentMemory, unseenMessages };
