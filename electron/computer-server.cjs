// Local stdio MCP server. Launched only when computer use is enabled.
const readline = require('node:readline');
const { execFile } = require('node:child_process');
const path = require('node:path');
const os = require('node:os');
const tools = [
  { name: 'screenshot', description: 'Capture the Windows primary screen. Returns a Markdown image path; include it in your reply to show the user.', inputSchema: { type: 'object', properties: {} } },
  { name: 'click', description: 'Click a screen coordinate in physical pixels.', inputSchema: { type: 'object', properties: { x: { type: 'integer' }, y: { type: 'integer' } }, required: ['x','y'] } },
  { name: 'type_text', description: 'Type text into the focused application.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'press_key', description: 'Press Enter, Tab, Escape, Backspace, or an arrow key.', inputSchema: { type: 'object', properties: { key: { type: 'string', enum: ['ENTER','TAB','ESC','BACKSPACE','UP','DOWN','LEFT','RIGHT'] } }, required: ['key'] } }
];
const run = script => new Promise((resolve,reject) => execFile('powershell.exe', ['-NoProfile','-NonInteractive','-EncodedCommand', Buffer.from(script,'utf16le').toString('base64')], { windowsHide: true, timeout: 15000 }, (e,o) => e ? reject(e) : resolve(o.trim())));
async function call(name,a) {
  if(process.platform !== 'win32') throw new Error('Computer use currently requires Windows');
  if(name === 'screenshot') {
    const file = path.join(os.tmpdir(), `supercha-${require('node:crypto').randomUUID()}.png`);
    await run(`Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $im=New-Object System.Drawing.Bitmap $b.Width,$b.Height; $g=[System.Drawing.Graphics]::FromImage($im); try { $g.CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $im.Save('${file.replaceAll("'","''")}') } finally { $g.Dispose(); $im.Dispose() }`);
    return `![Screenshot](${file.replaceAll('\\','/')})`;
  }
  if(name === 'click') {
    if(!Number.isInteger(a.x)||!Number.isInteger(a.y)||a.x<0||a.y<0||a.x>32767||a.y>32767) throw new Error('Invalid coordinates');
    await run(`Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class Mouse { [DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,uint x,uint y,uint d,UIntPtr e); }'; [Mouse]::SetCursorPos(${a.x},${a.y}); [Mouse]::mouse_event(2,0,0,0,[UIntPtr]::Zero); [Mouse]::mouse_event(4,0,0,0,[UIntPtr]::Zero)`);
  } else {
    let text;
    if(name === 'press_key' && tools[3].inputSchema.properties.key.enum.includes(a.key)) text = `{${a.key}}`;
    else if(name === 'type_text' && typeof a.text === 'string' && a.text.length<=10000) text = a.text.replace(/[+^%~(){}\[\]]/g,c=>`{${c}}`);
    else throw new Error('Invalid tool arguments');
    await run(`Add-Type -AssemblyName System.Windows.Forms; [System.Windows.Forms.SendKeys]::SendWait('${text.replaceAll("'","''")}')`);
  }
  return 'Done';
}
async function dispatch(r) {
  if(r.method === 'initialize') return { protocolVersion: r.params?.protocolVersion ?? '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'supercha-computer', version: '1.0.0' } };
  if(r.method === 'tools/list') return { tools };
  if(r.method === 'tools/call') { try { return { content: [{ type: 'text', text: await call(r.params.name,r.params.arguments ?? {}) }] }; } catch(e) { return { isError:true,content:[{type:'text',text:e.message}] }; } }
  if(r.method === 'ping') return {};
  throw new Error('Unknown method');
}
let queue=Promise.resolve();
readline.createInterface({input:process.stdin}).on('line',line=> { queue=queue.then(async()=> { let r; try { r=JSON.parse(line); if(r.id == null)return; const result=await dispatch(r); process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,result})+'\n'); } catch(e) { if(r?.id != null) process.stdout.write(JSON.stringify({jsonrpc:'2.0',id:r.id,error:{code:-32601,message:e.message}})+'\n'); } }); });
