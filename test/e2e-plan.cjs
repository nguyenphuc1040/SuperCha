// E2E: real agents publish a step-by-step plan through SuperCha's update_plan tool, and the
// event stream folds into a progress block. Read-only task.
// Usage: SUPERCHA_E2E_DIR=<dir> node test/e2e-plan.cjs [claude antigravity codex]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const ws = require('../electron/core/workspace.cjs');
const { applyEvent, newRunMessage } = require('../electron/core/messages.cjs');

(async () => {
  const agents = process.argv.slice(2).length ? process.argv.slice(2) : ['claude', 'antigravity', 'codex'];
  const base = process.env.SUPERCHA_E2E_DIR || os.tmpdir();
  const cwd = fs.mkdtempSync(path.join(base, 'supercha-plan-'));
  for (const n of ['a', 'b', 'c']) fs.writeFileSync(path.join(cwd, `${n}.txt`), `line\n`.repeat(n.charCodeAt(0) - 96));
  const runner = new CliRunner();
  const asked = [];
  const perms = new PermissionServer((req) => { asked.push(`${req.agentName}:${req.tool}:${req.risk}`); perms.decide(req.id, 'allow'); });
  const port = await perms.listen();
  const hook = await ws.writeHookSettings(cwd + '-cfg', path.join(__dirname, '..', 'electron', 'hooks', 'permission-hook.cjs'));
  const orch = new Orchestrator({ runner, permissions: perms, hookSettingsPath: hook, hookEnv: { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: perms.token }, contextFor: async () => null });
  const models = { claude: 'claude-haiku-5-5', antigravity: 'gemini-3.8-flash-low', codex: process.env.CODEX_MODEL || 'gpt-6-luna' };
  const out = {};
  for (const agent of agents) {
    const msg = newRunMessage({ id: agent, agent });
    const updates = [];
    const onEv = (ev) => { if (ev.agentName === agent && applyEvent(msg, ev)) { const p = msg.blocks.find((b) => b.type === 'plan'); if (p) updates.push(p.steps.map((s) => s.status[0]).join('')); } };
    runner.on('event', onEv);
    const r = await orch.runAgent(agent, 'Làm việc này theo 3 bước: 1) liệt kê các file .txt ở đây, 2) đếm số dòng của từng file, 3) trả lời bằng một câu tóm tắt. Không sửa file nào.', { cwd, model: models[agent], autonomy: 'ask' });
    runner.off('event', onEv);
    const plan = msg.blocks.find((b) => b.type === 'plan');
    out[agent] = {
      ok: r.ok,
      steps: plan?.steps.map((s) => `${s.status === 'completed' ? '✓' : s.status === 'in_progress' ? '…' : '○'} ${s.title}`) ?? null,
      updates: [...new Set(updates)],
      toolLines: msg.blocks.filter((b) => b.type === 'tool').map((b) => b.tool).slice(0, 6),
      answer: r.text.trim().split('\n').pop().slice(0, 140),
    };
  }
  console.log(JSON.stringify({ out, permissionPrompts: asked }, null, 2));
  perms.close();
  process.exit(0);
})();
