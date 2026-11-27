// Several accounts per CLI, the way the CLIs support it themselves: each extra account gets
// its own config folder (Claude Code: CLAUDE_CONFIG_DIR, Codex: CODEX_HOME) and the user
// signs in to it with the CLI's own login. SuperCha never reads, copies or stores tokens;
// it only picks which folder a run uses. The built-in "default" account is the CLI's
// normal folder (~/.claude, ~/.codex).
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const ENV_VAR = { claude: 'CLAUDE_CONFIG_DIR', codex: 'CODEX_HOME' };
const DEFAULT = 'default';

class Accounts {
  constructor({ store, root }) {
    this.store = store;
    this.root = root; // <userData>/accounts
  }

  supports(agent) { return Object.hasOwn(ENV_VAR, agent); }

  extra(agent) { return this.store.data.accounts?.[agent] ?? []; }

  /** Accounts of one CLI, default first. */
  list(agent) {
    if (!this.supports(agent)) return [{ id: DEFAULT, label: null }];
    const labels = this.store.data.accountLabels?.[agent] ?? {};
    const seen = this.store.data.accountInfo?.[agent] ?? {};
    return [{ id: DEFAULT, label: labels[DEFAULT] ?? null, ...seen[DEFAULT] }, ...this.extra(agent).map((a) => ({ id: a.id, label: a.label, ...seen[a.id] }))];
  }

  all() {
    return Object.fromEntries(Object.keys(ENV_VAR).map((agent) => [agent, { accounts: this.list(agent), active: this.active(agent) }]));
  }

  /** Last known sign-in (email, plan) of an account, shown in the account pickers. null = signed out. */
  remember(agent, id, info) {
    if (!this.supports(agent)) return;
    const all = this.store.data.accountInfo ?? {};
    const prev = JSON.stringify(all[agent]?.[id] ?? null);
    const next = info ? { email: info.email, detail: info.detail, signedIn: true } : { signedIn: false };
    if (prev === JSON.stringify(next)) return;
    this.store.data.accountInfo = { ...all, [agent]: { ...all[agent], [id]: next } };
    this.store.save();
  }

  has(agent, id) { return id === DEFAULT || this.extra(agent).some((a) => a.id === id); }

  /** Account used when nothing else is chosen (the last one picked). */
  active(agent) {
    const id = this.store.data.prefs?.activeAccount?.[agent];
    return id && this.has(agent, id) ? id : DEFAULT;
  }

  setActive(agent, id) {
    if (!this.supports(agent) || !this.has(agent, id)) throw new Error('Không tìm thấy tài khoản');
    this.store.data.prefs.activeAccount = { ...this.store.data.prefs.activeAccount, [agent]: id };
    this.store.save();
    return this.all();
  }

  /** A requested account if it still exists, else the active one. */
  resolve(agent, id) { return this.supports(agent) && id && this.has(agent, id) ? id : this.active(agent); }

  dir(agent, id) { return path.join(this.root, agent, id); }

  /** Environment for a CLI process using this account ({} = the CLI's normal folder). */
  envFor(agent, id) {
    if (!this.supports(agent) || !id || id === DEFAULT || !this.has(agent, id)) return {};
    return { [ENV_VAR[agent]]: this.dir(agent, id) };
  }

  /** Keys that must not mix between accounts (sessions, quota): plain agent name for default. */
  key(agent, id) { return !id || id === DEFAULT ? agent : `${agent}@${id}`; }

  add(agent, label) {
    if (!this.supports(agent)) throw new Error('CLI này chưa hỗ trợ nhiều tài khoản');
    const name = cleanLabel(label);
    const id = randomUUID().slice(0, 8);
    fs.mkdirSync(this.dir(agent, id), { recursive: true });
    this.store.data.accounts = { ...this.store.data.accounts, [agent]: [...this.extra(agent), { id, label: name, createdAt: Date.now() }] };
    this.store.save();
    return { id, label: name };
  }

  rename(agent, id, label) {
    const name = cleanLabel(label, true);
    if (id === DEFAULT) {
      this.store.data.accountLabels = { ...this.store.data.accountLabels, [agent]: { ...this.store.data.accountLabels?.[agent], [DEFAULT]: name || null } };
    } else {
      const a = this.extra(agent).find((x) => x.id === id);
      if (!a) throw new Error('Không tìm thấy tài khoản');
      a.label = name || a.label;
    }
    this.store.save();
    return this.all();
  }

  /** Forget an extra account and delete its config folder (its sign-in and history). */
  remove(agent, id) {
    if (id === DEFAULT) throw new Error('Không xoá được tài khoản mặc định của CLI');
    if (!this.extra(agent).some((a) => a.id === id)) throw new Error('Không tìm thấy tài khoản');
    this.store.data.accounts[agent] = this.extra(agent).filter((a) => a.id !== id);
    if (this.store.data.accountInfo?.[agent]) delete this.store.data.accountInfo[agent][id];
    if (this.store.data.prefs.activeAccount?.[agent] === id) delete this.store.data.prefs.activeAccount[agent];
    const dir = this.dir(agent, id);
    // Only ever delete inside our own accounts folder.
    if (path.relative(this.root, dir).startsWith('..')) throw new Error('Đường dẫn không hợp lệ');
    fs.rmSync(dir, { recursive: true, force: true });
    this.store.save();
    return this.all();
  }
}

function cleanLabel(label, allowEmpty = false) {
  const s = String(label ?? '').replace(/\s+/g, ' ').trim().slice(0, 40);
  if (!s && !allowEmpty) throw new Error('Hãy đặt tên cho tài khoản');
  return s;
}

module.exports = { Accounts, ENV_VAR, DEFAULT };
