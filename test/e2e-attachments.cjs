// E2E: an attached image and an attached text file reach each real agent.
// Usage: SUPERCHA_E2E_DIR=<dir> node test/e2e-attachments.cjs [claude antigravity codex]
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { Attachments } = require('../electron/core/attachments.cjs');
const { CliRunner } = require('../electron/runtime/cliRunner.cjs');
const { PermissionServer } = require('../electron/runtime/permissionServer.cjs');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');

/** 64x64 PNG: left half red, right half blue. */
function png() {
  const w = 64, h = 64;
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw.set(x < 32 ? [220, 20, 20] : [20, 40, 220], o); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

(async () => {
  const agents = process.argv.slice(2).length ? process.argv.slice(2) : ['claude', 'antigravity', 'codex'];
  const base = process.env.SUPERCHA_E2E_DIR || os.tmpdir();
  const cwd = fs.mkdtempSync(path.join(base, 'supercha-att-'));
  const store = new Attachments(fs.mkdtempSync(path.join(base, 'supercha-att-data-')));
  const img = await store.saveDataUrl('data:image/png;base64,' + png().toString('base64'), 'colors.png');
  const note = path.join(cwd, '..', `note-${Date.now()}.txt`);
  fs.writeFileSync(note, 'The attachment codeword is ECHO-19.');
  const [file] = await store.saveFiles([note]);
  fs.unlinkSync(note);

  const runner = new CliRunner();
  const asked = [];
  const perms = new PermissionServer((req) => { asked.push(`${req.agentName}:${req.tool}`); perms.decide(req.id, 'allow'); });
  await perms.listen();
  const orch = new Orchestrator({ runner, permissions: perms, contextFor: async () => null });
  const models = { claude: 'claude-haiku-5-5', antigravity: 'gemini-3.8-flash-low', codex: 'gpt-6-luna' };
  const q = 'Two questions, answer in one short line: (1) what colors are the left and right halves of the attached image? (2) what is the codeword inside the attached text file (read it)?';
  const out = {};
  for (const agent of agents) {
    const r = await orch.runAgent(agent, q, { cwd, model: models[agent], attachments: [img, file] });
    out[agent] = { ok: r.ok, answer: r.text.trim().split('\n').slice(-3).join(' ').slice(0, 200) };
  }
  console.log(JSON.stringify({ out, permissionRequests: asked }, null, 2));
  perms.close();
  process.exit(0);
})();
