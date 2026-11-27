// Desktop check (no quota): changes made in the window are written to supercha-data.json.
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-persist-'));
app.setPath('userData', temp);
const proj = path.join(temp, 'game'); fs.mkdirSync(proj);
const file = path.join(temp, 'supercha-data.json');
// SUPERCHA_PERSIST_FROM: start from a copy of a real data file (diagnostics).
const seed = process.env.SUPERCHA_PERSIST_FROM ? JSON.parse(fs.readFileSync(process.env.SUPERCHA_PERSIST_FROM, 'utf8')) : null;
if (seed) seed.projects.push({ id: 'p', name: 'Demo', folders: [proj], path: proj });
fs.writeFileSync(file, JSON.stringify(seed ?? { projects: [{ id: 'p', name: 'Demo', folders: [proj], path: proj }], threads: [], prefs: {}, quota: {} }));
require('../electron/main.cjs');
const errors = [];
process.on('uncaughtException', (e) => errors.push('uncaught: ' + e.message));
let done = false;
function finish(err) { if (done) return; done = true; console.log(err ? 'PERSIST FAILED: ' + err : 'PERSIST OK'); app.exit(err ? 1 : 0); }
setTimeout(() => finish('Timed out'), 40000);
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('did-finish-load', async () => {
    try {
      await win.webContents.executeJavaScript(`(async()=>{
        for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}
        const t = await window.supercha.createThread('p', { agent: 'claude', model: '' });
        await window.supercha.renameThread(t.id, 'Saved thread');
        await window.supercha.setPrefs({ language: 'en' });
        await window.supercha.setThreadAgent(t.id, 'codex', 'gpt-x', 'high');
      })()`);
      await new Promise((r) => setTimeout(r, 1500));
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      const t = d.threads.find((x) => x.title === 'Saved thread');
      if (!t) throw Error('thread not written; file=' + JSON.stringify(d).slice(0, 200) + ' errors=' + errors.join('; '));
      if (d.prefs.language !== 'en' || t.model !== 'gpt-x') throw Error('prefs/thread fields not written');
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
