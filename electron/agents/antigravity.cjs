// Antigravity CLI adapter: `agy acp`, spoken to over the Agent Client Protocol
// (JSON-RPC on stdio, see runtime/acpClient.cjs).
const { execCapture } = require('../core/exec.cjs');
const { safeJson, addDirArgs } = require('./util.cjs');

const EFFORT_RE = /-(low|medium|high|xhigh)$/;
const EFFORT_NAME_RE = /\s*\((low|medium|high|xhigh)\)$/i;
const ORDER = ['low', 'medium', 'high', 'xhigh'];

/** `agy models` lists one id per model×effort; fold them into models with an effort list. */
function groupAgyModels(rows) {
  const byBase = new Map();
  for (const { id, name } of rows) {
    const m = id.match(EFFORT_RE);
    const base = m ? id.slice(0, -m[0].length) : id;
    if (!byBase.has(base)) byBase.set(base, { id: base, name: name.replace(EFFORT_NAME_RE, ''), efforts: [] });
    if (m) byBase.get(base).efforts.push(m[1]);
  }
  return [...byBase.values()].map((x) => ({ ...x, efforts: x.efforts.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b)) }));
}

/** Pick the concrete agy model id for a base model + effort. */
function resolveAgyModel(models, base, effort) {
  if (!base) return '';
  const m = models?.find((x) => x.id === base);
  if (!m?.efforts?.length) return base;
  const e = m.efforts.includes(effort) ? effort : m.efforts.includes('high') ? 'high' : m.efforts[m.efforts.length - 1];
  return `${base}-${e}`;
}

const adapter = {
  name: 'antigravity',
  label: 'Antigravity CLI',
  command: 'agy',
  strengths: 'fast implementation, browser tasks, web search',
  supportsApprovalUi: true,
  protocol: 'acp',
  // Context goes in via ACP _meta.antigravity.systemPrompt.append.
  contextMode: 'acp',
  freeQuota: true, // /usage is answered locally
  ownRuleFiles: ['GEMINI.md', 'AGENTS.md'],

  build(_prompt, ctx) {
    const args = ['acp', ...addDirArgs(ctx.extraDirs)];
    if (ctx.autonomy === 'full') args.push('--dangerously-skip-permissions');
    return { command: 'agy', args };
  },
  parse: () => [],
  async listModels() {
    const r = await execCapture('agy', ['models'], { timeout: 60000 });
    const models = r.stdout.split(/\r?\n/).map((l) => l.split('\t')).filter((p) => p.length >= 2 && p[0].trim())
      .map(([id, name]) => ({ id: id.trim(), name: name.trim() }));
    if (!models.length) throw new Error(r.stderr.trim() || 'agy models không trả về gì');
    return [{ id: '', name: 'Mặc định', desc: 'Model mặc định của Antigravity' }, ...groupAgyModels(models)];
  },
  // Effort is part of agy's model id (gemini-4-neon-high).
  resolveModel: resolveAgyModel,

  setup: {
    install: { label: 'Tải về', url: 'https://antigravity.google' },
    update: { label: 'Cập nhật', command: 'agy update' },
    login: { label: 'Đăng nhập', command: 'agy acp --login' },
  },
  async status() {
    const v = await execCapture('agy', ['--version'], { timeout: 30000 });
    let loggedIn = false;
    let error = null;
    try { await adapter.fetchQuota(); loggedIn = true; }
    catch (e) { error = e.message.slice(0, 200); }
    // agy keeps the signed-in Google account in ~/.gemini/google_accounts.json ({ active: email }).
    let account = null;
    try { account = JSON.parse(require('node:fs').readFileSync(require('node:path').join(require('node:os').homedir(), '.gemini', 'google_accounts.json'), 'utf8')).active ?? null; } catch { /* not signed in */ }
    return { version: v.stdout.trim().split(/\s/)[0] || null, loggedIn, account: loggedIn ? account ?? 'Tài khoản Google' : null, detail: loggedIn ? 'Google' : null, error };
  },
  // `/usage` is answered locally by the CLI: no model call, no quota spent.
  async fetchQuota() {
    const r = await execCapture('agy', ['--output-format', 'json', '-p=/usage'], { timeout: 60000 });
    const j = safeJson(r.stdout.trim().split(/\r?\n/).pop() ?? '');
    const groups = j?.command?.data?.groups;
    if (!groups) throw new Error(r.stderr.trim() || 'Không đọc được hạn mức Antigravity');
    return {
      groups: groups.map((g) => ({
        name: g.name,
        buckets: (g.buckets ?? []).map((b) => ({
          name: b.window === '5h' ? '5 giờ' : b.window === 'weekly' ? 'Tuần' : b.name,
          remaining: b.remaining_fraction,
          resetsAt: b.reset_time && !b.reset_time.startsWith('1970') ? b.reset_time : null,
        })),
      })),
      checkedAt: Date.now(),
    };
  },

  groupAgyModels, resolveAgyModel,
};

module.exports = adapter;
