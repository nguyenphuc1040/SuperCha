const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const {Store}=require('../electron/core/store.cjs');
const {WorkService}=require('../electron/services/workService.cjs');
const {ChatService}=require('../electron/services/chatService.cjs');
const {Orchestrator,route}=require('../electron/runtime/orchestrator.cjs');
const {parseTasks}=require('../electron/core/plan.cjs');

async function setup(t,repoCount=1){
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'supercha-workflow-'));
  const store=new Store(path.join(root,'data.json')),folders=[];
  for(let i=0;i<repoCount;i++){
    const dir=path.join(root,`source ${i}`);await fs.mkdir(dir);folders.push(dir);
    await fs.writeFile(path.join(dir,'a.txt'),'first\nsecond\n');
    await fs.writeFile(path.join(dir,'other.txt'),'original\n');
  }
  const project=store.createProject({name:'Test',folders});
  const bus={send(){},publishMessage(){}};
  const work=new WorkService({store,bus,root:path.join(root,'workspaces')});
  t.after(async()=>{await work.shutdown();clearTimeout(store.timer);const resolved=path.resolve(root);assert.ok(resolved.startsWith(path.resolve(os.tmpdir())+path.sep));await fs.rm(resolved,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  return {root,store,project,work,bus,folders};
}

test('folder ownership prevents concurrent tasks in the same folder',async t=>{
  const {work,project}=await setup(t);
  const one=await work.prepare({projectId:project.id,goal:'one'});work.acquire(one);
  const two=await work.prepare({projectId:project.id,goal:'two'});assert.throws(()=>work.acquire(two));
  work.release(one.id);work.acquire(two);
});

test('tasks work directly in the project folders, without Git',async t=>{
  const {work,project,folders}=await setup(t,2);
  project.folders.push(folders[0]); // the same folder twice is used once
  const item=await work.prepare({projectId:project.id,goal:'plain folders'});
  assert.equal(item.mode,'direct');assert.equal(item.cwd,folders[0]);assert.deepEqual(item.extraDirs,[folders[1]]);
  assert.equal(item.repos.length,2);
  await fs.access(item.artifacts);
  assert.ok(!('workspaceMode' in work.settings(project.id)));
});

test('plan validation rejects cycles and duplicate IDs',()=>{
  assert.throws(()=>parseTasks(JSON.stringify({tasks:[{id:'a',title:'A',dependsOn:['b']},{id:'b',title:'B',dependsOn:['a']}]})),/vòng/);
  assert.throws(()=>parseTasks(JSON.stringify({tasks:[{id:'a',title:'A'},{id:'a',title:'B'}]})));
});

async function pipeline(t,behavior,options={}){
  const {root}=await setup(t);
  const artifacts=path.join(root,'artifacts'),events=[];
  const orchestrator=new Orchestrator({permissions:{},runner:{}});
  orchestrator.runAgent=behavior;
  const opts={id:'pipeline',cwd:root,artifacts,planner:'planner',executors:['worker'],reviewer:'reviewer',...options};
  await orchestrator.runPipeline('goal',opts,(stage,data={})=>events.push({stage,...data}));
  return {orchestrator,opts,events,artifacts};
}
const plan=tasks=>({ok:true,text:JSON.stringify({tasks})});
const review={ok:true,text:'VERDICT: APPROVE\nReviewed the changes.'};

test('failed planner cannot execute stale plan artifacts',async t=>{
  const stages=[];
  const {events}=await pipeline(t,async(a,p,o)=>{stages.push(o.meta.stage);return {ok:false,text:JSON.stringify({tasks:[{title:'stale'}]})};});
  assert.deepEqual(stages,['plan']);assert.equal(events.at(-1).stage,'error');
});

test('dependent tasks wait, overlapping scopes serialize, unknown scopes serialize',async t=>{
  const active=new Set(),finished=new Set();let max=0;
  const tasks=[{id:'a',title:'A',files:['a.js']},{id:'b',title:'B',files:['a.js']},{id:'c',title:'C',files:['c.js'],dependsOn:['a']},{id:'d',title:'D'}];
  const {events}=await pipeline(t,async(a,p,o)=>{
    if(o.meta.stage==='plan')return plan(tasks);if(o.meta.stage==='review')return review;
    const id=tasks[o.meta.task].id;
    if(id==='b')assert.ok(!active.has('a'));if(id==='c')assert.ok(finished.has('a'));if(id==='d')assert.equal(active.size,0);
    active.add(id);max=Math.max(max,active.size);await new Promise(r=>setTimeout(r,15));active.delete(id);finished.add(id);return {ok:true,text:id};
  },{concurrency:3});
  assert.equal(events.at(-1).status,'done');assert.ok(max>=2);
});

test('executor failure blocks dependents and prevents approval; resume retries only incomplete work',async t=>{
  let fail=true;const calls=[];
  const behavior=async(a,p,o)=>{
    if(o.meta.stage==='plan')return plan([{id:'a',title:'A',files:['a']},{id:'b',title:'B',files:['b'],dependsOn:['a']},{id:'c',title:'C',files:['c']}]);
    if(o.meta.stage==='review')return review;calls.push(o.meta.task);return {ok:!(fail && o.meta.task===0),text:'result'};
  };
  const {orchestrator,opts,events}=await pipeline(t,behavior);
  assert.equal(events.at(-1).status,'failed');assert.equal(events.at(-1).approved,false);assert.ok(!calls.includes(1));
  fail=false;calls.length=0;const resumed=[];
  await orchestrator.runPipeline('goal',{...opts,resume:true},(stage,data={})=>resumed.push({stage,...data}));
  assert.deepEqual(calls,[0,1]);assert.equal(resumed.at(-1).status,'done');
});

test('reviewer failure or malformed verdict and app test failure never approve',async t=>{
  for(const [result,verify] of [[{ok:false,text:'VERDICT: APPROVE'},null],[{ok:true,text:'Example: VERDICT: APPROVE'},null],[review,async()=>({status:'failed',code:1})]]){
    const {events}=await pipeline(t,async(a,p,o)=>o.meta.stage==='plan'?plan([{title:'A'}]):o.meta.stage==='review'?result:{ok:true,text:'done'},{verify});
    assert.equal(events.at(-1).status,'failed');assert.equal(events.at(-1).approved,false);
  }
});

test('a changes-needed verdict stays distinct from completed work',async t=>{
  const {events}=await pipeline(t,async(a,p,o)=>o.meta.stage==='plan'?plan([{title:'A'}]):o.meta.stage==='review'?{ok:true,text:'VERDICT: CHANGES NEEDED\nFix this.'}:{ok:true,text:'done'});
  assert.equal(events.at(-1).status,'needs_changes');
});

test('queue persists across restart and does not auto-run before the user resumes',async t=>{
  const {store,project,bus}=await setup(t);const thread=store.createThread(project.id);
  const chat=new ChatService({store,bus,orchestrator:{},agents:{}});chat.enqueue(thread.id,{threadId:thread.id,text:'saved',agent:'claude'});
  // Keep the first instance busy while its scheduled drain runs.
  chat.starting.add(thread.id);store.flush();
  const restored=new Store(store.file);const next=new ChatService({store:restored,bus,orchestrator:{},agents:{}});
  assert.equal(next.summaries()[0].queue[0].text,'saved');assert.equal(next.runs.size,0);clearTimeout(restored.timer);
});

test('router respects explicit agent, availability and workload without calling another model',()=>{
  assert.equal(route('fix bug',['claude','codex'],{unavailable:['codex']}),'claude');
  assert.equal(route('fix bug',['claude','codex'],{preferred:'claude'}),'claude');
  assert.equal(route('hello',['claude','codex'],{load:{claude:2,codex:0}}),'codex');
});

test('configured commands capture exit status, logs and dev URL; owned process can be stopped',async t=>{
  const {work,project,folders}=await setup(t);
  const script=path.join(folders[0],'server.cjs');await fs.writeFile(script,"console.log('http://localhost:34567');setInterval(()=>{},1000)");
  work.saveSettings(project.id,{scripts:{test:`\"${process.execPath}\" -e \"console.log('check passed')\"`,dev:`\"${process.execPath}\" server.cjs`}});
  const item=await work.prepare({projectId:project.id,goal:'commands'});
  const tested=await work.startJob(item.id,'test');const result=await tested.done;assert.equal(result.status,'passed');assert.match(result.log,/check passed/);
  const started=await work.startJob(item.id,'dev');
  for(let i=0;i<100 && !started.job.url;i++)await new Promise(r=>setTimeout(r,20));
  assert.equal(started.job.url,'http://localhost:34567');await work.stopJob(item.id,'dev');assert.equal(started.job.status,'stopped');
});

test('pipeline cancellation waits for active workers and does not begin review',async t=>{
  let instance,release,entered;
  const started=new Promise(r=>entered=r),active=new Promise(r=>release=r),stages=[];
  const {root}=await setup(t);const orchestrator=new Orchestrator({permissions:{cancelRun(){}},runner:{cancel(){release();}}});instance=orchestrator;
  orchestrator.runAgent=async(a,p,o)=>{
    stages.push(o.meta.stage);
    if(o.meta.stage==='plan')return plan([{title:'work'}]);
    instance.pipelines.get(o.meta.pipelineId).runIds.add('worker');entered();await active;return {ok:false,text:'cancelled'};
  };
  const events=[];const promise=orchestrator.runPipeline('goal',{id:'cancel',cwd:root,planner:'p',executors:['w'],reviewer:'r'},(stage,data={})=>events.push({stage,...data}));
  await started;orchestrator.cancelPipeline('cancel');await promise;
  assert.equal(events.at(-1).stage,'cancelled');assert.ok(!stages.includes('review'));assert.equal(orchestrator.pipelines.size,0);
});

test('retrying changes-needed or failed checks sends findings to a repair pass',async t=>{
  const {work,store,project,bus}=await setup(t);
  const thread=store.createThread(project.id);
  const item=await work.prepare({projectId:project.id,threadId:thread.id,goal:'repair'});
  item.team={planner:'p',executors:['e'],reviewer:'r'};item.status='needs_changes';item.review='VERDICT: CHANGES NEEDED\nHandle an empty name.';
  const chat=new ChatService({store,bus,work,orchestrator:{},agents:{}});let request;
  chat.runTeam=(thread,folders,goal,options)=>{request=options;return {ok:true};};
  await chat.retryWork(item.id);assert.match(request.feedback,/Handle an empty name/);
  item.status='failed';item.verification={status:'failed'};item.jobs={'0:test':{kind:'test',status:'failed',command:'node test.cjs',code:1,log:'Expected empty name fallback'}};
  await chat.retryWork(item.id);assert.match(request.feedback,/Expected empty name fallback/);
});

test('missing extra project folders are skipped without blocking the primary workspace',async t=>{
  const {work,project,root}=await setup(t);project.folders.push(path.join(root,'missing extra'));
  const item=await work.prepare({projectId:project.id,goal:'primary still works'});
  assert.equal(item.repos.length,1);assert.deepEqual(item.extraDirs,[]);await fs.access(item.cwd);
});
