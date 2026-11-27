const {app,ipcMain}=require('electron');const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'supercha-modal-cache-'));app.setPath('userData',temp);
fs.writeFileSync(path.join(temp,'supercha-data.json'),JSON.stringify({projects:[{id:'p',name:'Modal cache',path:temp,folders:[temp]}],threads:[],prefs:{language:'en'},quota:{}}));
const {AGENTS}=require('../electron/agents/index.cjs');for(const a of Object.values(AGENTS)){a.command='node';a.status=async()=>({loggedIn:true,account:'test account'});a.listModels=async()=>[{id:'',name:'Default'}];a.freeQuota=false;}
const calls={};const register=ipcMain.handle.bind(ipcMain);ipcMain.handle=(ch,fn)=>register(ch,(...args)=>{const key=ch+':'+(typeof args[1]==='string'?args[1]:'');calls[key]=(calls[key]??0)+1;return fn(...args);});
require('../electron/main.cjs');let done=false;const timer=setTimeout(()=>finish('Timed out'),30000);function finish(e){if(done)return;done=true;clearTimeout(timer);console.log(e?'MODAL CACHE FAILED: '+e+' '+JSON.stringify(calls):'MODAL CACHE OK');app.exit(e?1:0);}
app.on('browser-window-created',(_e,win)=>win.webContents.once('did-finish-load',async()=>{
win.webContents.setBackgroundThrottling(false);
const js=s=>win.webContents.executeJavaScript(`(async()=>{${s}})()`);const count=prefix=>Object.entries(calls).filter(([k])=>k.startsWith(prefix)).reduce((s,[,v])=>s+v,0);
try{
await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,50));}document.querySelector('.settings-btn').click();for(let i=0;i<100;i++){if(document.querySelectorAll('.cli-account').length===3)break;await new Promise(r=>setTimeout(r,50));}if(document.querySelectorAll('.cli-account').length!==3)throw Error('Initial CLI checks missing');`);
const first=count('cli:status:');
await js(`for(let i=0;i<3;i++){document.querySelector('.settings-close').click();await new Promise(r=>setTimeout(r,30));document.querySelector('.settings-btn').click();await new Promise(r=>setTimeout(r,70));if(document.querySelectorAll('.cli-account').length!==3)throw Error('Cached status flickered');}`);
if(count('cli:status:')!==first)throw Error('Reopening refreshed CLI status');
await js(`document.querySelector('.cli-card .cli-head > button').click();await new Promise(r=>setTimeout(r,200));`);
if(count('cli:status:')!==first+1)throw Error('Manual refresh must check one CLI');
await js(`const tab=[...document.querySelectorAll('.nav-item')].find(b=>b.textContent.includes('Plugins & Skills'));tab.click();await new Promise(r=>setTimeout(r,100));document.querySelector('.settings-close').click();await new Promise(r=>setTimeout(r,30));document.querySelector('.settings-btn').click();await new Promise(r=>setTimeout(r,30));[...document.querySelectorAll('.nav-item')].find(b=>b.textContent.includes('Plugins & Skills')).click();await new Promise(r=>setTimeout(r,100));`);
if(count('extensions:get:')!==1)throw Error('Extensions reloaded on reopen');
await js(`document.querySelector('.settings-close').click();await new Promise(r=>setTimeout(r,30));document.querySelector('.ctx-chip').click();for(let i=0;i<100;i++){if(document.querySelector('.ctx-parts'))break;await new Promise(r=>setTimeout(r,50));}if(!document.querySelector('.ctx-parts'))throw Error('Context did not load');document.querySelector('.settings-close').click();await new Promise(r=>setTimeout(r,30));document.querySelector('.ctx-chip').click();await new Promise(r=>setTimeout(r,100));if(!document.querySelector('.ctx-parts'))throw Error('Cached context flickered');`);
if(count('context:get:')!==1)throw Error('Context reloaded on reopen');
await js(`document.querySelector('.context-refresh').click();await new Promise(r=>setTimeout(r,250));`);
if(count('context:get:')!==2)throw Error('Context refresh button failed');
finish();
}catch(e){finish(e.message);}
}));
