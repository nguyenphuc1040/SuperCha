// Multi-folder projects, orchestrator wiring and context across folders — no real CLI needed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Store } = require('../electron/core/store.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const { buildContext } = require('../electron/core/context.cjs');
const { AGENTS } = require('../electron/agents/index.cjs');

const tmp = (p) => fs.mkdtempSync(path.join(os.tmpdir(), p));

test('store keeps several folders per project and migrates v1 projects', () => {
  const dir = tmp('store-');
  const a = path.join(dir, 'a'), b = path.join(dir, 'b');
  fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ projects: [{ id: 'old', name: 'Old', path: a }], threads: [] }));
  const s = new Store(path.join(dir, 'data.json'));
  assert.deepEqual(s.project('old').folders, [path.resolve(a)]);

  const p = s.createProject({ name: '', folders: [a, b, a] });
  assert.deepEqual(p.folders, [path.resolve(a), path.resolve(b)], 'duplicates dropped, order kept');
  assert.equal(p.name, 'a');
  assert.equal(p.path, path.resolve(a));

  s.updateProject(p.id, { folders: [b, a], name: 'Game' });
  assert.equal(s.project(p.id).path, path.resolve(b), 'first folder becomes primary');
  assert.throws(() => s.updateProject(p.id, { folders: [] }));
  assert.throws(() => s.createProject({ folders: [] }));
  assert.equal(s.projectByFolder(b).id, p.id);
});

test('runAgent hands extra folders, MCP and context to the CLI', async () => {
  const cwd = tmp('run-'), extra = tmp('run-extra-');
  let started;
  const runner = { start: async (o) => { started = o; return { ok: true, code: 0, text: 'ok', sessionId: 's1' }; } };
  const permissions = { runAutonomy: new Map(), cancelRun() {}, ask: async () => 'allow' };
  const extensions = { servers: () => ({ demo: { command: 'node', args: ['x.js'] } }), context: () => 'SKILL-TEXT' };
  const o = new Orchestrator({ runner, permissions, extensions, contextFor: async () => 'CTX' });

  const r = await o.runAgent('claude', 'hello', { cwd, extraDirs: [extra] });
  assert.equal(r.ok, true);
  const built = AGENTS.claude.build(started.prompt, started.ctx);
  const i = built.args.indexOf('--add-dir');
  assert.equal(built.args[i + 1], extra);
  assert.ok(built.args.includes('--mcp-config'), 'plugin MCP servers reach Claude');
  const ctxFile = built.args[built.args.indexOf('--append-system-prompt-file') + 1];
  const ctxText = fs.readFileSync(ctxFile, 'utf8');
  assert.match(ctxText, /CTX/);
  assert.match(ctxText, /SKILL-TEXT/, 'skills go into the system prompt');
  assert.equal(started.prompt, 'hello', 'the user message is not padded with skills');

  await o.runAgent('antigravity', 'hi', { cwd, extraDirs: [extra] });
  assert.deepEqual(AGENTS.antigravity.build('', started.ctx).args.slice(0, 3), ['acp', '--add-dir', extra]);
  assert.match(started.ctx.systemAppend, /SKILL-TEXT/);
});

test('context covers every folder and shares rules from extra folders', async () => {
  const main = tmp('ctx-main-'), lib = tmp('ctx-lib-');
  fs.writeFileSync(path.join(main, 'CLAUDE.md'), 'main-claude-rule');
  fs.writeFileSync(path.join(lib, 'CLAUDE.md'), 'lib-claude-rule');
  fs.writeFileSync(path.join(lib, 'package.json'), JSON.stringify({ name: 'shared-lib' }));
  const c = await buildContext(main, 'claude', [lib]);
  assert.ok(!c.text.includes('main-claude-rule'), 'Claude reads its own CLAUDE.md in the working folder');
  assert.ok(c.text.includes('lib-claude-rule'), 'but not the one in an extra folder, so SuperCha sends it');
  assert.match(c.text, /Additional folder: /);
  assert.match(c.text, /shared-lib/);
  assert.ok(!fs.existsSync(path.join(lib, '.supercha')), 'nothing is written into extra folders');
});

test('codex reads its model catalog cache and passes the effort level', () => {
  const codex = AGENTS.codex;
  const dir = tmp('codex-home-');
  const file = path.join(dir, 'models_cache.json');
  fs.writeFileSync(file, JSON.stringify({ models: [
    { slug: 'gpt-x-sol', display_name: 'GPT-X Sol', supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'hidden-one', visibility: 'hide' },
    { id: 'plain-model' },
  ] }));
  const list = codex.readModelCache(file);
  assert.deepEqual(list.map((m) => m.id), ['gpt-x-sol', 'plain-model']);
  assert.deepEqual(list[0].efforts, ['low', 'high']);
  assert.deepEqual(codex.readModelCache(path.join(dir, 'missing.json')), []);
  const args = codex.build('p', { model: 'gpt-x-sol', effort: 'high' }).args;
  assert.deepEqual(args.slice(args.indexOf('-m'), args.indexOf('-m') + 4), ['-m', 'gpt-x-sol', '-c', 'model_reasoning_effort="high"']);
});

