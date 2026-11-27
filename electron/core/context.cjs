// Project context: what every agent should know before it touches the project.
//
//   scan (free, automatic)      tech stack, folder map, file counts, build commands, git
//   .supercha/PROJECT.md        deep brief written by an agent or by you
//   .supercha/MEMORY.md         durable facts agents append while working
//   other CLIs' rule files      CLAUDE.md / AGENTS.md / GEMINI.md / .cursorrules …
//
// buildContext() stitches these into one system-prompt addition per agent.
// Nothing is written into the project itself except under .supercha/.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const ws = require('./workspace.cjs');
const { recentMemory } = require('./promptContext.cjs');

const IGNORE = new Set([
  'node_modules', '.git', '.svn', '.hg', 'Library', 'Temp', 'obj', 'bin', 'Logs', 'Builds', 'Build', 'dist', 'build', 'out',
  '.vs', '.vscode', '.idea', 'UserSettings', 'MemoryCaptures', 'Recordings', '.supercha', '.next', '.nuxt', 'target',
  '__pycache__', '.venv', 'venv', '.gradle', '.dart_tool', 'Pods', 'DerivedData', '.cache', 'coverage', '.turbo', '.godot',
]);
const MAX_FILES = 40000;
const CODE_EXT = new Set(['.cs', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.dart', '.gd', '.cpp', '.cc', '.c', '.h', '.hpp', '.lua', '.php', '.rb', '.vue', '.svelte', '.shader', '.hlsl', '.compute', '.m', '.mm']);
const NOISY_TOP_FILE = /\.(csproj|sln|user|suo|log|tmp|png|jpg|keystore)$/i;
// Character budgets. Extra folders share `extraScan` between them.
const BUDGET = { scan: 5000, extraScan: 4000, project: 6000, memory: 3000, rules: 5000 };

// Rule files each CLI already reads by itself in its working folder: don't send those back to it.
const { OWN_RULES } = require('../agents/index.cjs');
const RULE_FILES = ['CLAUDE.md', '.claude/CLAUDE.md', 'AGENTS.md', 'GEMINI.md', '.cursorrules', '.windsurfrules', '.github/copilot-instructions.md'];

const exists = (p) => { try { fs.accessSync(p); return true; } catch { return false; } };
const readText = async (p, max = 200000) => { try { const s = await fsp.readFile(p, 'utf8'); return s.length > max ? s.slice(0, max) : s; } catch { return null; } };
const clip = (s, n) => (s && s.length > n ? s.slice(0, n).replace(/\n[^\n]*$/, '') + '\n…(rút gọn)' : s);

function git(cwd, args) {
  return new Promise((resolve) => execFile('git', args, { cwd, windowsHide: true, timeout: 8000 }, (err, out) => resolve(err ? null : out.trim())));
}

// ------------------------------------------------------------ scanning
async function walk(root) {
  const counts = {};
  const code = new Map(); // 'Assets/_App' -> number of code files below it
  let files = 0;
  let truncated = false;
  const stack = [root];
  while (stack.length) {
    const dir = stack.pop();
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.isDirectory()) { if (!IGNORE.has(e.name) && !e.name.startsWith('.')) stack.push(path.join(dir, e.name)); continue; }
      if (++files > MAX_FILES) { truncated = true; break; }
      const ext = path.extname(e.name).toLowerCase() || '(none)';
      if (ext === '.meta') continue; // Unity bookkeeping
      counts[ext] = (counts[ext] ?? 0) + 1;
      if (CODE_EXT.has(ext)) {
        const parts = path.relative(root, dir).split(path.sep).filter(Boolean);
        for (let i = 1; i <= Math.min(parts.length, 4); i++) {
          const key = parts.slice(0, i).join('/');
          code.set(key, (code.get(key) ?? 0) + 1);
        }
      }
    }
    if (truncated) break;
  }
  return { counts, files, truncated, code };
}

