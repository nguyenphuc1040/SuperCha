const test = require('node:test');
const assert = require('node:assert');
const { AGENTS } = require('../electron/agents/index.cjs');
const { parseClaude, claudeQuota } = require('../electron/agents/claude.cjs');
const { parseCodex } = require('../electron/agents/codex.cjs');
const { applyEvent, newRunMessage, transcript } = require('../electron/core/messages.cjs');
const { mapUpdate, acpRisk } = require('../electron/runtime/acpClient.cjs');
const { parsePlan, resolveInside } = require('../electron/core/workspace.cjs');
const { classify } = require('../electron/runtime/permissionServer.cjs');
const { route } = require('../electron/runtime/orchestrator.cjs');

test('parseClaude maps stream-json events', () => {
  assert.deepStrictEqual(parseClaude('{"type":"system","subtype":"init","session_id":"s1","model":"m"}'), [{ kind: 'session', sessionId: 's1', model: 'm' }]);
  const a = parseClaude(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text: 'hi' }, { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }] } }));
  // Text arrives as stream_event deltas; full assistant messages only contribute tool calls.
  assert.strictEqual(a.length, 1);
  assert.strictEqual(a[0].tool, 'Bash');
  const u = parseClaude(JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: [{ type: 'text', text: 'out' }] }] } }));
  assert.strictEqual(u[0].output, 'out');
  const r = parseClaude('{"type":"result","subtype":"success","result":"done","total_cost_usd":0.01,"session_id":"s1"}');
  assert.strictEqual(r[0].ok, true);
  assert.deepStrictEqual(parseClaude('not json'), [{ kind: 'raw', text: 'not json' }]);
});

test('parseCodex maps exec --json items', () => {
  assert.strictEqual(parseCodex('{"type":"thread.started","thread_id":"x"}')[0].sessionId, 'x');
  const c = parseCodex('{"type":"item.started","item":{"id":"i1","type":"command_execution","command":"npm test"}}');
  assert.deepStrictEqual(c[0].input, { command: 'npm test' });
  assert.strictEqual(parseCodex('{"type":"item.completed","item":{"type":"agent_message","text":"ok"}}')[0].text, 'ok');
});

test('ACP updates map to unified events', () => {
  assert.deepStrictEqual(mapUpdate({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'hi' } }), [{ kind: 'text', text: 'hi', delta: true }]);
  assert.strictEqual(mapUpdate({ sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 't' } })[0].kind, 'thought');
  const call = mapUpdate({ sessionUpdate: 'tool_call', toolCallId: 'c1', name: 'run_command', status: 'in_progress', kind: 'execute', rawInput: { CommandLine: 'ls' } });
  assert.deepStrictEqual(call, [{ kind: 'tool_call', id: 'c1', tool: 'run_command', input: { CommandLine: 'ls' } }]);
  const res = mapUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'failed', rawOutput: 'denied' });
  assert.deepStrictEqual(res, [{ kind: 'tool_result', id: 'c1', output: 'denied', isError: true }]);
  assert.deepStrictEqual(mapUpdate({ sessionUpdate: 'tool_call_update', toolCallId: 'c1', status: 'in_progress' }), []);
  assert.deepStrictEqual(mapUpdate({ sessionUpdate: 'usage_update' }), []);
});

test('ACP tool kinds map to risk', () => {
  assert.strictEqual(acpRisk({ kind: 'execute', rawInput: { CommandLine: 'git push' } }, classify), 'danger');
  assert.strictEqual(acpRisk({ kind: 'execute', rawInput: { CommandLine: 'npm test' } }, classify), 'exec');
  assert.strictEqual(acpRisk({ kind: 'edit' }, classify), 'edit');
  assert.strictEqual(acpRisk({ kind: 'read' }, classify), 'read');
});

