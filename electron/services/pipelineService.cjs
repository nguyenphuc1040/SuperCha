const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const http = require('node:http');
const spawn = require('cross-spawn');
const { killTree } = require('../core/exec.cjs');
const {setupTools}=require('./setupService.cjs');
const {reportTools}=require('./analyticsService.cjs');
const hash = x => crypto.createHash('sha256').update(x).digest('hex');
const tools = [
  ['pipeline_list', 'List configured deployment and reporting pipelines and recent runs.', {}],
  ['pipeline_prepare', 'Run configured preparation steps. Never publishes. Review the result in SuperCha before publishing.', { pipelineId: {type:'string'} }],
  ['pipeline_status', 'Read a run, its redacted logs and review status.', { runId: {type:'string'} }],
  ['pipeline_publish', 'Execute the publish steps of an exact run approved in SuperCha. Use only when the user requests publishing. dry_run defaults to true.', { runId:{type:'string'}, dry_run:{type:'boolean',default:true} }],
  ['pipeline_cancel', 'Cancel a running pipeline and its child processes.', {runId:{type:'string'}}],
].map(([name, description, properties]) => ({name,description,inputSchema:{type:'object',properties,additionalProperties:false,required:Object.keys(properties).filter(k=>k!=='dry_run')}}));
class PipelineService {
  constructor({ root, safeStorage, changed = () => {}, projects = () => [] }) {
    this.projects=projects; this.root=root; this.safe=safeStorage; this.changed=changed; this.running=new Map();
    fs.mkdirSync(root,{recursive:true}); this.file=path.join(root,'pipelines.json');
    this.data=fs.existsSync(this.file)?JSON.parse(fs.readFileSync(this.file,'utf8')):{pipelines:[],runs:[],secrets:{}};
    this.data.projectSecrets ||= {};
    for(const r of this.data.runs) if(['preparing','publishing'].includes(r.status)) {r.status='interrupted';r.logs+='\nSuperCha stopped during execution. Check remote state before retrying.';}
    this.token=crypto.randomBytes(32).toString('hex'); this.save();
  }
  save(){ const tmp=this.file+'.tmp';fs.writeFileSync(tmp,JSON.stringify(this.data,null,2),{mode:0o600});fs.renameSync(tmp,this.file);this.changed(); }
  validateProject(id){if(id!=null&&!this.projects().some(p=>p.id===id))throw Error('Project not found');}
  view(projectId){this.validateProject(projectId);return {projectId, pipelines:this.data.pipelines.filter(p=>(p.projectId||null)===(projectId||null)),runs:this.data.runs.filter(r=>(r.projectId||null)===(projectId||null)),secretNames:Object.keys(this.secretStore(projectId)),encryptionAvailable:this.safe.isEncryptionAvailable()};}
  secretStore(projectId){this.validateProject(projectId);if(projectId==null)return this.data.secrets;return this.data.projectSecrets[projectId] ||= {};}
  normalize(p){
    this.validateProject(p?.projectId);
    if(!p || !/^[a-zA-Z0-9_-]{1,80}$/.test(p.id) || !p.name || !path.isAbsolute(p.cwd) || !fs.statSync(p.cwd).isDirectory()) throw Error('Tên, ID và thư mục dự án hợp lệ là bắt buộc.');
    const clean={id:p.id,...(p.projectId?{projectId:p.projectId}:{}),name:String(p.name).slice(0,160),cwd:p.cwd,service:p.service||'custom',artifacts:p.artifacts||[],prepare:p.prepare||[],publish:p.publish||[]};
    if(!Array.isArray(clean.artifacts)||!clean.artifacts.every(a=>typeof a==='string')) throw Error('Invalid artifacts');
    for(const phase of ['prepare','publish']) {if(!Array.isArray(clean[phase])||clean[phase].length>30) throw Error('Invalid steps');for(const s of clean[phase]) {
      if(!s.command || typeof s.command!=='string'||!Array.isArray(s.args)||!s.args.every(a=>typeof a==='string')||Object.values(s.env||{}).some(v=>typeof v!=='string')||Object.values(s.secrets||{}).some(v=>typeof v!=='string'))throw Error('Mỗi bước cần command, args[], env và secrets hợp lệ.');
      for(const key of [...Object.keys(s.env||{}),...Object.keys(s.secrets||{})]) if(!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key))throw Error('Invalid environment name');
      if(s.timeoutMs!=null&&(!Number.isFinite(s.timeoutMs)||s.timeoutMs<1000||s.timeoutMs>7200000))throw Error('Timeout: 1 giây đến 2 giờ.');
    }}
    return clean;
  }
  put(p){
    const clean=this.normalize(p);
    if(this.data.runs.some(r=>r.pipelineId===p.id&&this.running.has(r.id)))throw Error('Dừng pipeline trước khi sửa.');
    const i=this.data.pipelines.findIndex(x=>x.id===p.id); if(i>=0 && (this.data.pipelines[i].projectId||null)!==(p.projectId||null))throw Error('Pipeline belongs to another project'); if(i<0)this.data.pipelines.push(clean);else this.data.pipelines[i]=clean;
    this.save();return this.view(p.projectId);
  }
  secret(name,value,projectId){
    const vault=this.secretStore(projectId);
    if(!/^[A-Za-z0-9_-]{1,80}$/.test(name))throw Error('Invalid secret name');
    if(value===null)delete vault[name];else {if(!this.safe.isEncryptionAvailable())throw Error('Mã hóa của hệ điều hành chưa sẵn sàng.');if(typeof value!=='string'||!value)throw Error('Empty secret');vault[name]=this.safe.encryptString(value).toString('base64');}
    for(const r of this.data.runs)if((r.projectId||null)===(projectId||null))delete r.approvedAt;
    this.save();return this.view(projectId);
  }
  secrets(projectId){return Object.fromEntries(Object.entries(this.secretStore(projectId)).map(([k,v])=>[k,this.safe.decryptString(Buffer.from(v,'base64'))]));}
  redact(text){for(const vault of [this.data.secrets,...Object.values(this.data.projectSecrets)])for(const encrypted of Object.values(vault))if(encrypted) {const v=this.safe.decryptString(Buffer.from(encrypted,'base64'));if(v)text=text.split(v).join('[REDACTED]');}return text;}
  run(id){const r=this.data.runs.find(x=>x.id===id);if(!r)throw Error('Run not found');return r;}
  definition(id){const p=this.data.pipelines.find(x=>x.id===id);if(!p)throw Error('Pipeline not found');return p;}
  fingerprint(p){return hash(JSON.stringify(p));}
  async artifacts(p){
    const out=[];
    const visit=async absolute=>{const st=fs.lstatSync(absolute);if(st.isSymbolicLink())throw Error('Artifact symlinks are not supported');if(st.isDirectory()){for(const name of fs.readdirSync(absolute).sort())await visit(path.join(absolute,name));}else{const digest=crypto.createHash('sha256');for await(const chunk of fs.createReadStream(absolute))digest.update(chunk);out.push({file:absolute,sha256:digest.digest('hex')});}};
    for(const file of p.artifacts)await visit(path.resolve(p.cwd,file));
    return out;
  }
  async prepare(id){
    const p=JSON.parse(JSON.stringify(this.definition(id)));
    if([...this.running.values()].some(x=>x.cwd===p.cwd))throw Error('Thư mục này đang có pipeline chạy.');
    const r={id:crypto.randomUUID(),pipelineId:id,...(p.projectId?{projectId:p.projectId}:{}),name:p.name,definitionHash:this.fingerprint(p),status:'preparing',createdAt:Date.now(),logs:'',artifacts:[]};
    this.data.runs.push(r);this.save();this.launch(r,p,'prepare');return r;
  }
  async approve(id){const r=this.run(id),p=this.definition(r.pipelineId);if(r.status!=='prepared')throw Error('Chỉ duyệt được bản đã chuẩn bị xong.');await this.verify(r,p);r.approvedAt=Date.now();this.save();return r;}
  async verify(r,p){if(this.fingerprint(p)!==r.definitionHash)throw Error('Cấu hình đã thay đổi. Chuẩn bị lại.');if(JSON.stringify(await this.artifacts(p))!==JSON.stringify(r.artifacts))throw Error('File đã thay đổi. Chuẩn bị lại.');}
  async publish(id,dryRun=true){
    const r=this.run(id),p=JSON.parse(JSON.stringify(this.definition(r.pipelineId)));await this.verify(r,p);
    if(dryRun!==false)return {dry_run:true,run:r,steps:p.publish};
    if(r.status!=='prepared'||!r.approvedAt)throw Error('Hãy kiểm tra và duyệt bản này trong SuperCha trước.');
    if(!p.publish.length)throw Error('Pipeline này chỉ đọc/chuẩn bị, không có bước phát hành.');
    if([...this.running.values()].some(x=>x.cwd===p.cwd))throw Error('Thư mục đang bận.');
    r.status='publishing';delete r.approvedAt;this.save();this.launch(r,p,'publish');return r;
  }
  launch(r,p,phase){
    const state={cwd:p.cwd,cancelled:false,child:null,cleanups:[]};this.running.set(r.id,state);
    const done=(async()=>{try{
      for(const step of p[phase]){
        if(state.cancelled)throw Error('Cancelled');
        const auth=await this.auth?.environment(p.projectId,p.service)||{env:{},cleanup:()=>{}};state.cleanups.push(auth.cleanup);
        if(state.cancelled)throw Error('Cancelled');
        const env={...process.env,...step.env,...auth.env};const secrets=this.secrets(p.projectId);
        for(const [key,name]of Object.entries(step.secrets||{})){if(key in auth.env || auth.env.GOOGLE_ACCESS_TOKEN&&['GOOGLE_SERVICE_ACCOUNT','GOOGLE_OAUTH_CLIENT_ID','GOOGLE_OAUTH_CLIENT_SECRET','GOOGLE_OAUTH_REFRESH_TOKEN'].includes(key))continue;if(!(name in secrets))throw Error('Thiếu secret: '+name);env[key]=secrets[name];}
        r.logs+=`\n[${phase}] ${step.command}\n`;this.save();
        await new Promise((resolve,reject)=>{
          const args=step.args.map(a=>{if(!a.startsWith('@env:'))return a;const key=a.slice(5);if(!(key in env))throw Error('Missing environment: '+key);return env[key];});
          const child=spawn(step.command,args,{cwd:p.cwd,env,windowsHide:true,stdio:['ignore','pipe','pipe']});state.child=child;let output='';let timedOut=false;
          const timer=setTimeout(()=>{timedOut=true;killTree(child);},step.timeoutMs||1800000);
          const collect=d=>{output=(output+d.toString()).slice(-200000);};child.stdout.on('data',collect);child.stderr.on('data',collect);
          child.once('error',e=>{clearTimeout(timer);reject(e);});
          child.once('close',code=>{clearTimeout(timer);const mask=v=>{if(typeof v==='string'&&v.length>7)output=output.split(v).join('[REDACTED]');else if(v&&typeof v==='object')Object.values(v).forEach(mask);};for(const v of [...Object.values(auth.env),...Object.values(secrets)]){mask(v);try{mask(JSON.parse(v));}catch{}};r.logs=(r.logs+this.redact(output)).slice(-250000);state.child=null;if(code===0&&!timedOut&&!state.cancelled)resolve();else reject(Error(timedOut?'Step timed out':`Step exit ${code}${state.cancelled?' (cancelled)':''}`));});
        });this.save();
      }
      if(state.cancelled)throw Error('Cancelled');
      if(phase==='prepare'){r.artifacts=await this.artifacts(p);r.status='prepared';}else r.status='submitted';
    }catch(e){r.status=state.cancelled?'cancelled':'failed';r.logs+='\n'+this.redact(e.message);}finally{for(const cleanup of state.cleanups)try{cleanup();}catch{}r.updatedAt=Date.now();this.running.delete(r.id);this.save();}})();state.done=done;
  }
  cancel(id){const r=this.run(id),s=this.running.get(id);if(!s)throw Error('Run is not running');s.cancelled=true;if(s.child)killTree(s.child);return r;}
  async stop(){for(const id of this.running.keys())this.cancel(id);await Promise.allSettled([...this.running.values()].map(s=>s.done));this.server?.close();}
  async call(name,a={},projectId){
    this.validateProject(projectId);
    if(setupTools.some(t=>t.name===name)){if(!this.setup)throw Error('Setup service unavailable');return this.setup.call(name,a,projectId);}
    if(['project_get_context','analytics_get_report'].includes(name)){if(!this.analytics)throw Error('Analytics unavailable');return this.analytics.call(name,a,projectId);}
    if(projectId!=null && name!=='pipeline_list'){
      const owner=name==='pipeline_prepare'?this.definition(a.pipelineId):this.run(a.runId);
      if(owner.projectId!==projectId)throw Error('Pipeline belongs to another project');
    }
    switch(name){case 'pipeline_list':{const view=projectId==null?{pipelines:this.data.pipelines,runs:this.data.runs}:this.view(projectId);return {pipelines:view.pipelines,runs:view.runs.map(({logs,...r})=>r)};}case 'pipeline_prepare':return this.prepare(a.pipelineId);case 'pipeline_status':return this.run(a.runId);case 'pipeline_publish':return this.publish(a.runId,a.dry_run);case 'pipeline_cancel':return this.cancel(a.runId);default:throw Error('Unknown tool');}
  }
  async listen(){
    this.server=http.createServer((req,res)=>{
      if(req.method!=='POST'||req.url!=='/mcp'||req.headers.authorization!==`Bearer ${this.token}`||req.headers.origin){res.writeHead(403).end();return;}
      let body='';req.on('data',d=>{body+=d;if(body.length>250000)req.destroy();});req.on('end',async()=>{
        let r;try{r=JSON.parse(body);if(r.id==null){res.writeHead(202).end();return;}
          let result;
          if(r.method==='initialize')result={protocolVersion:r.params?.protocolVersion||'2024-11-05',capabilities:{tools:{}},serverInfo:{name:'supercha-pipelines',version:'1.0.0'}};
          else if(r.method==='resources/list')result={resources:[]};else if(r.method==='resources/templates/list')result={resourceTemplates:[]};
          else if(r.method==='tools/list')result={tools:[...tools,...reportTools,...setupTools]};else if(r.method==='ping')result={};
          else if(r.method==='tools/call'){try{result={content:[{type:'text',text:JSON.stringify(await this.call(r.params.name,r.params.arguments,req.headers['x-supercha-project']))}]};}catch(e){result={isError:true,content:[{type:'text',text:e.message}]};}}
          else throw Error('Unknown method');
          res.writeHead(200,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:r.id,result}));
        }catch(e){res.writeHead(400,{'Content-Type':'application/json'}).end(JSON.stringify({jsonrpc:'2.0',id:r?.id??null,error:{code:-32600,message:e.message}}));}
      });
    });
    await new Promise(resolve=>this.server.listen(0,'127.0.0.1',resolve));
    this.connectionFile=path.join(this.root,'connection.json');this.writeConnection();
  }
  writeConnection(){fs.writeFileSync(this.connectionFile,JSON.stringify({url:`http://127.0.0.1:${this.server.address().port}/mcp`,token:this.token}),{mode:0o600});}
  rotate(){this.token=crypto.randomBytes(32).toString('hex');this.writeConnection();return this.connection();}
  connection(projectId){this.validateProject(projectId);return {mcpServers:{supercha_pipelines:{command:this.nodeExecutable||process.execPath,args:[path.join(__dirname,'..','pipeline-server.cjs'),'--connection',this.connectionFile,...(projectId?['--project',projectId]:[])],env:{ELECTRON_RUN_AS_NODE:'1'}}}};}
}
module.exports={PipelineService,tools};
