import React, { useEffect, useRef, useState } from 'react';
import { renderMarkdown } from '../lib/markdown.js';
import { useLanguage } from '../lib/i18n.jsx';
export default function RichContent({ text }) {
  const ref = useRef(null); const [preview,setPreview] = useState(null); const {language}=useLanguage();
  useEffect(() => {
    let cancelled=false;
    for(const img of ref.current?.querySelectorAll('img') ?? []) {
      const source=img.getAttribute('data-local-image') || img.getAttribute('src'); img.loading='lazy';
      if(source && /^(?:file:|[a-z]:[\\/]|\/)/i.test(source)) {
        img.removeAttribute('src'); img.alt ||= 'Image';
        window.supercha.readImage(source).then(data=>{if(!cancelled)img.src=data;}).catch(()=>{if(!cancelled)img.alt=language==='en'?'Image unavailable':'Không đọc được ảnh';});
      }
    }
    return ()=>{cancelled=true;};
  }, [text,language]);
  useEffect(()=>{if(!preview)return;const key=e=>{if(e.key==='Escape')setPreview(null);};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[preview]);
  return <><div ref={ref} className="md" onClick={e=>{if(e.target.tagName==='IMG' && e.target.src){e.preventDefault();setPreview(e.target.src);}}} dangerouslySetInnerHTML={{__html:renderMarkdown(text)}} />
    {preview && <div className="image-viewer" role="dialog" aria-modal="true" aria-label={language==='en'?'Image preview':'Xem ảnh'} onClick={()=>setPreview(null)}><button autoFocus className="btn" onClick={()=>setPreview(null)}>{language==='en'?'Close (Esc)':'Đóng (Esc)'}</button><img src={preview} alt="Preview" onClick={e=>e.stopPropagation()} /></div>}
  </>;
}
