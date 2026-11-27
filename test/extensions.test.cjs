const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs/promises'); const os=require('node:os'); const path=require('node:path');
const {Extensions}=require('../electron/core/extensions.cjs'); const {applyEvent,newRunMessage}=require('../electron/core/messages.cjs');
test('extensions persist install, disable, remove and computer server settings',async t=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'supercha-extensions-'));t.after(()=>fs.rm(dir,{recursive:true,force:true}));
 const e=new Extensions(dir);await e.load();
 const skill=path.join(dir,'SKILL.md');await fs.writeFile(skill,'# Review\nCheck the result');await e.install(skill,'skill');assert.match(e.context(),/Check the result/);
 const plugin=path.join(dir,'plugin.json');await fs.writeFile(plugin,JSON.stringify({mcpServers:{demo:{command:'node',args:['server.js']}}}));await e.install(plugin,'plugin');assert.equal(e.servers().demo.command,'node');
 await e.update('plugins',e.data.plugins[0].id,false);assert.equal(e.servers().demo,undefined);
 e.data.computerUse=true;await e.save();const reloaded=new Extensions(dir);await reloaded.load();assert.ok(reloaded.servers().supercha_computer);
 await reloaded.update('skills',reloaded.data.skills[0].id,null);assert.equal(reloaded.context(),'');
 await fs.writeFile(plugin,'{"mcpServers":{"bad":{"command":12}}}');await assert.rejects(()=>e.install(plugin,'plugin'));
});
test('tool images survive truncated output',()=>{
 const msg=newRunMessage({id:'1'});applyEvent(msg,{kind:'tool_call',id:'t',tool:'screenshot'});applyEvent(msg,{kind:'tool_result',id:'t',output:'x'.repeat(5000)+'![Screenshot](C:/temp/screen.png)'});
 assert.ok(msg.blocks.some(b=>b.type==='image'&&b.src==='C:/temp/screen.png'));
});
test('computer MCP initializes and lists tools without performing desktop actions',async()=>{
 const {spawn}=require('node:child_process');const child=spawn(process.execPath,['electron/computer-server.cjs'],{stdio:['pipe','pipe','pipe']});
 let output='';child.stdout.on('data',d=>output+=d);child.stdin.end(JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list'})+'\n');await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',resolve)});
 const r=JSON.parse(output);assert.equal(r.result.tools.length,4);assert.equal(r.result.tools[0].name,'screenshot');
});
