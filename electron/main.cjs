// SuperCha main process: creates the services, wires them together, opens the window.
//
//   agents/    one adapter per CLI (claude, codex, antigravity, custom)
//   core/      store, messages, workspace files, project context, extensions, process helpers
//   runtime/   process runner, ACP client, permission bridge, orchestrator (runs & pipelines)
//   services/  chat, CLI info + setup tasks, project context, bus to the window
//   ipc/       channels the window can call
const { app, BrowserWindow, shell, dialog, session, safeStorage } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

// SuperCha's MCP servers run as `SuperCha.exe <server>.cjs` with ELECTRON_RUN_AS_NODE=1. Some agent CLIs
// do not pass that env var on to MCP servers, and the exe then boots as a full app with its own window.
// Detect that launch and re-run the server script as plain Node (the Electron main process cannot read
// stdin on Windows), handing it our stdio. No window, no services.
const HELPER_SCRIPTS = new Set(['progress-server.cjs', 'computer-server.cjs', 'pipeline-server.cjs'].map((f) => path.join(__dirname, f).toLowerCase()));
const helperScript = process.argv.slice(1).find((a) => HELPER_SCRIPTS.has(path.resolve(a).toLowerCase()));
if (helperScript) {
  const child = require('node:child_process').spawn(process.execPath, [path.resolve(helperScript)], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: 'inherit', windowsHide: true,
  });
  child.on('exit', (code) => app.exit(code ?? 0));
  child.on('error', () => app.exit(1));
  app.on('window-all-closed', () => {});
  return;
}

// One window per profile: any other launch focuses the running app instead of opening a new one.
if (!app.requestSingleInstanceLock()) {
  app.exit(0);
  return;
}
app.on('second-instance', () => {
  if (!win || win.isDestroyed()) return;
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
});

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
const { WorkService } = require('./services/workService.cjs');
const { ContextService } = require('./services/contextService.cjs');
const { registerIpc } = require('./ipc/index.cjs');
const { RemoteServer } = require('./services/remoteServer.cjs');

// Software rendering avoids blank windows on Windows graphics drivers.
// This must run before Electron initializes Chromium.
app.disableHardwareAcceleration();

let win;
let store;
let permissions;
let agents;
let remote; // phone remote control (services/remoteServer.cjs)
let work;
let pipelines;
const runner = new CliRunner();

