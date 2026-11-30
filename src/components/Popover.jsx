import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** Render outside the composer so parent overflow cannot clip floating menus. */
export default function Popover({ trigger, children, align = 'right', up = true, className = '', triggerClass = 'foot-btn', title, openState }) {
  const local = useState(false);
  const [open, setOpen] = openState ?? local;
  const [place, setPlace] = useState(null);
  const ref = useRef(null);
  const panel = useRef(null);

  useLayoutEffect(() => {
    if (!open) { setPlace(null); return; }
    const position = () => {
      if (!ref.current || !panel.current) return;
      const r = ref.current.getBoundingClientRect();
      const edge = 12, gap = 8;
      const topLimit = Math.max(edge, (document.querySelector('.titlebar')?.getBoundingClientRect().bottom ?? 0) + gap);
      const above = Math.max(0, r.top - topLimit - gap);
      const below = Math.max(0, window.innerHeight - r.bottom - edge - gap);
      const goUp = up ? above >= 260 || above >= below : below < 260 && above > below;
      const maxHeight = Math.max(0, Math.min(className.includes('model-pop') ? 420 : 560, window.innerHeight - topLimit - edge, goUp ? above : below));
      const height = Math.min(panel.current.scrollHeight, maxHeight);
      const width = panel.current.getBoundingClientRect().width;
      const left = Math.max(edge, Math.min(align === 'right' ? r.right - width : r.left, window.innerWidth - width - edge));
      const next = { up: goUp, maxHeight, top: Math.max(topLimit, Math.min(goUp ? r.top - gap - height : r.bottom + gap, window.innerHeight - edge - height)), left };
      setPlace(prev => prev && Object.keys(next).every(k => prev[k] === next[k]) ? prev : next);
    };
    position();
    const observer = new ResizeObserver(position);
    observer.observe(panel.current);
    window.addEventListener('resize', position);
    window.addEventListener('scroll', position, true);
    return () => { observer.disconnect(); window.removeEventListener('resize', position); window.removeEventListener('scroll', position, true); };
  }, [open, up, align, className]);

  useEffect(() => {
    if (!open) return;
    const close = e => { if (e.target?.classList?.contains('pop-scrim')) return; /* its own click closes, so the tap can't reach what is under it */ if (!ref.current?.contains(e.target) && !panel.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape' && !e.defaultPrevented) { setOpen(false); ref.current?.querySelector('button')?.focus(); } };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);

  return <div className="pop-wrap" ref={ref}>
    <button className={`${triggerClass} ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} title={title} aria-expanded={open}>{trigger}</button>
    {open && createPortal(<>
      {/* phones: menus are bottom sheets over a dimmed screen (fx.css) */}
      <div className="pop-scrim" onClick={() => setOpen(false)} />
      <div ref={panel} className={`pop ${place?.up ? 'up' : 'down'} ${align} ${className}`} style={{ position: 'fixed', top: place?.top ?? 0, left: place?.left ?? 0, bottom: 'auto', right: 'auto', maxHeight: place?.maxHeight ?? 420, maxWidth: 'calc(100vw - 24px)', minWidth: 'min(260px, calc(100vw - 24px))', overflowY: 'auto', visibility: place ? 'visible' : 'hidden', zIndex: 300 /* above dialogs (100), e.g. menus inside Settings */ }}>
      {typeof children === 'function' ? children(() => setOpen(false)) : children}
    </div></>, document.body)}
  </div>;
}
