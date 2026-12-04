// Phone remote server: pairing, the call allow-list and the event stream.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { RemoteServer } = require('../electron/services/remoteServer.cjs');

function setup() {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-remote-'));
  fs.writeFileSync(path.join(dist, 'index.html'), '<h1>ui</h1>');
  const store = { data: { prefs: { remote: { enabled: true, port: 0 } } }, save() {} };
  const calls = [];
  const handlers = {
    'app:init': async () => ({ projects: [] }),
    'chat:send': async (opts) => { calls.push(opts); return { ok: 1 }; },
    'project:pickFolders': async () => { throw new Error('should never run'); },
  };
  const remote = new RemoteServer({ store, handlers, distDir: dist });
  return { remote, store, calls };
}

async function listen(remote) {
  // port 0 is not allowed by set(); start directly on a free port
  remote.store.data.prefs.remote.port = 0;
  await remote.start();
  return remote.server.address().port;
}

function req(port, method, p, { body, cookie, header = true } = {}) {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port, method, path: p, headers: { 'Content-Type': 'application/json', ...(header ? { 'X-SuperCha': '1' } : {}), ...(cookie ? { Cookie: cookie } : {}) } }, (res) => {
      let data = ''; res.on('data', (c) => (data += c)); res.on('end', () => { let json = null; try { json = JSON.parse(data); } catch { /* html */ } resolve({ status: res.statusCode, headers: res.headers, json, data }); });
    });
    r.on('error', reject);
    if (body) r.write(JSON.stringify(body));
    r.end();
  });
}

test('remote: pairing, allow-list and events', async () => {
  const { remote, store, calls } = setup();
  const port = await listen(remote);
  try {
    const token = store.data.prefs.remote.token;
    assert.ok(token && token.length >= 30, 'a pairing token is created');

    assert.equal((await req(port, 'GET', '/')).data, '<h1>ui</h1>', 'serves the UI');
    assert.equal((await req(port, 'GET', '/../../etc/passwd')).status, 200, 'path traversal falls back to index'); // normalized by URL
    assert.equal((await req(port, 'POST', '/api/call', { body: { ch: 'app:init' } })).status, 401, 'unpaired call refused');
    assert.equal((await req(port, 'POST', '/api/pair', { body: { token: 'nope' } })).status, 401, 'wrong token refused');
    assert.equal((await req(port, 'POST', '/api/pair', { body: { token }, header: false })).status, 403, 'needs the X-SuperCha header');

    const paired = await req(port, 'POST', '/api/pair', { body: { token } });
    assert.equal(paired.status, 200);
    const cookie = paired.headers['set-cookie'][0].split(';')[0];
    assert.match(paired.headers['set-cookie'][0], /HttpOnly/);

    const init = await req(port, 'POST', '/api/call', { cookie, body: { ch: 'app:init', args: [] } });
    assert.deepEqual(init.json, { ok: true, data: { projects: [] } });
    await req(port, 'POST', '/api/call', { cookie, body: { ch: 'chat:send', args: [{ text: 'hi' }] } });
    assert.deepEqual(calls, [{ text: 'hi' }]);
    const blocked = await req(port, 'POST', '/api/call', { cookie, body: { ch: 'project:pickFolders', args: [] } });
    assert.equal(blocked.status, 403, 'desktop-only channel refused');

    // events
    const got = await new Promise((resolve, reject) => {
      const r = http.get({ host: '127.0.0.1', port, path: '/api/events', headers: { Cookie: cookie } }, (res) => {
        let buf = '';
        res.on('data', (c) => {
          buf += c;
          if (buf.includes('retry:') && !buf.includes('data:')) { remote.broadcast('window:state', { x: 1 }); remote.broadcast('threads:changed', [1]); }
          const m = /data: (.*)\n\n/.exec(buf);
          if (m) { r.destroy(); resolve(JSON.parse(m[1])); }
        });
      });
      r.on('error', reject);
    });
    assert.deepEqual(got, { ch: 'threads:changed', payload: [1] }, 'only phone events are forwarded');

    // new code signs phones out
    await remote.rotate();
    assert.equal((await req(port, 'POST', '/api/call', { cookie, body: { ch: 'app:init' } })).status, 401);
  } finally { await remote.stop(); }
});

test('remote: web remote PIN pairing and on/off switch', async () => {
  const { remote, store } = setup();
  const port = await listen(remote);
  const ua = (s) => ({ 'User-Agent': s });
  const get = (p, headers = {}) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: p, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ status: res.statusCode, data: d })); }).on('error', reject);
  });
  try {
    const pin = store.data.prefs.remote.pin;
    assert.match(pin, /^\d{6}$/, 'a 6-digit PIN is created');
    assert.equal((await req(port, 'POST', '/api/pair', { body: { pin: pin === '000000' ? '111111' : '000000' } })).status, 401, 'wrong PIN refused');
    const paired = await req(port, 'POST', '/api/pair', { body: { pin: `${pin.slice(0, 3)} ${pin.slice(3)}` } });
    assert.equal(paired.status, 200, 'PIN pairs (spaces ignored)');
    const cookie = paired.headers['set-cookie'][0].split(';')[0];
    assert.equal((await req(port, 'POST', '/api/call', { cookie, body: { ch: 'app:init', args: [] } })).status, 200);

    // Web remote off: browsers are refused, the Android app still works.
    const info = await remote.set({ web: false });
    assert.equal(info.web, false);
    assert.equal(info.running, true, 'server keeps running for the app');
    assert.equal((await req(port, 'POST', '/api/call', { cookie, body: { ch: 'app:init', args: [] } })).status, 403);
    assert.equal((await get('/')).status, 403, 'browser gets the "turned off" page');
    assert.equal((await get('/', ua('Mozilla/5.0 SuperChaAndroid/2'))).data, '<h1>ui</h1>', 'Android app still served');
    const st = JSON.parse((await get('/api/status')).data);
    assert.equal(st.data.webOff, true);

    // Back on (also starts a stopped server).
    await remote.set({ enabled: false });
    assert.equal(remote.server, null);
    store.data.prefs.remote.port = 0;
    const on = await remote.set({ web: true });
    assert.equal(on.enabled, true);
    assert.equal(on.running, true);

    // PIN turned off: a browser with no cookie gets in; back on, it is refused again.
    const p2 = remote.server.address().port;
    assert.equal((await req(p2, 'POST', '/api/call', { body: { ch: 'app:init', args: [] } })).status, 401);
    assert.equal((await remote.set({ requirePin: false })).requirePin, false);
    assert.equal((await req(p2, 'POST', '/api/call', { body: { ch: 'app:init', args: [] } })).status, 200, 'no PIN needed');
    await remote.set({ requirePin: true });
    assert.equal((await req(p2, 'POST', '/api/call', { body: { ch: 'app:init', args: [] } })).status, 401, 'PIN needed again');

    // 20 wrong PINs: a new PIN is made.
    const before = store.data.prefs.remote.pin;
    remote.pinFailures = 19; remote.failures = [];
    const wrong = before === '000000' ? '111111' : '000000';
    await req(remote.server.address().port, 'POST', '/api/pair', { body: { pin: wrong } });
    assert.notEqual(store.data.prefs.remote.pin, before, 'PIN rotated after repeated guesses');
  } finally { await remote.stop(); }
});
