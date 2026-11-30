// Exercises the shipped UI and IPC on temporary repositories; never starts an AI CLI.
const {app}=require('electron');
app.disableHardwareAcceleration();
app.disableHardwareAcceleration=()=>{}; // main loads after asynchronous fixture setup
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {checked}=require('../electron/core/git.cjs');
const {Store}=require('../electron/core/store.cjs');
const {WorkService}=require('../electron/services/workService.cjs');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'supercha-work-ui-'));
app.setPath('userData',path.join(root,'profile'));
require('../electron/services/agentService.cjs').AgentService.prototype.warmUp=()=>{};
let finished=false;
const timeout=setTimeout(()=>finish('Timed out'),45000);
function finish(error){if(finished)return;finished=true;clearTimeout(timeout);console.log(error?'WORKFLOW UI FAILED: '+error:'WORKFLOW UI OK');app.exit(error?1:0);}
(async()=>{
  const source=path.join(root,'source');await fsp.mkdir(source);
  await checked(source,['init','-b','main']);await checked(source,['config','user.name','Test']);await checked(source,['config','user.email','test@example.invalid']);
  await checked(source,['config','core.autocrlf','false']);
  await fsp.writeFile(path.join(source,'hello.js'),"export const message = 'before';\n");await checked(source,['add','.']);await checked(source,['commit','-m','initial']);
  await fsp.writeFile(path.join(source,'preview.html'),'<html><body><button id="greeting">Preview greeting</button></body></html>');
  const store=new Store(path.join(app.getPath('userData'),'supercha-data.json'));
  const project=store.createProject({name:'Workflow test',folders:[source]});const thread=store.createThread(project.id,{agent:'claude'});thread.title='Review fixture';
  const work=new WorkService({store,root:path.join(app.getPath('userData'),'workspaces')});
  const item=await work.prepare({projectId:project.id,threadId:thread.id,goal:'Update greeting',mode:'isolated'});
  item.repos[0].startTree=await work.snapshot(item.repos[0]);await fsp.writeFile(path.join(item.cwd,'hello.js'),"export const message = 'after';\n");
  item.status='done';item.verification={status:'unverified'};work.changed(item);
  thread.messages=[{id:'fixture',role:'assistant',kind:'pipeline',status:'done',approved:true,planner:'claude',executors:['claude'],reviewer:'claude',stages:{plan:'done',execute:'done',review:'done'},tasks:[],runs:[],isGit:true,workItemId:item.id,workspaceMode:'isolated',review:'VERDICT: APPROVE',ts:Date.now()}];store.flush();
  const id=item.id;
  app.on('browser-window-created',(_event,win)=>{
    win.webContents.on('render-process-gone',(_e,data)=>finish(JSON.stringify(data)));
    win.webContents.once('did-finish-load',async()=>{
      try{
        const result=await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async fn=>{for(let i=0;i<100;i++){const x=fn();if(x)return x;await wait(70);}throw Error('Element timed out: '+document.body.innerText.slice(-500));};
          const click=async(text,root=document)=>{const button=await until(()=>[...root.querySelectorAll('button')].find(b=>b.textContent.trim()===text && !b.disabled));button.click();await wait(120);};
          const value=(node,text)=>{const proto=node.tagName==='SELECT'?HTMLSelectElement.prototype:node.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,'value').set.call(node,text);node.dispatchEvent(new Event(node.tagName==='SELECT'?'change':'input',{bubbles:true}));};
          const thread=await until(()=>[...document.querySelectorAll('.thread')].find(x=>x.textContent.includes('Review fixture')));thread.click();await wait(150);
          await click('Xem công việc & thay đổi');await until(()=>document.querySelector('.workbench'));
          const file=await until(()=>document.querySelector('.wb-files button'));file.click();await until(()=>document.querySelector('.wb-diff .add'));
          if(!document.querySelector('.wb-diff').innerText.includes('after'))throw Error('Diff missing updated content');
          document.querySelector('.wb-diff button.add').click();await wait(80);
          const comment=await until(()=>document.querySelector('.wb-comment textarea'));value(comment,'Please keep this greeting concise.');await wait(60);await click('Thêm góp ý');
          await until(()=>document.querySelector('.wb-comments').innerText.includes('Please keep this greeting concise.'));
          const data=await window.supercha.workGet(${JSON.stringify(id)});if(data.comments.length!==1||data.comments[0].line!==1)throw Error('Comment anchor was not saved');
          await click('Lưu mốc đã xem');await click('Thiết lập');
          const setting=document.querySelector('.wb-settings select');value(setting,'isolated');await wait(60);await click('Lưu thiết lập');
          const saved=await window.supercha.workSettings(data.projectId);if(saved.workspaceMode!=='isolated')throw Error('Workspace setting not saved');
          await click('Bảng công việc');const form=document.querySelector('.wb-create');value(form.querySelector('input'),'Next feature');value(form.querySelector('textarea'),'Implement the next feature');await wait(80);await click('Thêm công việc');await until(()=>document.body.innerText.includes('Next feature'));
          await click('Xem thay đổi');const task=document.querySelector('.wb-toolbar select');value(task,${JSON.stringify(id)});await wait(200);await click('Nhận thay đổi vào dự án');
          await until(()=>document.body.innerText.includes('Đã nhận vào dự án'));
          const applied=await window.supercha.workGet(${JSON.stringify(id)});if(applied.status!=='applied')throw Error('Apply did not finish');
          return 'ok';
        })()`);
        if(result!=='ok')throw new Error(result);
        if(await fsp.readFile(path.join(source,'hello.js'),'utf8')!=="export const message = 'after';\n")throw new Error('Source file did not update');
        // Verify narrow layout, focus containment and capture the actual rendered result.
        win.setMinimumSize(360,500);win.setSize(390,780);await win.webContents.executeJavaScript("new Promise(r=>setTimeout(r,200))");
        const overflow=await win.webContents.executeJavaScript('document.querySelector(".workbench").scrollWidth > document.querySelector(".workbench").clientWidth+2');
        if(overflow)throw new Error('Narrow dialog overflows horizontally');
        if(process.env.SUPERCHA_SCREENSHOT){win.setSize(1320,900);await win.webContents.executeJavaScript("document.querySelector('.wb-files button')?.click();new Promise(r=>setTimeout(r,200))");await fsp.writeFile(process.env.SUPERCHA_SCREENSHOT,(await win.webContents.capturePage()).toPNG());}
        const previewUrl=require('node:url').pathToFileURL(path.join(source,'preview.html')).href;
        await win.webContents.executeJavaScript(`(async()=>{
          const wait=ms=>new Promise(r=>setTimeout(r,ms));
          const until=async fn=>{for(let i=0;i<100;i++){const r=fn();if(r)return r;await wait(70);}throw Error('Preview element timed out');};
          document.querySelector('.wb-header button').click();await wait(80);
          [...document.querySelectorAll('button')].find(b=>b.title==='Trình duyệt xem trước (hộp cát)').click();await wait(100);
          const url=document.querySelector('.br-url input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(url,${JSON.stringify(previewUrl)});url.dispatchEvent(new Event('input',{bubbles:true}));await wait(50);document.querySelector('.br-url').requestSubmit();
          const webview=await until(()=>document.querySelector('webview'));
          for(let i=0;i<100;i++){try{if((await webview.executeJavaScript('document.readyState'))==='complete')break;}catch{}await wait(70);}
          await wait(100);document.querySelector('button[aria-label="Chọn phần tử để góp ý"]').click();await wait(100);
          await webview.executeJavaScript('document.querySelector("#greeting").click()');
          await until(()=>document.querySelector('.preview-feedback code')?.textContent.includes('#greeting'));
        })()`);
        finish();
      }catch(e){finish(e.stack || e.message);}
    });
  });
  require('../electron/main.cjs');
})().catch(e=>finish(e.stack));
