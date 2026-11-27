import { t } from '../lib/i18n.jsx';
import React, { useCallback, useRef, useState } from 'react';

/**
 * A size the user drags, clamped and remembered per key (localStorage, per viewer).
 * Returns [value, set, reset].
 */
export function useStoredSize(key, initial, min, max) {
  const read = () => {
    try { const v = Number(localStorage.getItem(`size:${key}`)); return Number.isFinite(v) && v > 0 ? v : initial; } catch { return initial; }
  };
  const [value, setValue] = useState(read);
  const clamp = (v) => Math.round(Math.max(min, Math.min(max, v)));
  const set = useCallback((v) => {
    const next = clamp(typeof v === 'function' ? v(value) : v);
    setValue(next);
    try { localStorage.setItem(`size:${key}`, String(next)); } catch { /* private mode etc. */ }
  }, [key, value, min, max]);
  const reset = useCallback(() => { setValue(initial); try { localStorage.removeItem(`size:${key}`); } catch { /* ignore */ } }, [key, initial]);
  return [value, set, reset];
}

/**
 * Drag handle. onStart() returns the size when the drag begins; onResize(start, dx, dy) gets
 * pointer movement since then. Double-click calls onReset.
 *   axis: 'x' (vertical bar, drag left/right) | 'y' (horizontal bar, drag up/down)
 */
export default function Splitter({ axis = 'x', className = '', style, title, onStart, onResize, onReset }) {
  const [active, setActive] = useState(false);
  // Latest callbacks for the window listeners (props change while dragging).
  const cb = useRef({});
  cb.current = { onResize };
  const down = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const origin = { x: e.clientX, y: e.clientY, start: onStart?.() };
    setActive(true);
    document.body.classList.add(axis === 'x' ? 'resizing-x' : 'resizing-y');
    // Follow the pointer on the whole window, so the drag keeps working when the pointer
    // leaves the thin handle (pointer capture alone is not reliable for this).
    const move = (ev) => cb.current.onResize?.(origin.start, ev.clientX - origin.x, ev.clientY - origin.y);
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
      setActive(false);
      document.body.classList.remove('resizing-x', 'resizing-y');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', up);
  };
  return (
    <div className={`splitter splitter-${axis} ${active ? 'active' : ''} ${className}`} style={style} title={title}
      onPointerDown={down} onDoubleClick={onReset} />
  );
}

/**
 * A scrollable box whose height cap the user can drag (handle on the bottom edge).
 * Content shorter than the cap stays short; double-click the handle to reset.
 */
export function ResizeBox({ max = 320, className = '', innerRef, as: Tag = 'div', children, ...rest }) {
  const [cap, setCap] = useState(max);
  const ref = useRef(null);
  return (
    <div className="resize-box-wrap">
      <Tag ref={(el) => { ref.current = el; if (innerRef) innerRef.current = el; }} className={className} style={{ maxHeight: cap }} {...rest}>{children}</Tag>
      <Splitter axis="y" className="split-box" title={t('Kéo để đổi chiều cao')}
        onStart={() => ref.current?.getBoundingClientRect().height ?? cap}
        onResize={(start, dx, dy) => setCap(Math.max(80, Math.min(window.innerHeight * 0.9, start + dy)))}
        onReset={() => setCap(max)} />
    </div>
  );
}
