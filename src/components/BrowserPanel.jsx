import React, { useEffect, useRef, useState } from 'react';
import { T, isEn } from '../lib/i18n.jsx';
import { IconExternal, IconRefresh } from './Icons.jsx';
import ParticleWave from './ParticleWave.jsx';

// Sandboxed preview browser. The <webview> runs in its own in-memory session with no Node,
// no preload and every permission denied (electron/main.cjs previewSandbox()).

const RECENT_KEY = 'preview:recent';
const DEVICES = [
  { id: 'fill', vi: 'Vừa khung', en: 'Fit', w: null },
  { id: 'desktop', vi: 'Máy tính', en: 'Desktop', w: 1280 },
  { id: 'tablet', vi: 'Máy tính bảng', en: 'Tablet', w: 820 },
  { id: 'mobile', vi: 'Điện thoại', en: 'Phone', w: 390 },
];
const COMMON = ['http://localhost:5173', 'http://localhost:3000', 'http://localhost:8080'];

/** What the user typed -> a URL the sandbox allows (http/https/file), or null. */
export function normalizeUrl(input) {
  const v = String(input ?? '').trim().replace(/^"|"$/g, '');
  if (!v) return null;
  if (/^(https?|file):/i.test(v)) return v;
  if (/^[a-z]:[\\/]/i.test(v)) return 'file:///' + v.replace(/\\/g, '/'); // C:\site\index.html
  if (/^\\\\/.test(v)) return 'file:' + v.replace(/\\/g, '/'); // \\server\share
  if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(v) || /^:\d+/.test(v)) return 'http://' + (v.startsWith(':') ? 'localhost' + v : v);
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/.*)?$/.test(v)) return 'https://' + v;
  return null;
}

const readRecent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]').slice(0, 6); } catch { return []; } };

