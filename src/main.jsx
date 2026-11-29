import { isRemote, remoteReady } from './lib/remoteApi.js'; // first: builds window.supercha in a phone browser
import React from 'react';
import { createRoot } from 'react-dom/client';
import { LanguageProvider } from './lib/i18n.jsx';
import App from './App.jsx';
import './styles.css';
import './fx.css';
import { applyCachedTheme } from './lib/theme.js';

applyCachedTheme();

const root = createRoot(document.getElementById('root'));
const app = <LanguageProvider><App /></LanguageProvider>;

/** Phone browser that has not scanned the PC's QR code (or the code was changed). */
const Unpaired = ({ error }) => <div className="remote-pair">
  <img src="./brand/supercha-logo.png" alt="" />
  <h1>SuperCha Remote</h1>
  <p>Trên máy tính, mở <b>Cài đặt → Điều khiển từ xa</b> rồi quét mã QR bằng camera điện thoại.</p>
  <p className="muted">On the PC, open Settings → Remote control and scan the QR code with this phone.</p>
  {error && <p className="remote-err">{error}</p>}
</div>;

if (!isRemote) root.render(app);
else {
  window.addEventListener('supercha-unpaired', () => root.render(<Unpaired error="Phiên đã hết hạn hoặc mã ghép nối đã bị đổi." />));
  remoteReady().then(({ paired, error }) => root.render(paired ? app : <Unpaired error={error} />));
}
