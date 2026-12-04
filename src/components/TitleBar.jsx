import React, { useEffect, useState } from 'react';
import { t as translateUi } from '../lib/i18n.jsx';
import WebRemoteButton from './WebRemoteButton.jsx';

/**
 * App-drawn title bar (the window has no system title bar).
 * The whole bar drags the window; buttons opt out with .no-drag.
 * Window buttons are drawn at the right in macOS style (minimize / zoom / close); on a Mac
 * the system's own buttons stay on the left instead.
 */

/** Red / yellow / green buttons; symbols show when the group is hovered, like macOS. */
function TrafficLights() {
  const [max, setMax] = useState(false);
  const api = window.supercha;
  useEffect(() => {
    api?.windowState?.().then((s) => setMax(!!s?.maximized)).catch(() => {});
    return api?.onWindowState?.((s) => setMax(!!s?.maximized));
  }, []);
  const act = (a) => api?.windowControl?.(a).catch(() => {});
  return (
    <div className="traffic no-drag" onDoubleClick={(e) => e.stopPropagation()}>
      <button className="tl min" onClick={() => act('minimize')} title={translateUi('Thu nhỏ')} aria-label="Minimize">
        <svg viewBox="0 0 12 12"><path d="M3 6h6" /></svg>
      </button>
      <button className="tl max" onClick={() => act('maximize')} title={translateUi(max ? 'Thu về' : 'Phóng to')} aria-label="Zoom">
        {max
          ? <svg viewBox="0 0 12 12"><path className="fill" d="M6.2 5.8V2.6L9.4 5.8zM5.8 6.2v3.2L2.6 6.2z" /></svg>
          : <svg viewBox="0 0 12 12"><path className="fill" d="M3.2 8.8V4.4l4.4 4.4zM8.8 3.2v4.4L4.4 3.2z" /></svg>}
      </button>
      <button className="tl close" onClick={() => act('close')} title={translateUi('Đóng')} aria-label="Close">
        <svg viewBox="0 0 12 12"><path d="M3.5 3.5l5 5M8.5 3.5l-5 5" /></svg>
      </button>
    </div>
  );
}

export default function TitleBar({ sidebarOpen, onToggleSidebar, onNewChat, title, subtitle, working = 0, officeOpen, onOffice, browserOpen, onBrowser }) {
  const mac = navigator.userAgent.includes('Mac');
  return (
    <div className={`titlebar ${mac ? 'mac' : ''}`} onDoubleClick={(e) => e.preventDefault()}>
      <div className="tb-left no-drag">
        <button className="tb-btn" onClick={onToggleSidebar} title={translateUi(sidebarOpen ? 'Ẩn thanh bên' : 'Hiện thanh bên') + ' (Ctrl+B)'}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M9 4v16" />
            {sidebarOpen ? <path d="m15.5 10-2 2 2 2" /> : <path d="m13.5 10 2 2-2 2" />}
          </svg>
        </button>
        {!sidebarOpen && (
          <button className="tb-btn" onClick={onNewChat} title={translateUi('Cuộc trò chuyện mới')}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
          </button>
        )}
      </div>
      <div className="tb-brand"><img className="logo-mark" src="./brand/supercha-logo.png" alt="" draggable="false" /><span>SuperCha</span></div>
      <div className="tb-title">
        {title && <span className="tb-title-main">{title}</span>}
        {subtitle && <span className="tb-title-sub">{subtitle}</span>}
      </div>
      <div className="tb-right no-drag">
        {!window.supercha?.remote && <WebRemoteButton />}
        {onBrowser && <button className={`tb-btn ${browserOpen ? 'on' : ''}`} onClick={onBrowser} title={translateUi(browserOpen ? 'Đóng trình duyệt xem trước' : 'Trình duyệt xem trước (hộp cát)')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></svg>
        </button>}
        {onOffice && <button className={`tb-btn tb-office ${officeOpen ? 'on' : ''} ${working ? 'live' : ''}`} onClick={onOffice} title={translateUi('Văn phòng agent: ai đang làm gì')}>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4" /></svg>
          {working > 0 && <span className="tb-badge">{working}</span>}
        </button>}
      </div>
      {mac || window.supercha?.remote ? <div className="tb-controls-space" /> : <TrafficLights />}
    </div>
  );
}
