// Desktop smoke test: verifies the built renderer can start and settings can be opened.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(),'supercha-ui-'));
app.setPath('userData', temp);
const image=path.join(temp,'test.png');fs.writeFileSync(image,Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aY9sAAAAASUVORK5CYII=','base64'));
fs.writeFileSync(path.join(temp,'supercha-data.json'),JSON.stringify({projects:[{id:'p',name:'Test project',path:temp,folders:[temp]}],threads:[{id:'t',projectId:'p',title:'Image preview test',agent:'claude',sessions:{},messages:[{id:'m',role:'assistant',kind:'run',status:'done',agent:'claude',blocks:[{type:'text',text:'![Test image]('+image.replaceAll('\\','/')+')'}]}]}],prefs:{language:'vi'},quota:{}}));
require('../electron/main.cjs');
let done=false;
const timer=setTimeout(()=>finish('Timed out'),25000);
function finish(error) { if(done)return;done=true; clearTimeout(timer);console.log(error ? 'SMOKE FAILED: '+error : 'SMOKE OK');app.exit(error?1:0); }
app.on('browser-window-created',(_e,win)=>{
 win.webContents.on('render-process-gone',(_e,d)=>finish(JSON.stringify(d)));
 win.webContents.on('did-finish-load',async()=>{
 try {
  await win.webContents.executeJavaScript(`(async()=>{for(let i=0;i<100;i++){if(document.querySelector('.app') && document.querySelector('.tb-brand img')?.naturalWidth)break;await new Promise(r=>setTimeout(r,100));}
  const logo=document.querySelector('.tb-brand img');if(!logo?.naturalWidth)throw Error('Brand logo failed to load');
  if(getComputedStyle(document.body).backgroundColor!=='rgb(33, 33, 33)')throw Error('Original background changed');})()`);
  if (process.env.SUPERCHA_SCREENSHOT) {
    win.show(); await win.webContents.executeJavaScript('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const preview = await win.webContents.capturePage();
    if (!preview.isEmpty()) fs.writeFileSync(process.env.SUPERCHA_SCREENSHOT, preview.toPNG());
  }
  const result=await win.webContents.executeJavaScript(`(async()=>{
    for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}
    const settings=[...document.querySelectorAll('button')].find(b=>b.title==='Cài đặt'||b.textContent.includes('Cài đặt'));
    if(!settings)throw Error('Settings button missing: '+document.body.innerText.slice(0,300)); settings.click();
    await new Promise(r=>setTimeout(r,100));
    const cliSwitch=document.querySelector('.cli-enable input[aria-label="Antigravity"]') || document.querySelector('.cli-enable input');
    if(!cliSwitch)throw Error('CLI switch missing');
    const cliName=cliSwitch.closest('.cli-card').querySelector('.cli-name').textContent;
    cliSwitch.click();
    for(let i=0;i<80;i++){const sw=document.querySelector('.cli-enable input[aria-label="'+cliSwitch.getAttribute('aria-label')+'"]');if(sw&&!sw.checked&&!sw.disabled)break;await new Promise(r=>setTimeout(r,100));}
    const data=await window.supercha.init();if(!data.agents.some(a=>a.enabled===false))throw Error('CLI disable not saved');
    const lang=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Ngôn ngữ'));if(!lang)throw Error('Language tab missing');lang.click();
    await new Promise(r=>setTimeout(r,100));
    const select=document.querySelector('select[aria-label="Language"]');if(!select)throw Error('Language setting missing');
    const native=Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype,'value').set; native.call(select,'en');select.dispatchEvent(new Event('change',{bubbles:true}));
    await new Promise(r=>setTimeout(r,250));if(document.documentElement.lang!=='en')throw Error('Language did not update');
    if(!document.body.innerText.includes('Settings'))throw Error('Settings not translated');
    const ext=[...document.querySelectorAll('button')].find(b=>b.textContent.includes('Plugins & Skills'));ext.click();await new Promise(r=>setTimeout(r,100));
    if(!document.body.innerText.includes('Install SKILL.md'))throw Error('Extensions missing');document.querySelector('.settings-close').click();
    await new Promise(r=>setTimeout(r,100));
    const chat=[...document.querySelectorAll('.thread')].find(b=>b.textContent.includes('Image preview test'));if(!chat)throw Error('Test thread missing');chat.click();
    for(let i=0;i<30;i++){if(document.querySelector('.md img')?.src.startsWith('data:image/'))break;await new Promise(r=>setTimeout(r,100));}
    const image=document.querySelector('.md img');if(!image?.src.startsWith('data:image/'))throw Error('Local image not loaded');image.click();
    await new Promise(r=>setTimeout(r,100));if(!document.querySelector('.image-viewer'))throw Error('Image preview did not open');return 'ok';
  })()`);
  finish(result==='ok'?null:result);
 }catch(e){finish(e.message);}
 });
});

