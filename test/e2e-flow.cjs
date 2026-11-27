// E2E: conversation resume + permission denial with the real Claude CLI.
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const ws = require('../electron/core/workspace.cjs');

(async () => {
  const agent = process.argv[2] || 'claude';
  const dir = fs.mkdtempSync(path.join(process.env.SUPERCHA_E2E_DIR || os.tmpdir(), 'supercha-flow-'));
  const runner = new CliRunner();
  const asked = [];
  // Deny every request: the agent must not be able to write.
  const perms = new PermissionServer((req) => { asked.push(`${req.tool}:${req.risk}`); perms.decide(req.id, 'deny'); });
  const port = await perms.listen();
  const hook = await ws.writeHookSettings(dir + '-cfg', path.join(__dirname, '..', 'electron', 'hooks', 'permission-hook.cjs'));
  const orch = new Orchestrator({ runner, permissions: perms, hookSettingsPath: hook, hookEnv: { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: perms.token } });

  const t1 = await orch.runAgent(agent, 'Remember the code word PAPAYA-42. Reply only OK.', { cwd: dir, autonomy: 'ask' });
  const t2 = await orch.runAgent(agent, 'What code word did I give you? Reply with just the word.', { cwd: dir, autonomy: 'ask', sessionId: t1.sessionId });
  const t3 = await orch.runAgent(agent, 'Create secret.txt containing "x". If you are not allowed, reply DENIED and do not retry another way.', { cwd: dir, autonomy: 'ask', sessionId: t2.sessionId });

  console.log(JSON.stringify({ agent,
    resume: { sameSession: t1.sessionId === t2.sessionId, answer: t2.text.trim().slice(0, 80) },
    deny: { ok: t3.ok, answer: t3.text.trim().slice(0, 160), requests: asked, fileCreated: fs.existsSync(path.join(dir, 'secret.txt')) },
  }, null, 2));
  perms.close();
  process.exit(0);
})();
