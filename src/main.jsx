import { isRemote, remoteReady, pairWithPin } from './lib/remoteApi.js'; // first: builds window.supercha in a phone browser
import React, { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from './lib/i18n.jsx';
import App from './App.jsx';
import './styles.css';
import './fx.css';
import { applyCachedTheme } from './lib/theme.js';

applyCachedTheme();

const root = createRoot(document.getElementById('root'));
const app = <LanguageProvider><App /></LanguageProvider>;

/** Browser that is not paired yet (or the code was changed): type the PIN shown on the PC, or scan its QR code. */
function Unpaired({ error, webOff }) {
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(error);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await pairWithPin(pin); location.reload(); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return <div className="remote-pair">
    <img src="./brand/supercha-logo.png" alt="" />
    <h1>SuperCha Remote</h1>
    {webOff ? <>
      <p>Web remote đang <b>tắt</b> trên máy tính. Bật lại bằng nút <b>Web remote</b> trên thanh tiêu đề của SuperCha.</p>
      <p className="muted">Web remote is turned off on the PC. Turn it on with the Web remote button in SuperCha's title bar.</p>
      <button className="btn primary" onClick={() => location.reload()}>Thử lại · Retry</button>
    </> : <>
      <p>Nhập <b>mã PIN 6 số</b> hiện trên máy tính (nút <b>Web remote</b> trên thanh tiêu đề), hoặc quét mã QR trong Cài đặt → Điều khiển từ xa.</p>
      <p className="muted">Enter the 6-digit PIN shown on the PC (Web remote button in the title bar), or scan the QR code in Settings → Remote control.</p>
      <form className="pin-form" onSubmit={submit}>
        <input className="pin-input" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={6} placeholder="••••••"
          value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <button className="btn primary" disabled={busy || pin.length !== 6}>{busy ? '…' : 'Kết nối · Connect'}</button>
      </form>
    </>}
    {err && <p className="remote-err">{err}</p>}
  </div>;
}

if (!isRemote) root.render(app);
else {
  window.addEventListener('supercha-unpaired', (e) => root.render(e.detail === 'web-off' ? <Unpaired webOff /> : <Unpaired error="Phiên đã hết hạn hoặc mã ghép nối đã bị đổi." />));
  remoteReady().then(({ paired, error, webOff }) => root.render(paired ? app : <Unpaired error={error} webOff={webOff} />));
}
