// Desktop check (no quota): switch to English, open every screen and menu,
// and list any text that still contains Vietnamese. Exits 1 if something is left.
// Usage: electron test/desktop-i18n.cjs
const { app } = require('electron');
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'supercha-i18n-'));
app.setPath('userData', temp);
const a = path.join(temp, 'game'); const b = path.join(temp, 'lib');
fs.mkdirSync(a); fs.mkdirSync(b);
const now = Date.now();
const quota = (name) => ({ groups: [{ name, buckets: [{ name: '5 giờ', remaining: 0.7, resetsAt: new Date(now + 3600e3).toISOString() }, { name: 'Tuần', remaining: 0.4, resetsAt: new Date(now + 5 * 86400e3).toISOString() }] }], checkedAt: now - 120e3 });
fs.writeFileSync(path.join(temp, 'supercha-data.json'), JSON.stringify({
  projects: [{ id: 'p', name: 'Demo', folders: [a, b], path: a }],
  threads: [{ id: 't', projectId: 'p', title: 'Test chat', agent: 'claude', model: '', sessions: {}, createdAt: now, updatedAt: now, messages: [
    { id: 'u1', role: 'user', text: 'hello', ts: now, mode: 'single' },
    { id: 'r1', role: 'assistant', kind: 'run', agent: 'claude', model: 'claude-opus-5-5', status: 'done', durationMs: 4200, costUsd: 0.01, ts: now,
      blocks: [{ type: 'thought', text: 'thinking' }, { type: 'tool', id: 'x', tool: 'Bash', input: 'ls', status: 'ok', output: 'a.txt' }, { type: 'text', text: 'Done.' }] },
    { id: 'r2', role: 'assistant', kind: 'run', agent: 'antigravity', model: '', status: 'stopped', ts: now, blocks: [{ type: 'error', text: 'x' }] },
    { id: 'u2', role: 'user', text: 'team goal', ts: now, mode: 'team' },
    { id: 'pl', role: 'assistant', kind: 'pipeline', status: 'done', approved: true, isGit: true, goal: 'g', planner: 'claude', executors: ['antigravity'], reviewer: 'claude', ts: now,
      stages: { plan: 'done', execute: 'done', review: 'done' }, tasks: [{ title: 'Task A', status: 'done', agent: 'antigravity' }],
      runs: [{ id: 'c1', kind: 'run', agent: 'claude', label: 'Lập kế hoạch', status: 'done', blocks: [] }, { id: 'c2', kind: 'run', agent: 'antigravity', label: 'Task 1', status: 'failed', blocks: [] }], review: 'VERDICT: APPROVE' },
  ] }],
  prefs: { language: 'en' }, quota: { claude: quota('Claude'), antigravity: quota('Gemini Models') },
}));
require('../electron/main.cjs');

const VI = /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ]/i;
const found = new Map(); // text -> first screen
let done = false;
const timer = setTimeout(() => finish('Timed out'), 120000);
function finish(error) {
  if (done) return; done = true; clearTimeout(timer);
  for (const [text, where] of found) console.log(`VI  [${where}]  ${text}`);
  console.log(error ? 'I18N FAILED: ' + error : found.size ? `I18N: ${found.size} untranslated` : 'I18N OK');
  app.exit(error || found.size ? 1 : 0);
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async()=>{${code}})()`);
    const collect = async (where) => {
      const texts = await js(`
        const out=new Set(); const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
        while(w.nextNode()){const s=w.currentNode.nodeValue.trim(); if(s) out.add(s);}
        for(const el of document.querySelectorAll('[placeholder],[title],[aria-label]')) for(const k of ['placeholder','title','aria-label']){const v=el.getAttribute(k); if(v) out.add(v);}
        return [...out];`);
      for (const s of texts) if (VI.test(s) && !found.has(s) && !/Tiếng Việt/.test(s)) found.set(s, where);
    };
    const click = (sel, text) => js(`const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>${text ? `e.textContent.includes(${JSON.stringify(text)})` : 'true'}); if(el) el.click(); return !!el;`);
    const closePop = () => js(`document.body.dispatchEvent(new MouseEvent('mousedown',{bubbles:true}));`);
    try {
      await js(`for(let i=0;i<100;i++){if(document.querySelector('.app'))break;await new Promise(r=>setTimeout(r,100));}`);
      await wait(800);
      await collect('start');
      await click('.thread', 'Test chat'); await wait(600);
      await js(`document.querySelectorAll('.thought').forEach(d=>d.open=true); document.querySelectorAll('.tools-head,.prun-head').forEach(b=>b.click());`);
      await wait(300); await collect('thread');
      // sidebar menus
      await js(`document.querySelector('.project-row .row-action:last-of-type').click();`); await wait(150); await collect('project menu'); await closePop();
      await js(`document.querySelector('.thread .row-action')?.click();`); await wait(150); await collect('thread menu'); await closePop();
      // composer menus
      const foot = (i) => js(`document.querySelectorAll('.composer-foot .foot-btn')[${i}]?.click();`);
      for (const [i, name] of [[0, 'model menu'], [1, 'effort menu'], [2, 'mode menu'], [3, 'usage']]) { await foot(i); await wait(250); await collect(name); await closePop(); await wait(100); }
      await js(`document.querySelector('.plus-btn')?.click();`); await wait(150); await collect('plus menu');
      await click('.pop-item', 'Agent team'); await click('.pop-item', 'Nhóm agent'); await wait(150); await collect('team bar');
      // new chat hero
      await js(`document.querySelector('.side-top .icon-btn').click();`); await wait(300); await collect('new chat');
      // project dialog
      await js(`document.querySelector('.project-row .row-action:last-of-type').click();`); await wait(150);
      await js(`document.querySelectorAll('.menu-item')[0].click();`); await wait(300); await collect('project dialog');
      await js(`document.querySelector('.project-dialog .icon-btn').click();`); await wait(150);
      // context modal
      await js(`document.querySelector('.ctx-chip')?.click();`); await wait(1500); await collect('context');
      for (let i = 1; i < 5; i++) { await js(`document.querySelectorAll('.settings-nav .nav-item')[${i}]?.click();`); await wait(300); await collect('context tab ' + i); }
      await js(`document.querySelector('.settings-close')?.click();`); await wait(200);
      // settings: every tab
      await js(`document.querySelector('.settings-btn').click();`); await wait(300);
      const tabs = await js(`return document.querySelectorAll('.settings-nav .nav-item').length`);
      for (let i = 0; i < tabs; i++) {
        await js(`document.querySelectorAll('.settings-nav .nav-item')[${i}].click();`);
        await wait(i === 3 ? 9000 : 400); // CLI tab checks real CLI status
        await collect('settings tab ' + i);
      }
      finish(null);
    } catch (e) { finish(e.message); }
  });
});
