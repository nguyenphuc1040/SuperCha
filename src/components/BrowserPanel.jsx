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

export default function BrowserPanel({ request, suggestions = [], onClose }) {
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
      <button className="icon-btn tiny" disabled={!src} onClick={() => act((w) => (w.isDevToolsOpened() ? w.closeDevTools() : w.openDevTools()))} title="DevTools">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M14 4l-4 16" /></svg>
      </button>
      {httpsUrl && <button className="icon-btn tiny" onClick={() => window.supercha.openExternal(url).catch(() => {})} title={en ? 'Open in system browser' : 'Mở bằng trình duyệt hệ thống'}><IconExternal size={14} /></button>}
      <button className="icon-btn tiny" onClick={onClose} title={en ? 'Close preview' : 'Đóng xem trước'}>✕</button>
    </div>
    <div className={`br-progress ${loading ? 'on' : ''}`} />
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
