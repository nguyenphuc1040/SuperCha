// Every channel the window can call, grouped by area. Handlers stay thin:
// the logic lives in the services. Each returns { ok, data } or { ok:false, error }.
const { ipcMain, dialog, shell } = require('electron');

const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

/** file:///C:/x, /C:/x and C:/x -> C:\x */
const localPath = (p) => {
  let s = String(p ?? '');
  if (s.startsWith('file:')) s = fileURLToPath(s);
  s = s.replace(/^\/([A-Za-z]:[\\/])/, '$1');
  return path.resolve(s);
};

const IMAGE_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };

function registerIpc({ getWindow, store, permissions, chat, agents, context, extensions, attachments, accounts }) {
  const handle = (ch, fn) => ipcMain.handle(ch, async (_e, ...args) => {
    try { return { ok: true, data: await fn(...args) }; } catch (err) { return { ok: false, error: err.message }; }
  });

  // ---------------------------------------------------------------- app
  handle('app:init', async () => ({
    projects: store.data.projects,
    threads: chat.summaries(),
    agents: await agents.list(),
    prefs: store.data.prefs,
    quota: store.data.quota,
    policy: permissions.policy,
    accounts: accounts.all(),
  }));

  // ---------------------------------------------------------------- projects
  handle('project:pickFolders', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Chọn thư mục', properties: ['openDirectory', 'multiSelections', 'createDirectory'] });
    return r.canceled ? [] : r.filePaths;
  });
  handle('project:create', (data) => store.createProject(data));
  handle('project:update', (id, data) => store.updateProject(id, data));
  handle('project:remove', (id) => {
    for (const t of store.data.threads) if (t.projectId === id) chat.stop(t.id);
    store.removeProject(id);
    return store.data.projects;
  });
  handle('project:reveal', (id, folder) => { const p = store.project(id); if (p) shell.openPath(folder ?? p.path); });

  // ---------------------------------------------------------------- threads
  handle('thread:create', (projectId, opts) => { const t = store.createThread(projectId, opts); chat.publishThreads(); return t; });
  handle('thread:get', (id) => chat.getThread(id));
  handle('thread:rename', (id, title) => { store.updateThread(id, { title }); chat.publishThreads(); });
  handle('thread:delete', (id) => { chat.stop(id); store.deleteThread(id); chat.publishThreads(); });
  handle('thread:setAgent', (id, agent, model, effort = '') => {
    const t = id && store.thread(id);
    if (t) Object.assign(t, { agent, model, effort });
    store.data.prefs = { ...store.data.prefs, agent, model, effort };
    store.save();
  });

  // ---------------------------------------------------------------- chat
  handle('chat:send', (opts) => chat.send(opts));
  handle('chat:stop', (threadId) => chat.stop(threadId));
  handle('chat:unqueue', (threadId, id) => chat.unqueue(threadId, id));
  handle('chat:reject', (threadId) => chat.reject(threadId));

  // ---------------------------------------------------------------- CLIs
  handle('models:list', (agent, refresh) => agents.listModels(agent, refresh));
  handle('models:addCustom', (agent, id) => agents.addCustomModel(agent, id));
  handle('models:removeCustom', (agent, id) => agents.removeCustomModel(agent, id));
  handle('quota:refresh', (agent, account) => agents.refreshQuota(agent, account));
  handle('cli:setEnabled', (agent, enabled) => agents.setEnabled(agent, enabled));
  handle('cli:status', (agent, account) => agents.status(agent, account));
  handle('cli:action', (agent, action, account) => agents.action(agent, action, account));

  // ---------------------------------------------------------------- accounts (one config folder each)
  handle('accounts:list', () => accounts.all());
  handle('accounts:add', (agent, label) => { const a = accounts.add(agent, label); return { added: a, ...accounts.all() }; });
  handle('accounts:rename', (agent, id, label) => accounts.rename(agent, id, label));
  handle('accounts:remove', (agent, id) => {
    if (chat.runs && [...chat.runs.values()].some((o) => o.msg?.agent === agent && o.msg?.account === id)) throw new Error('Tài khoản đang được dùng trong một cuộc trò chuyện đang chạy');
    return accounts.remove(agent, id);
  });
  handle('accounts:setActive', (agent, id) => accounts.setActive(agent, id));
  handle('cli:taskInput', (id, text) => agents.taskInput(id, text));
  handle('cli:taskCancel', (id) => agents.taskCancel(id));
  handle('app:openExternal', (url) => { if (!/^https:\/\//.test(url)) throw new Error('Chỉ mở được liên kết https'); return shell.openExternal(url); });

  // ---------------------------------------------------------------- preferences & extensions
  handle('prefs:set', (prefs) => {
    if (prefs.language != null && !['en', 'vi'].includes(prefs.language)) throw new Error('Invalid language');
    if (prefs.language) store.data.prefs.language = prefs.language;
    if (prefs.theme != null) {
      if (!['system', 'dark', 'light', 'midnight', 'oled', 'mocha', 'forest'].includes(prefs.theme)) throw new Error('Invalid theme');
      store.data.prefs.theme = prefs.theme;
    }
    if (prefs.accent != null) {
      if (prefs.accent !== 'default' && !/^#[0-9a-f]{6}$/i.test(prefs.accent)) throw new Error('Invalid accent');
      store.data.prefs.accent = prefs.accent;
    }
    if (prefs.busySend != null) {
      if (!['queue', 'interrupt'].includes(prefs.busySend)) throw new Error('Invalid busySend');
      store.data.prefs.busySend = prefs.busySend;
    }
    store.save();
    return store.data.prefs;
  });
  // App-drawn window buttons (TitleBar.jsx).
  handle('window:control', (action) => {
    const win = getWindow();
    if (!win) return false;
    if (action === 'close') win.close();
    else if (action === 'minimize') win.minimize();
    else if (action === 'maximize') { if (win.isMaximized()) win.unmaximize(); else win.maximize(); }
    else throw new Error('Unknown window action');
    return true;
  });
  handle('window:state', () => { const win = getWindow(); return { maximized: !!win?.isMaximized(), fullscreen: !!win?.isFullScreen() }; });
  handle('window:titleBar', ({ color, symbolColor } = {}) => {
    const hex = /^#[0-9a-f]{6}$/i;
    const win = getWindow();
    if (!win || !hex.test(color) || !hex.test(symbolColor) || typeof win.setTitleBarOverlay !== 'function') return false;
    try { win.setTitleBarOverlay({ color, symbolColor, height: 40 }); win.setBackgroundColor(color); } catch { return false; }
    return true;
  });
  handle('extensions:get', () => extensions.data);
  handle('extensions:install', async (kind) => {
    const r = await dialog.showOpenDialog(getWindow(), {
      properties: ['openFile'],
      filters: [{ name: kind === 'skill' ? 'SKILL.md' : 'MCP plugin JSON', extensions: kind === 'skill' ? ['md'] : ['json'] }],
    });
    return r.canceled ? extensions.data : extensions.install(r.filePaths[0], kind);
  });
  handle('extensions:update', (kind, id, enabled) => extensions.update(kind, id, enabled));
  handle('computer:set', async (enabled) => { extensions.data.computerUse = !!enabled; return extensions.save(); });

  // ---------------------------------------------------------------- images in chat (local files -> data URL)
  // ---------------------------------------------------------------- attachments
  handle('attach:saveData', (dataUrl, name) => attachments.saveDataUrl(dataUrl, name));
  handle('attach:paths', (paths) => attachments.fromPaths(paths));
  handle('attach:pickFolder', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Đính kèm thư mục', properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? [] : attachments.fromPaths(r.filePaths);
  });
  // Show a file (e.g. an image in the chat) in File Explorer, or open it with its default app.
  handle('file:reveal', (file) => {
    const p = localPath(file);
    if (!fs.existsSync(p)) throw new Error('Không tìm thấy file');
    shell.showItemInFolder(p);
    return true;
  });
  handle('file:open', async (file) => {
    const p = localPath(file);
    if (!fs.existsSync(p)) throw new Error('Không tìm thấy file');
    const err = await shell.openPath(p);
    if (err) throw new Error(err);
    return true;
  });
  handle('attach:pick', async () => {
    const r = await dialog.showOpenDialog(getWindow(), { title: 'Đính kèm file', properties: ['openFile', 'multiSelections'] });
    return r.canceled ? [] : attachments.saveFiles(r.filePaths);
  });
  handle('attach:open', (file) => {
    const [ok] = attachments.validate([{ path: file }]);
    if (!ok) throw new Error('Không mở được file này');
    return shell.openPath(ok.path);
  });

  handle('image:read', async (source) => {
    if (typeof source !== 'string') throw new Error('Invalid image');
    const file = source.startsWith('file:') ? fileURLToPath(source) : source;
    const mime = IMAGE_MIME[path.extname(file).toLowerCase()];
    if (!mime || !path.isAbsolute(file)) throw new Error('Unsupported image');
    const st = await fs.promises.stat(file);
    if (st.size > 20 * 1024 * 1024) throw new Error('Image exceeds 20 MB');
    return `data:${mime};base64,${(await fs.promises.readFile(file)).toString('base64')}`;
  });

  // ---------------------------------------------------------------- project context
  handle('context:get', (projectId) => context.get(projectId));
  handle('context:save', (projectId, data) => context.save(projectId, data));
  handle('context:rescan', (projectId) => context.rescan(projectId));
  handle('context:toggle', (projectId, enabled) => context.toggle(projectId, enabled));
  handle('context:deep', (projectId, opts) => context.deep(projectId, opts));

  // ---------------------------------------------------------------- permissions
  handle('permission:decide', ({ id, decision }) => permissions.decide(id, decision));
  handle('policy:set', (policy) => {
    Object.assign(permissions.policy, policy);
    store.data.prefs = { ...store.data.prefs, policy: permissions.policy };
    store.save();
    return permissions.policy;
  });
}

module.exports = { registerIpc };
