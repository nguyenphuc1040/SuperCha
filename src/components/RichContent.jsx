import React, { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '../lib/markdown.js';
import { useLanguage } from '../lib/i18n.jsx';
import { ImageMenu, ImageViewer, isLocal } from './ImageActions.jsx';

/**
 * Markdown with images. Local images (C:/…, file:///…) are loaded through the main process;
 * click to zoom, right-click to show in File Explorer / open / copy the path.
 */
export default function RichContent({ text }) {
  const ref = useRef(null);
  const [preview, setPreview] = useState(null); // { src, path }
  const [menu, setMenu] = useState(null);       // { x, y, path }
  const { language } = useLanguage();

  useEffect(() => {
    let cancelled = false;
    for (const img of ref.current?.querySelectorAll('img') ?? []) {
      const source = img.getAttribute('data-local-image') || img.getAttribute('src');
      img.loading = 'lazy';
      if (source && isLocal(source)) {
        img.dataset.path = source;
        img.removeAttribute('src');
        img.alt ||= 'Image';
        window.supercha.readImage(source)
          .then((data) => { if (!cancelled) img.src = data; })
          .catch(() => { if (!cancelled) img.alt = language === 'en' ? 'Image unavailable' : 'Không đọc được ảnh'; });
      }
    }
    return () => { cancelled = true; };
  }, [text, language]);

  return <>
    <div ref={ref} className="md"
      onClick={(e) => { if (e.target.tagName === 'IMG' && e.target.src) { e.preventDefault(); setPreview({ src: e.target.src, path: e.target.dataset.path }); } }}
      onContextMenu={(e) => { if (e.target.tagName === 'IMG' && e.target.dataset.path) { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, path: e.target.dataset.path }); } }}
      dangerouslySetInnerHTML={{ __html: renderMarkdown(text) }} />
    {preview && <ImageViewer src={preview.src} path={preview.path} onClose={() => setPreview(null)} />}
    {menu && <ImageMenu x={menu.x} y={menu.y} path={menu.path} onClose={() => setMenu(null)} />}
  </>;
}