/** Folder map that puts the folders holding most of the code first and expands them. */
async function tree(root, code, { perDir = 18, maxLines = 120 } = {}) {
  const lines = [];
  const codeOf = (rel) => code.get(rel) ?? 0;
  const visit = async (dir, rel, prefix, level) => {
    if (lines.length >= maxLines) return;
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    entries = entries.filter((e) => !IGNORE.has(e.name) && !e.name.endsWith('.meta'));
    const dirs = entries.filter((e) => e.isDirectory()).map((e) => ({ name: e.name, rel: rel ? rel + '/' + e.name : e.name }));
    dirs.sort((a, b) => codeOf(b.rel) - codeOf(a.rel) || a.name.localeCompare(b.name));
    const shown = dirs.slice(0, perDir);
    const parentCode = rel ? codeOf(rel) : [...code.entries()].filter(([k]) => !k.includes('/')).reduce((n, [, v]) => n + v, 0);
    for (const d of shown) {
      if (lines.length >= maxLines) return;
      const n = codeOf(d.rel);
      lines.push(`${prefix}${d.name}/${n ? `  (${n} code files)` : ''}`);
      // Top level always opens one level; deeper levels open only where the code is.
      const heavy = n >= 15 && n >= parentCode * 0.15;
      if (!d.name.startsWith('.') && (level === 0 || (level < 3 && heavy))) await visit(path.join(dir, d.name), d.rel, prefix + '  ', level + 1);
    }
    if (dirs.length > shown.length) lines.push(`${prefix}… (+${dirs.length - shown.length} folders)`);
    if (level === 0) {
      const files = entries.filter((e) => !e.isDirectory() && !NOISY_TOP_FILE.test(e.name)).map((e) => e.name).sort();
      if (files.length) lines.push(`(top-level files: ${files.slice(0, 15).join(', ')}${files.length > 15 ? `, … +${files.length - 15}` : ''})`);
    }
  };
  await visit(root, '', '', 0);
  return lines.join('\n');
}

