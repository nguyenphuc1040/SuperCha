// Desktop check (no quota): drag the sidebar, chat column and composer handles with real
// mouse input, confirm sizes change, survive a reload, and reset on double-click.
// Usage: electron test/desktop-resize.cjs [shotDir]
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-resize-'));
const shots = process.argv[2] && !process.argv[2].endsWith('.cjs') ? process.argv[2] : null;
app.setPath('userData', temp);
const proj = path.join(temp, 'game'); fs.mkdirSync(proj);
const now = Date.now();
fs.writeFileSync(path.join(temp, 'supercha-data.json'), JSON.stringify({
  projects: [{ id: 'p', name: 'Demo', folders: [proj], path: proj }],
  threads: [{ id: 't', projectId: 'p', title: 'Resize', agent: 'claude', sessions: {}, createdAt: now, updatedAt: now, messages: [
    { id: 'u', role: 'user', text: 'hello', ts: now },
    { id: 'r', role: 'assistant', kind: 'run', agent: 'claude', status: 'done', ts: now, blocks: [{ type: 'plan', steps: [{ title: 'Đọc code xử lý NPC', status: 'completed' }, { title: 'Sửa lỗi va chạm', status: 'completed' }, { title: 'Chạy test trong Unity', status: 'in_progress' }, { title: 'Báo cáo kết quả', status: 'pending' }] }, { type: 'text', text: 'Lorem ipsum '.repeat(40) }] },
    { id: 'r2', role: 'assistant', kind: 'run', agent: 'codex', status: 'running', ts: now, blocks: [{ type: 'plan', steps: [{ title: 'Liệt kê file', status: 'completed' }, { title: 'Đếm số dòng', status: 'in_progress' }, { title: 'Tóm tắt', status: 'pending' }] }] },
  ] }],
  prefs: { language: 'vi' }, quota: {},
}));
require('../electron/main.cjs');

let done = false;
const timer = setTimeout(() => finish('Timed out'), 60000);
function finish(error) { if (done) return; done = true; clearTimeout(timer); console.log(error ? 'RESIZE FAILED: ' + error : 'RESIZE OK'); app.exit(error ? 1 : 0); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  let reloaded = false;
  win.webContents.on('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    const centre = (sel) => js(`const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}`);
    const drag = async (sel, dx, dy) => {
      const { x, y } = await centre(sel);
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y });
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 5; i++) { win.webContents.sendInputEvent({ type: 'mouseMove', x: x + Math.round(dx * i / 5), y: y + Math.round(dy * i / 5), button: 'left' }); await wait(30); }
      win.webContents.sendInputEvent({ type: 'mouseUp', x: x + dx, y: y + dy, button: 'left', clickCount: 1 });
      await wait(150);
    };
    const dbl = async (sel) => {
      const { x, y } = await centre(sel);
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 });
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 2 });
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 2 });
      await wait(150);
    };
    const width = (sel) => js(`return Math.round(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().width)`);
    const height = (sel) => js(`return Math.round(document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().height)`);
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      await js(`[...document.querySelectorAll('.thread')].find(t=>t.textContent.includes('Resize')).click();`);
      await wait(500);
      if (!reloaded) {
        await js(`window.__ev=[];for(const t of ['pointerdown','pointermove','pointerup','mousedown'])document.addEventListener(t,e=>window.__ev.push(t+':'+(e.target.className||e.target.tagName)),true);`);
        const side0 = await width('.sidebar');
        await drag('.split-side', 80, 0);
        const side1 = await width('.sidebar');
        if (side1 - side0 < 60) throw Error(`sidebar ${side0} -> ${side1} events=` + JSON.stringify((await js('return window.__ev')).slice(0,8)) + ' at=' + JSON.stringify(await centre('.split-side')) + ' top=' + await js(`const c=document.querySelector('.split-side').getBoundingClientRect();const el=document.elementFromPoint(c.left+c.width/2,c.top+c.height/2);return el.className||el.tagName`));

        const chat0 = await width('.thread-view');
        await drag('.split-chat.right', -120, 0);
        const chat1 = await width('.thread-view');
        if (chat0 - chat1 < 180) throw Error(`chat narrower ${chat0} -> ${chat1}`);

        const input0 = await height('.composer textarea');
        await drag('.split-composer', 0, -100);
        const input1 = await height('.composer textarea');
        if (input1 - input0 < 80) throw Error(`composer ${input0} -> ${input1}`);
        await shot('r1-resized');
        reloaded = { side1, chat1, input1 };
        win.webContents.reload();
        return;
      }
      // after reload: sizes remembered
      const side = await width('.sidebar'); const chat = await width('.thread-view'); const input = await height('.composer textarea');
      if (Math.abs(side - reloaded.side1) > 2 || Math.abs(chat - reloaded.chat1) > 2 || Math.abs(input - reloaded.input1) > 2) {
        throw Error('not remembered: ' + JSON.stringify({ side, chat, input, before: reloaded }));
      }
      await dbl('.split-side');
      if (Math.abs(await width('.sidebar') - 268) > 2) throw Error('double-click did not reset the sidebar');
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
