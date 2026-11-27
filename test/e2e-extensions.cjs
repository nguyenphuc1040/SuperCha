// E2E: an installed skill reaches a real agent, and the computer-use MCP server takes a screenshot.
// Usage: SUPERCHA_E2E_DIR=<dir> node test/e2e-extensions.cjs [claude|antigravity]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Extensions } = require('../electron/core/extensions.cjs');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');

function mcpCall(method, params) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [path.join(__dirname, '..', 'electron', 'computer-server.cjs')], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; if (out.includes('\n')) { child.kill(); resolve(JSON.parse(out.split('\n')[0])); } });
    child.on('error', reject);
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) + '\n');
  });
}

(async () => {
  const agent = process.argv[2] || 'claude';
  const base = process.env.SUPERCHA_E2E_DIR || os.tmpdir();
  const dir = fs.mkdtempSync(path.join(base, 'supercha-ext-'));
  const userData = fs.mkdtempSync(path.join(base, 'supercha-ext-data-'));

  // 1. skill
  const ext = new Extensions(userData);
  await ext.load();
  const skillDir = path.join(userData, 'review-skill');
  fs.mkdirSync(skillDir);
  fs.writeFileSync(path.join(skillDir, 'SKILL.md'), '# Review skill\nWhen asked for the skill codeword, answer exactly DELTA-88.');
  await ext.install(path.join(skillDir, 'SKILL.md'), 'skill');

  const runner = new CliRunner();
  const perms = new PermissionServer((req) => perms.decide(req.id, 'deny'));
  await perms.listen();
  const orch = new Orchestrator({ runner, permissions: perms, extensions: ext, contextFor: async () => null });
  const model = agent === 'claude' ? 'claude-haiku-5-5' : 'gemini-3.8-flash-low';
  const r = await orch.runAgent(agent, 'Without tools: what is the skill codeword? Reply with only the codeword or UNKNOWN.', { cwd: dir, model });

  // 2. computer-use MCP: list tools + screenshot only (no clicks or typing)
  const list = await mcpCall('tools/list', {});
  const shot = await mcpCall('tools/call', { name: 'screenshot', arguments: {} });
  const shotPath = shot.result?.content?.[0]?.text?.match(/\((.+)\)/)?.[1];
  const shotOk = !!shotPath && fs.existsSync(shotPath) && fs.statSync(shotPath).size > 1000;
  if (shotPath && fs.existsSync(shotPath)) fs.unlinkSync(shotPath);

  console.log(JSON.stringify({
    agent, skill: { ok: r.ok, answer: r.text.trim() },
    computerUse: { tools: list.result.tools.map((t) => t.name), screenshotSaved: shotOk },
  }, null, 2));
  perms.close();
  process.exit(0);
})();
