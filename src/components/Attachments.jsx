import React, { useEffect, useState } from 'react';
import { t as translateUi } from '../lib/i18n.jsx';

const api = window.supercha;
const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;
const isImage = (a) => a.kind === 'image' || IMAGE_RE.test(a.path ?? a.name ?? '');
const fmtSize = (n) => (n == null ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** Local image -> data URL (the renderer can't load file:// directly). */
function useLocalImage(path) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let alive = true;
    api.readImage(path).then((d) => alive && setSrc(d)).catch(() => alive && setSrc(''));
    return () => { alive = false; };
  }, [path]);
  return src;
}

function Thumb({ a, onRemove, onOpen }) {
  const src = useLocalImage(a.path);
  return (
    <div className="att att-image" title={a.name}>
      {src ? <img src={src} alt={a.name} onClick={() => onOpen?.(src)} /> : <div className="att-ph" />}
      {onRemove && <button className="att-x" onClick={onRemove} title={translateUi('Bỏ file này')}>✕</button>}
    </div>
  );
}

function FileChip({ a, onRemove }) {
  const ext = (a.name?.split('.').pop() ?? '').slice(0, 4).toUpperCase();
  return (
    <div className="att att-file" title={a.path} onClick={() => !onRemove && api.openAttachment(a.path)}>
      <span className="att-ext">{ext || 'FILE'}</span>
      <span className="att-meta"><span className="att-name">{a.name}</span><span className="att-size">{fmtSize(a.size)}</span></span>
      {onRemove && <button className="att-x" onClick={(e) => { e.stopPropagation(); onRemove(); }} title={translateUi('Bỏ file này')}>✕</button>}
    </div>
  );
}

/** Row of attachments: in the composer (removable) or in a sent message (click to view/open). */
export default function AttachmentList({ items, onRemove, className = '' }) {
  const [preview, setPreview] = useState(null);
  useEffect(() => {
    if (!preview) return;
    const key = (e) => { if (e.key === 'Escape') setPreview(null); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [preview]);
  if (!items?.length) return null;
  return (
    <>
      <div className={`att-list ${className}`}>
        {items.map((a, i) => isImage(a)
          ? <Thumb key={a.path} a={a} onRemove={onRemove && (() => onRemove(i))} onOpen={setPreview} />
          : <FileChip key={a.path} a={a} onRemove={onRemove && (() => onRemove(i))} />)}
      </div>
      {preview && (
        <div className="image-viewer" role="dialog" onClick={() => setPreview(null)}>
          <button autoFocus className="btn" onClick={() => setPreview(null)}>{translateUi('Đóng (Esc)')}</button>
          <img src={preview} alt="" onClick={(e) => e.stopPropagation()} />
        </div>
      )}
    </>
  );
}

/** Read browser File objects (paste / drop) and store them through the main process. */
export async function saveBrowserFiles(files) {
  const out = [];
  for (const f of files) {
    const dataUrl = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(f);
    });
    const name = f.name && f.name !== 'image.png' ? f.name : `${translateUi('ảnh')}-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
    out.push(await api.saveAttachment(dataUrl, name));
  }
  return out;
}
