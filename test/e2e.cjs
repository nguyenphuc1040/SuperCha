// End-to-end smoke test against the real CLIs (uses a little of your quota).
// Usage: node test/e2e.cjs [claude|gemini|codex]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const ws = require('../electron/core/workspace.cjs');

(async () => {
  const agent = process.argv[2] || 'claude';
  const dir = fs.mkdtempSync(path.join(process.env.SUPERCHA_E2E_DIR || os.tmpdir(), 'supercha-e2e-'));
  const runner = new CliRunner();
  const asked = [];
  const perms = new PermissionServer((req) => { asked.push(req); perms.decide(req.id, 'allow'); });
  const port = await perms.listen();
  const hook = await ws.writeHookSettings(dir + '-cfg', path.join(__dirname, '..', 'electron', 'hooks', 'permission-hook.cjs'));
  const orch = new Orchestrator({ runner, permissions: perms, hookSettingsPath: hook, hookEnv: { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: perms.token } });
  const kinds = {};
  runner.on('event', (e) => { kinds[e.kind] = (kinds[e.kind] || 0) + 1; if (e.kind === 'error') console.log('error:', e.text); if (e.kind === 'raw-line' && e.stream === 'stderr') console.log('stderr:', e.text); });

  const res = await orch.runAgent(agent, 'Create a file named hello.txt in the current directory containing exactly: hi from supercha. Then reply DONE.', { cwd: dir, autonomy: 'ask', model: process.argv[3] || '' });
  const file = path.join(dir, 'hello.txt');
  console.log(JSON.stringify({ agent, ok: res.ok, code: res.code, text: res.text.slice(0, 200), sessionId: res.sessionId, events: kinds, permissionRequests: asked.map((a) => `${a.tool}:${a.risk}`), fileContent: fs.existsSync(file) ? fs.readFileSync(file, 'utf8').trim() : null }, null, 2));
  perms.close();
  process.exit(0);
})();
