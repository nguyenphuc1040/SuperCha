// Durable work records, isolated repositories, review snapshots and owned processes.
// No Git commands here discard or stash the user's working directory.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const { git, checked } = require('../core/git.cjs');
const EXCLUDE = ['.', ':(exclude).supercha', ':(exclude).supercha/**', ':(glob,exclude)**/.supercha/**'];
const terminal = new Set(['done', 'needs_changes', 'failed', 'stopped', 'interrupted', 'applied', 'archived']);

class WorkService {
  constructor({ store, bus, root }) {
    this.store = store; this.bus = bus; this.root = path.resolve(root);
    this.processes = new Map(); this.locks = new Set(); this.activeRoots = new Map();
    store.data.workItems ??= [];
    for (const item of store.data.workItems) {
      item.starting=false;
      if (item.status === 'running' || item.status === 'preparing') item.status = 'interrupted';
      for (const job of Object.values(item.jobs || {})) if (job.status === 'running') job.status = 'interrupted';
    }
  }
  list(projectId) { return this.store.data.workItems.filter(w => !projectId || w.projectId === projectId).slice().sort((a,b) => b.updatedAt-a.updatedAt); }
  get(id) { const w = this.store.data.workItems.find(w => w.id === id); if (!w) throw new Error('Không tìm thấy tác vụ'); return w; }
  acquire(item) {
    const roots=[...new Set(item.repos.map(r=>path.resolve(r.worktreeRoot || r.cwd).toLowerCase()))];
    for(const root of roots)if(this.activeRoots.has(root) && this.activeRoots.get(root)!==item.id)throw new Error('Thư mục đang có tác vụ khác. Dùng bản riêng hoặc chờ tác vụ hiện tại.');
    roots.forEach(root=>this.activeRoots.set(root,item.id));
  }
  release(id) { for(const [root,owner] of this.activeRoots)if(owner===id)this.activeRoots.delete(root); }
  changed(item) { item.updatedAt = Date.now(); this.store.save(); this.bus?.send('work:changed', { id: item.id, projectId: item.projectId }); return item; }
  settings(projectId) { return {workspaceMode:'direct',scripts:{},profiles:[
    {id:'quick',name:'Sửa nhanh',agent:'',mode:'single',autonomy:'ask'},
    {id:'reviewed',name:'Triển khai có review',agent:'',mode:'team',autonomy:'ask'},
  ],...this.store.project(projectId)?.workflow}; }
  saveSettings(projectId, value) {
    const p = this.store.project(projectId); if (!p) throw new Error('Không tìm thấy dự án');
    if (!['direct','isolated'].includes(value.workspaceMode)) throw new Error('Invalid workspace mode');
    const profiles = (value.profiles || []).slice(0,20).map(p => ({
      id: String(p.id || randomUUID()), name: String(p.name || '').slice(0,60),
      agent: String(p.agent || ''), model: String(p.model || ''), effort: String(p.effort || ''),
      autonomy: ['ask','edits','full'].includes(p.autonomy) ? p.autonomy : 'ask',
      mode: p.mode === 'team' ? 'team' : 'single',
    }));
    p.workflow = { workspaceMode: value.workspaceMode, scripts: Object.fromEntries(['setup','dev','test','cleanup'].map(k => [k, String(value.scripts?.[k] || '').slice(0,8000)])), profiles };
    this.store.save(); return p.workflow;
  }
  draft(projectId, title, description) {
    if (!this.store.project(projectId)) throw new Error('Không tìm thấy dự án');
    if (!String(title || '').trim()) throw new Error('Nhập tên công việc');
    const item = { id: randomUUID(), projectId, title: String(title).slice(0,120), goal: String(description || title), status: 'backlog', createdAt: Date.now(), updatedAt: Date.now(), comments: [], repos: [], jobs: {} };
    this.store.data.workItems.push(item); return this.changed(item);
  }
  async prepare({ id = randomUUID(), projectId, threadId, goal, mode, reuseId }) {
    if (reuseId) {
      const item = this.get(reuseId);
      if(item.appliedRepos?.length)throw new Error('Một phần thay đổi đã được nhận. Hoàn tất nhận các repository còn lại trước.');
      if (!terminal.has(item.status) || ['applied','archived'].includes(item.status)) throw new Error('Tác vụ chưa thể tiếp tục');
      for (const repo of item.repos) await fs.access(repo.cwd);
      item.status = 'running'; item.error = null; item.cancelRequested=false; return this.changed(item);
    }
    const project = this.store.project(projectId); if (!project) throw new Error('Không tìm thấy dự án');
    const item = { id, projectId, threadId, goal, title: goal.replace(/\s+/g,' ').slice(0,100), status: 'preparing', mode: mode || this.settings(projectId).workspaceMode || 'direct', repos: [], comments: [], jobs: {}, createdAt: Date.now(), updatedAt: Date.now() };
    this.store.data.workItems.push(item); this.changed(item);
    try {
      const roots = project.folders || [project.path];
      const seen = new Set();
      for (const [i, source] of roots.entries()) {
        let actualSource;
        try{actualSource=await fs.realpath(source);}catch(e){if(i>0 && e.code==='ENOENT')continue;throw e;}
        const top = await git(source, ['rev-parse','--show-toplevel']);
        if (!top.ok) {
          if (item.mode === 'isolated') throw new Error('Bản riêng cần Git cho mọi thư mục. Chọn làm trực tiếp cho dự án này.');
          item.repos.push({ source, cwd: source, isGit: false }); continue;
        }
        const repoRoot = await fs.realpath(top.stdout.trim());
        // Runtime reports are local data, including when the selected project is a subfolder.
        const excludePath=path.resolve(repoRoot,await checked(repoRoot,['rev-parse','--git-path','info/exclude']));
        let ignored='';try{ignored=await fs.readFile(excludePath,'utf8');}catch(e){if(e.code!=='ENOENT')throw e;}
        if(!ignored.includes('**/.supercha/runs/')){
          await fs.mkdir(path.dirname(excludePath),{recursive:true});
          await fs.appendFile(excludePath,'\n# SuperCha generated runtime data\n**/.supercha/runs/\n**/.supercha/cache/\n');
        }
        if (seen.has(repoRoot.toLowerCase())) {
          const existing = item.repos.find(r => r.root === repoRoot);
          item.repos.push({ ...existing, source, cwd: path.join(existing.worktreeRoot || repoRoot, path.relative(repoRoot, actualSource)), alias: true }); continue;
        }
        seen.add(repoRoot.toLowerCase());
        const base = await checked(repoRoot, ['rev-parse','HEAD']);
        const branch = `codex/supercha-${id}-${i}`;
        const worktreeRoot = path.join(this.root, id, `repo-${i}`);
        if (item.mode === 'isolated') {
          await fs.mkdir(path.dirname(worktreeRoot), { recursive: true });
          await checked(repoRoot, ['worktree','add','-b',branch,worktreeRoot,base]);
        }
        const cwd = item.mode === 'isolated' ? path.join(worktreeRoot,path.relative(repoRoot,actualSource)) : source;
        const repo = { source, root: repoRoot, cwd, worktreeRoot: item.mode === 'isolated' ? worktreeRoot : repoRoot, base, branch: item.mode === 'isolated' ? branch : await checked(repoRoot,['branch','--show-current']), isGit: true };
        item.repos.push(repo);
        if (item.mode === 'isolated') {
          await fs.mkdir(path.join(cwd,'.supercha'),{recursive:true});
          for (const file of ['MEMORY.md','mcp.json','agents.json']) {
            try { await fs.copyFile(path.join(source,'.supercha',file),path.join(cwd,'.supercha',file)); } catch (e) { if (e.code !== 'ENOENT') throw e; }
          }
        }
      }
      item.cwd = item.repos[0].cwd; item.extraDirs = item.repos.slice(1).map(r=>r.cwd);
      item.artifacts = path.join(item.cwd,'.supercha','runs',id);
      await fs.mkdir(item.artifacts,{recursive:true});
      item.status = 'running'; return this.changed(item);
    } catch (e) { item.status = 'failed'; item.error = e.message; this.changed(item); throw e; }
  }
  async snapshot(repo) {
    if (!repo.isGit) return null;
    const indexFile = path.join(this.root, `index-${randomUUID()}`);
    await fs.mkdir(this.root,{recursive:true});
    const env = { GIT_INDEX_FILE: indexFile };
    try {
      await checked(repo.worktreeRoot,['read-tree',repo.base],{env});
      await checked(repo.worktreeRoot,['add','-A','--',...EXCLUDE],{env});
      return await checked(repo.worktreeRoot,['write-tree'],{env});
    } finally { await fs.rm(indexFile,{force:true}); await fs.rm(indexFile+'.lock',{force:true}); }
  }
  async changes(id) {
    const item = this.get(id); const repos = [];
    for (const [index, repo] of item.repos.entries()) {
      if (!repo.isGit || repo.alias) continue;
      // Direct runs are compared against their start snapshot, so pre-existing edits stay out.
      const tree = await this.snapshot(repo), base = repo.startTree || repo.base;
      const names = await checked(repo.worktreeRoot,['diff','--name-status','-z','--no-renames',base,tree,'--',...EXCLUDE]);
      const parts = names.split('\0').filter(Boolean), files = [];
      for (let i=0;i<parts.length;i+=2) files.push({status:parts[i],path:parts[i+1]});
      repos.push({ index, source:repo.source, cwd:repo.cwd, base, tree, files, branch:repo.branch });
    }
    if(item.verification?.status==='passed' && item.verification.trees && repos.some(r=>item.verification.trees[r.index]!==r.tree)){
      item.verification={status:'unverified',reason:'File đã thay đổi sau lần kiểm tra gần nhất.',source:'app'};this.changed(item);
    }
    return { item, repos };
  }
  async verification(id) {
    const item=this.get(id),trees={};let allPassed=true;
    for(const [i,repo] of item.repos.entries())if(!repo.alias){
      const job=item.jobs[`${i}:test`];
      if(!job || job.status!=='passed'){allPassed=false;continue;}
      if(repo.isGit){trees[i]=await this.snapshot(repo);if(trees[i]!==job.tree)allPassed=false;}
    }
    return {status:allPassed?'passed':'unverified',source:'app',trees,at:Date.now(),reason:allPassed?'':'Chưa kiểm tra đầy đủ bản hiện tại.'};
  }
  async diff(id, repoIndex, file, sinceReview = false) {
    const item = this.get(id), repo = item.repos[repoIndex];
    if (!repo?.isGit || typeof file !== 'string' || file.startsWith('/') || file.split(/[\\/]/).includes('..')) throw new Error('Invalid file');
    const tree = await this.snapshot(repo), base = sinceReview && repo.reviewTree ? repo.reviewTree : repo.startTree || repo.base;
    const result = await git(repo.worktreeRoot,['diff','--no-ext-diff','--no-textconv','--no-renames','--unified=4',base,tree,'--',file]);
    if(!result.ok)throw new Error(result.stderr);
    const diff=result.stdout;
    return { text: diff.length > 700000 ? diff.slice(0,700000)+'\n… Diff truncated' : diff, tree, base };
  }
  comment(id, data) {
    const item = this.get(id);
    if (!data.text?.trim()) throw new Error('Nhập góp ý');
    const repo = item.repos[Number(data.repoIndex)];
    if (!repo || typeof data.file !== 'string' || !Number.isSafeInteger(data.line) || data.line < 1) throw new Error('Invalid review location');
    item.comments.push({ id:randomUUID(), repoIndex:Number(data.repoIndex), file:data.file, line:data.line, side:data.side === 'old' ? 'old':'new', tree:String(data.tree || ''), text:data.text.slice(0,12000), status:'open', ts:Date.now() });
    return this.changed(item);
  }
  async markReviewed(id) {
    const item = this.get(id);
    for (const repo of item.repos) if (!repo.alias) repo.reviewTree = await this.snapshot(repo);
    return this.changed(item);
  }
  async discard(id) {
    const item = this.get(id);
    if (!terminal.has(item.status)) throw new Error('Dừng tác vụ trước khi cất bản làm việc');
    if (item.status === 'applied' || item.appliedRepos?.length) throw new Error('Thay đổi đã được nhận vào dự án; xem và hoàn tác bằng Git của dự án.');
    if (item.mode !== 'isolated') throw new Error('Lượt làm trực tiếp không tự hoàn tác để tránh đụng thay đổi khác. Xem diff và xử lý trong Git.');
    item.status = 'archived'; return this.changed(item);
  }
  async apply(id) {
    const item = this.get(id);
    if (this.locks.has(id)) throw new Error('Tác vụ đang có thao tác Git');
    this.locks.add(id);
    try {
      if (!['done','needs_changes','failed','stopped','interrupted'].includes(item.status) || item.mode !== 'isolated') throw new Error('Chỉ nhận bản riêng đã dừng.');
      if([...this.processes.keys()].some(k=>k.startsWith(id+':')))throw new Error('Dừng các lệnh của bản làm việc trước khi nhận thay đổi.');
      const patches = [];
      for (const [i, repo] of item.repos.entries()) {
        if (!repo.isGit || repo.alias || item.appliedRepos?.includes(i)) continue;
        if(this.activeRoots.has(path.resolve(repo.root).toLowerCase()))throw new Error('Thư mục gốc đang có agent làm việc. Dừng tác vụ đó trước khi nhận thay đổi.');
        const tree = await this.snapshot(repo);
        const result=await git(repo.worktreeRoot,['diff','--binary','--no-ext-diff','--no-textconv',repo.base,tree,'--',...EXCLUDE]);
        if(!result.ok)throw new Error(result.stderr);
        const patch=result.stdout;
        if (!patch) continue;
        const patchFile = path.join(item.artifacts,`apply-${i}.patch`); await fs.writeFile(patchFile,patch);
        // Check every repository before touching any source repository.
        await checked(repo.root,['apply','--check','--',patchFile]);
        patches.push({i,repo,patchFile});
      }
      for (const {i,repo,patchFile} of patches) {
        await checked(repo.root,['apply','--',patchFile]);
        item.appliedRepos = [...(item.appliedRepos || []),i]; this.changed(item); this.store.flush();
      }
      item.status='applied'; return this.changed(item);
    } finally { this.locks.delete(id); }
  }
  async gitInfo(id) {
    const item=this.get(id), out=[];
    for (const [index,r] of item.repos.entries()) if (r.isGit && !r.alias) out.push({index,source:r.source,cwd:r.cwd,branch:await checked(r.cwd,['branch','--show-current']),status:await checked(r.cwd,['status','--short']),conflicts:await checked(r.cwd,['diff','--name-only','--diff-filter=U'])});
    return out;
  }
  async gitAction(id, repoIndex, action, input={}) {
    const item=this.get(id), repo=item.repos[repoIndex];
    if (!repo?.isGit || !terminal.has(item.status) || this.locks.has(id)) throw new Error('Dừng công việc và các thao tác Git trước.');
    if (item.mode !== 'isolated') throw new Error('Thao tác này dùng cho bản làm việc riêng.');
    this.locks.add(id);
    try {
      if (action==='commit') {
        await checked(repo.cwd,['add','-A','--',...EXCLUDE]);
        const text=await checked(repo.cwd,['commit','-m',String(input.message || item.title)]);
        if(repo.integrationTarget){repo.base=repo.integrationTarget;repo.startTree=repo.base;repo.reviewTree=null;delete repo.integrationTarget;this.changed(item);}
        return {text};
      }
      if (action==='push') return {text:await checked(repo.cwd,['push','-u','origin',repo.branch])};
      if (action==='rebase' || action==='merge') {
        if (input.target !== repo.base) throw new Error('Refresh the target branch before retrying');
        const target=await checked(repo.root,['rev-parse','HEAD']);
        repo.integrationTarget=target;this.changed(item);
        const text=await checked(repo.cwd,[action,target]);
        repo.base=target;repo.startTree=target;repo.reviewTree=null;delete repo.integrationTarget;this.changed(item);
        return {text};
      }
      if (action==='abort-rebase' || action==='abort-merge') {const text=await checked(repo.cwd,[action==='abort-rebase'?'rebase':'merge','--abort']);delete repo.integrationTarget;this.changed(item);return {text};}
      if (action==='continue-rebase') {
        const text=await checked(repo.cwd,['-c','core.editor=true','rebase','--continue']);
        if(repo.integrationTarget){repo.base=repo.integrationTarget;repo.startTree=repo.base;repo.reviewTree=null;delete repo.integrationTarget;this.changed(item);}
        return {text};
      }
      if (action==='resolve') {
        const conflicts=await checked(repo.cwd,['diff','--name-only','--diff-filter=U']);
        if (!conflicts.split('\n').includes(input.file)) throw new Error('File không có xung đột');
        return {text:await checked(repo.cwd,['add','--',input.file])};
      }
      if (action==='pr') return await new Promise((resolve,reject)=>execFile('gh',['pr','create','--draft','--title',item.title,'--body',`SuperCha task ${item.id}\n\n${item.goal}`],{cwd:repo.cwd,windowsHide:true,timeout:30000},(err,stdout,stderr)=>err?reject(new Error(stderr||err.message)):resolve({text:stdout.trim()})));
      throw new Error('Unknown Git action');
    } finally { this.locks.delete(id); }
  }
  async startJob(id, kind, repoIndex=0) {
    const item=this.get(id), repo=item.repos[repoIndex];
    if (!['setup','dev','test','cleanup'].includes(kind) || !repo) throw new Error('Invalid command');
    if (['applied','archived','backlog'].includes(item.status) && kind!=='cleanup') throw new Error('Tác vụ này đã đóng hoặc chưa bắt đầu');
    const key=`${id}:${repoIndex}:${kind}`;
    if (this.processes.has(key)) throw new Error('Lệnh đang chạy');
    const command=this.settings(item.projectId).scripts?.[kind];
    if (!command?.trim()) throw new Error('Chưa cấu hình lệnh trong tab Thiết lập');
    const job={kind,repoIndex,command,status:'running',startedAt:Date.now(),log:'',url:null};
    if(kind==='test')item.verification={status:'running',source:'app',startedAt:job.startedAt};
    item.jobs[`${repoIndex}:${kind}`]=job; this.changed(item);
    const shell=process.platform==='win32'?process.env.ComSpec||'cmd.exe':'/bin/sh';
    const args=process.platform==='win32'?['/d','/s','/c',`"${command}"`]:['-c',command];
    const child=spawn(shell,args,{cwd:repo.cwd,windowsHide:true,windowsVerbatimArguments:process.platform==='win32',detached:process.platform!=='win32',stdio:['ignore','pipe','pipe']});
    let resolve; const done=new Promise(r=>resolve=r); this.processes.set(key,{child,done});
    const append=data=>{
      job.log=(job.log+data.toString()).slice(-160000);
      const hit=job.log.match(/https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(?::\d+)?[^\s\x1b]*/);
      if (hit) job.url=hit[0].replace('0.0.0.0','localhost');
      this.changed(item);
    };
    child.stdout.on('data',append); child.stderr.on('data',append);
    let settled=false;
    const finish=async(code,error)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      job.status=job.stopping?'stopped':code===0?'passed':'failed'; job.code=code; job.finishedAt=Date.now(); if(error)job.log+='\n'+error;
      if(kind==='test'){
        try{
          if(repo.isGit)job.tree=await this.snapshot(repo);
          item.verification=job.status==='passed'?await this.verification(id):{status:job.status,source:'app',command,code,at:job.finishedAt,repoIndex};
        }catch(e){item.verification={status:'unverified',source:'app',reason:e.message};}
      }
      this.processes.delete(key);this.changed(item);resolve(job);
    };
    const timer=kind==='dev'?null:setTimeout(()=>{job.stopping=true;this.stopJob(id,kind,repoIndex);},10*60*1000);
    child.on('error',e=>finish(null,e.message));child.on('close',code=>finish(code));
    return {job,done};
  }
  async stopJob(id,kind,repoIndex=0) {
    const key=`${id}:${repoIndex}:${kind}`,entry=this.processes.get(key);
    if(!entry)return false;
    const item=this.get(id);item.jobs[`${repoIndex}:${kind}`].stopping=true;
    if(process.platform==='win32')await new Promise(r=>execFile('taskkill',['/pid',String(entry.child.pid),'/t','/f'],{windowsHide:true},()=>r()));
    else {try{process.kill(-entry.child.pid,'SIGTERM');}catch{entry.child.kill();}}
    await entry.done;return true;
  }
  async stopJobs(id) {
    const keys=[...this.processes.keys()].filter(k=>k.startsWith(id+':'));
    await Promise.all(keys.map(k=>{const [,i,kind]=k.split(':');return this.stopJob(id,kind,Number(i));}));
  }
  async shutdown() { await Promise.all(this.list().map(w=>this.stopJobs(w.id))); }
}
module.exports={WorkService,terminal};
