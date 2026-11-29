const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = async (ch, ...args) => {
  const r = await ipcRenderer.invoke(ch, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
const on = (ch) => (cb) => {
  const fn = (_e, payload) => cb(payload);
  ipcRenderer.on(ch, fn);
  return () => ipcRenderer.removeListener(ch, fn);
};

contextBridge.exposeInMainWorld('supercha', {
  setPrefs: (p) => invoke('prefs:set', p),
  setTitleBar: (colors) => invoke('window:titleBar', colors),
  windowControl: (action) => invoke('window:control', action),
  windowState: () => invoke('window:state'),
  onWindowState: on('window:state'),
  extensions: () => invoke('extensions:get'),
  installExtension: (kind) => invoke('extensions:install', kind),
  updateExtension: (kind,id,enabled) => invoke('extensions:update',kind,id,enabled),
  setComputerUse: (enabled) => invoke('computer:set',enabled),
  readImage: (source) => invoke('image:read',source),
  saveAttachment: (dataUrl, name) => invoke('attach:saveData', dataUrl, name),
  pickAttachments: () => invoke('attach:pick'),
  pickFolderAttachments: () => invoke('attach:pickFolder'),
  attachPaths: (paths) => invoke('attach:paths', paths),
  // Real path of a dropped File (folders included). Empty for pasted/in-memory data.
  pathForFile: (file) => { try { return webUtils.getPathForFile(file) || ''; } catch { return ''; } },
  revealFile: (file) => invoke('file:reveal', file),
  openFile: (file) => invoke('file:open', file),
  openAttachment: (file) => invoke('attach:open', file),
  init: () => invoke('app:init'),
  pickFolders: () => invoke('project:pickFolders'),
  createProject: (data) => invoke('project:create', data),
  updateProject: (id, data) => invoke('project:update', id, data),
  removeProject: (id) => invoke('project:remove', id),
  revealProject: (id, folder) => invoke('project:reveal', id, folder),
  createThread: (projectId, opts) => invoke('thread:create', projectId, opts),
  getThread: (id) => invoke('thread:get', id),
  renameThread: (id, title) => invoke('thread:rename', id, title),
  deleteThread: (id) => invoke('thread:delete', id),
  setThreadAgent: (id, agent, model, effort) => invoke('thread:setAgent', id, agent, model, effort),
  setCliEnabled: (agent, enabled) => invoke('cli:setEnabled', agent, enabled),
  cliStatus: (agent, account) => invoke('cli:status', agent, account),
  cliAction: (agent, action, account) => invoke('cli:action', agent, action, account),
  accounts: () => invoke('accounts:list'),
  addAccount: (agent, label) => invoke('accounts:add', agent, label),
  renameAccount: (agent, id, label) => invoke('accounts:rename', agent, id, label),
  removeAccount: (agent, id) => invoke('accounts:remove', agent, id),
  setActiveAccount: (agent, id) => invoke('accounts:setActive', agent, id),
  cliTaskInput: (id, text) => invoke('cli:taskInput', id, text),
  cliTaskCancel: (id) => invoke('cli:taskCancel', id),
  openExternal: (url) => invoke('app:openExternal', url),
  send: (opts) => invoke('chat:send', opts),
  stop: (threadId) => invoke('chat:stop', threadId),
  unqueue: (threadId, id) => invoke('chat:unqueue', threadId, id),
  reject: (threadId) => invoke('chat:reject', threadId),
  models: (agent, refresh) => invoke('models:list', agent, refresh),
  addCustomModel: (agent, id) => invoke('models:addCustom', agent, id),
  removeCustomModel: (agent, id) => invoke('models:removeCustom', agent, id),
  contextGet: (projectId) => invoke('context:get', projectId),
  contextSave: (projectId, data) => invoke('context:save', projectId, data),
  contextRescan: (projectId) => invoke('context:rescan', projectId),
  contextToggle: (projectId, enabled) => invoke('context:toggle', projectId, enabled),
  contextDeep: (projectId, opts) => invoke('context:deep', projectId, opts),
  refreshQuota: (agent, account) => invoke('quota:refresh', agent, account),
  decide: (id, decision) => invoke('permission:decide', { id, decision }),
  setPolicy: (p) => invoke('policy:set', p),
  onMessage: on('thread:message'),
  onThreads: on('threads:changed'),
  onQuota: on('quota'),
  onPermission: on('permission:request'),
  onPermissionCancelled: on('permission:cancelled'),
  onCliTask: on('cli:task'),
  onPreviewOpen: on('preview:open'),
  // phone remote control (settings)
  remoteGet: () => invoke('remote:get'),
  remoteSet: (opts) => invoke('remote:set', opts),
  remoteRotate: () => invoke('remote:rotate'),
  onRemoteChanged: on('remote:changed'),
});
