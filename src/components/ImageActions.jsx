import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { T, t as translateUi } from '../lib/i18n.jsx';

const api = window.supercha;
const isLocal = (p) => !!p && /^(?:file:|[a-z]:[\\/]|\/)/i.test(p);

/** Small folder-arrow icon for "show in File Explorer". */
const IconReveal = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /><path d="M12 11v5M9.5 13.5 12 16l2.5-2.5" />
  </svg>
);
const IconOpen = ({ size = 15 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
    <path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
  </svg>
);

/** Right-click menu for an image that lives on disk. */
export function ImageMenu({ x, y, path, onClose }) {
  const ref = useRef(null);
  const [note, setNote] = useState(null);
  useEffect(() => {
    const close = (e) => { if (!ref.current?.contains(e.target)) onClose(); };
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, []);
  const run = async (fn) => { try { await fn(); onClose(); } catch (e) { setNote(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); } };
  // Keep the menu on screen.
  const left = Math.min(x, window.innerWidth - 240);
  const top = Math.min(y, window.innerHeight - 150);
  return createPortal(
    <div className="menu image-menu" ref={ref} style={{ left, top }}>
      <button className="menu-item" onClick={() => run(() => api.revealFile(path))}><IconReveal /><T vi="Hiện trong File Explorer" en="Show in File Explorer" /></button>
      <button className="menu-item" onClick={() => run(() => api.openFile(path))}><IconOpen /><T vi="Mở ảnh" en="Open image" /></button>
      <button className="menu-item" onClick={() => run(() => navigator.clipboard.writeText(path))}>⧉ <T vi="Sao chép đường dẫn" en="Copy path" /></button>
      {note && <div className="image-menu-note">{note}</div>}
    </div>,
    document.body,
  );
}

/** Full-screen viewer; local images get "show in folder" / "open" buttons. */
export function ImageViewer({ src, path, onClose }) {
  useEffect(() => {
    const key = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);
  // Portal: render on <body> so chat styles (sizes, overflow) never apply inside the viewer.
  return createPortal(
    <div className="image-viewer" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="viewer-bar" onClick={(e) => e.stopPropagation()}>
        {isLocal(path) && <>
          <button className="btn ghost" onClick={() => api.revealFile(path)}><IconReveal /> <T vi="Hiện trong File Explorer" en="Show in File Explorer" /></button>
          <button className="btn ghost" onClick={() => api.openFile(path)}><IconOpen /> <T vi="Mở ảnh" en="Open image" /></button>
        </>}
        <button autoFocus className="btn" onClick={onClose}>{translateUi('Đóng (Esc)')}</button>
      </div>
      {isLocal(path) && <div className="viewer-path">{path}</div>}
      <img className="viewer-img" src={src} alt="" onClick={(e) => e.stopPropagation()} />
    </div>,
    document.body,
  );
}

/**
 * An image file on disk shown in the chat: click to zoom, hover buttons to show it in
 * File Explorer or open it, right-click for the same actions.
 */
export function LocalImage({ path, className = '' }) {
  const [src, setSrc] = useState(null);
  const [failed, setFailed] = useState(false);
  const [viewer, setViewer] = useState(false);
  const [menu, setMenu] = useState(null);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (path.startsWith('data:')) setSrc(path);
    else api.readImage(path).then((d) => alive && setSrc(d)).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, [path]);
  const local = isLocal(path);
  return (
    <div className={`local-image ${className}`} onContextMenu={(e) => { if (local) { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY }); } }}>
      {src ? <img src={src} alt="" onClick={() => setViewer(true)} />
        : <div className={`local-image-ph ${failed ? 'failed' : ''}`} title={path}>{failed ? translateUi('Không đọc được ảnh') : ''}</div>}
      {local && (
        <div className="local-image-actions">
          <button title={translateUi('Hiện trong File Explorer')} onClick={(e) => { e.stopPropagation(); api.revealFile(path); }}><IconReveal size={14} /></button>
          <button title={translateUi('Mở ảnh')} onClick={(e) => { e.stopPropagation(); api.openFile(path); }}><IconOpen size={14} /></button>
        </div>
      )}
      {viewer && src && <ImageViewer src={src} path={path} onClose={() => setViewer(false)} />}
      {menu && <ImageMenu x={menu.x} y={menu.y} path={path} onClose={() => setMenu(null)} />}
    </div>
  );
}

export { isLocal };
