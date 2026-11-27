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
  servers() {
    const out = Object.assign({}, ...this.data.plugins.filter(x => x.enabled).map(x => x.servers));
    if (this.data.computerUse) out.supercha_computer = { command: process.execPath, args: [path.join(__dirname, '../computer-server.cjs')], env: { ELECTRON_RUN_AS_NODE: '1' } };
    return out;
  }
  context() { return this.data.skills.filter(x => x.enabled).map(x => `# Installed skill: ${x.name}\n${x.text}`).join('\n\n'); }
}
module.exports = { Extensions };
