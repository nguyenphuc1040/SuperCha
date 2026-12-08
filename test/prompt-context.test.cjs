const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'), path = require('node:path'), os = require('node:os');
const { Orchestrator } = require('../electron/runtime/orchestrator.cjs');
const { Extensions } = require('../electron/core/extensions.cjs');
const { recentMemory, unseenMessages } = require('../electron/core/promptContext.cjs');
const { buildContext } = require('../electron/core/context.cjs');
const { ChatService } = require('../electron/services/chatService.cjs');
const { WORK_GUIDE } = require('../electron/core/guide.cjs');
async function temp(t) { const p = await fs.mkdtemp(path.join(os.tmpdir(), 'supercha-prompt-')); t.after(() => fs.rm(p,{recursive:true,force:true,maxRetries:10,retryDelay:50})); return p; }

test('Codex context is refreshed on change, unchanged context is not repeated, failures retry', async t => {
  const cwd = await temp(t); let text = 'PROJECT v1', next = {ok:true,sessionId:'s'}, runs=[];
  const o = new Orchestrator({contextFor:async()=>text,permissions:{runAutonomy:new Map(),cancelRun(){}},runner:{async start(run){runs.push(run);return next;}}});
  await o.runAgent('codex','first',{cwd}); assert.match(runs.at(-1).prompt,/PROJECT v1/);
  await o.runAgent('codex','second',{cwd,sessionId:'s'});assert.equal(runs.at(-1).prompt,'second');
  text='PROJECT v2';next={ok:false,sessionId:'s'};
  await o.runAgent('codex','third',{cwd,sessionId:'s'});assert.match(runs.at(-1).prompt,/PROJECT v2/);
  next={ok:true,sessionId:'s'};await o.runAgent('codex','retry',{cwd,sessionId:'s'});assert.match(runs.at(-1).prompt,/PROJECT v2/);
  const res = await o.runAgent('codex','other session',{cwd,sessionId:'other'});assert.match(runs.at(-1).prompt,/PROJECT v2/);
  // Simulate app restart with a fresh Orchestrator using persisted knownContextVersion.
  const o2 = new Orchestrator({contextFor:async()=>text,permissions:{runAutonomy:new Map(),cancelRun(){}},runner:{async start(run){runs.push(run);return {ok:true,sessionId:'other'};}}});
  await o2.runAgent('codex','after restart',{cwd,sessionId:'other',knownContextVersion:res.contextVersion});
  assert.equal(runs.at(-1).prompt,'after restart');
});

