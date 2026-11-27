const { app } = require('electron');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-model-picker-'));
app.setPath('userData', dir);
fs.writeFileSync(path.join(dir, 'supercha-data.json'), JSON.stringify({ projects: [{ id: 'p', name: 'Model picker test', path: dir, folders: [dir] }], threads: [], quota: {}, prefs: { agent: 'codex', language: 'en', customModels: { codex: Array.from({ length: 80 }, (_, i) => 'test-model-' + String(i).padStart(2, '0')) } } }));
require('../electron/main.cjs');
const timeout = setTimeout(() => finish('Timed out'), 35000);
let done = false;
function finish(error) { if (done) return; done = true; clearTimeout(timeout); console.log(error ? 'MODEL PICKER FAILED: ' + error : 'MODEL PICKER OK'); app.exit(error ? 1 : 0); }
app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    const js = code => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      win.setMinimumSize(400, 350);
      for (const [w,h] of [[1100,800],[820,560],[520,430]]) {
        win.setSize(w,h);
        await js(`await new Promise(r=>setTimeout(r,150));const trigger=document.querySelector('button[title="Choose model"]')||document.querySelector('button[title="Chọn model"]');if(!trigger)throw Error('Missing trigger');trigger.click();await new Promise(r=>setTimeout(r,150));
          const menu=document.querySelector('.model-pop'), r=menu.getBoundingClientRect(), top=document.querySelector('.titlebar').getBoundingClientRect().bottom;
          if(r.top<top || r.bottom>innerHeight-8 || r.left<8 || r.right>innerWidth-8)throw Error('Picker clipped: '+JSON.stringify(r));
          const search=menu.querySelector('.pop-search'),footer=menu.querySelector('.pop-foot'),scroll=menu.querySelector('.pop-scroll');
          if(!search)throw Error('Search missing');
          const last=[...menu.querySelectorAll('.pop-item')].find(b=>b.textContent.includes('test-model-79'));
          if(!last)throw Error('Long model list missing');
          scroll.scrollTop=scroll.scrollHeight;
          await new Promise(r=>requestAnimationFrame(r));
          if(footer.getBoundingClientRect().bottom>r.bottom+1 || search.getBoundingClientRect().top<r.top)throw Error('Header/footer clipped');
          last.scrollIntoView({block:'nearest'});last.click();await new Promise(r=>setTimeout(r,50));
          if(document.querySelector('.model-pop'))throw Error('Picker did not close after selecting');
          if(!document.querySelector('.composer-wrap').textContent.includes('test-model-79'))throw Error('Selection failed');`);
      }
      finish();
    } catch(e) { finish(e.message); }
  });
});
