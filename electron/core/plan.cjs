const { parsePlan } = require('./workspace.cjs');

function parseTasks(text) {
  let rows;
  const cleaned = String(text).replace(/^```(?:json)?\s*/,'').replace(/\s*```$/,'');
  try { const json=JSON.parse(cleaned);rows=Array.isArray(json)?json:json.tasks; } catch { rows=parsePlan(text); }
  if (!Array.isArray(rows) || !rows.length || rows.length > 20) throw new Error('Kế hoạch cần 1–20 công việc hợp lệ.');
  const tasks=rows.map((t,i)=>({
    id: String(t.id || `task-${i+1}`),title:String(t.title || '').trim(),detail:String(t.detail || t.acceptance || ''),
    files:Array.isArray(t.files)?t.files.map(String):[],
    dependsOn:Array.isArray(t.dependsOn)?t.dependsOn.map(String):[],status:'pending',
  }));
  const ids=new Set(tasks.map(t=>t.id));
  if(ids.size!==tasks.length || tasks.some(t=>!t.title || t.dependsOn.some(d=>!ids.has(d) || d===t.id))) throw new Error('ID hoặc quan hệ phụ thuộc của kế hoạch không hợp lệ.');
  const visited=new Set(),active=new Set();
  const visit=t=>{if(active.has(t.id))throw new Error('Kế hoạch có phụ thuộc vòng.');if(visited.has(t.id))return;active.add(t.id);t.dependsOn.forEach(id=>visit(tasks.find(x=>x.id===id)));active.delete(t.id);visited.add(t.id);};
  tasks.forEach(visit);return tasks;
}
function overlaps(a,b) {
  // An unspecified file scope never runs concurrently with another task.
  if(!a.files.length || !b.files.length)return true;
  const norm=s=>s.replace(/\\/g,'/').replace(/^\.\//,'').replace(/\/$/,'').toLowerCase();
  return a.files.some(x=>b.files.some(y=>{x=norm(x);y=norm(y);return /[*?]/.test(x+y) || x===y || x.startsWith(y+'/') || y.startsWith(x+'/');}));
}
module.exports={parseTasks,overlaps};