async function detectStack(root) {
  const stack = [];
  const commands = [];
  const facts = [];

  const unityVer = await readText(path.join(root, 'ProjectSettings', 'ProjectVersion.txt'));
  if (unityVer) {
    const v = unityVer.match(/m_EditorVersion:\s*(\S+)/)?.[1];
    stack.push(`Unity ${v ?? ''}`.trim());
    const manifest = JSON.parse((await readText(path.join(root, 'Packages', 'manifest.json'))) ?? '{}');
    const deps = Object.keys(manifest.dependencies ?? {}).filter((d) => !d.startsWith('com.unity.modules.'));
    const notable = deps.filter((d) => /render-pipelines|inputsystem|addressables|cinemachine|textmeshpro|netcode|entities|ugui|2d\.|timeline|localization|purchasing|ads|services|firebase|google|odin|dotween|unitask|zenject|vcontainer|mcp/i.test(d));
    if (deps.length) facts.push(`Unity packages (${deps.length}): ${(notable.length ? notable : deps).slice(0, 30).join(', ')}`);
    const asmdefs = await countFiles(path.join(root, 'Assets'), '.asmdef', 4000);
    if (asmdefs) facts.push(`Assembly definitions under Assets/: ${asmdefs}`);
    commands.push('Code compiles inside the Unity Editor (no CLI build by default); check the Unity console for errors after editing C#.');
  }

  const pkg = JSON.parse((await readText(path.join(root, 'package.json'))) ?? 'null');
  if (pkg) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const fw = ['next', 'react', 'vue', 'svelte', 'angular', '@angular/core', 'electron', 'express', 'fastify', 'nestjs', '@nestjs/core', 'vite', 'tailwindcss', 'typescript', 'jest', 'vitest', 'playwright', 'prisma'].filter((d) => deps[d]);
    stack.push(`Node.js${pkg.name ? ` (${pkg.name})` : ''}${fw.length ? ': ' + fw.join(', ') : ''}`);
    const pm = exists(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : exists(path.join(root, 'yarn.lock')) ? 'yarn' : exists(path.join(root, 'bun.lockb')) ? 'bun' : 'npm';
    for (const [k, v] of Object.entries(pkg.scripts ?? {}).slice(0, 12)) commands.push(`${pm} run ${k}  →  ${v}`);
  }

  const checks = [
    ['pyproject.toml', 'Python (pyproject)'], ['requirements.txt', 'Python'], ['go.mod', 'Go'], ['Cargo.toml', 'Rust'],
    ['pom.xml', 'Java (Maven)'], ['build.gradle', 'JVM (Gradle)'], ['build.gradle.kts', 'Kotlin (Gradle)'], ['pubspec.yaml', 'Flutter/Dart'],
    ['project.godot', 'Godot'], ['composer.json', 'PHP'], ['Gemfile', 'Ruby'], ['CMakeLists.txt', 'C/C++ (CMake)'], ['Dockerfile', 'Docker'],
  ];
  for (const [f, label] of checks) if (exists(path.join(root, f))) stack.push(label);
  if (!unityVer) {
    const sln = (await fsp.readdir(root).catch(() => [])).filter((f) => f.endsWith('.sln'));
    if (sln.length) { stack.push(`.NET (${sln.join(', ')})`); commands.push(`dotnet build ${sln[0]}`); }
  }
  if (exists(path.join(root, 'fastlane'))) facts.push('Has fastlane/ (mobile release automation)');
  if (exists(path.join(root, '.github', 'workflows'))) facts.push('CI: GitHub Actions (.github/workflows)');
  const azure = (await fsp.readdir(root).catch(() => [])).filter((f) => /azure-pipelines.*\.ya?ml$/.test(f));
  if (azure.length) facts.push(`CI: Azure Pipelines (${azure.join(', ')})`);
  return { stack, commands, facts };
}

