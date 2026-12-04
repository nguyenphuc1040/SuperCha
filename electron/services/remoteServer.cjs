// Remote control from a phone: a small HTTP server on the local network that serves the same UI
// (dist/) and bridges it to the IPC handlers.
//   POST /api/pair   { token }       -> sets an HttpOnly cookie when the pairing token matches
//   POST /api/call   { ch, args }    -> runs one allow-listed IPC handler (cookie + X-SuperCha header)
//   GET  /api/events                 -> Server-Sent Events: the same pushes the desktop window gets
// Pairing token = the QR code in Settings. Changing it signs every phone out.
// Web remote: any browser on the LAN (laptop, tablet) pairs by typing the 6-digit PIN shown on the
// PC (POST /api/pair { pin }). prefs.remote.web switches browser access off while the Android app
// (User-Agent "SuperChaAndroid") keeps working.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

const COOKIE = 'supercha_remote';
const MAX_BODY = 30 * 1024 * 1024; // pasted photos arrive as base64 data URLs

// What a phone may call. No native dialogs, window controls or "open on this PC" actions.
const CALLS = new Set([
  'app:init', 'thread:create', 'thread:get', 'thread:rename', 'thread:delete', 'thread:setAgent',
  'chat:send', 'chat:stop', 'chat:unqueue',
  'models:list', 'quota:refresh', 'cli:status', 'accounts:list', 'accounts:setActive',
  'permission:decide', 'policy:set', 'image:read', 'attach:saveData', 'context:get', 'extensions:get',
  'work:list','work:get','work:retry',
  'work:settings','work:saveSettings','work:draft','work:start','work:resumeQueue','work:job','work:stopJob',
]);
// What a phone hears.
const EVENTS = new Set(['thread:message', 'threads:changed', 'quota', 'permission:request', 'permission:cancelled', 'cli:task','work:changed']);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.webp': 'image/webp',
};

