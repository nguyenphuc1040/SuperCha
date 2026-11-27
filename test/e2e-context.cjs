// E2E: does project context reach each agent?
// AGENTS.md holds codeword A (Claude does not read AGENTS.md by itself),
// CLAUDE.md holds codeword B (Antigravity does not read CLAUDE.md by itself),
// PROJECT.md holds codeword C (only SuperCha delivers it).
// Usage: SUPERCHA_E2E_DIR=<dir outside trusted folders> node test/e2e-context.cjs
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const { buildContext } = require('../electron/core/context.cjs');
const ws = require('../electron/core/workspace.cjs');

(async () => {
  const dir = fs.mkdtempSync(path.join(process.env.SUPERCHA_E2E_DIR || os.tmpdir(), 'supercha-ctx-'));
  fs.writeFileSync(path.join(dir, 'AGENTS.md'), '# Rules\n- The deploy codeword is ALPHA-31.\n');
  fs.writeFileSync(path.join(dir, 'CLAUDE.md'), '# Rules\n- The release codeword is BRAVO-52.\n');
  fs.mkdirSync(path.join(dir, '.supercha'), { recursive: true });
  fs.writeFileSync(path.join(dir, '.supercha', 'PROJECT.md'), '# Brief\nThe project codeword is CHARLIE-74.\n');
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'ctx-demo', scripts: { test: 'node --test' } }));

  const runner = new CliRunner();
  const perms = new PermissionServer((req) => perms.decide(req.id, 'deny'));
  const port = await perms.listen();
  const hook = await ws.writeHookSettings(dir + '-cfg', path.join(__dirname, '..', 'electron', 'hooks', 'permission-hook.cjs'));
  const orch = new Orchestrator({
    runner, permissions: perms, hookSettingsPath: hook,
    hookEnv: { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: perms.token },
    contextFor: async (cwd, agent) => (await buildContext(cwd, agent)).text,
  });
  const q = 'Without using any tools or reading files: list the deploy codeword, the release codeword and the project codeword you were given, as three words separated by spaces. Write UNKNOWN for any you were not given.';
  const out = {};
  for (const [agent, model] of [['claude', 'claude-haiku-5-5'], ['antigravity', 'gemini-3.8-flash-low']]) {
    const r = await orch.runAgent(agent, q, { cwd: dir, autonomy: 'ask', model });
    out[agent] = r.text.trim();
  }
  console.log(JSON.stringify(out, null, 2));
  perms.close();
  process.exit(0);
})();
