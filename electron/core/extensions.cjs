const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
class Extensions {
  constructor(dir) { this.dir = path.join(dir, 'extensions'); this.file = path.join(this.dir, 'registry.json'); this.data = { plugins: [], skills: [], computerUse: false }; }
  async load() { await fs.mkdir(this.dir, { recursive: true }); try { Object.assign(this.data, JSON.parse(await fs.readFile(this.file, 'utf8'))); } catch(e) { if(e.code !== 'ENOENT') throw e; } }
  async save() { await fs.writeFile(this.file, JSON.stringify(this.data, null, 2)); return this.data; }
  async install(file, kind) {
    if (!['skill','plugin'].includes(kind)) throw new Error('Invalid extension type');
    const text = await fs.readFile(file, 'utf8');
    if (text.length > 200000) throw new Error('Extension too large');
    const id = randomUUID();
    if (kind === 'skill') {
      if (!text.trim()) throw new Error('Empty skill');
      this.data.skills.push({ id, name: path.basename(path.dirname(file)), text, enabled: true });
    } else {
      const config = JSON.parse(text); const servers = config.mcpServers;
      if (!servers || !Object.keys(servers).length) throw new Error('Expected { "mcpServers": { "name": { "command": "...", "args": [] } } }');
      for (const [name, s] of Object.entries(servers)) {
        if (!/^[a-zA-Z0-9_-]+$/.test(name) || !s || typeof s.command !== 'string' || !Array.isArray(s.args ?? []) || !(s.args ?? []).every(a => typeof a === 'string')) throw new Error('Invalid stdio MCP server');
      }
      this.data.plugins.push({ id, name: path.basename(file, '.json'), servers, enabled: true });
    }
    return this.save();
  }
  async update(kind, id, enabled) {
    const list = this.data[kind]; if (!Array.isArray(list)) throw new Error('Invalid extension type');
    const item = list.find(x => x.id === id); if (!item) throw new Error('Extension not found');
    if (enabled === null) this.data[kind] = list.filter(x => x.id !== id); else item.enabled = !!enabled;
    return this.save();
  }
  servers(cwd,projectId) {
    const out = Object.assign({}, ...this.data.plugins.filter(x => x.enabled).map(x => x.servers));
    if (this.data.computerUse) out.supercha_computer = { command: this.mcpRuntime || process.execPath, args: [path.join(__dirname, '../computer-server.cjs')], env: { ELECTRON_RUN_AS_NODE: '1' } };
    Object.assign(out, this.pipelineServers?.(cwd,projectId) || {});
    return out;
  }
  skillInfo(skill) {
    const text = String(skill.text ?? '');
    const front = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    const read = key => front?.[1].match(new RegExp('^' + key + ':\\s*(.*?)(?=\\n[\\w-]+:|$)', 'ms'))?.[1]?.trim().replace(/^[>|]\s*/, '').replace(/\s+/g, ' ').replace(/^["']|["']$/g, '');
    const name = (read('name') || skill.name || 'Skill').slice(0, 100);
    const description = (read('description') || text.replace(/^---[\s\S]*?---/, '').split(/\r?\n/).find(line => line.trim() && !line.startsWith('#')) || name).slice(0, 220);
    return { name, description };
  }

  context() {
    return this.data.skills.filter(x => x.enabled).map(x => {
      const info = this.skillInfo(x); return '- ' + info.name + ': ' + info.description;
    }).join('\n').slice(0, 4000);
  }

  async prepareContext(cwd) {
    const dir = path.join(cwd, '.supercha', 'cache', 'skills');
    await fs.mkdir(dir, { recursive: true });
    const catalog = [];
    for (const skill of this.data.skills.filter(x => x.enabled)) {
      const id = require('node:crypto').createHash('sha256').update(String(skill.id)).digest('hex').slice(0, 24);
      const file = path.join(dir, id + '.md');
      const text = String(skill.text ?? '');
      const previous = await fs.readFile(file, 'utf8').catch(() => null);
      if (previous !== text) await fs.writeFile(file, text);
      const info = this.skillInfo(skill);
      const revision = require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 12);
      catalog.push('- ' + info.name + ': ' + info.description + '\n  Read: ' + file + ' (revision ' + revision + ')');
    }
    const index = path.join(dir, 'index.md');
    const full = catalog.join('\n');
    await fs.writeFile(index, full || 'No SuperCha skills are enabled.');
    if (!catalog.length) {
      return this.data.skills.length
        ? '## Enabled SuperCha skills\nNone. Previously loaded SuperCha skills are no longer enabled.'
        : '';
    }
    const header = '## Enabled SuperCha skills\nThese are discovery summaries, not skill instructions. Read the listed file only when its scope matches the current task or the user names it. Load only the needed skills, resolve conflicts against current user instructions, and do not apply disabled skills remembered from earlier snapshots.\n';
    let visible = '';
    for (const item of catalog) { if (visible.length + item.length + 1 > 3500) break; visible += item + '\n'; }
    const version = require('node:crypto').createHash('sha256').update(full).digest('hex').slice(0, 12);
    return header + 'Catalog revision: ' + version + '\n' + visible + (visible.trim() !== full.trim() ? 'More enabled skills: read ' + index + ' and select only relevant entries.' : '');
  }
}
module.exports = { Extensions };
