// In a phone browser there is no Electron preload, so window.supercha is built here instead:
// the same methods, sent to the PC's remote server (electron/services/remoteServer.cjs) over
// HTTP, with pushes arriving as Server-Sent Events. Loaded before App (see main.jsx).

const CALLS = {
  init: 'app:init',
  createThread: 'thread:create', getThread: 'thread:get', renameThread: 'thread:rename', deleteThread: 'thread:delete', setThreadAgent: 'thread:setAgent',
  send: 'chat:send', stop: 'chat:stop', unqueue: 'chat:unqueue',
  models: 'models:list', refreshQuota: 'quota:refresh', cliStatus: 'cli:status', accounts: 'accounts:list', setActiveAccount: 'accounts:setActive',
  setPolicy: 'policy:set', readImage: 'image:read', saveAttachment: 'attach:saveData', contextGet: 'context:get', extensions: 'extensions:get',
  workList:'work:list',workGet:'work:get',workRetry:'work:retry',workSettings:'work:settings',workSaveSettings:'work:saveSettings',
  workDraft:'work:draft',workStart:'work:start',resumeQueue:'work:resumeQueue',workJob:'work:job',workStopJob:'work:stopJob',
};
const EVENTS = {
  onMessage: 'thread:message', onThreads: 'threads:changed', onQuota: 'quota', onPermission: 'permission:request',
  onPermissionCancelled: 'permission:cancelled', onCliTask: 'cli:task',
  onWorkChanged:'work:changed',
};
const PC_ONLY = 'Chỉ dùng được trên máy tính';

async function post(url, body) {
  const r = await fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-SuperCha': '1' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({ ok: false, error: `HTTP ${r.status}` }));
  if ((r.status === 401 && j.error === 'not-paired') || (r.status === 403 && j.error === 'web-off')) { window.dispatchEvent(new CustomEvent('supercha-unpaired', { detail: j.error })); }
  if (!j.ok) throw new Error(j.error || `HTTP ${r.status}`);
  return j.data;
}
const call = (ch, ...args) => post('./api/call', { ch, args });

/** Phone photos / files: a file input, uploaded as data URLs (the PC keeps a copy, like a drop). */
function pickFiles() {
  return new Promise((resolve, reject) => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true });
    input.onchange = async () => {
      try {
        const out = [];
        for (const f of [...input.files].slice(0, 10)) {
          const dataUrl = await new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = () => bad(fr.error); fr.readAsDataURL(f); });
          out.push(await call('attach:saveData', dataUrl, f.name));
        }
        resolve(out);
      } catch (e) { reject(e); }
    };
    input.click();
  });
}

function makeApi() {
  const listeners = new Map(); // channel -> Set(cb)
  let source = null;
  let offline = false;
  let retry = null;
  const status = (s) => {
    const wasOffline = offline;
    offline = s === 'offline';
    window.dispatchEvent(new CustomEvent('supercha-remote', { detail: s }));
    if (wasOffline && !offline) window.dispatchEvent(new Event('supercha-resync')); // catch up on what was missed
  };
  const connect = () => {
    clearTimeout(retry);
    source?.close();
    source = new EventSource('./api/events');
    source.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      for (const cb of listeners.get(m.ch) ?? []) { try { cb(m.payload); } catch (err) { console.error(err); } }
    };
    source.onopen = () => status('online');
    source.onerror = () => {
      status('offline');
      // The browser retries by itself while the stream is merely broken; once it gives up (PC off,
      // app closed, restarted), keep checking every few seconds and reconnect when the PC answers.
      if (source.readyState === EventSource.CLOSED) retry = setTimeout(probe, 3000);
    };
  };
  const probe = async () => {
    try {
      const r = await fetch('./api/status', { credentials: 'same-origin', cache: 'no-store' }).then((x) => x.json());
      if (!r.data?.paired) return window.dispatchEvent(new CustomEvent('supercha-unpaired', { detail: r.data?.webOff ? 'web-off' : 'not-paired' })); // code changed / web remote off
      connect();
    } catch { retry = setTimeout(probe, document.visibilityState === 'visible' ? 3000 : 15000); }
  };
  // Phones drop the stream when the screen locks: reconnect and refresh when the page is back.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !source) return;
    if (source.readyState === EventSource.CLOSED) { clearTimeout(retry); probe(); } else window.dispatchEvent(new Event('supercha-resync'));
  });
  window.addEventListener('online', () => { if (source?.readyState === EventSource.CLOSED) { clearTimeout(retry); probe(); } });
  const on = (ch) => (cb) => {
    if (!listeners.has(ch)) listeners.set(ch, new Set());
    listeners.get(ch).add(cb);
    if (!source) connect();
    return () => listeners.get(ch)?.delete(cb);
  };

  const api = { remote: true };
  for (const [name, ch] of Object.entries(CALLS)) api[name] = (...args) => call(ch, ...args);
  for (const [name, ch] of Object.entries(EVENTS)) api[name] = on(ch);
  api.decide = (id, decision) => call('permission:decide', { id, decision });
  // Look and language stay on this phone (localStorage), so the PC keeps its own.
  api.setPrefs = async (p) => p;
  api.pickAttachments = pickFiles;
  api.pathForFile = () => '';
  api.openExternal = async (url) => { window.open(url, '_blank', 'noopener'); };
  for (const name of ['pickFolders', 'createProject', 'updateProject', 'removeProject', 'revealProject', 'pickFolderAttachments', 'attachPaths',
    'revealFile', 'openFile', 'openAttachment', 'installExtension', 'updateExtension', 'setComputerUse', 'setCliEnabled', 'cliAction',
    'addAccount', 'renameAccount', 'removeAccount', 'cliTaskInput', 'cliTaskCancel', 'addCustomModel', 'removeCustomModel',
    'contextSave', 'contextRescan', 'contextToggle', 'contextDeep']) api[name] = async () => { throw new Error(PC_ONLY); };
  return api;
}

/** true once this browser holds the pairing cookie (pairs first if the URL came from the QR code). */
export async function remoteReady() {
  const m = /[#&]pair=([\w-]+)/.exec(location.hash);
  if (m) {
    history.replaceState(null, '', location.pathname + location.search); // keep the token out of history/bookmarks
    try { await post('./api/pair', { token: m[1] }); } catch (e) { return { paired: false, error: e.message }; }
  }
  try {
    const r = await fetch('./api/status', { credentials: 'same-origin' }).then((x) => x.json());
    return { paired: !!r.data?.paired, webOff: !!r.data?.webOff };
  } catch (e) { return { paired: false, error: e.message }; }
}

/** Web remote: pair this browser with the 6-digit PIN shown on the PC. */
export const pairWithPin = (pin) => post('./api/pair', { pin });

// ---- zoom of the phone app (Settings → Appearance), kept on the phone ----
export const ZOOM_STEPS = [70, 80, 90, 100, 110, 125, 140];
export const getZoom = () => { const z = Number(localStorage.getItem('supercha-zoom')); return ZOOM_STEPS.includes(z) ? z : 100; };
/** Draws the whole app larger or smaller (CSS zoom on #root; fx.css divides viewport units by --zoom). */
export function applyZoom(z = getZoom()) {
  document.documentElement.style.setProperty('--zoom', String(z / 100));
  try { localStorage.setItem('supercha-zoom', String(z)); } catch { /* storage off */ }
}

export const isRemote = typeof window !== 'undefined' && !window.supercha;
if (isRemote) {
  window.supercha = makeApi();
  document.documentElement.dataset.remote = '1';
  applyZoom();
}
