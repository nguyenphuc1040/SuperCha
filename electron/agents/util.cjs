// Small helpers shared by the agent adapters.

function safeJson(line) {
  const t = line.trim();
  if (!t.startsWith('{')) return null;
  try { return JSON.parse(t); } catch { return null; }
}

function shortJson(v, max = 400) {
  if (v == null) return '';
  const s = typeof v === 'string' ? v : JSON.stringify(v);
  return s.length > max ? s.slice(0, max) + '…' : s;
}

function contentToText(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map((p) => (typeof p === 'string' ? p : p.text ?? (p.type === 'image' && (p.data || p.source?.data) ? `![Image](data:${p.mimeType || p.source?.media_type || 'image/png'};base64,${p.data || p.source.data})` : shortJson(p)))).join('\n');
  return shortJson(c);
}

const lastLine = (s) => s.trim().split(/\r?\n/).pop() ?? '';

/** Repeat `flag dir` for every extra project folder. */
const addDirArgs = (dirs, flag = '--add-dir') => (dirs ?? []).flatMap((d) => [flag, d]);

module.exports = { safeJson, shortJson, contentToText, lastLine, addDirArgs };