export default function BrowserPanel({ request, suggestions = [], onClose, onInspect }) {
  const view = useRef(null);
  const [src, setSrc] = useState(null); // first URL; later navigation goes through loadURL
  const [url, setUrl] = useState('');
  const [input, setInput] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(false);
  const [nav, setNav] = useState({ back: false, forward: false });
  const [error, setError] = useState(null);
  const [device, setDevice] = useState('fill');
  const [recent, setRecent] = useState(readRecent);
  const [bad, setBad] = useState(false);
  const [picking,setPicking] = useState(false);
  const ready = useRef(false);
  const en = isEn();

  const remember = (u) => {
    if (!u || u === 'about:blank') return;
    const next = [u, ...readRecent().filter((x) => x !== u)].slice(0, 6);
    setRecent(next);
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { /* ignore */ }
  };

  const go = (raw) => {
    const target = normalizeUrl(raw);
    if (!target) { setBad(true); setTimeout(() => setBad(false), 700); return; }
    setError(null);
    setInput(target);
    if (!src || !ready.current) { setSrc(target); return; }
    view.current?.loadURL(target).catch(() => {});
  };

  // Opened from a chat link (or the title bar) with a URL.
  useEffect(() => { if (request?.url) go(request.url); }, [request?.nonce]);

  useEffect(() => {
    const w = view.current;
    if (!w) return;
    ready.current = false;
    const sync = () => { try { setNav({ back: w.canGoBack(), forward: w.canGoForward() }); } catch { /* not ready */ } };
    const handlers = {
      'dom-ready': () => { ready.current = true; sync(); },
      'did-start-loading': () => { setLoading(true); setError(null); },
      'did-stop-loading': () => { setLoading(false); sync(); },
      'did-navigate': (e) => { setUrl(e.url); setInput(e.url); remember(e.url); sync(); },
      'did-navigate-in-page': (e) => { if (e.isMainFrame) { setUrl(e.url); setInput(e.url); sync(); } },
      'page-title-updated': (e) => setTitle(e.title),
      'did-fail-load': (e) => {
        if (!e.isMainFrame || e.errorCode === -3) return; // -3: aborted by a newer navigation
        setError({ code: e.errorCode, text: e.errorDescription, url: e.validatedURL });
        setLoading(false);
      },
    };
    for (const [k, fn] of Object.entries(handlers)) w.addEventListener(k, fn);
    return () => { for (const [k, fn] of Object.entries(handlers)) w.removeEventListener(k, fn); };
  }, [src]);

  const act = (fn) => { try { fn(view.current); } catch { /* not attached yet */ } };
  const dev = DEVICES.find((d) => d.id === device);
  const chips = [...new Set([...suggestions, ...recent, ...COMMON])].slice(0, 9);
  const httpsUrl = /^https:/i.test(url);
  const pick=async()=>{
    if(!ready.current)return;
    if(picking){await view.current.executeJavaScript('window.__superchaPickerCancel?.()');setPicking(false);return;}
    setPicking(true);
    try{
      const selected=await view.current.executeJavaScript(`new Promise(resolve=>{
        window.__superchaPickerCancel?.();
        const overlay=document.createElement('div');
        Object.assign(overlay.style,{position:'fixed',pointerEvents:'none',zIndex:'2147483647',border:'2px solid #4c8bf5',background:'rgba(76,139,245,.12)'});document.documentElement.append(overlay);
        const move=e=>{const r=e.target.getBoundingClientRect();Object.assign(overlay.style,{left:r.x+'px',top:r.y+'px',width:r.width+'px',height:r.height+'px'});};
        const cleanup=()=>{clearTimeout(timer);overlay.remove();document.removeEventListener('mousemove',move,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true);delete window.__superchaPickerCancel;};
        const click=e=>{e.preventDefault();e.stopImmediatePropagation();const el=e.target,r=el.getBoundingClientRect();
          const parts=[];let node=el;for(let i=0;node && i<5;i++,node=node.parentElement){let s=node.tagName.toLowerCase();if(node.id){parts.unshift('#'+CSS.escape(node.id));break;}const p=node.parentElement;if(p){const siblings=[...p.children].filter(n=>n.tagName===node.tagName);if(siblings.length>1)s+=':nth-of-type('+(siblings.indexOf(node)+1)+')';}parts.unshift(s);}
          const value={selector:parts.join(' > '),tag:el.tagName.toLowerCase(),text:(el.innerText||el.getAttribute('aria-label')||'').slice(0,500),url:location.href,source:el.closest('[data-source]')?.getAttribute('data-source')||'',box:{x:r.x,y:r.y,width:r.width,height:r.height}};cleanup();resolve(value);
        };
        const key=e=>{if(e.key==='Escape'){cleanup();resolve(null);}};
        const timer=setTimeout(()=>{cleanup();resolve(null);},30000);
        window.__superchaPickerCancel=()=>{cleanup();resolve(null);};
        document.addEventListener('mousemove',move,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true);
      })`);
      if(selected && typeof selected.selector==='string')onInspect?.(selected);
    }catch(e){setError({text:e.message,code:'inspect',url});}finally{setPicking(false);}
  };

  return <aside className="browser">
    <div className="br-bar">
      <button className="icon-btn tiny" disabled={!nav.back} onClick={() => act((w) => w.goBack())} title={en ? 'Back' : 'Quay lại'}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6" /></svg>
      </button>
      <button className="icon-btn tiny" disabled={!nav.forward} onClick={() => act((w) => w.goForward())} title={en ? 'Forward' : 'Tiếp'}>
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6" /></svg>
      </button>
      <button className={`icon-btn tiny ${loading ? 'spin' : ''}`} disabled={!src} onClick={() => act((w) => (loading ? w.stop() : w.reload()))} title={loading ? (en ? 'Stop' : 'Dừng') : (en ? 'Reload' : 'Tải lại')}>
        <IconRefresh size={14} />
      </button>
      <form className={`br-url ${bad ? 'bad' : ''}`} onSubmit={(e) => { e.preventDefault(); go(input); }}>
        <span className={`br-lock ${/^https:/i.test(url) ? 'secure' : ''}`} title={en ? 'Sandboxed: no files, camera, mic or downloads' : 'Hộp cát: không truy cập file, camera, micro, không tải xuống'}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z" /></svg>
        </span>
        <input value={input} onChange={(e) => setInput(e.target.value)} onFocus={(e) => e.target.select()} spellCheck="false"
          placeholder={en ? 'localhost:5173, a URL or C:\\path\\index.html' : 'localhost:5173, địa chỉ web hoặc C:\\đường\\dẫn\\index.html'} />
      </form>
      <select className="br-device" value={device} onChange={(e) => setDevice(e.target.value)} title={en ? 'Screen size' : 'Kích thước màn hình'}>
        {DEVICES.map((d) => <option key={d.id} value={d.id}>{en ? d.en : d.vi}{d.w ? ` · ${d.w}` : ''}</option>)}
      </select>
      {onInspect && <button className={`icon-btn tiny ${picking?'accent':''}`} disabled={!src || loading} onClick={pick} aria-label={en?'Select an element for feedback':'Chọn phần tử để góp ý'} title={en?'Select an element for feedback':'Chọn phần tử để góp ý'} aria-pressed={picking}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M3 3v14l4-4 4 7 3-2-4-7 6-1Z"/><path d="M18 3v4M16 5h4"/></svg></button>}
      <button className="icon-btn tiny" disabled={!src} onClick={() => act((w) => (w.isDevToolsOpened() ? w.closeDevTools() : w.openDevTools()))} title="DevTools">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></svg>
      </button>
      {httpsUrl && <button className="icon-btn tiny" onClick={() => window.supercha.openExternal(url).catch(() => {})} title={en ? 'Open in system browser' : 'Mở bằng trình duyệt hệ thống'}><IconExternal size={14} /></button>}
      <button className="icon-btn tiny" onClick={onClose} title={en ? 'Close preview' : 'Đóng xem trước'}>✕</button>
    </div>
    <div className={`br-progress ${loading ? 'on' : ''}`} />
    {picking && <div className="pad small" role="status"><T vi="Bấm phần tử cần sửa · Esc để hủy" en="Select an element to change · Esc to cancel" /></div>}
    <div className="br-stage">
      {src ? <div className={`br-frame ${dev.w ? 'device' : ''}`} style={dev.w ? { width: dev.w } : undefined}>
        <webview ref={view} src={src} partition="supercha-preview" className="br-view" />
        {error && <div className="br-error">
          <div className="br-error-ic">!</div>
          <b><T vi="Không mở được trang" en="Could not open the page" /></b>
          <span className="muted small">{error.text} ({error.code})</span>
          <code>{error.url}</code>
          <button className="btn ghost sm" onClick={() => act((w) => w.reload())}><T vi="Thử lại" en="Try again" /></button>
        </div>}
      </div> : <div className="br-empty">
        <ParticleWave height={34} />
        <h3><T vi="Xem trước an toàn" en="Safe preview" /></h3>
        <p className="muted"><T vi="Mở web app agent vừa chạy, một trang tài liệu hay file HTML trong dự án. Trang chạy trong hộp cát riêng: không có quyền với máy, không lưu cookie sau khi đóng app." en="Open the web app an agent just started, a docs page or an HTML file in your project. Pages run in their own sandbox: no access to your computer, no cookies kept after the app closes." /></p>
        <div className="br-chips">{chips.map((c) => <button key={c} className={`br-chip ${suggestions.includes(c) ? 'hot' : ''}`} onClick={() => go(c)}>{suggestions.includes(c) && <span className="br-hot-dot" />}{c.replace(/^https?:\/\//, '')}</button>)}</div>
      </div>}
    </div>
    {title && <div className="br-status" title={url}>{title}</div>}
  </aside>;
}
