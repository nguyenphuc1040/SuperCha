import React from 'react';
import { t as translateUi, isEn } from '../lib/i18n.jsx';
import { LocalImage } from './ImageActions.jsx';

const api = window.supercha;
const IMAGE_RE = /\.(png|jpe?g|gif|webp)$/i;
const isImage = (a) => a.kind === 'image' || (a.kind !== 'folder' && IMAGE_RE.test(a.path ?? a.name ?? ''));
const fmtSize = (n) => (n == null ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

const FolderIcon = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
  </svg>
);

/** A file or folder chip. In a sent message, click opens it (folders: in File Explorer). */
function Chip({ a, onRemove }) {
  const folder = a.kind === 'folder';
  const ext = (a.name?.split('.').pop() ?? '').slice(0, 4).toUpperCase();
  const open = () => { if (!onRemove) (folder ? api.openFile(a.path) : api.openAttachment(a.path)).catch(() => {}); };
  return (
    <div className={`att att-file ${folder ? 'att-folder' : ''}`} title={a.path} onClick={open}>
      <span className="att-ext">{folder ? <FolderIcon /> : ext || 'FILE'}</span>
      <span className="att-meta">
        <span className="att-name">{a.name}</span>
        <span className="att-size">{folder ? (isEn() ? 'folder · linked, not copied' : 'thư mục · liên kết, không sao chép') : fmtSize(a.size)}</span>
      </span>
      {!onRemove && <button className="att-reveal" title={translateUi('Hiện trong File Explorer')} onClick={(e) => { e.stopPropagation(); api.revealFile(a.path); }}>↗</button>}
      {onRemove && <button className="att-x" onClick={(e) => { e.stopPropagation(); onRemove(); }} title={translateUi('Bỏ file này')}>✕</button>}
    </div>
  );
}

/** Row of attachments: in the composer (removable) or in a sent message. */
export default function AttachmentList({ items, onRemove, className = '' }) {
  if (!items?.length) return null;
  return (
    <div className={`att-list ${className}`}>
      {items.map((a, i) => isImage(a)
        ? (
          <div key={a.path} className="att att-image" title={a.name}>
            <LocalImage path={a.path} />
            {onRemove && <button className="att-x" onClick={() => onRemove(i)} title={translateUi('Bỏ file này')}>✕</button>}
          </div>
        )
        : <Chip key={a.path} a={a} onRemove={onRemove && (() => onRemove(i))} />)}
    </div>
  );
}

/**
 * Turn dropped / pasted browser File objects into attachments.
 * Items with a real path (from Explorer: files and folders) go through the main process by
 * path; in-memory data (screenshots, images dragged from a web page) is sent as a data URL.
 */
export async function saveBrowserFiles(files) {
  const withPath = [];
  const inMemory = [];
  for (const f of files) {
    const p = api.pathForFile?.(f);
    if (p) withPath.push(p); else inMemory.push(f);
  }
  const out = withPath.length ? await api.attachPaths(withPath) : [];
  for (const f of inMemory) {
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
