// Durable work records and owned processes. Agents work directly in the project's folders.
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { spawn, execFile } = require('node:child_process');
const terminal = new Set(['done', 'needs_changes', 'failed', 'stopped', 'interrupted', 'applied', 'archived']);

class WorkService {
  constructor({ store, bus, root }) {
    this.store = store; this.bus = bus; this.root = path.resolve(root);
    this.processes = new Map(); this.activeRoots = new Map();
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
    const roots=[...new Set(item.repos.map(r=>path.resolve(r.cwd).toLowerCase()))];
    for(const root of roots)if(this.activeRoots.has(root) && this.activeRoots.get(root)!==item.id)throw new Error('Thư mục đang có tác vụ khác. Chờ tác vụ hiện tại xong.');
    roots.forEach(root=>this.activeRoots.set(root,item.id));
  }
  release(id) { for(const [root,owner] of this.activeRoots)if(owner===id)this.activeRoots.delete(root); }
  changed(item) { item.updatedAt = Date.now(); this.store.save(); this.bus?.send('work:changed', { id: item.id, projectId: item.projectId }); return item; }
  settings(projectId) { const { workspaceMode, ...saved } = this.store.project(projectId)?.workflow || {}; return {scripts:{},profiles:[
    {id:'quick',name:'Sửa nhanh',agent:'',mode:'single',autonomy:'ask'},
    {id:'reviewed',name:'Triển khai có review',agent:'',mode:'team',autonomy:'ask'},
  ],...saved}; }
  saveSettings(projectId, value) {
    const p = this.store.project(projectId); if (!p) throw new Error('Không tìm thấy dự án');
    const profiles = (value.profiles || []).slice(0,20).map(p => ({
      id: String(p.id || randomUUID()), name: String(p.name || '').slice(0,60),
      agent: String(p.agent || ''), model: String(p.model || ''), effort: String(p.effort || ''),
      autonomy: ['ask','edits','full'].includes(p.autonomy) ? p.autonomy : 'ask',
      mode: p.mode === 'team' ? 'team' : 'single',
    }));
    p.workflow = { scripts: Object.fromEntries(['setup','dev','test','cleanup'].map(k => [k, String(value.scripts?.[k] || '').slice(0,8000)])), profiles };
    this.store.save(); return p.workflow;
  }
  draft(projectId, title, description) {
    if (!this.store.project(projectId)) throw new Error('Không tìm thấy dự án');
    if (!String(title || '').trim()) throw new Error('Nhập tên công việc');
    const item = { id: randomUUID(), projectId, title: String(title).slice(0,120), goal: String(description || title), status: 'backlog', createdAt: Date.now(), updatedAt: Date.now(), repos: [], jobs: {} };
    this.store.data.workItems.push(item); return this.changed(item);
  }
  async prepare({ id = randomUUID(), projectId, threadId, goal, reuseId }) {
    if (reuseId) {
      const item = this.get(reuseId);
      if (!terminal.has(item.status) || ['applied','archived'].includes(item.status)) throw new Error('Tác vụ chưa thể tiếp tục');
      for (const repo of item.repos) await fs.access(repo.cwd);
      item.status = 'running'; item.error = null; item.cancelRequested=false; return this.changed(item);
    }
    const project = this.store.project(projectId); if (!project) throw new Error('Không tìm thấy dự án');
    // Agents always work directly in the project's folders.
    const item = { id, projectId, threadId, goal, title: goal.replace(/\s+/g,' ').slice(0,100), status: 'preparing', mode: 'direct', repos: [], jobs: {}, createdAt: Date.now(), updatedAt: Date.now() };
    this.store.data.workItems.push(item); this.changed(item);
    try {
      const roots = project.folders || [project.path];
      const seen = new Set();
      for (const [i, source] of roots.entries()) {
        let real;
        try { real = await fs.realpath(source); } catch (e) { if (i > 0 && e.code === 'ENOENT') continue; throw e; }
        if (seen.has(real.toLowerCase())) continue;
        seen.add(real.toLowerCase());
        item.repos.push({ source, cwd: source });
      }
      item.cwd = item.repos[0].cwd; item.extraDirs = item.repos.slice(1).map(r=>r.cwd);
      item.artifacts = path.join(item.cwd,'.supercha','runs',id);
      await fs.mkdir(item.artifacts,{recursive:true});
      item.status = 'running'; return this.changed(item);
    } catch (e) { item.status = 'failed'; item.error = e.message; this.changed(item); throw e; }
  }
  /** App-run checks: passed only when every folder's test command passed. */
  verification(id) {
    const item=this.get(id);
    const allPassed=item.repos.every((_,i)=>item.jobs[`${i}:test`]?.status==='passed');
    return {status:allPassed?'passed':'unverified',source:'app',at:Date.now(),reason:allPassed?'':'Chưa kiểm tra đầy đủ bản hiện tại.'};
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
          item.verification=job.status==='passed'?this.verification(id):{status:job.status,source:'app',command,code,at:job.finishedAt,repoIndex};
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
