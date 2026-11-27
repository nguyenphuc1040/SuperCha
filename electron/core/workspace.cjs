// Shared context for every agent: one project folder, one MEMORY.md, one mcp.json.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DIR = '.supercha';
const DEFAULT_MCP = { mcpServers: {} };
const DEFAULT_MEMORY = `# Shared project memory

Facts every agent (Claude, Codex, Antigravity, …) should know about this project.
SuperCha points each agent at this file before it starts.
`;

function paths(root) {
  const d = path.join(root, DIR);
  return { dir: d, mcp: path.join(d, 'mcp.json'), memory: path.join(d, 'MEMORY.md'), plan: path.join(d, 'PLAN.md'), review: path.join(d, 'REVIEW.md') };
}

async function ensure(root) {
  const p = paths(root);
  await fsp.mkdir(p.dir, { recursive: true });
  if (!fs.existsSync(p.mcp)) await fsp.writeFile(p.mcp, JSON.stringify(DEFAULT_MCP, null, 2));
  if (!fs.existsSync(p.memory)) await fsp.writeFile(p.memory, DEFAULT_MEMORY);
  return p;
}

async function readMcp(root) {
  try { return JSON.parse(await fsp.readFile(paths(root).mcp, 'utf8')); } catch { return DEFAULT_MCP; }
}

/** Claude settings file that installs the SuperCha permission hook. */
async function writeHookSettings(dir, hookScript) {
  const file = path.join(dir, 'claude-hook-settings.json');
  const cmd = `node "${hookScript.replace(/\\/g, '/')}"`;
  const settings = { hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: cmd, timeout: 660 }] }] } };
  await fsp.mkdir(dir, { recursive: true });
  await fsp.writeFile(file, JSON.stringify(settings, null, 2));
  return file;
}

const IGNORED = new Set(['node_modules', '.git', 'dist', 'build', '.next', 'target', '__pycache__', '.venv', 'venv']);

function resolveInside(root, rel) {
  const abs = path.resolve(root, rel || '.');
  const r = path.relative(root, abs);
  if (r.startsWith('..') || path.isAbsolute(r)) throw new Error('Path is outside the workspace');
  return abs;
}

async function listDir(root, rel) {
  const abs = resolveInside(root, rel);
  const entries = await fsp.readdir(abs, { withFileTypes: true });
  return entries
    .filter((e) => !IGNORED.has(e.name))
    .map((e) => ({ name: e.name, path: path.relative(root, path.join(abs, e.name)).replace(/\\/g, '/'), dir: e.isDirectory() }))
    .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name) : a.dir ? -1 : 1));
}

async function readFile(root, rel) {
  const abs = resolveInside(root, rel);
  const st = await fsp.stat(abs);
  if (st.size > 1_000_000) return { path: rel, tooLarge: true, size: st.size };
  const buf = await fsp.readFile(abs);
  if (buf.includes(0)) return { path: rel, binary: true, size: st.size };
  return { path: rel, content: buf.toString('utf8') };
}

async function writeFile(root, rel, content) {
  await fsp.writeFile(resolveInside(root, rel), content, 'utf8');
}

/** Parse checklist items out of PLAN.md: "- [ ] title" with optional indented detail lines. */
function parsePlan(md) {
  const tasks = [];
  let cur = null;
  for (const line of md.split(/\r?\n/)) {
    const m = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.+)$/);
    if (m) {
      cur = { title: m[2].trim(), detail: '', done: m[1] !== ' ' };
      tasks.push(cur);
    } else if (cur && /^\s{2,}\S/.test(line)) {
      cur.detail += line.trim() + '\n';
    } else if (cur && line.trim() === '') {
      // blank line keeps the current task open for further detail
    } else {
      cur = null;
    }
  }
  return tasks.filter((t) => !t.done);
}

module.exports = { paths, ensure, readMcp, writeHookSettings, listDir, readFile, writeFile, parsePlan, resolveInside };
