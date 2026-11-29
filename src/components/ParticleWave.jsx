import React, { useEffect, useRef } from 'react';

/**
 * A strip of dots moving as interfering sine waves: SuperCha's one "working" motif, used in small
 * places (above the composer while an agent works, the empty-chat hero, the preview and office
 * headers). Color follows the theme (--accent). It is drawn on a small canvas at ~30 fps, stops
 * while the window is hidden, and draws a single still frame when effects are off or the OS asks
 * for reduced motion.
 *   active: true speeds the wave up and makes it brighter (agent working).
 */
export default function ParticleWave({ height = 32, active = false, className = '', density = 9 }) {
  const canvas = useRef(null);
  const state = useRef({ active });
  state.current.active = active;

  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const ctx = el.getContext('2d');
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let raf = 0; let last = 0; let t = Math.random() * 100; let w = 0; let h = 0; let color = '#888';
    let speed = 0.6;

    const readColor = () => {
      const css = getComputedStyle(el);
      color = css.getPropertyValue('--wave-color').trim() || css.getPropertyValue('--accent').trim() || '#888';
    };
    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = el.clientWidth; h = el.clientHeight;
      el.width = Math.max(1, Math.round(w * dpr)); el.height = Math.max(1, Math.round(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      readColor();
    };
    const still = () => document.documentElement.dataset.fx === 'off' || reduce?.matches;

    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = color;
      const cols = Math.max(8, Math.floor(w / density));
      const step = w / cols;
      const mid = h / 2;
      const amp = h * 0.32;
      const strength = state.current.active ? 1 : 0.55;
      for (let row = 0; row < 3; row++) {
        const phase = row * 2.1;
        for (let i = 0; i <= cols; i++) {
          const x = i * step;
          const u = x / w;
          // edges fade out so the strip has no hard ends
          const edge = Math.min(1, u * 6, (1 - u) * 6);
          const y = mid + Math.sin(u * 9 + t * (1 + row * 0.35) + phase) * amp * (0.55 + 0.45 * Math.sin(u * 3.1 + t * 0.4 + row));
          const pulse = 0.5 + 0.5 * Math.sin(u * 14 - t * 2 + phase);
          ctx.globalAlpha = edge * strength * (0.18 + 0.62 * pulse) * (row === 0 ? 1 : 0.6);
          const r = (row === 0 ? 1.4 : 1) + pulse * 0.8 * strength;
          ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        }
      }
      ctx.globalAlpha = 1;
    };
    const frame = (now) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 33) return; // ~30 fps is plenty for a small strip
      const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
      last = now;
      const target = state.current.active ? 1.6 : 0.6;
      speed += (target - speed) * 0.05;
      t += dt * speed;
      draw();
    };
    const start = () => {
      cancelAnimationFrame(raf); last = 0;
      if (still() || document.hidden) { draw(); return; }
      raf = requestAnimationFrame(frame);
    };

    size(); start();
    const ro = new ResizeObserver(() => { size(); draw(); });
    ro.observe(el);
    const onVis = () => start();
    document.addEventListener('visibilitychange', onVis);
    reduce?.addEventListener?.('change', onVis);
    // theme / effects level changes: re-read the color and restart or freeze
    const mo = new MutationObserver(() => { readColor(); start(); });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-fx', 'data-theme', 'style'] });
    return () => { cancelAnimationFrame(raf); ro.disconnect(); mo.disconnect(); document.removeEventListener('visibilitychange', onVis); reduce?.removeEventListener?.('change', onVis); };
  }, []);

  return <canvas ref={canvas} className={`pwave ${active ? 'on' : ''} ${className}`} style={{ height }} aria-hidden="true" />;
}
