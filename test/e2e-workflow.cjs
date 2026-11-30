// Real CLI integration, isolated from the user's projects. Uses CLI quota.
// node test/e2e-workflow.cjs [codex|claude] [optional-model]
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {Store}=require('../electron/core/store.cjs');
const {checked}=require('../electron/core/git.cjs');
const {WorkService}=require('../electron/services/workService.cjs');
const {CliRunner}=require('../electron/runtime/cliRunner.cjs');
const {PermissionServer}=require('../electron/runtime/permissionServer.cjs');
const {Orchestrator}=require('../electron/runtime/orchestrator.cjs');
const ws=require('../electron/core/workspace.cjs');

(async()=>{
  const agent=process.argv[2] || 'codex',model=process.argv[3] || '';
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'supercha-live-workflow-'));
  const source=path.join(root,'source');await fs.mkdir(source);
  await checked(source,['init','-b','main']);await checked(source,['config','user.name','SuperCha Test']);await checked(source,['config','user.email','test@example.invalid']);await checked(source,['config','core.autocrlf','false']);
  await fs.writeFile(path.join(source,'greeting.cjs'),"module.exports = name => 'Hello ' + name;\n");
  await fs.writeFile(path.join(source,'test.cjs'),"require('node:assert/strict').equal(require('./greeting.cjs')('Ada'), 'Hello Ada!');console.log('GREETING CHECK PASSED');\n");
  await checked(source,['add','.']);await checked(source,['commit','-m','fixture']);
  const store=new Store(path.join(root,'data.json'));
  const project=store.createProject({folders:[source]});
  const work=new WorkService({store,root:path.join(root,'workspaces')});
  work.saveSettings(project.id,{workspaceMode:'isolated',scripts:{test:`"${process.execPath}" test.cjs`}});
  const item=await work.prepare({projectId:project.id,goal:'In greeting.cjs, add an exclamation mark after the name. Keep the module API. Do not change test.cjs. One small implementation task is sufficient.',mode:'isolated'});
  item.repos[0].startTree=await work.snapshot(item.repos[0]);
  const runner=new CliRunner();
  const permissions=new PermissionServer(req=>permissions.decide(req.id,'allow'));
  const port=await permissions.listen();
  const hookSettingsPath=await ws.writeHookSettings(path.join(root,'config'),path.join(__dirname,'..','electron','hooks','permission-hook.cjs'));
  const orchestrator=new Orchestrator({runner,permissions,hookSettingsPath,hookEnv:{SUPERCHA_PORT:String(port),SUPERCHA_TOKEN:permissions.token}});
  let result;
  const timer=setTimeout(()=>{orchestrator.cancelPipeline(item.id);runner.cancelAll();},180000);
  try{
    await orchestrator.runPipeline(item.goal,{id:item.id,cwd:item.cwd,artifacts:item.artifacts,planner:agent,executors:[agent],reviewer:agent,models:{[agent]:model},autonomy:'edits',
      verify:async()=>{const {done}=await work.startJob(item.id,'test');const job=await done;return job.status==='passed'?work.verification(item.id):{status:'failed',code:job.code};},
      validateVerification:()=>work.verification(item.id),
    },(stage,data={})=>{console.log(stage+(data.status?' '+data.status:''));if(stage==='finished'||stage==='error'||stage==='cancelled')result={stage,...data};});
    if(result?.status!=='done' || result?.verification?.status!=='passed')throw new Error('Pipeline did not pass: '+JSON.stringify(result));
    if((await fs.readFile(path.join(source,'greeting.cjs'),'utf8')).includes('!'))throw new Error('Original changed before apply');
    item.status='done';await work.apply(item.id);
    if(!(await fs.readFile(path.join(source,'greeting.cjs'),'utf8')).includes('!'))throw new Error('Applied result missing');
    console.log('LIVE WORKFLOW OK: '+agent+'; fixture '+root);
  }finally{clearTimeout(timer);permissions.close();runner.cancelAll();await work.shutdown();store.flush();clearTimeout(store.timer);}
})().then(()=>process.exit(0)).catch(error=>{console.error(error.message);process.exit(1);});