async function countFiles(dir, ext, limit) {
  let n = 0;
  const stack = [dir];
  let seen = 0;
  while (stack.length && seen < limit) {
    const d = stack.pop();
    let entries;
    try { entries = await fsp.readdir(d, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      seen++;
      if (e.isDirectory()) { if (!IGNORE.has(e.name)) stack.push(path.join(d, e.name)); } else if (e.name.endsWith(ext)) n++;
    }
  }
  return n;
}

const cacheDirOf = (primary) => path.join(ws.paths(primary).dir, 'cache');
/** Cache file for a folder's scan; every cache lives in the primary folder's .supercha/. */
function scanFile(primary, folder) {
  if (!folder || path.resolve(folder) === path.resolve(primary)) return path.join(cacheDirOf(primary), 'scan.md');
  const id = require('node:crypto').createHash('sha1').update(path.resolve(folder).toLowerCase()).digest('hex').slice(0, 10);
  return path.join(cacheDirOf(primary), `scan-${path.basename(folder).replace(/[^\w.-]/g, '_')}-${id}.md`);
}

/** Free, local scan of one folder. Cached under the primary folder's .supercha/cache/. */
async function scanProject(root, { primary = root, budget = BUDGET.scan, title = 'Project scan (auto)' } = {}) {
  const files = await walk(root);
  const [{ stack, commands, facts }, map, branch] = await Promise.all([
    detectStack(root), tree(root, files.code),
    git(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
  ]);
  const top = Object.entries(files.counts).sort((a, b) => b[1] - a[1]).slice(0, 10).map(([e, n]) => `${e} ${n}`).join(', ');
  const readme = await readText(path.join(root, 'README.md'), 4000);
  const parts = [
    `## ${title}`,
    `- Folder: ${path.basename(root)}${root !== primary ? ` (${root})` : ''}`,
    stack.length && `- Stack: ${stack.join(' · ')}`,
    ...facts.map((f) => `- ${f}`),
    `- Files: ${files.files}${files.truncated ? '+' : ''} (${top})`,
    branch && `- Git: branch \`${branch}\``,
    commands.length && `\n### Build / run\n${commands.map((c) => `- ${c}`).join('\n')}`,
    `\n### Folder map (code-heavy folders first, with code-file counts)\n\`\`\`\n${map}\n\`\`\``,
    readme && `\n### README (excerpt)\n${clip(readme, 1500)}`,
  ].filter(Boolean);
  const md = clip(parts.join('\n'), budget);
  const file = scanFile(primary, root);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, md);
  return { md, at: Date.now() };
}

async function getScan(root, { primary = root, maxAgeMs = 6 * 3600 * 1000, ...opts } = {}) {
  const file = scanFile(primary, root);
  try {
    const st = await fsp.stat(file);
    if (Date.now() - st.mtimeMs < maxAgeMs) return { md: await fsp.readFile(file, 'utf8'), at: st.mtimeMs };
  } catch { /* stale or missing */ }
  return scanProject(root, { primary, ...opts });
}

/** Scans of the primary folder and every extra folder. */
async function getScans(primary, extraDirs = [], { force = false } = {}) {
  const maxAgeMs = force ? 0 : undefined;
  const per = extraDirs.length ? Math.floor(BUDGET.extraScan / extraDirs.length) : 0;
  return Promise.all([
    getScan(primary, { primary, maxAgeMs }),
    ...extraDirs.map((d) => getScan(d, { primary, maxAgeMs, budget: Math.max(1200, per), title: `Additional folder: ${path.basename(d)}` })),
  ]);
}

/** Rule files from every folder. Paths in extra folders are prefixed with the folder name. */
async function ruleFiles(root, extraDirs = []) {
  const out = [];
  for (const [i, dir] of [root, ...extraDirs].entries()) {
    const prefix = i === 0 ? '' : `${path.basename(dir)}/`;
    for (const rel of RULE_FILES) {
      const text = await readText(path.join(dir, rel), 20000);
      if (text?.trim()) out.push({ path: prefix + rel, text, primary: i === 0 });
    }
    // Cursor's per-topic rules.
    const cursorDir = path.join(dir, '.cursor', 'rules');
    for (const f of (await fsp.readdir(cursorDir).catch(() => [])).slice(0, 6)) {
      const text = await readText(path.join(cursorDir, f), 6000);
      if (text?.trim()) out.push({ path: `${prefix}.cursor/rules/${f}`, text, primary: i === 0 });
    }
  }
  return out;
}

/** Does `agent` already read this rule file by itself? Only true in its working (primary) folder. */
const readsItself = (agent, rule) => rule.primary && (OWN_RULES[agent] ?? []).some((x) => x.toLowerCase() === rule.path.toLowerCase());

const PREAMBLE = `# SuperCha project context
You are one of several AI coding agents (Claude Code, Antigravity, Codex) that share this project through SuperCha.
The sections below were assembled for you so you understand the project before acting:
- Treat them as background knowledge. When a detail matters, verify it against the actual code.
- Apply project rules only within their scope and when consistent with the current user request and the CLI instructions. Verify stale or conflicting notes against the code.
- Update .supercha/MEMORY.md only when you discover a durable, high-value project fact (a non-obvious build/test command, architectural convention, or pitfall) during an editing task — or when the user explicitly asks. Replace obsolete bullets, avoid duplicates, keep entries concise and factual, and never log task progress or secrets.`;

/**
 * Assemble the context for one agent. Returns { text, parts, chars }.
 * parts lists what went in, so the UI can show it.
 */
async function buildContext(root, agent, extraDirs = []) {
  await ws.ensure(root);
  const p = ws.paths(root);
  const [scan, ...extraScans] = await getScans(root, extraDirs);
  const projectMd = (await readText(path.join(p.dir, 'PROJECT.md')))?.trim();
  const memoryFile = await fsp.open(p.memory, 'r').catch(() => null);
  let memoryMd = '';
  if (memoryFile) {
    try {
      const stat = await memoryFile.stat();
      const start = Math.max(0, stat.size - 65536);
      const buffer = Buffer.alloc(stat.size - start);
      await memoryFile.read(buffer, 0, buffer.length, start);
      memoryMd = buffer.toString('utf8');
      if (start) memoryMd = memoryMd.slice(memoryMd.indexOf('\n') + 1);
    } finally { await memoryFile.close(); }
  }
  const rules = (await ruleFiles(root, extraDirs)).filter((r) => !readsItself(agent, r));

  const parts = [];
  const sections = [PREAMBLE];
  if (projectMd && !/^#?\s*$/.test(projectMd)) {
    sections.push(`## Project brief (.supercha/PROJECT.md)\n${clip(projectMd, BUDGET.project)}`);
    parts.push({ name: 'PROJECT.md', chars: Math.min(projectMd.length, BUDGET.project) });
  }
  sections.push(scan.md);
  parts.push({ name: 'Quét dự án', chars: scan.md.length });
  if (extraDirs.length) {
    sections.push(`## Project folders\nThis project spans several folders. Your working directory is the primary one; you also have access to:\n${extraDirs.map((d) => `- ${d}`).join('\n')}`);
    extraScans.forEach((s, i) => { sections.push(s.md); parts.push({ name: `Quét ${path.basename(extraDirs[i])}`, chars: s.md.length }); });
  }
  const memBody = memoryMd?.split(/\r?\n/).filter((l) => !/^# Shared project memory|^Facts every agent|^SuperCha points each agent/.test(l)).join('\n').trim();
  if (memBody) {
    sections.push(`## Shared memory (.supercha/MEMORY.md)\n${recentMemory(memBody, BUDGET.memory)}`);
    parts.push({ name: 'MEMORY.md', chars: Math.min(memBody.length, BUDGET.memory) });
  }
  if (rules.length) {
    let left = BUDGET.rules;
    const blocks = [];
    for (const r of rules) {
      if (left <= 200) break;
      const body = clip(r.text.trim(), left);
      left -= body.length;
      blocks.push(`### ${r.path}\n${body}`);
      parts.push({ name: r.path, chars: body.length });
    }
    sections.push(`## Project rules from other AI tools\n${blocks.join('\n\n')}`);
  }
  const text = sections.join('\n\n');
  return { text, parts, chars: text.length, scanAt: scan.at };
}

/** Write the context for Claude's --append-system-prompt-file. */
async function writeContextFile(root, agent, text) {
  const file = path.join(ws.paths(root).dir, 'cache', `context-${agent}.md`);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, text);
  return file;
}

const DEEP_PROMPT = `Analyze this codebase and write a concise project brief to .supercha/PROJECT.md (overwrite it). Other AI agents will read it as background before every task, so make it dense and factual — no marketing, no filler. Max ~120 lines, in English. Sections:

1. Purpose — what the product/game/app is, in 2-3 sentences.
2. Architecture — main modules/systems and how they talk to each other (name real folders/classes).
3. Key locations — a table: concern → path (entry points, core gameplay/business logic, UI, data/config, networking, tests, build scripts).
4. Conventions — naming, folder layout, patterns used (DI, events, ScriptableObjects, state management…), code style that new code must follow.
5. Build, run, test — exact commands or editor steps; how to verify a change.
6. Pitfalls — things that are easy to break, generated or vendor code not to edit, platform quirks.

Read code to confirm every claim; do not guess. Do not modify any file other than .supercha/PROJECT.md. When done, reply with a 3-line summary.`;

module.exports = { scanProject, getScan, getScans, buildContext, writeContextFile, ruleFiles, readsItself, DEEP_PROMPT };
