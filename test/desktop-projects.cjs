// Desktop check (no quota): multi-folder project dialog and CLI connection cards.
// Usage: electron test/desktop-projects.cjs [screenshotDir]
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-proj-'));
const shots = process.argv[2] && !process.argv[2].endsWith('.cjs') ? process.argv[2] : null;
app.setPath('userData', temp);
const a = path.join(temp, 'game'); const b = path.join(temp, 'shared-lib');
fs.mkdirSync(a); fs.mkdirSync(b);
fs.writeFileSync(path.join(temp, 'supercha-data.json'), JSON.stringify({ projects: [{ id: 'p', name: 'Demo', folders: [a, b], path: a }], threads: [], prefs: { language: 'vi' }, quota: {} }));
require('../electron/main.cjs');

let done = false;
const timer = setTimeout(() => finish('Timed out'), 60000);
function finish(error) { if (done) return; done = true; clearTimeout(timer); console.log(error ? 'PROJECTS FAILED: ' + error : 'PROJECTS OK'); app.exit(error ? 1 : 0); }
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const shot = async (name) => { if (shots) fs.writeFileSync(path.join(shots, name + '.png'), (await win.webContents.capturePage()).toPNG()); };
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      // sidebar shows the folder count
      const count = await js(`return document.querySelector('.project-count')?.textContent`);
      if (count !== '2') throw Error('folder count badge missing: ' + count);
      // open "edit project" from the project menu
      await js(`document.querySelector('.project-row .row-action:last-of-type').click();`);
      await wait(150);
      await js(`[...document.querySelectorAll('.menu-item')].find(b=>b.textContent.includes('Chỉnh sửa')).click();`);
      await wait(200);
      await wait(800); await shot('p1-edit');
      const folders = await js(`return [...document.querySelectorAll('.pd-folder-name')].map(e=>e.textContent)`);
      if (folders.length !== 2 || !folders[0].startsWith('game')) throw Error('folders: ' + folders);
      // make the second folder primary, rename, save
      await js(`document.querySelector('.pd-link').click();`);
      await js(`const i=document.querySelector('.pd-name input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'Renamed');i.dispatchEvent(new Event('input',{bubbles:true}));`);
      await wait(100);
      await js(`[...document.querySelectorAll('.pd-actions .btn')][0].click();`);
      await wait(400);
      const saved = await js(`const d=await window.supercha.init();return d.projects[0]`);
      if (saved.name !== 'Renamed' || !saved.path.endsWith('shared-lib') || saved.folders.length !== 2) throw Error('save failed: ' + JSON.stringify(saved));
      // settings → CLI connections
      await js(`[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Cài đặt')).click();`);
      await wait(200);
      await js(`[...document.querySelectorAll('.nav-item')].find(b=>b.textContent.includes('Kết nối CLI')).click();`);
      for (let i = 0; i < 60; i++) { if (await js(`return document.querySelectorAll('.dot-state.checking').length===0`)) break; await wait(500); }
      await shot('p2-cli');
      const cards = await js(`return [...document.querySelectorAll('.cli-card')].map(c=>({name:c.querySelector('.cli-name').textContent,account:c.querySelector('.cli-account-name')?.textContent??null,cmd:!!c.querySelector('.cli-cmds')}))`);
      if (cards.some((c) => c.cmd)) throw Error('raw install command still printed');
      console.log('CARDS ' + JSON.stringify(cards.map((c) => ({ name: c.name, signedIn: !!c.account }))));
      await js(`document.querySelector('.settings-close').click();`);
      await wait(200);
      // "Other model…": type a model name, it gets added and selected
      await js(`document.querySelectorAll('.composer-foot .foot-btn')[0].click();`);
      await wait(300);
      await js(`[...document.querySelectorAll('.pop-item')].find(b=>b.textContent.includes('Model khác')).click();`);
      await wait(150);
      await js(`const i=document.querySelector('.pop-custom input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(i,'my-test-model');i.dispatchEvent(new Event('input',{bubbles:true}));`);
      await wait(100);
      await shot('p3-custom');
      await js(`document.querySelector('.pop-custom input').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));`);
      await wait(500);
      const foot = await js(`return document.querySelector('.composer-foot').innerText`);
      if (!foot.includes('my-test-model')) throw Error('custom model not selected: ' + foot);
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
