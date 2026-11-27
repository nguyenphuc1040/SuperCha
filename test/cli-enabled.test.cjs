const test = require('node:test');
const assert = require('node:assert/strict');
const { AgentService } = require('../electron/services/agentService.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const { ChatService } = require('../electron/services/chatService.cjs');
test('CLI switches persist and block status, quota, models and setup calls', async () => {
  let saved = 0;
  const store = { data: { prefs: {} }, save() { saved++; } };
  const svc = new AgentService({ store, bus: { send() {} } });
  assert.equal(svc.isEnabled('antigravity'), false, 'Antigravity starts switched off');
  assert.equal(svc.isEnabled('claude'), true);
  svc.setEnabled('antigravity', false);
  const restored = new AgentService({ store, bus: {} });
  assert.equal(restored.isEnabled('antigravity'), false);
  assert.deepEqual(await svc.status('antigravity'), { name: 'antigravity', enabled: false });
  await assert.rejects(svc.refreshQuota('antigravity'), /disabled/);
  await assert.rejects(svc.listModels('antigravity'), /disabled/);
  await assert.rejects(svc.action('antigravity', 'login'), /disabled/);
  assert.throws(() => svc.setEnabled('unknown', false), /Invalid/);
  assert.throws(() => svc.setEnabled('codex', 'false'), /Invalid/);
  svc.setEnabled('antigravity', true);
  assert.equal(svc.isEnabled('antigravity'), true);
  assert.equal(saved, 2);
});
test('orchestrator rejects disabled CLI before starting a process', async () => {
  let called = false;
  const o = new Orchestrator({ runner: { start() { called = true; } }, isAgentEnabled: () => false });
  await assert.rejects(o.runAgent('codex', 'hello', { cwd: process.cwd() }), /disabled/);
  assert.equal(called, false);
});
test('disabled team member is rejected before adding a user message', async () => {
  const thread = { messages: [] };
  const c = new ChatService({ store: { thread: () => thread }, agents: { assertEnabled(name) { if (name === 'antigravity') throw new Error('disabled'); } } });
  c.foldersFor = () => ({});
  await assert.rejects(c.send({ threadId: 't', text: 'hello', mode: 'team', team: { planner: 'codex', executors: ['antigravity'], reviewer: 'codex' } }), /disabled/);
  assert.equal(thread.messages.length, 0);
});

test('startup does not query disabled CLIs', () => {
  const svc = new AgentService({ store: { data: { prefs: { cliEnabled: { claude: false, codex: false, antigravity: false } } } }, bus: {} });
  svc.listModels = () => { throw new Error('Unexpected CLI query'); };
  svc.refreshQuota = () => { throw new Error('Unexpected quota query'); };
  svc.warmUp();
});
