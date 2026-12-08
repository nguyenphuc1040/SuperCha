// Stdio proxy: external clients use the exact same service as in-app agents.
const fs=require('node:fs');
const readline=require('node:readline');
const file=process.argv[process.argv.indexOf('--connection')+1];
const projectIndex=process.argv.indexOf('--project');
const projectId=projectIndex>=0?process.argv[projectIndex+1]:null;
readline.createInterface({input:process.stdin}).on('line',async line=>{
 let r;try{r=JSON.parse(line);const c=JSON.parse(fs.readFileSync(file,'utf8'));const u=new URL(c.url);if(u.hostname!=='127.0.0.1'||u.protocol!=='http:')throw Error('Invalid local connection');
 const response=await fetch(c.url,{method:'POST',headers:{authorization:`Bearer ${c.token}`,'Content-Type':'application/json',...(projectId?{'x-supercha-project':projectId}:{})},body:line});
 if(r.id==null)return;if(!response.ok)throw Error('SuperCha connection rejected');process.stdout.write(JSON.stringify(await response.json())+'\n');
 }catch(e){if(r?.id!=null)process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,error:{code:-32603,message:'SuperCha must be running. '+e.message}})+'\n');}
});