test('custom model names are kept per CLI and merged into its list', async () => {
  const { AgentService } = require('../electron/services/agentService.cjs');
  const store = { data: { prefs: {}, quota: {} }, save() {} };
  const svc = new AgentService({ store, bus: { send() {} } });
  svc.models.set('codex', [{ id: '', name: 'Mặc định', efforts: ['low', 'high'] }]);
  const list = await svc.addCustomModel('codex', 'gpt-6.2-sol');
  assert.deepEqual(list.map((m) => m.id), ['', 'gpt-6.2-sol']);
  assert.deepEqual(list[1].efforts, ['low', 'high']);
  assert.throws(() => svc.addCustomModel('codex', 'bad name; rm -rf'), /Tên model/);
  assert.deepEqual((await svc.removeCustomModel('codex', 'gpt-6.2-sol')).map((m) => m.id), ['']);
});

test('codex resume uses the order and flags `codex exec resume` accepts', () => {
  const fresh = AGENTS.codex.build('p', { extraDirs: ['D:/lib'] }).args;
  assert.deepEqual(fresh.slice(0, 1), ['exec']);
  assert.ok(!fresh.includes('--sandbox') && !fresh.includes('--add-dir') && !fresh.includes('--full-auto'));
  assert.ok(fresh.includes('sandbox_mode="workspace-write"'));
  assert.ok(fresh.includes('sandbox_workspace_write.writable_roots=["D:/lib"]'));
  const resumed = AGENTS.codex.build('p', { sessionId: 'abc' }).args;
  assert.deepEqual(resumed.slice(0, 2), ['exec', 'resume']);
  assert.deepEqual(resumed.slice(-2), ['abc', '-'], 'session id and stdin marker come last');
  const warn = AGENTS.codex.parse(JSON.stringify({ type: 'error', message: 'Codex is ignoring 1 unrecognized configuration setting.' }));
  assert.equal(warn[0].kind, 'raw', 'config warnings are not shown as errors');
});

test('codex rate limits from app-server become quota bars', () => {
  const q = AGENTS.codex.codexQuota({ rateLimitsByLimitId: { codex: { limitId: 'codex', primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1795771600 }, secondary: { usedPercent: 38, windowDurationMins: 10080, resetsAt: 1796266080 } } } });
  assert.equal(q.groups[0].name, 'Codex');
  assert.deepEqual(q.groups[0].buckets.map((b) => b.name), ['5 giờ', '7 ngày']);
  assert.ok(Math.abs(q.groups[0].buckets[0].remaining - 0.88) < 1e-9);
  assert.equal(q.groups[0].buckets[1].resetsAt, new Date(1796266080 * 1000).toISOString());
  assert.throws(() => AGENTS.codex.codexQuota({}), /hạn mức/);
  assert.equal(AGENTS.codex.freeQuota, true);
});

test('plans from every CLI become one progress block', () => {
  const { applyEvent, newRunMessage } = require('../electron/core/messages.cjs');
  const { classify } = require('../electron/runtime/permissionServer.cjs');
  const m = newRunMessage({ id: 'm', agent: 'claude' });
  // SuperCha's MCP tool as Claude names it
  applyEvent(m, { kind: 'tool_call', id: 't1', tool: 'mcp__supercha__update_plan', input: { steps: [{ title: 'Đọc code', status: 'in_progress' }, { title: 'Sửa lỗi', status: 'pending' }] } });
  applyEvent(m, { kind: 'tool_result', id: 't1', output: 'Plan updated' });
  applyEvent(m, { kind: 'tool_call', id: 't2', tool: 'mcp__supercha__update_plan', input: { steps: [{ title: 'Đọc code', status: 'completed' }, { title: 'Sửa lỗi', status: 'in_progress' }] } });
  assert.deepEqual(m.blocks.map((b) => b.type), ['plan'], 'one plan block, no tool lines');
  assert.deepEqual(m.blocks[0].steps.map((s) => s.status), ['completed', 'in_progress']);
  // Claude's native TodoWrite, Codex's todo_list item, ACP plan, agy's MCP bridge
  const c = newRunMessage({ id: 'c' });
  applyEvent(c, { kind: 'tool_call', id: 'x', tool: 'TodoWrite', input: { todos: [{ content: 'A', status: 'completed', activeForm: 'Doing A' }, { content: 'B', status: 'in_progress', activeForm: 'Doing B' }] } });
  assert.equal(c.blocks[0].steps[1].active, 'Doing B');
  const codex = AGENTS.codex.parse(JSON.stringify({ type: 'item.updated', item: { id: 'p', type: 'todo_list', items: [{ text: 'A', completed: true }, { text: 'B', completed: false }, { text: 'C', completed: false }] } }));
  assert.deepEqual(codex[0].steps.map((s) => s.status), ['completed', 'in_progress', 'pending']);
  const { mapUpdate } = require('../electron/runtime/acpClient.cjs');
  assert.equal(mapUpdate({ sessionUpdate: 'plan', entries: [{ content: 'A', status: 'in_progress' }] })[0].kind, 'plan');
  const agy = newRunMessage({ id: 'a' });
  applyEvent(agy, { kind: 'tool_call', id: 'y', tool: 'call_mcp_tool', input: { ServerName: 'supercha', ToolName: 'update_plan', Arguments: JSON.stringify({ steps: [{ title: 'A', status: 'pending' }] }) } });
  assert.equal(agy.blocks[0].type, 'plan');
  // the progress tool never asks for permission
  assert.equal(classify('mcp__supercha__update_plan', {}), 'read');
});
