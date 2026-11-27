const { contextBridge, ipcRenderer } = require('electron');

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
  extensions: () => invoke('extensions:get'),
  installExtension: (kind) => invoke('extensions:install', kind),
  updateExtension: (kind,id,enabled) => invoke('extensions:update',kind,id,enabled),
  setComputerUse: (enabled) => invoke('computer:set',enabled),
  readImage: (source) => invoke('image:read',source),
  saveAttachment: (dataUrl, name) => invoke('attach:saveData', dataUrl, name),
  pickAttachments: () => invoke('attach:pick'),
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
  cliStatus: (agent) => invoke('cli:status', agent),
  cliAction: (agent, action) => invoke('cli:action', agent, action),
  cliTaskInput: (id, text) => invoke('cli:taskInput', id, text),
  cliTaskCancel: (id) => invoke('cli:taskCancel', id),
  openExternal: (url) => invoke('app:openExternal', url),
  send: (opts) => invoke('chat:send', opts),
  stop: (threadId) => invoke('chat:stop', threadId),
  reject: (threadId) => invoke('chat:reject', threadId),
  models: (agent, refresh) => invoke('models:list', agent, refresh),
  addCustomModel: (agent, id) => invoke('models:addCustom', agent, id),
  removeCustomModel: (agent, id) => invoke('models:removeCustom', agent, id),
  contextGet: (projectId) => invoke('context:get', projectId),
  contextSave: (projectId, data) => invoke('context:save', projectId, data),
  contextRescan: (projectId) => invoke('context:rescan', projectId),
  contextToggle: (projectId, enabled) => invoke('context:toggle', projectId, enabled),
  contextDeep: (projectId, opts) => invoke('context:deep', projectId, opts),
  refreshQuota: (agent) => invoke('quota:refresh', agent),
  decide: (id, decision) => invoke('permission:decide', { id, decision }),
  setPolicy: (p) => invoke('policy:set', p),
  onMessage: on('thread:message'),
  onThreads: on('threads:changed'),
  onQuota: on('quota'),
  onPermission: on('permission:request'),
  onPermissionCancelled: on('permission:cancelled'),
  onCliTask: on('cli:task'),
});
