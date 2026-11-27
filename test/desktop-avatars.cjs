const {app}=require('electron');const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'supercha-avatars-'));app.setPath('userData',dir);
const message=(agent,status='done')=>({id:agent,role:'assistant',kind:'run',agent,status,blocks:[{type:'thought',text:'Inspecting the project and planning the next step.'}]});
fs.writeFileSync(path.join(dir,'supercha-data.json'),JSON.stringify({projects:[{id:'p',name:'Avatar preview',path:dir,folders:[dir]}],threads:[{id:'t',projectId:'p',title:'Provider avatars',agent:'codex',sessions:{},messages:['claude','codex','antigravity','custom'].map(a=>message(a))}],prefs:{language:'en',cliEnabled:{claude:false,codex:false,antigravity:false}},quota:{}}));
require('../electron/main.cjs');let done=false;const timer=setTimeout(()=>finish('Timed out'),20000);
function finish(e){if(done)return;done=true;clearTimeout(timer);console.log(e?'AVATARS FAILED: '+e:'AVATARS OK');app.exit(e?1:0);}
app.on('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
const js=s=>win.webContents.executeJavaScript(`(async()=>{${s}})()`);
try{
await js(`for(let i=0;i<100;i++){if(document.querySelector('.thread'))break;await new Promise(r=>setTimeout(r,100));}document.querySelector('.thread').click();for(let i=0;i<100;i++){const imgs=[...document.querySelectorAll('.msg .agent-logo')];if(imgs.length===3 && imgs.every(i=>i.naturalWidth>0))break;await new Promise(r=>setTimeout(r,50));}
 const imgs=[...document.querySelectorAll('.msg .agent-logo')];if(imgs.length!==3 || imgs.some(i=>!i.naturalWidth))throw Error('Provider logo missing');


 if(document.querySelector('.msg .agent-custom .agent-initial')?.textContent!=='C')throw Error('Custom fallback missing');`);
 for(const a of ['claude','codex','antigravity','custom'])win.webContents.send('thread:message',{threadId:'t',message:message(a,'running')});
 await js(`await new Promise(r=>setTimeout(r,100));if(document.querySelectorAll('.msg .agent-active').length!==4)throw Error('Running avatars missing');if(getComputedStyle(document.querySelector('.agent-codex .agent-activity')).animationName!=='agent-orbit')throw Error('Codex animation missing');`);
 if(process.env.SUPERCHA_AVATAR_SCREENSHOT){win.show();await js('await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));');fs.writeFileSync(process.env.SUPERCHA_AVATAR_SCREENSHOT,(await win.webContents.capturePage()).toPNG());}
 win.webContents.send('thread:message',{threadId:'t',message:message('claude','done')});
 await js(`await new Promise(r=>setTimeout(r,100));if(!document.querySelector('.msg .agent-claude .agent-complete'))throw Error('Completion badge missing');`);
 win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
 await js(`await new Promise(r=>requestAnimationFrame(r));for(const el of document.querySelectorAll('.agent-activity,.agent-activity i,.agent-complete')){if(getComputedStyle(el).animationName!=='none')throw Error('Reduced motion ignored');}`);
 finish();
}catch(e){finish(e.message);}
}));
