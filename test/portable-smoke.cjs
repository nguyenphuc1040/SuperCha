// Exercise the actual portable executable, including its main process and preload.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cp = require('node:child_process');
const { version } = require('../package.json');
const root = path.resolve(__dirname, '..');
const exe = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'release', `SuperCha-${version}-Windows-x64.exe`);
const port = 19441;
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-portable-test-'));
const env = { ...process.env, VITE_DEV_SERVER_URL: 'http://127.0.0.1:1' };
delete env.ELECTRON_RUN_AS_NODE;
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function run() {
  const child = cp.spawn(exe, [`--remote-debugging-port=${port}`, `--user-data-dir=${temp}`], {
    cwd: path.dirname(exe), env, windowsHide: true, stdio: 'ignore',
  });
  let socket;
  try {
    let page;
    for (let i = 0; i < 160; i++) {
      try { page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((p) => p.type === 'page'); } catch {}
      if (page) break;
      await pause(250);
    }
    assert.ok(page, 'Portable app must create a window');
    socket = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject; });
    let id = 0;
    const pending = new Map();
    socket.onmessage = (event) => {
      const message = JSON.parse(event.data);
      const resolve = pending.get(message.id);
      if (resolve) { pending.delete(message.id); resolve(message); }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const request = ++id;
      const timer = setTimeout(() => { pending.delete(request); reject(new Error(`Timed out: ${method}`)); }, 20000);
      pending.set(request, (message) => { clearTimeout(timer); resolve(message); });
      socket.send(JSON.stringify({ id: request, method, params }));
    });
    const result = await send('Runtime.evaluate', {
      expression: `(async () => {
        for (let i = 0; i < 150; i++) {
          if (document.querySelector('.app') && document.querySelector('.tb-brand img')?.naturalWidth) break;
          await new Promise(r => setTimeout(r, 100));
        }
        if (!document.querySelector('.app')) throw Error('UI missing: ' + document.body.innerText);
        if (!document.querySelector('.tb-brand img')?.naturalWidth) throw Error('Logo missing');
        const data = await window.supercha.init();
        if (!Array.isArray(data.projects) || !Array.isArray(data.agents)) throw Error('Backend init failed');
        if (typeof window.supercha.workList !== 'function' || !Array.isArray(await window.supercha.workList())) throw Error('Workflow backend missing');
        const settings = [...document.querySelectorAll('button')].find(b => b.title === 'Cài đặt' || b.textContent.includes('Cài đặt'));
        if (!settings) throw Error('Settings missing');
        settings.click();
        await new Promise(r => setTimeout(r, 300));
        if (!document.querySelector('.settings-close')) throw Error('Settings did not open');
        return { ui: true, backend: true, workflow: true, agents: data.agents.length, settings: true, url: location.protocol, entry: location.href };
      })()`,
      awaitPromise: true, returnByValue: true,
    });
    assert.ok(!result.result?.exceptionDetails, JSON.stringify(result.result?.exceptionDetails));
    assert.equal(result.result?.result?.value?.backend, true);
    const loadedRoot=path.dirname(path.dirname(require('node:url').fileURLToPath(result.result.result.value.entry)));
    const hash=p=>require('node:crypto').createHash('sha256').update(fs.readFileSync(p)).digest('hex');
    const checkModules=(rel)=>{for(const entry of fs.readdirSync(path.join(root,rel),{withFileTypes:true})){
      const file=path.join(rel,entry.name);if(entry.isDirectory())checkModules(file);
      else assert.equal(hash(path.join(loadedRoot,file)),hash(path.join(root,file)),`Packaged source differs: ${file}`);
    }};
    checkModules('electron');checkModules('dist');
    const screenshot = await send('Page.captureScreenshot');
    fs.writeFileSync(path.join(path.dirname(exe), 'portable-verified.png'), Buffer.from(screenshot.result.data, 'base64'));
    console.log('PORTABLE SMOKE OK', JSON.stringify(result.result.result.value));
  } finally {
    socket?.close();
    cp.spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
  }
}
run().catch((error) => { console.error(error); process.exitCode = 1; });