async function boot() {
  const userData = app.getPath('userData');
  store = new Store(path.join(userData, 'supercha-data.json'));
  migrateV1Settings(userData);
  const extensions = new Extensions(userData);
  const attachments = new Attachments(userData);
  const mcpNode = await require('./core/exec.cjs').which('node');
  extensions.mcpRuntime = mcpNode || process.execPath;
  const { PipelineService } = require('./services/pipelineService.cjs');
  pipelines = new PipelineService({ root: path.join(userData, 'pipelines'), safeStorage, projects: () => store.data.projects, changed: () => win?.webContents.send('pipelines:changed') });
  pipelines.nodeExecutable = mcpNode || process.execPath;
  const {PlatformAuth} = require('./services/platformAuth.cjs');
  pipelines.auth = new PlatformAuth({pipelines,openExternal:url=>shell.openExternal(url)});
  const {AnalyticsService} = require('./services/analyticsService.cjs');
  pipelines.analytics = new AnalyticsService({pipelines,auth:pipelines.auth});
  const {SetupService} = require('./services/setupService.cjs');
  pipelines.setup = new SetupService({pipelines,auth:pipelines.auth});
  await pipelines.listen();
  extensions.pipelineServers = (cwd,projectId) => { const matches=store.data.projects.filter(p=>(p.folders||[p.path]).some(f=>f&&path.resolve(f)===path.resolve(cwd||'.'))); const project=projectId?store.project(projectId):(matches.length===1?matches[0]:null); return project ? pipelines.connection(project.id).mcpServers : {}; };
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
  const { PipelineAnalysis } = require('./services/pipelineAnalysis.cjs');
  pipelines.analysis = new PipelineAnalysis({store, agents, orchestrator, pipelines, changed: () => win?.webContents.send('pipelines:changed')});
  work = new WorkService({ store, bus, root: path.join(userData,'workspaces') });
  chat = new ChatService({ store, bus, orchestrator, agents, attachments, accounts, work });
  context.chat = chat;
  runner.on('event', (ev) => chat.onAgentEvent(ev));

  const handlers = registerIpc({ getWindow: () => win, store, permissions, chat, agents, context, extensions, attachments, accounts, bus, work, pipelines, remote: () => remote });
  remote = new RemoteServer({ store, handlers, distDir: path.join(__dirname, '..', 'dist'), onChange: () => bus.send('remote:changed', { clients: remote.clients.size }) });
  bus.listen((ch, payload) => remote.broadcast(ch, payload));
  if (remote.prefs.enabled) remote.start().catch(() => {});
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
    show: false,
    width: 1360, height: 880, minWidth: 820, minHeight: 560,
    backgroundColor: '#212121', title: 'SuperCha',
    icon: path.join(__dirname, '..', 'public', 'brand', 'supercha-logo.png'),
    // No system title bar: the app draws its own (src/components/TitleBar.jsx), including
    // macOS-style close / minimize / zoom buttons on Windows. macOS keeps its real ones.
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 13 } } : {}),
    // webviewTag: the sandboxed preview browser (src/components/BrowserPanel.jsx), locked down in previewSandbox().
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: true },
  });
  bus.setWindow(win);
  // Display the first painted frame instead of the empty background window.
  // Started with Windows (Settings → Phone remote): stay in the taskbar, minimized, serving the phone.
  win.once('ready-to-show', () => { if (process.argv.includes('--hidden')) { win.showInactive(); win.minimize(); } else win.show(); });
  win.webContents.on('did-fail-load', (_e, code, description, url, isMainFrame) => {
    if (isMainFrame) dialog.showErrorBox('SuperCha', `Không tải được giao diện (${code}): ${description}\n${url}`);
  });
  const sendMax = () => bus.send('window:state', { maximized: win.isMaximized(), fullscreen: win.isFullScreen() });
  for (const ev of ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen']) win.on(ev, sendMax);
  win.setMenuBarVisibility(false);
  const devServer = !app.isPackaged && process.env.VITE_DEV_SERVER_URL;
  if (devServer) win.loadURL(devServer);
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => {
    // Local dev-server links from the chat open in the preview browser; everything else in the system browser.
    if (LOCAL_URL.test(url)) bus.send('preview:open', { url });
    else if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(devServer || 'file:')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); }
  });
}

const LOCAL_URL = /^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i;
const PREVIEW_PARTITION = 'supercha-preview'; // no "persist:" prefix: cookies and storage live in memory only
const PREVIEW_URL = /^(https?:|file:|about:blank$)/i;

/**
 * The preview browser is a <webview> in its own in-memory session: no preload, no Node, sandboxed,
 * every permission (camera, mic, location, notifications…) denied, downloads cancelled, popups
 * kept inside the preview and only http(s)/file pages allowed.
 */
function previewSandbox() {
  const ses = session.fromPartition(PREVIEW_PARTITION);
  ses.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  ses.setDevicePermissionHandler?.(() => false);
  ses.on('will-download', (e) => e.preventDefault());
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (e, prefs, params) => {
      delete prefs.preload;
      Object.assign(prefs, { nodeIntegration: false, nodeIntegrationInSubFrames: false, contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false, partition: PREVIEW_PARTITION });
      if (params.src && !PREVIEW_URL.test(params.src)) e.preventDefault();
    });
    if (contents.getType() !== 'webview') return;
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) contents.loadURL(url).catch(() => {});
      return { action: 'deny' };
    });
    contents.on('will-navigate', (e, url) => { if (!PREVIEW_URL.test(url)) e.preventDefault(); });
    contents.on('will-redirect', (e, url) => { if (!PREVIEW_URL.test(url)) e.preventDefault(); });
  });
}

app.whenReady().then(async () => {
  const bus = await boot();
  previewSandbox();
  createWindow(bus);
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(bus); });
});

app.on('window-all-closed', () => {
  pipelines?.auth?.close();
  runner.cancelAll();
  agents?.cancelAll();
  permissions?.close();
  remote?.stop();
  store?.flush();
  if (process.platform !== 'darwin') app.quit();
});
let finishingJobs=false;
app.on('before-quit', (event) => {
  if((work?.processes.size || pipelines?.running.size) && !finishingJobs){
    event.preventDefault();finishingJobs=true;
    Promise.allSettled([work?.shutdown(), pipelines?.stop()]).finally(()=>{store?.flush();app.quit();});
  }
});
