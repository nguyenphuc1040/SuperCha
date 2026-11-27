// In-app setup tasks: output is streamed, the input box answers prompts, exit code is reported.
// Uses a fake setup step; nothing is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { AGENTS } = require('../electron/agents/index.cjs');
const { AgentService } = require('../electron/services/agentService.cjs');

test('setup task streams output, accepts input and reports the exit code', { skip: process.platform !== 'win32' }, async () => {
  const events = [];
  const bus = { send: (ch, payload) => { if (ch === 'cli:task') events.push(payload); } };
  const svc = new AgentService({ store: { data: { quota: {} }, save() {} }, bus });
  AGENTS.claude.setup.selftest = { label: 'Self test', command: "Write-Output 'step one'; $c = Read-Host 'code'; Write-Output \"got $c\"; exit 3" };
  try {
    const t = await svc.action('claude', 'selftest');
    await new Promise((r) => setTimeout(r, 1500));
    svc.taskInput(t.id, 'ABC-123');
    const last = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('task did not finish')), 20000);
      const poll = setInterval(() => { const e = events.at(-1); if (e?.done) { clearInterval(poll); clearTimeout(timer); resolve(e); } }, 100);
    });
    const lines = last.log.map((l) => l.line).join('\n');
    assert.match(lines, /step one/);
    assert.match(lines, /got ABC-123/);
    assert.equal(last.code, 3);
    await assert.rejects(() => svc.action('claude', 'nope'), /Không có thao tác/);
  } finally {
    delete AGENTS.claude.setup.selftest;
  }
});
