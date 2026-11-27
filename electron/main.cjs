// SuperCha main process: creates the services, wires them together, opens the window.
//
//   agents/    one adapter per CLI (claude, codex, antigravity, custom)
//   core/      store, messages, workspace files, project context, extensions, process helpers
//   runtime/   process runner, ACP client, permission bridge, orchestrator (runs & pipelines)
//   services/  chat, CLI info + setup tasks, project context, bus to the window
//   ipc/       channels the window can call
const { app, BrowserWindow, shell } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { Store } = require('./core/store.cjs');
const { Extensions } = require('./core/extensions.cjs');
const { Attachments } = require('./core/attachments.cjs');
const ws = require('./core/workspace.cjs');
const { CliRunner } = require('./runtime/cliRunner.cjs');
const { PermissionServer } = require('./runtime/permissionServer.cjs');
const { Orchestrator } = require('./runtime/orchestrator.cjs');
const { Bus } = require('./services/bus.cjs');
const { AgentService } = require('./services/agentService.cjs');
const { Accounts } = require('./core/accounts.cjs');
const { ChatService } = require('./services/chatService.cjs');
const { ContextService } = require('./services/contextService.cjs');
const { registerIpc } = require('./ipc/index.cjs');

let win;
let store;
let permissions;
let agents;
const runner = new CliRunner();

async function boot() {
  const userData = app.getPath('userData');
  store = new Store(path.join(userData, 'supercha-data.json'));
  migrateV1Settings(userData);
  const extensions = new Extensions(userData);
  const attachments = new Attachments(userData);
  await extensions.load();

  const bus = new Bus({ onFlush: () => store.save() });
  const accounts = new Accounts({ store, root: path.join(userData, 'accounts') });
  agents = new AgentService({ store, bus, accounts });
  const context = new ContextService({ store });

  let chat; // permission prompts need to know which thread a run belongs to
  permissions = new PermissionServer((req) => {
    const { thread, project } = chat.ownerOf(req.runId);
    bus.send('permission:request', { ...req, threadId: thread?.id, threadTitle: thread?.title, projectName: project?.name });
  });
  permissions.onCancel = (id) => bus.send('permission:cancelled', { id });
  if (store.data.prefs.policy) Object.assign(permissions.policy, store.data.prefs.policy);
  const port = await permissions.listen();

  const hookSettingsPath = await ws.writeHookSettings(userData, path.join(__dirname, 'hooks', 'permission-hook.cjs'));
  const orchestrator = new Orchestrator({
    accountEnv: (agent, id) => accounts.envFor(agent, accounts.resolve(agent, id)),
    runner, permissions, hookSettingsPath, extensions,
    isAgentEnabled: (name) => agents.isEnabled(name),
    hookEnv: { SUPERCHA_PORT: String(port), SUPERCHA_TOKEN: permissions.token },
    contextFor: (cwd, agent, extraDirs) => context.contextFor(cwd, agent, extraDirs),
  });
  chat = new ChatService({ store, bus, orchestrator, agents, attachments, accounts });
  context.chat = chat;
  runner.on('event', (ev) => chat.onAgentEvent(ev));

  registerIpc({ getWindow: () => win, store, permissions, chat, agents, context, extensions, attachments, accounts });
  agents.warmUp();
  return bus;
}

/** The first version stored a single workspace in supercha-settings.json. */
function migrateV1Settings(userData) {
  try {
    const old = JSON.parse(fs.readFileSync(path.join(userData, 'supercha-settings.json'), 'utf8'));
    if (old.lastWorkspace && !store.data.projects.length && fs.existsSync(old.lastWorkspace)) store.createProject({ folders: [old.lastWorkspace] });
    if (old.policy && !store.data.prefs.policy) store.data.prefs.policy = old.policy;
  } catch { /* nothing to migrate */ }
}

function createWindow(bus) {
  win = new BrowserWindow({
    width: 1360, height: 880, minWidth: 820, minHeight: 560,
    backgroundColor: '#212121', title: 'SuperCha',
    icon: path.join(__dirname, '..', 'public', 'brand', 'supercha-logo.png'),
    // No system title bar: the app draws its own (src/components/TitleBar.jsx), including
    // macOS-style close / minimize / zoom buttons on Windows. macOS keeps its real ones.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : {}),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  bus.setWindow(win);
  const sendMax = () => bus.send('window:state', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, sendMax);
  win.setMenuBarVisibility(false);
  if (process.env.VITE_DEV_SERVER_URL) win.loadURL(process.env.VITE_DEV_SERVER_URL);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(process.env.VITE_DEV_SERVER_URL ?? 'file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
}

app.whenReady().then(async () => {
  const bus = await boot();
  createWindow(bus);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(bus); });
});

app.on('window-all-closed', () => {
  runner.cancelAll();
  agents?.cancelAll();
  permissions?.close();
  store?.flush();
  if (process.platform !== 'darwin') app.quit();
});
