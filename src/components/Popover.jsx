import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';

/**
 * Button + floating panel. Opens toward the side with more room (upward by default)
 * and caps its height to the space available, so it never runs off-screen.
 */
export default function Popover({ trigger, children, align = 'right', up = true, className = '', triggerClass = 'foot-btn', title, openState }) {
  const local = useState(false);
  const [open, setOpen] = openState ?? local;
  const [place, setPlace] = useState({ up, maxHeight: undefined });
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const above = r.top - 12;
    const below = window.innerHeight - r.bottom - 12;
    const goUp = up ? above >= 260 || above >= below : below < 260 && above > below;
    setPlace({ up: goUp, maxHeight: Math.max(160, (goUp ? above : below) - 8) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', esc); };
  }, [open]);

  return (
    <div className="pop-wrap" ref={ref}>
      <button className={`${triggerClass} ${open ? 'open' : ''}`} onClick={() => setOpen(!open)} title={title}>{trigger}</button>
      {open && (
        <div className={`pop ${place.up ? 'up' : 'down'} ${align} ${className}`} style={{ maxHeight: place.maxHeight, overflowY: 'auto' }}>
          {typeof children === 'function' ? children(() => setOpen(false)) : children}
        </div>
      )}
    </div>
  );
}
