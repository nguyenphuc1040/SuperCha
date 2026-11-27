// Drives the real hook script the way Claude Code would, against a live PermissionServer.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');

const HOOK = path.join(__dirname, '..', 'electron', 'hooks', 'permission-hook.cjs');

function runHook(env, payload) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [HOOK], { env: { ...process.env, ...env } });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.on('close', (code) => resolve({ code, out }));
    p.stdin.end(JSON.stringify(payload));
  });
}

test('hook forwards to the UI and returns its decision', async () => {
  let seen;
  const s = new PermissionServer((req) => { seen = req; setTimeout(() => s.decide(req.id, 'deny'), 50); });
  const port = await s.listen();
  const env = { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: s.token, SUPERCHA_RUN_ID: 'r1', SUPERCHA_AGENT: 'claude' };

  const r = await runHook(env, { tool_name: 'Bash', tool_input: { command: 'git push' }, cwd: '.' });
  assert.strictEqual(seen.risk, 'danger');
  assert.strictEqual(JSON.parse(r.out).hookSpecificOutput.permissionDecision, 'deny');

  const read = await runHook(env, { tool_name: 'Read', tool_input: { file_path: 'a' } });
  assert.strictEqual(read.out, '', 'read-only tools pass through without a prompt');

  s.runAutonomy.set('r2', 'edits');
  const edit = await runHook({ ...env, SUPERCHA_RUN_ID: 'r2' }, { tool_name: 'Edit', tool_input: { file_path: 'a' } });
  assert.strictEqual(JSON.parse(edit.out).hookSpecificOutput.permissionDecision, 'allow');

  const bad = await runHook({ ...env, SUPERCHA_TOKEN: 'wrong' }, { tool_name: 'Bash', tool_input: {} });
  assert.strictEqual(bad.out, '', 'bad token falls back to normal CLI rules');
  s.close();
});
