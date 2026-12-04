import React, { useEffect, useState } from 'react';
import Popover from './Popover.jsx';
import { T, useLanguage } from '../lib/i18n.jsx';

/**
 * Title bar: Web remote on/off. When on, any browser on the same Wi-Fi opens the URL shown here
 * and pairs with the 6-digit PIN (electron/services/remoteServer.cjs). Desktop window only.
 */
export default function WebRemoteButton() {
  const api = window.supercha;
  const { language } = useLanguage();
  const en = language === 'en';
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [copied, setCopied] = useState(null);
  const refresh = () => api.remoteGet?.().then(setInfo).catch((e) => setErr(e.message));
  useEffect(() => {
    refresh();
    return api.onRemoteChanged?.(() => refresh());
  }, []);
  if (!api?.remoteGet) return null;
  const on = !!(info?.web && info?.running);
  const toggle = async () => {
    setBusy(true); setErr(null);
    try { setInfo(await api.remoteSet({ web: !on })); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const setPin = async (requirePin) => {
    setBusy(true); setErr(null);
    try { setInfo(await api.remoteSet({ requirePin })); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };
  const copy = async (text) => { try { await navigator.clipboard.writeText(text); setCopied(text); setTimeout(() => setCopied(null), 1500); } catch { /* clipboard blocked */ } };
  const lan = (info?.urls ?? []).filter((u) => u.kind === 'lan');
  const urls = lan.length ? lan : info?.urls ?? [];
  const browsers = info?.clients ?? 0;

  return <Popover align="right" up={false} className="menu-pop webremote-pop" triggerClass={`tb-btn tb-webremote ${on ? 'on live' : ''}`}
    title={en ? 'Web remote: control from a browser on this Wi-Fi' : 'Web remote: điều khiển từ trình duyệt trong cùng Wi-Fi'}
    trigger={<>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2.5" y="4" width="19" height="13" rx="2" /><path d="M8 21h8M12 17v4" /><path d="M9 10.5a4.2 4.2 0 0 1 6 0M10.7 12.6a1.8 1.8 0 0 1 2.6 0" /></svg>
      {on && <span className="wr-dot" />}
    </>}>
    <div className="wr-panel">
      <label className="wr-head">
        <span className="wr-title"><b>Web remote</b><small>{on
          ? <T vi="Đang bật · trình duyệt trong mạng Wi-Fi điều khiển được" en="On · browsers on this Wi-Fi can connect" />
          : <T vi="Đang tắt" en="Off" />}</small></span>
        <span className={`wr-switch ${on ? 'on' : ''}`}>
          <input type="checkbox" checked={on} disabled={busy || !info} onChange={toggle} aria-label="Web remote" />
          <i />
        </span>
      </label>
      {(err || info?.error) && <div className="wr-err">{err || info.error}</div>}
      {on && <>
        <div className="wr-label"><T vi="1. Mở địa chỉ này trên trình duyệt (cùng Wi-Fi)" en="1. Open this address in a browser (same Wi-Fi)" /></div>
        {urls.length ? urls.map((u) => <button key={u.url} className="wr-url" onClick={() => copy(u.url)} title={en ? 'Copy' : 'Sao chép'}>
          <code>{u.url}</code><span>{copied === u.url ? '✓' : (en ? 'Copy' : 'Chép')}</span>
        </button>) : <div className="wr-err"><T vi="Không tìm thấy mạng Wi-Fi/LAN nào." en="No Wi-Fi/LAN network found." /></div>}
        <label className="wr-row">
          <span><T vi="Yêu cầu mã PIN" en="Require a PIN" /></span>
          <span className={`wr-switch sm ${info.requirePin ? 'on' : ''}`}>
            <input type="checkbox" checked={info.requirePin} disabled={busy} onChange={() => setPin(!info.requirePin)} aria-label="PIN" />
            <i />
          </span>
        </label>
        {info.requirePin ? <>
          <div className="wr-label"><T vi="2. Nhập mã PIN" en="2. Enter the PIN" /></div>
          <button className="wr-pin" onClick={() => copy(info.pin)} title={en ? 'Copy' : 'Sao chép'}>{info.pin?.replace(/(\d{3})(\d{3})/, '$1 $2')}</button>
        </> : <div className="wr-warn"><T vi="Không cần PIN: bất kỳ ai trong cùng mạng Wi-Fi mở địa chỉ trên đều điều khiển được agent trên máy này. Chỉ tắt PIN ở mạng nhà tin cậy." en="No PIN: anyone on this Wi-Fi who opens the address can control the agents on this PC. Turn the PIN off on a trusted home network only." /></div>}
        <div className="wr-foot">
          <span>{browsers > 0 ? `● ${browsers} ${en ? 'connected' : 'đang kết nối'}` : <T vi="Chưa có thiết bị nào kết nối" en="No device connected" />}</span>
          <button className="wr-link" disabled={busy} onClick={async () => { setBusy(true); try { setInfo(await api.remoteRotate()); } finally { setBusy(false); } }}>
            {info.requirePin ? <T vi="Đổi PIN & đăng xuất tất cả" en="New PIN & sign all out" /> : <T vi="Đăng xuất tất cả" en="Sign all out" />}
          </button>
        </div>
        <p className="wr-note"><T vi="Lần đầu bật, Windows có thể hỏi tường lửa: chọn cho phép mạng Riêng tư (Private). Kết nối LAN là HTTP thường, chỉ dùng trong mạng tin cậy." en="The first time, Windows may ask about the firewall: allow Private networks. LAN traffic is plain HTTP: use trusted networks only." /></p>
      </>}
    </div>
  </Popover>;
}
