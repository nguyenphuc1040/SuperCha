// E2E: an attached folder (outside the project) can be read by real agents.
// Usage: SUPERCHA_E2E_DIR=<dir> node test/e2e-folder.cjs [claude antigravity codex]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { Attachments } = require('../electron/core/attachments.cjs');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');

(async () => {
  const agents = process.argv.slice(2).length ? process.argv.slice(2) : ['claude', 'antigravity'];
  const base = process.env.SUPERCHA_E2E_DIR || os.tmpdir();
  const cwd = fs.mkdtempSync(path.join(base, 'supercha-fold-proj-'));
  const shared = fs.mkdtempSync(path.join(base, 'supercha-fold-shared-'));
  fs.mkdirSync(path.join(shared, 'docs'));
  fs.writeFileSync(path.join(shared, 'docs', 'secret.md'), 'The folder codeword is FOXTROT-46.');
  const store = new Attachments(fs.mkdtempSync(path.join(base, 'supercha-fold-data-')));
  const [folder] = await store.fromPaths([shared]);

  const runner = new CliRunner();
  const asked = [];
  const perms = new PermissionServer((req) => { asked.push(`${req.agentName}:${req.tool}`); perms.decide(req.id, 'allow'); });
  await perms.listen();
  const orch = new Orchestrator({ runner, permissions: perms, contextFor: async () => null });
  const models = { claude: 'claude-haiku-5-5', antigravity: 'gemini-3.8-flash-low', codex: 'gpt-6-luna' };
  const out = {};
  for (const agent of agents) {
    const r = await orch.runAgent(agent, 'In the attached folder there is a markdown file somewhere. Find it, read it and reply with only the codeword it contains.', { cwd, model: models[agent], attachments: [folder] });
    out[agent] = { ok: r.ok, answer: r.text.trim().split('\n').pop().slice(0, 120) };
  }
  console.log(JSON.stringify({ folder: folder.kind, out, permissionRequests: asked }, null, 2));
  perms.close();
  process.exit(0);
})();
