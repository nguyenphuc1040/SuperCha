// Desktop check (no quota): attachments in the composer and in the thread, and an image
// the agent mentioned shown under its answer. Usage: electron test/desktop-attachments.cjs [shotDir]
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const zlib = require('node:zlib');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-attui-'));
const shots = process.argv[2] && !process.argv[2].endsWith('.cjs') ? process.argv[2] : null;
app.setPath('userData', temp);

function png(w, h, color) {
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = table[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(color(x, y), y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const proj = path.join(temp, 'game'); fs.mkdirSync(path.join(proj, 'Assets'), { recursive: true });
fs.writeFileSync(path.join(proj, 'Assets', 'icon.png'), png(120, 90, (x, y) => (x < 60 ? [217, 119, 87] : [76, 139, 245])));
const attDir = path.join(temp, 'attachments', 'a1'); fs.mkdirSync(attDir, { recursive: true });
const attImg = path.join(attDir, 'mockup.png'); fs.writeFileSync(attImg, png(160, 120, (x, y) => ((x + y) % 40 < 20 ? [60, 60, 60] : [16, 163, 127])));
const attDoc = path.join(attDir, 'spec.md'); fs.writeFileSync(attDoc, '# spec');
const now = Date.now();
fs.writeFileSync(path.join(temp, 'supercha-data.json'), JSON.stringify({
  projects: [{ id: 'p', name: 'Demo', folders: [proj], path: proj }],
  threads: [{ id: 't', projectId: 'p', title: 'Attachments', agent: 'claude', sessions: {}, createdAt: now, updatedAt: now, messages: [
    { id: 'u', role: 'user', text: 'Review this mockup against the spec', ts: now, attachments: [{ path: attImg, kind: 'image', name: 'mockup.png' }, { path: attDoc, kind: 'file', name: 'spec.md', size: 6 }, { path: path.join(proj, 'Assets'), kind: 'folder', name: 'Assets' }] },
    { id: 'r', role: 'assistant', kind: 'run', agent: 'claude', status: 'done', ts: now, blocks: [{ type: 'text', text: 'I updated the icon at `Assets/icon.png`.' }, { type: 'image', src: path.join(proj, 'Assets', 'icon.png') }] },
  ] }],
  prefs: { language: 'vi' }, quota: {},
}));
require('../electron/main.cjs');

let done = false;
const timer = setTimeout(() => finish('Timed out'), 60000);
function finish(error) { if (done) return; done = true; clearTimeout(timer); console.log(error ? 'ATTACH FAILED: ' + error : 'ATTACH OK'); app.exit(error ? 1 : 0); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      await js(`[...document.querySelectorAll('.thread')].find(t=>t.textContent.includes('Attachments')).click();`);
      for (let i = 0; i < 30; i++) { if (await js(`return document.querySelectorAll('.in-bubble img[src^="data:"]').length===1 && !!document.querySelector('.msg-images img[src^="data:"]')`)) break; await wait(200); }
      const thread = await js(`return { bubbleImages: document.querySelectorAll('.in-bubble img[src^="data:"]').length, bubbleFiles: [...document.querySelectorAll('.in-bubble .att-name')].map(e=>e.textContent), answerImage: !!document.querySelector('.msg-images img[src^="data:"]') }`);
      if (thread.bubbleImages !== 1 || thread.bubbleFiles[0] !== 'spec.md' || thread.bubbleFiles[1] !== 'Assets' || !thread.answerImage) throw Error('thread: ' + JSON.stringify(thread));
      if (!(await js(`return !!document.querySelector('.in-bubble .att-folder')`))) throw Error('folder chip missing');
      // image actions: hover buttons + right-click menu (no click on "reveal": it would open Explorer)
      const actions = await js(`return document.querySelectorAll('.msg-images .local-image-actions button').length`);
      if (actions !== 2) throw Error('hover actions: ' + actions);
      await js(`const img=document.querySelector('.msg-images img'); img.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:200,clientY:200}));`);
      await wait(150);
      const menu = await js(`return [...document.querySelectorAll('.image-menu .menu-item')].map(b=>b.textContent.trim())`);
      if (menu.length !== 3 || !menu[0].includes('File Explorer')) throw Error('image menu: ' + menu);
      await js(`document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));`); await wait(100);
      // preload exposes the real-path helper (synthetic files have no path: empty string, no throw)
      const pf = await js(`return typeof window.supercha.pathForFile === 'function' && window.supercha.pathForFile(new File(['x'],'x.txt')) === ''`);
      if (!pf) throw Error('pathForFile missing');
      // revealing a missing file reports an error instead of crashing
      const miss = await js(`return window.supercha.revealFile('C:/definitely/missing.png').then(()=>'no error',e=>'error')`);
      if (miss !== 'error') throw Error('reveal of a missing file should fail');
      // drop a file onto the composer
      await js(`
        const bytes=Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9sAAAAASUVORK5CYII='),c=>c.charCodeAt(0));
        const dt=new DataTransfer(); dt.items.add(new File([bytes],'dropped.png',{type:'image/png'})); dt.items.add(new File(['a,b'],'data.csv',{type:'text/csv'}));
        const box=document.querySelector('.composer');
        box.dispatchEvent(new DragEvent('dragover',{bubbles:true,dataTransfer:dt}));
        box.dispatchEvent(new DragEvent('drop',{bubbles:true,dataTransfer:dt}));`);
      for (let i = 0; i < 30; i++) { if (await js(`return document.querySelectorAll('.in-composer .att').length===2`)) break; await wait(200); }
      await wait(400);
      await shot('a1-thread');
      const composer = await js(`return [...document.querySelectorAll('.in-composer .att')].map(e=>e.className)`);
      if (composer.length !== 2) throw Error('composer attachments: ' + composer);
      const sendEnabled = await js(`return !document.querySelector('.send').disabled`);
      if (!sendEnabled) throw Error('send should be enabled with only attachments');
      // remove one
      await js(`document.querySelector('.in-composer .att-x').click();`); await wait(200);
      if (await js(`return document.querySelectorAll('.in-composer .att').length`) !== 1) throw Error('remove failed');
      // click the answer image -> zoom viewer
      await js(`document.querySelector('.msg-images img').click();`); await wait(200);
      if (!(await js(`return !!document.querySelector('.image-viewer')`))) throw Error('viewer did not open');
      const vb = await js(`return [...document.querySelectorAll('.image-viewer .viewer-bar .btn')].length`);
      if (vb !== 3) throw Error('viewer buttons: ' + vb);
      await shot('a2-viewer');
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