const same = (a, b) => {
  const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? ''));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
};
const newPin = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
const isApp = (req) => /SuperChaAndroid/.test(String(req.headers['user-agent'] ?? ''));
const WEB_OFF_PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SuperCha</title>
<body style="font:15px system-ui,sans-serif;background:#0f1115;color:#e6e6e6;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px">
<div><h1 style="font-size:20px">SuperCha Web remote đang tắt</h1><p>Bật lại trên máy tính: nút <b>Web remote</b> trên thanh tiêu đề, hoặc Cài đặt → Điều khiển từ xa.</p>
<p style="opacity:.6">Web remote is turned off. Turn it on from the PC (title bar → Web remote).</p></div>`;
const cookieOf = (req) => Object.fromEntries(String(req.headers.cookie ?? '').split(';').map((s) => s.trim().split('=')).filter((p) => p.length === 2))[COOKIE];

/** IPv4 addresses a phone could reach: Wi-Fi / Ethernet first, VPNs such as Tailscale (100.x) too. */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list ?? []) {
      if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
      const rank = /^192\.168\./.test(a.address) ? 0 : /^10\./.test(a.address) ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(a.address) ? 2 : /^100\./.test(a.address) ? 3 : 4;
      if (/vEthernet|VirtualBox|VMware|WSL|Hyper-V/i.test(name)) continue;
      out.push({ address: a.address, name, rank });
    }
  }
  return out.sort((a, b) => a.rank - b.rank);
}

/**
 * Tailscale (free VPN between your own devices): the PC gets a fixed name such as
 * my-pc.tail1234.ts.net that the phone reaches from any network, and that never changes
 * when the Wi-Fi IP does. null when Tailscale is not installed; { running:false } when signed out / off.
 */
const { execFile } = require('node:child_process');
const TS_PATHS = process.platform === 'win32'
  ? [path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe'), 'tailscale']
  : process.platform === 'darwin' ? ['/Applications/Tailscale.app/Contents/MacOS/Tailscale', '/usr/local/bin/tailscale', 'tailscale'] : ['tailscale'];
let tsCache = { at: 0, value: undefined };
function tailscale() {
  if (Date.now() - tsCache.at < 15_000) return Promise.resolve(tsCache.value);
  const tryPath = (i) => new Promise((resolve) => {
    if (i >= TS_PATHS.length) return resolve(null);
    if (path.isAbsolute(TS_PATHS[i]) && !fs.existsSync(TS_PATHS[i])) return resolve(tryPath(i + 1));
    execFile(TS_PATHS[i], ['status', '--json'], { timeout: 4000, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => {
      if (err && err.code === 'ENOENT') return resolve(tryPath(i + 1));
      try {
        const j = JSON.parse(stdout);
        const self = j.Self ?? {};
        const ip = (self.TailscaleIPs ?? []).find((a) => /^\d+\.\d+\.\d+\.\d+$/.test(a)) ?? null;
        resolve({ running: j.BackendState === 'Running' && !!ip, state: j.BackendState, dnsName: String(self.DNSName ?? '').replace(/\.$/, '') || null, ip });
      } catch { resolve(err ? { running: false, state: 'Stopped' } : null); }
    });
  });
  return tryPath(0).then((value) => { tsCache = { at: Date.now(), value }; return value; });
}

class RemoteServer {
  constructor({ store, handlers, distDir, onChange }) {
    this.store = store;
    this.handlers = handlers; // channel -> async (...args) => data
    this.distDir = distDir;
    this.onChange = onChange ?? (() => {});
    this.server = null;
    this.clients = new Set(); // open SSE responses
    this.failures = []; // timestamps of wrong pairing tokens
    this.pinFailures = 0; // wrong PINs since the PIN was last made
    this.error = null;
  }

  get prefs() {
    const p = this.store.data.prefs.remote ?? {};
    return { enabled: !!p.enabled, port: Number.isInteger(p.port) ? p.port : 8787, token: p.token || '', autostart: !!p.autostart, web: p.web !== false, requirePin: p.requirePin !== false, pin: /^\d{6}$/.test(p.pin ?? '') ? p.pin : '' };
  }

  savePrefs(change) {
    const next = { ...this.prefs, ...change };
    if (!next.token) next.token = crypto.randomBytes(24).toString('base64url');
    if (!next.pin) next.pin = newPin();
    this.store.data.prefs.remote = next;
    this.store.save();
    return next;
  }

  async info() {
    const { enabled, port, token, autostart, web, pin, requirePin } = this.savePrefs({});
    const ts = await tailscale();
    const list = lanAddresses().filter((a) => a.address !== ts?.ip).map((a) => ({ ...a, kind: 'lan' }));
    // Tailscale first: works from anywhere and keeps the same name, so the phone never has to re-pair.
    if (ts?.running) list.unshift({ address: ts.dnsName || ts.ip, name: 'Tailscale', kind: 'tailscale', rank: -1 });
    const urls = list.map((a) => ({ ...a, url: `http://${a.address}:${port}/`, pairUrl: `http://${a.address}:${port}/#pair=${token}` }));
    return { enabled, autostart, web, pin, requirePin, running: !!this.server?.listening, port, urls, clients: this.clients.size, error: this.error, tailscale: ts ? { running: ts.running, state: ts.state } : null };
  }

  async set({ enabled, port, autostart, web, requirePin } = {}) {
    if (requirePin != null && enabled == null && port == null && web == null) {
      // PIN off: any browser on the network gets in without pairing. Back on: browsers re-check.
      this.savePrefs({ requirePin: !!requirePin });
      if (requirePin) this.dropBrowsers();
      this.onChange();
      return this.info();
    }
    if (web != null && enabled == null && port == null) {
      // Browser access only: no restart. Turning it on starts the server if it was off.
      const next = this.savePrefs({ web: !!web, ...(web ? { enabled: true } : {}) });
      if (!web) this.dropBrowsers();
      if (next.enabled && !this.server) await this.start();
      this.onChange();
      return this.info();
    }
    if (port != null && !(Number.isInteger(port) && port >= 1024 && port <= 65535)) throw new Error('Cổng phải từ 1024 đến 65535');
    if (autostart != null && enabled == null && port == null) { this.savePrefs({ autostart: !!autostart }); return this.info(); } // no restart needed
    const next = this.savePrefs({ ...(enabled != null ? { enabled: !!enabled } : {}), ...(port != null ? { port } : {}), ...(autostart != null ? { autostart: !!autostart } : {}) });
    await this.stop();
    if (next.enabled) await this.start();
    return this.info();
  }

  /** New pairing token: every paired phone has to scan again. */
  async rotate() {
    this.savePrefs({ token: crypto.randomBytes(24).toString('base64url'), pin: newPin() });
    for (const res of this.clients) res.end();
    this.clients.clear();
    this.onChange();
    return this.info();
  }

  async start() {
    if (this.server) return;
    const { port } = this.savePrefs({});
    this.error = null;
    const server = http.createServer((req, res) => this.route(req, res).catch((err) => this.json(res, 500, { ok: false, error: err.message })));
    await new Promise((resolve) => {
      server.once('error', (err) => { this.error = err.code === 'EADDRINUSE' ? `Cổng ${port} đang bị chương trình khác dùng` : err.message; resolve(); });
      server.listen(port, '0.0.0.0', () => { this.server = server; resolve(); });
    });
    this.onChange();
  }

  async stop() {
    for (const res of this.clients) res.end();
    this.clients.clear();
    const s = this.server;
    this.server = null;
    if (s) await new Promise((r) => { s.close(() => r()); s.closeAllConnections?.(); });
  }

  /** Web remote switched off: close the event streams of browsers (the Android app stays). */
  dropBrowsers() {
    for (const res of [...this.clients]) if (!res.app) { res.end(); this.clients.delete(res); }
  }

  /** Called by the bus for everything sent to the desktop window. */
  broadcast(channel, payload) {
    if (!EVENTS.has(channel) || !this.clients.size) return;
    const line = `data: ${JSON.stringify({ ch: channel, payload })}\n\n`;
    for (const res of this.clients) res.write(line);
  }

  authed(req) {
    const { token, web, requirePin } = this.prefs;
    if (web && !requirePin && !isApp(req)) return true; // web remote with the PIN turned off
    return !!token && same(cookieOf(req), token);
  }

  json(res, code, body, headers = {}) {
    if (res.headersSent) return res.end();
    res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  }

  readBody(req) {
    return new Promise((resolve, reject) => {
      let size = 0; const chunks = [];
      req.on('data', (c) => { size += c.length; if (size > MAX_BODY) { reject(new Error('Dữ liệu quá lớn')); req.destroy(); } else chunks.push(c); });
      req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('JSON không hợp lệ')); } });
      req.on('error', reject);
    });
  }

  async route(req, res) {
    const url = new URL(req.url, 'http://x');
    const p = url.pathname;
    const webOff = !this.prefs.web && !isApp(req);
    if (webOff) {
      if (p === '/api/status') return this.json(res, 200, { ok: true, data: { paired: false, webOff: true } });
      if (p.startsWith('/api/')) return this.json(res, 403, { ok: false, error: 'web-off' });
      if (p === '/' || !path.extname(p) || p.endsWith('.html')) { res.writeHead(403, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(WEB_OFF_PAGE); }
    }
    if (p.startsWith('/api/')) {
      // Every API POST needs this header: browsers can't send it cross-site without a CORS preflight we never answer.
      if (req.method === 'POST' && req.headers['x-supercha'] !== '1') return this.json(res, 403, { ok: false, error: 'Forbidden' });
      if (p === '/api/pair' && req.method === 'POST') return this.pair(req, res);
      if (p === '/api/status' && req.method === 'GET') return this.json(res, 200, { ok: true, data: { paired: this.authed(req) } });
      if (!this.authed(req)) return this.json(res, 401, { ok: false, error: 'not-paired' });
      if (p === '/api/call' && req.method === 'POST') return this.call(req, res);
      if (p === '/api/events' && req.method === 'GET') return this.events(req, res);
      return this.json(res, 404, { ok: false, error: 'Not found' });
    }
    return this.file(p, res);
  }

  async pair(req, res) {
    const now = Date.now();
    this.failures = this.failures.filter((t) => now - t < 60_000);
    if (this.failures.length >= 10) return this.json(res, 429, { ok: false, error: 'Thử lại sau 1 phút' });
    const { token, pin } = await this.readBody(req);
    const prefs = this.prefs;
    const ok = pin != null ? !!prefs.pin && same(String(pin).replace(/\D/g, ''), prefs.pin) : !!prefs.token && same(token, prefs.token);
    if (!ok && pin != null && ++this.pinFailures >= 20) { this.pinFailures = 0; this.savePrefs({ pin: newPin() }); this.onChange(); } // guessing: start over with a new PIN
    if (ok && pin != null) this.pinFailures = 0;
    if (!ok) { this.failures.push(now); return this.json(res, 401, { ok: false, error: pin != null ? 'Mã PIN không đúng' : 'Mã ghép nối không đúng hoặc đã bị đổi' }); }
    return this.json(res, 200, { ok: true, data: true }, { 'Set-Cookie': `${COOKIE}=${this.prefs.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000` });
  }

  async call(req, res) {
    const { ch, args } = await this.readBody(req);
    if (!CALLS.has(ch) || !this.handlers[ch]) return this.json(res, 403, { ok: false, error: 'Chỉ dùng được trên máy tính' });
    try { return this.json(res, 200, { ok: true, data: await this.handlers[ch](...(Array.isArray(args) ? args : [])) }); } catch (err) { return this.json(res, 200, { ok: false, error: err.message }); }
  }

  events(req, res) {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.write('retry: 2000\n\n');
    res.app = isApp(req);
    this.clients.add(res);
    this.onChange();
    const beat = setInterval(() => res.write(': ping\n\n'), 20_000);
    req.on('close', () => { clearInterval(beat); this.clients.delete(res); this.onChange(); });
  }

  file(p, res) {
    let rel = decodeURIComponent(p);
    if (rel === '/' || !path.extname(rel)) rel = '/index.html';
    const file = path.resolve(this.distDir, '.' + rel);
    if (!file.startsWith(path.resolve(this.distDir) + path.sep)) { res.writeHead(403); return res.end(); }
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404); return res.end(rel === '/index.html' ? 'Chưa có bản build giao diện (chạy npm run build).' : 'Not found'); }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] ?? 'application/octet-stream', 'Cache-Control': rel === '/index.html' ? 'no-cache' : 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' });
      res.end(buf);
    });
  }
}

module.exports = { RemoteServer, lanAddresses, CALLS, EVENTS };
