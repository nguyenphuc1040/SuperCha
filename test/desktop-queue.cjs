// Desktop check (no quota): message times, the composer while an answer is running,
// and the Settings > Chat "send while busy" choice (saved to prefs).
// Usage: electron test/desktop-queue.cjs [shotDir]
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-queue-'));
const shots = process.argv[2] && !process.argv[2].endsWith('.cjs') ? process.argv[2] : null;
app.setPath('userData', temp);
const proj = path.join(temp, 'game'); fs.mkdirSync(proj);
const sent = new Date(); sent.setHours(9, 5, 0, 0);
const t0 = sent.getTime();
const dataFile = path.join(temp, 'supercha-data.json');
fs.writeFileSync(dataFile, JSON.stringify({
  projects: [{ id: 'p', name: 'Demo', folders: [proj], path: proj }],
  threads: [{ id: 't', projectId: 'p', title: 'Queue', agent: 'claude', sessions: {}, createdAt: t0, updatedAt: t0, messages: [
    { id: 'u', role: 'user', text: 'hello', ts: t0 },
    { id: 'r', role: 'assistant', kind: 'run', agent: 'claude', status: 'done', ts: t0 + 1000, doneAt: t0 + 125000, durationMs: 124000, blocks: [{ type: 'text', text: 'Xong.' }] },
    { id: 'u2', role: 'user', text: 'tiếp', ts: t0 + 200000, queuedAt: t0 + 130000 },
    { id: 'r2', role: 'assistant', kind: 'run', agent: 'claude', status: 'running', ts: t0 + 200000, blocks: [{ type: 'text', text: 'Đang làm…' }] },
  ] }],
  prefs: { language: 'vi' }, quota: {},
}));
require('../electron/main.cjs');

let done = false;
const timer = setTimeout(() => finish('Timed out'), 60000);
function finish(error) { if (done) return; done = true; clearTimeout(timer); console.log(error ? 'QUEUE UI FAILED: ' + error : 'QUEUE UI OK'); app.exit(error ? 1 : 0); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      await js(`[...document.querySelectorAll('.thread')].find(t=>t.textContent.includes('Queue')).click();`);
      await wait(500);
      const tags = await js(`return [...document.querySelectorAll('.msg.user .bubble-tag')].map(e=>e.textContent)`);
      if (!/Đã gửi 09:05/.test(tags[0])) throw Error('sent time missing: ' + JSON.stringify(tags));
      if (!/xếp hàng lúc 09:07/.test(tags[1])) throw Error('queued time missing: ' + JSON.stringify(tags));
      const foot = await js(`return document.querySelector('.msg.assistant .msg-foot').textContent`);
      if (!/Trả lời lúc 09:07/.test(foot)) throw Error('reply time missing: ' + foot);

      // Busy: only Stop until something is typed, then Stop + Send (queue).
      // Saved 'running' answers become 'stopped' on load, so mark one running from the main side.
      win.webContents.send('thread:message', { threadId: 't', message: { id: 'r2', role: 'assistant', kind: 'run', agent: 'claude', status: 'running', ts: t0 + 200000, blocks: [{ type: 'text', text: 'Đang làm…' }] } });
      await wait(300);
      if (await js(`return document.querySelectorAll('.composer .send').length`) !== 1) throw Error('expected only Stop while empty');
      await js(`const ta=document.querySelector('.composer textarea');const set=Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,'value').set;set.call(ta,'thêm việc');ta.dispatchEvent(new Event('input',{bubbles:true}));`);
      await wait(150);
      const title = await js(`return [...document.querySelectorAll('.composer .send')].map(b=>b.title).join('|')`);
      if (!/hàng đợi/.test(title)) throw Error('send button while busy: ' + title);
      await shot('q1-thread');

      // Settings > Chat: switch to "send immediately" and check it is saved.
      await js(`document.querySelector('.settings-btn').click()`);
      await wait(300);
      await js(`[...document.querySelectorAll('.nav-item')].find(b=>b.textContent.includes('Trò chuyện')).click()`);
      await wait(200);
      await js(`document.querySelectorAll('.choice-row input')[1].click()`);
      await wait(800); // store writes are debounced
      await shot('q2-settings');
      const saved = JSON.parse(fs.readFileSync(dataFile, 'utf8')).prefs?.busySend;
      if (saved !== 'interrupt') throw Error('pref not saved: ' + saved);
      await js(`document.querySelector('.settings-close').click()`);
      await wait(200);
      const title2 = await js(`return [...document.querySelectorAll('.composer .send')].map(b=>b.title).join('|')`);
      if (!/Gửi ngay/.test(title2)) throw Error('composer did not follow the setting: ' + title2);
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