test('adapters build headless commands', () => {
  const c = AGENTS.claude.build('p', { autonomy: 'edits', model: 'opus', sessionId: 'abc', mcpConfigPath: 'm.json', hookSettingsPath: 'h.json' });
  assert.deepStrictEqual(c.args, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--model', 'opus', '--resume', 'abc', '--mcp-config', 'm.json', '--permission-mode', 'acceptEdits', '--settings', 'h.json']);
  assert.strictEqual(c.stdin, 'p');
  assert.ok(AGENTS.codex.build('p', {}).args.includes('--json'));
  assert.deepStrictEqual(AGENTS.antigravity.build('p', { autonomy: 'ask' }), { command: 'agy', args: ['acp'] });
  assert.ok(AGENTS.antigravity.build('p', { autonomy: 'full' }).args.includes('--dangerously-skip-permissions'));
});

test('parsePlan extracts open checklist tasks with details', () => {
  const md = '# Plan\n\n- [ ] Add login\n  files: a.ts\n  done when: tests pass\n- [x] Old task\n- [ ] Write docs\nOutro';
  const t = parsePlan(md);
  assert.strictEqual(t.length, 2);
  assert.strictEqual(t[0].title, 'Add login');
  assert.match(t[0].detail, /files: a.ts/);
});

test('resolveInside blocks path escapes', () => {
  assert.throws(() => resolveInside('C:/w', '../x'));
  assert.ok(resolveInside('C:/w', 'src/a.js'));
});

test('classify flags risky commands', () => {
  assert.strictEqual(classify('Read', {}), 'read');
  assert.strictEqual(classify('Edit', {}), 'edit');
  assert.strictEqual(classify('Bash', { command: 'npm test' }), 'exec');
  assert.strictEqual(classify('Bash', { command: 'rm -rf build' }), 'danger');
  assert.strictEqual(classify('Bash', { command: 'git push origin main' }), 'danger');
});

test('router picks by intent', () => {
  assert.strictEqual(route('please review this module', ['claude', 'antigravity']), 'claude');
  assert.strictEqual(route('fix the bug in parser', ['claude', 'codex']), 'codex');
  assert.strictEqual(route('fix the bug in parser', ['claude']), 'claude');
});

test('router sends web tasks to antigravity', () => {
  assert.strictEqual(route('search the web for the latest docs', ['claude', 'antigravity']), 'antigravity');
});

test('claude partial deltas and rate limits', () => {
  const d = parseClaude(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hel' } } }));
  assert.deepStrictEqual(d, [{ kind: 'text', text: 'Hel', delta: true }]);
  const q = claudeQuota({ unifiedWindows: { five_hour: { utilization: 0.14, resetsAt: 1795767000 }, seven_day: { utilization: 0.28, resetsAt: 1795870800 } } });
  assert.strictEqual(q.groups[0].buckets.length, 2);
  assert.ok(Math.abs(q.groups[0].buckets[0].remaining - 0.86) < 1e-9);
  assert.strictEqual(parseClaude(JSON.stringify({ type: 'rate_limit_event', rate_limit_info: {} }))[0].kind, 'quota');
});

test('applyEvent folds a stream into a compact message', () => {
  const m = newRunMessage({ id: 'm', agent: 'claude', model: '', runId: 'r' });
  applyEvent(m, { kind: 'thought', text: 'hm', delta: true });
  applyEvent(m, { kind: 'thought', text: 'm', delta: true });
  applyEvent(m, { kind: 'tool_call', id: 't', tool: 'Bash', input: { command: 'ls' } });
  applyEvent(m, { kind: 'tool_result', id: 't', output: 'a.txt' });
  applyEvent(m, { kind: 'text', text: 'Hel', delta: true });
  applyEvent(m, { kind: 'text', text: 'lo', delta: true });
  applyEvent(m, { kind: 'result', ok: true, text: 'Hello', costUsd: 0.01 });
  applyEvent(m, { kind: 'status', status: 'done' });
  assert.deepStrictEqual(m.blocks.map((b) => b.type), ['thought', 'tool', 'text']);
  assert.strictEqual(m.blocks[0].text, 'hmm');
  assert.strictEqual(m.blocks[1].input, 'ls');
  assert.strictEqual(m.blocks[1].status, 'ok');
  assert.strictEqual(m.blocks[2].text, 'Hello');
  assert.strictEqual(m.status, 'done');
  assert.strictEqual(m.costUsd, 0.01);
});

test('stopped runs keep their label', () => {
  const m = newRunMessage({ id: 'm', agent: 'claude', model: '', runId: 'r' });
  m.status = 'stopped';
  applyEvent(m, { kind: 'status', status: 'failed' });
  assert.strictEqual(m.status, 'stopped');
});

test('transcript hands earlier turns to a new agent', () => {
  const t = transcript([{ role: 'user', text: 'hi' }, { role: 'assistant', kind: 'run', agent: 'claude', blocks: [{ type: 'text', text: 'hello' }] }]);
  assert.strictEqual(t, 'USER: hi\n\nCLAUDE: hello');
});

test('transcript hands over tool activity, failures and the plan', () => {
  const t = transcript([{ role: 'user', text: 'fix it' }, { role: 'assistant', kind: 'run', agent: 'claude', status: 'failed', blocks: [
    { type: 'tool', tool: 'Read', input: 'src/a.ts', status: 'ok', output: 'secret file body' },
    { type: 'tool', tool: 'Bash', input: 'npm test', status: 'error', output: 'FAIL expected 1 got 2' },
    { type: 'plan', steps: [{ title: 'Fix bug', status: 'in_progress' }] },
    { type: 'error', text: 'quota exceeded' },
  ] }]);
  assert.match(t, /CLAUDE \(failed\):/);
  assert.match(t, /- Read: src\/a\.ts\n/);
  assert.match(t, /- Bash: npm test \[FAILED\] -> FAIL expected 1 got 2/);
  assert.match(t, /- error: quota exceeded/);
  assert.match(t, /- plan: \[~\] Fix bug/);
  assert.ok(!t.includes('secret file body'), 'successful tool output stays out');
});

test('long transcripts keep the first request and the newest entries whole', () => {
  const msgs = [{ role: 'user', text: 'GOAL build X' }];
  for (let i = 0; i < 50; i++) msgs.push({ role: 'user', text: `msg ${i} ` + 'x'.repeat(80) });
  const t = transcript(msgs, 800);
  assert.ok(t.length <= 800);
  assert.ok(t.startsWith('USER (first message): GOAL build X'));
  assert.match(t, /earlier entries omitted/);
  assert.ok(t.endsWith(msgs[50].text));
  assert.ok(!t.includes('msg 0 '));
});

test('project context shares other tools rules but not the agent own file', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { buildContext } = require('../electron/core/context.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-unit-'));
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'claude-rule-xyz');
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), 'agents-rule-xyz');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'demo', scripts: { test: 'vitest' }, devDependencies: { vitest: '1' } }));
  const forClaude = await buildContext(dir, 'claude');
  const forAgy = await buildContext(dir, 'antigravity');
  assert.ok(!forClaude.text.includes('claude-rule-xyz') && forClaude.text.includes('agents-rule-xyz'));
  assert.ok(forAgy.text.includes('claude-rule-xyz') && !forAgy.text.includes('agents-rule-xyz'));
  assert.match(forClaude.text, /npm run test/);
  assert.match(forClaude.text, /Node\.js \(demo\): vitest/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('context goes in the system prompt for claude/acp, prepended for others', async () => {
  const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path');
  const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
  const o = new Orchestrator({ runner: {}, permissions: {} });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctx-apply-'));
  const c1 = { cwd: dir };
  assert.strictEqual(await o.applyContext('claude', AGENTS.claude, c1, 'task', 'CTX'), 'task');
  assert.ok(fs.readFileSync(c1.systemPromptFile, 'utf8') === 'CTX');
  const c2 = { cwd: dir };
  assert.strictEqual(await o.applyContext('antigravity', AGENTS.antigravity, c2, 'task', 'CTX'), 'task');
  assert.strictEqual(c2.systemAppend, 'CTX');
  assert.match(await o.applyContext('codex', AGENTS.codex, { cwd: dir }, 'task', 'CTX'), /CTX[\s\S]*task$/);
  assert.match(await o.applyContext('codex', AGENTS.codex, { cwd: dir, sessionId: 's' }, 'task', 'CTX'), /CTX[\s\S]*task$/);
  fs.rmSync(dir, { recursive: true, force: true });
});
test('built-in report tools are enabled and read-only while publish stays approval-controlled',()=>{
 const ctx={mcpServers:{supercha_pipelines:{command:'node',args:['pipeline-server.cjs']}}};const claude=AGENTS.claude.build('report',ctx).args;assert(claude.includes('mcp__supercha_pipelines__analytics_get_report'));assert(!claude.includes('mcp__supercha_pipelines__pipeline_publish'));assert(AGENTS.codex.build('report',ctx).args.includes('mcp_servers.supercha_pipelines.enabled=true'));assert(AGENTS.codex.build('report',ctx).args.includes('mcp_servers.supercha_pipelines.required=true'));assert.equal(classify('mcp__supercha_pipelines__project_get_context',{}),'read');assert.notEqual(classify('mcp__supercha_pipelines__pipeline_publish',{}),'read');
});