test('skill discovery is bounded, preserves full instructions on disk, and changes revisions', async t => {
 const cwd=await temp(t), e=new Extensions(cwd);await e.load();
 assert.equal(await e.prepareContext(cwd), '');
 e.data.skills=Array.from({length:40},(_,i)=>({id:String(i),name:'skill-'+i,enabled:true,text:'---\nname: skill-'+i+'\ndescription: Only use for special task '+i+'\n---\n# Instructions\n'+('PRIVATE_BODY_'+i+' ').repeat(2000)}));
 const a=await e.prepareContext(cwd);assert.ok(a.length<4600);assert.ok(!a.includes('PRIVATE_BODY'));assert.match(a,/More enabled skills/);
 const index=await fs.readFile(path.join(cwd,'.supercha/cache/skills/index.md'),'utf8');assert.match(index,/skill-39/);
 const file=index.match(/Read: (.*?) \(revision/)[1];assert.match(await fs.readFile(file,'utf8'),/PRIVATE_BODY_0/);
 e.data.skills[39].text+='changed hidden skill';assert.notEqual(await e.prepareContext(cwd),a);
 e.data.skills[0].text+='changed';assert.notEqual(await e.prepareContext(cwd),a);
 e.data.skills.forEach(s=>s.enabled=false);assert.match(await e.prepareContext(cwd),/None/);
});

test('latest memory survives budgets and duplicate entries are removed', async t => {
 const value=Array.from({length:100},(_,i)=>'- Fact '+i+': '+ 'x'.repeat(50)).join('\n')+'\n- Newest build command: npm test\n- Newest build command: npm test';
 const text=recentMemory(value,300);assert.ok(text.length<=300);assert.match(text,/Newest build command/);assert.ok(!text.includes('Fact 0:'));assert.equal(text.match(/Newest build command/g).length,1);
 const cwd=await temp(t);await fs.mkdir(path.join(cwd,'.supercha'));await fs.writeFile(path.join(cwd,'.supercha/MEMORY.md'),'- Old fact '+ 'x'.repeat(250000)+'\n- Latest fact: use npm test');
 assert.match((await buildContext(cwd,'codex')).text,/Latest fact: use npm test/);
});

test('returning agent receives unseen user decisions and other agents, without its own old reply', () => {
 const messages=[{id:'u1',role:'user',text:'first'},{id:'a1',role:'assistant',kind:'run',agent:'claude',status:'done',blocks:[]},{id:'u2',role:'user',text:'keep original colors'},{id:'a2',role:'assistant',kind:'run',agent:'codex',status:'done',blocks:[]}];
 const thread={messages,sessionCursors:{claude:'a1'}};
 assert.deepEqual(unseenMessages(thread,'claude','session').map(m=>m.id),['u2','a2']);
 assert.deepEqual(unseenMessages({messages},'claude','legacy').map(m=>m.id),['u2','a2']);
 assert.equal(unseenMessages(thread,'new-agent',null).length,4);
});

test('ChatService actually passes handoff and persists cursor only on success', async () => {
 const thread={id:'t',sessions:{claude:'s'},messages:[{id:'a1',role:'assistant',agent:'claude',kind:'run',status:'done',blocks:[{type:'text',text:'own old answer'}]},{id:'u2',role:'user',text:'keep red logo'},{id:'b1',role:'assistant',agent:'codex',kind:'run',status:'done',blocks:[{type:'text',text:'Codex updated the logo'}]}]};
 let call;const c=new ChatService({store:{data:{prefs:{}},thread:()=>thread,summaries:()=>[]},bus:{send(){},publishMessage(){}},agents:{assertEnabled(){},resolveModel:()=>({})},orchestrator:{async runAgent(a,p){call=p;return {ok:true,sessionId:'s'};}}});
 c.foldersFor=()=>({cwd:process.cwd()});c.addGeneratedImages=()=>{};c.addMentionedImages=()=>{};
 await c.send({threadId:'t',text:'continue',agent:'claude'});await new Promise(r=>setImmediate(r));
 assert.match(call,/keep red logo/);assert.match(call,/Codex updated the logo/);assert.ok(!call.includes('own old answer'));assert.equal(thread.sessionCursors.claude,thread.messages.at(-1).id);
 const cursor=thread.sessionCursors.claude;c.orchestrator.runAgent=async()=>({ok:false,sessionId:'s'});
 await c.send({threadId:'t',text:'retry later',agent:'claude'});await new Promise(r=>setImmediate(r));assert.equal(thread.sessionCursors.claude,cursor);
});

test('small tasks are explicitly exempt from mandatory planning',()=>{assert.match(WORK_GUIDE,/Skip planning tools for questions, small edits/);assert.ok(!WORK_GUIDE.includes('2 or more'));assert.match(WORK_GUIDE,/If the tool is unavailable/);});

test('ACP without system append capability receives context in the task prompt', async t => {
 const cwd=await temp(t), file=path.join(cwd,'agent.cjs'), captured=path.join(cwd,'captured.json');
 await fs.writeFile(file,`const fs=require('fs');require('readline').createInterface({input:process.stdin}).on('line',l=>{const r=JSON.parse(l);if(r.id==null)return;let result={};if(r.method==='initialize')result={agentCapabilities:{}};if(r.method==='session/new')result={sessionId:'s'};if(r.method==='session/prompt'){fs.writeFileSync(${JSON.stringify(captured)},JSON.stringify(r.params));result={stopReason:'end_turn'};}process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,result})+'\\n');});`);
 const {runAcp}=require('../electron/runtime/acpClient.cjs');
 const result=await runAcp({command:process.execPath,args:[file],cwd,env:process.env,prompt:'new task',systemAppend:'LATEST CONTEXT',emit(){},onPermission:async()=> 'allow',classify:()=> 'read'}).done;
 assert.equal(result.ok,true);const turn=JSON.parse(await fs.readFile(captured,'utf8'));assert.match(turn.prompt[0].text,/LATEST CONTEXT[\s\S]*new task/);
});
test('managed MCP tool changes restart CLI session and carry chat history forward once',async()=>{
 const thread={id:'t',projectId:'p',sessions:{codex:'old'},contextVersions:{codex:'old-context'},messages:[{id:'u1',role:'user',text:'report this game'},{id:'a1',role:'assistant',agent:'codex',kind:'run',status:'done',blocks:[{type:'text',text:'earlier report'}]}]};let version='v1',calls=[];
 const service=new ChatService({store:{data:{prefs:{}},thread:()=>thread,summaries:()=>[]},bus:{send(){},publishMessage(){}},agents:{assertEnabled(){},resolveModel:()=>({}),async refreshQuota(){}},orchestrator:{mcpRevision:()=>version,async runAgent(a,p,opts){calls.push({p,opts});return {ok:true,sessionId:'fresh'};}}});service.foldersFor=()=>({cwd:process.cwd()});service.addGeneratedImages=()=>{};service.addMentionedImages=()=>{};
 await service.send({threadId:'t',text:'read metrics',agent:'codex'});await new Promise(r=>setImmediate(r));assert.equal(calls[0].opts.sessionId,null);assert(calls[0].p.includes('earlier report'));assert.equal(thread.mcpVersions.codex,'v1');
 await service.send({threadId:'t',text:'same tools',agent:'codex'});await new Promise(r=>setImmediate(r));assert.equal(calls[1].opts.sessionId,'fresh');version='v2';await service.send({threadId:'t',text:'updated tools',agent:'codex'});await new Promise(r=>setImmediate(r));assert.equal(calls[2].opts.sessionId,null);assert.equal(thread.mcpVersions.codex,'v2');
});
