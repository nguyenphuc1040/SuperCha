import SharedGoogleSetup from './SharedGoogleSetup.jsx';
import PipelineSettings from './PipelineSettings.jsx';
import { T, t as translateUi } from "../lib/i18n.jsx";
import React, { useEffect, useMemo, useRef, useState } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { IconRefresh, IconShield, IconGauge, IconTool, IconExternal } from './Icons.jsx';
import { UsageBars } from './ComposerControls.jsx';
import { timeAgo } from '../lib/agents.js';
import ExtensionsSettings from './ExtensionsSettings.jsx';
import { ResizeBox } from './Splitter.jsx';
import { useLanguage } from '../lib/i18n.jsx';
import { THEMES, ACCENTS, FX_LEVELS, TERMINAL_PALETTES, customPalette, isCustomPalette } from '../lib/theme.js';
import { ZOOM_STEPS, getZoom, applyZoom } from '../lib/remoteApi.js';
import Popover from './Popover.jsx';
import { accountName } from './AccountMenu.jsx';

const IconPalette = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3a9 9 0 1 0 0 18c1.1 0 1.8-.8 1.8-1.7 0-.5-.2-.9-.5-1.2-.3-.3-.5-.7-.5-1.2 0-1 .8-1.7 1.8-1.7H17a4 4 0 0 0 4-4c0-4.5-4-8.2-9-8.2z" /><circle cx="7.5" cy="11" r="1" /><circle cx="10" cy="7" r="1" /><circle cx="14.5" cy="7" r="1" /></svg>;

const IconPhone = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="6" y="2.5" width="12" height="19" rx="2.5" /><path d="M11 18.5h2" /></svg>;

/** Phone remote control: turn the LAN server on, show the pairing QR code, sign phones out. */
function RemoteSettings({ en }) {
  const api = window.supercha;
  const [info, setInfo] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [pick, setPick] = useState(0); // which network address the QR code uses
  const [forApp, setForApp] = useState(false); // QR for the Android app instead of the browser
  const [port, setPort] = useState('');
  useEffect(() => {
    api.remoteGet().then((i) => { setInfo(i); setPort(String(i.port)); }).catch((e) => setErr(e.message));
    return api.onRemoteChanged?.(() => api.remoteGet().then(setInfo).catch(() => {}));
  }, []);
  const run = async (fn) => { setBusy(true); setErr(null); try { const i = await fn(); setInfo(i); setPort(String(i.port)); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  if (!info) return <><h2><T vi="Điều khiển từ xa" en="Phone remote" /></h2>{err ? <div className="banner">{err}</div> : <p className="muted">…</p>}</>;
  const url = info.urls[Math.min(pick, info.urls.length - 1)];
  return <>
    <h2><T vi="Điều khiển từ xa bằng điện thoại" en="Control from your phone" /></h2>
    <p className="muted"><T vi="Điện thoại mở SuperCha trong trình duyệt và điều khiển app đang chạy trên máy này: xem chat, gửi lệnh cho agent, dừng, duyệt quyền. Agent vẫn chạy trên máy tính. Điện thoại và máy tính cần cùng mạng Wi-Fi (hoặc cùng mạng Tailscale / VPN nếu ở xa)." en="Your phone opens SuperCha in its browser and controls the app running on this PC: read chats, message agents, stop them, answer permission prompts. Agents still run on this PC. Phone and PC must be on the same Wi-Fi (or the same Tailscale / VPN when away)." /></p>
    <label className="remote-toggle">
      <input type="checkbox" checked={info.enabled} disabled={busy} onChange={(e) => run(() => api.remoteSet({ enabled: e.target.checked }))} />
      <span><T vi="Cho phép điện thoại kết nối" en="Allow phones to connect" /></span>
      {info.running && <span className="remote-live">● <T vi="Đang chạy" en="Running" />{info.clients > 0 && ` · ${info.clients} ${en ? 'connected' : 'đang kết nối'}`}</span>}
    </label>
    <label className="remote-toggle">
      <input type="checkbox" checked={info.web && info.running} disabled={busy} onChange={(e) => run(() => api.remoteSet({ web: e.target.checked }))} />
      <span><T vi="Web remote: cho phép trình duyệt web (laptop, máy tính bảng) trong cùng Wi-Fi" en="Web remote: allow web browsers (laptop, tablet) on the same Wi-Fi" /></span>
      {info.web && info.running && info.requirePin && <span className="remote-live"><T vi="PIN" en="PIN" /> <b className="remote-pin">{info.pin?.replace(/(\d{3})(\d{3})/, '$1 $2')}</b></span>}
    </label>
    {info.web && info.running && <label className="remote-toggle">
      <input type="checkbox" checked={info.requirePin} disabled={busy} onChange={(e) => run(() => api.remoteSet({ requirePin: e.target.checked }))} />
      <span><T vi="Yêu cầu mã PIN khi trình duyệt kết nối" en="Require a PIN when a browser connects" /></span>
    </label>}
    {info.web && info.running && !info.requirePin && <div className="banner"><T vi="Đã tắt PIN: bất kỳ ai trong cùng mạng Wi-Fi đều điều khiển được agent trên máy này. Chỉ dùng ở mạng nhà tin cậy." en="PIN is off: anyone on this Wi-Fi can control the agents on this PC. Use on a trusted home network only." /></div>}
    {info.web && info.running && <p className="muted small"><T vi="Mở địa chỉ Wi-Fi bên dưới trên trình duyệt bất kỳ, rồi nhập mã PIN. Tắt mục này thì trình duyệt bị chặn, app Android vẫn dùng được. Nút Web remote trên thanh tiêu đề bật/tắt nhanh." en="Open the Wi-Fi address below in any browser, then type the PIN. Turning this off blocks browsers; the Android app keeps working. The Web remote button in the title bar toggles it quickly." /></p>}
    {(err || info.error) && <div className="banner">{err || info.error}</div>}
    {info.running && (info.urls.length ? <div className="remote-pair-box">
      <div className="remote-qr-col">
        <div className="remote-seg">
          <button className={!forApp ? 'on' : ''} onClick={() => setForApp(false)}><T vi="Trình duyệt" en="Browser" /></button>
          <button className={forApp ? 'on' : ''} onClick={() => setForApp(true)}><T vi="App Android" en="Android app" /></button>
        </div>
        {(forApp ? url.appQr : url.qr) && <img className="remote-qr" src={forApp ? url.appQr : url.qr} alt="QR" />}
      </div>
      <div className="remote-steps">
        {forApp ? <ol>
          <li><T vi="Cài file SuperCha-Remote.apk lên điện thoại (thư mục release của dự án)." en="Install SuperCha-Remote.apk on the phone (the project's release folder)." /></li>
          <li><T vi="Mở camera, quét mã này, chọn mở bằng SuperCha." en="Open the camera, scan this code, choose to open with SuperCha." /></li>
          <li><T vi="Hoặc mở app và dán link bên dưới." en="Or open the app and paste the link below." /></li>
        </ol> : <ol>
          <li><T vi="Mở camera điện thoại, quét mã QR này." en="Open the phone camera and scan this QR code." /></li>
          <li><T vi="Trình duyệt mở SuperCha, đã ghép nối sẵn." en="SuperCha opens in the browser, already paired." /></li>
          <li><T vi="Chọn “Thêm vào màn hình chính” để dùng như app." en="Choose “Add to Home Screen” to use it like an app." /></li>
        </ol>}
        {info.urls.length > 1 && <select className="remote-addr" value={pick} onChange={(e) => setPick(Number(e.target.value))}>
          {info.urls.map((u, i) => <option key={u.address} value={i}>{u.address} · {u.name}</option>)}
        </select>}
        <code className="remote-url">{forApp ? url.pairUrl : url.url}</code>
        {url.kind === 'tailscale'
          ? <p className="remote-note ok"><T vi="Địa chỉ Tailscale cố định: dùng được ở mọi mạng (4G, Wi-Fi khác) và không đổi khi IP máy tính đổi. Điện thoại cũng cần cài Tailscale, đăng nhập cùng tài khoản." en="Fixed Tailscale address: works on any network (4G, other Wi-Fi) and never changes when the PC's IP does. The phone needs Tailscale too, signed in to the same account." /></p>
          : <p className="remote-note warn"><T vi="Địa chỉ Wi-Fi: chỉ dùng được khi cùng mạng, và đổi khi router cấp IP mới cho máy tính (khi đó phải quét lại mã)." en="Wi-Fi address: works only on the same network, and changes when the router gives the PC a new IP (then scan again)." /></p>}
        <p className="muted small"><T vi="Mã QR chứa khóa ghép nối: chỉ cho người bạn tin quét. Lần đầu bật, Windows có thể hỏi quyền tường lửa: chọn cho phép mạng Riêng tư (Private)." en="The QR code holds the pairing key: only let people you trust scan it. The first time, Windows may ask about the firewall: allow Private networks." /></p>
      </div>
    </div> : <div className="banner"><T vi="Không tìm thấy mạng LAN nào trên máy này." en="No local network found on this PC." /></div>)}
    {info.tailscale?.running ? null : <div className="remote-ts">
      <b><T vi="Kết nối ở mọi nơi, không cần chung mạng" en="Connect from anywhere, no shared network needed" /></b>
      <p className="muted small">{info.tailscale
        ? <T vi="Tailscale đã cài nhưng chưa bật hoặc chưa đăng nhập. Mở Tailscale trên máy tính và đăng nhập, mã QR Tailscale sẽ hiện ở trên." en="Tailscale is installed but not connected. Open it on this PC and sign in; its QR code then appears above." />
        : <T vi="Cài Tailscale (miễn phí) trên máy tính và điện thoại, đăng nhập cùng một tài khoản. Máy tính sẽ có địa chỉ cố định dạng ten-may.ts.net, điện thoại vào được từ 4G hay Wi-Fi bất kỳ, kết nối được mã hóa, và không bao giờ đổi địa chỉ khi IP đổi." en="Install Tailscale (free) on the PC and the phone and sign in with the same account. The PC gets a fixed name like my-pc.ts.net that the phone reaches over 4G or any Wi-Fi, encrypted, and it never changes when the IP does." />}</p>
      {!info.tailscale && <button className="btn ghost sm" onClick={() => api.openExternal('https://tailscale.com/download')}><T vi="Tải Tailscale" en="Get Tailscale" /></button>}
    </div>}
    <h3 className="set-h3"><T vi="Khi khởi động lại máy" en="After a restart" /></h3>
    <label className="remote-toggle">
      <input type="checkbox" checked={!!info.autostart} disabled={busy || !info.autostartAvailable} onChange={(e) => run(() => api.remoteSet({ autostart: e.target.checked }))} />
      <span><T vi="Mở SuperCha (thu nhỏ) khi Windows khởi động" en="Open SuperCha (minimized) when Windows starts" /></span>
    </label>
    <p className="muted small">{info.autostartAvailable
      ? <T vi="Mã ghép nối và cổng được giữ nguyên sau khi tắt máy, nên điện thoại tự kết nối lại ngay khi SuperCha chạy. Máy tính cần bật và không ở chế độ ngủ." en="The pairing key and port survive a restart, so the phone reconnects as soon as SuperCha runs. The PC must be on and not asleep." />
      : <T vi="Tùy chọn này chỉ dùng được trong bản .exe đã build." en="Available in the built .exe only." />}</p>
    <h3 className="set-h3"><T vi="Bảo mật" en="Security" /></h3>
    <div className="remote-row">
      <button className="btn ghost sm" disabled={busy} onClick={() => run(() => api.remoteRotate())}><T vi="Đổi mã ghép nối và PIN (đăng xuất mọi thiết bị)" en="New pairing code and PIN (signs every device out)" /></button>
    </div>
    <div className="remote-row">
      <span><T vi="Cổng" en="Port" /></span>
      <input className="remote-port" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, '').slice(0, 5))} />
      <button className="btn ghost sm" disabled={busy || port === String(info.port)} onClick={() => run(() => api.remoteSet({ port: Number(port) }))}><T vi="Lưu" en="Save" /></button>
    </div>
    <p className="muted small"><T vi="Kết nối trong mạng LAN dùng HTTP thường (không mã hóa). Khi ở ngoài, nên dùng Tailscale thay vì mở cổng ra Internet." en="LAN traffic is plain HTTP (not encrypted). When away, use Tailscale instead of opening the port to the Internet." /></p>
  </>;
}

/** Android app only: the computers saved in the app (MainActivity.java), switch with one tap. */
function PhoneComputers() {
  const list = useMemo(() => { try { return JSON.parse(window.SuperChaAndroid.computers?.() ?? '[]'); } catch { return []; } }, []);
  return <>
    <h3 className="set-h3"><T vi="Máy tính" en="Computers" /></h3>
    <div className="pc-list">
      {list.map((c) => <button key={c.base} className={`pc-item ${c.current ? 'on' : ''}`} disabled={c.current} onClick={() => window.SuperChaAndroid.switchComputer(c.base)}>
        <span className="pc-dot" />
        <span className="pc-info"><b>{c.name}</b><small>{c.base.replace(/\/$/, '')}</small></span>
        {c.current && <span className="pc-on"><T vi="Đang dùng" en="In use" /></span>}
      </button>)}
      <button className="btn ghost sm pc-add" onClick={() => window.SuperChaAndroid.changeComputer()}><T vi="Thêm / quản lý máy tính…" en="Add / manage computers…" /></button>
    </div>
  </>;
}

/** Phone remote only: how large the whole app is drawn on this phone. */
function PhoneZoom() {
  const [z, setZ] = useState(getZoom);
  const pick = (v) => { setZ(v); applyZoom(v); };
  return <>
    <h3 className="set-h3"><T vi="Thu phóng trên điện thoại" en="Zoom on this phone" /></h3>
    <div className="zoom-row">
      <button className="zoom-btn" disabled={z === ZOOM_STEPS[0]} onClick={() => pick(ZOOM_STEPS[ZOOM_STEPS.indexOf(z) - 1])} aria-label="Zoom out">A−</button>
      <div className="zoom-steps">{ZOOM_STEPS.map((v) => <button key={v} className={`zoom-step ${v === z ? 'on' : ''}`} onClick={() => pick(v)}>{v}%</button>)}</div>
      <button className="zoom-btn" disabled={z === ZOOM_STEPS[ZOOM_STEPS.length - 1]} onClick={() => pick(ZOOM_STEPS[ZOOM_STEPS.indexOf(z) + 1])} aria-label="Zoom in">A+</button>
    </div>
  </>;
}

const MAX_CUSTOM = 12;
/** A tiny terminal screen in a palette's colors. */
const TermPreview = ({ p, big }) => <span className={`term-prev ${big ? 'big' : ''}`} style={{ background: p.vars.bg, color: p.vars.text }}>
  <span><b style={{ color: p.accent }}>❯</b> npm run dev</span>
  <span style={{ color: p.vars.muted }}>ready on :5173</span>
  <span><b style={{ color: p.accent }}>$</b><i className="cur" style={{ background: p.accent }} /></span>
</span>;

/** Theme cards (with a small preview) and main-color swatches. */
function AppearanceSettings({ look, onLook, en }) {
  const options = [['system', en ? 'System' : 'Theo hệ thống', null], ...Object.entries(THEMES).map(([id, t]) => [id, en ? t.en : t.vi, t])];
  // Terminal colors the user made and saved, to pick again with one click.
  const customs = (look.termCustom ?? []).filter(isCustomPalette);
  const [draft, setDraft] = useState(null); // { id?, name, bg, text, accent } while creating / editing
  const current = TERMINAL_PALETTES.find((p) => p.id === look.term) ?? customs.map(customPalette).find((p) => p.id === look.term) ?? TERMINAL_PALETTES[0];
  const newDraft = () => ({ name: '', bg: current.vars.bg, text: current.vars.text, accent: current.accent });
  const saveDraft = () => {
    const id = draft.id ?? 'c-' + Math.random().toString(36).slice(2, 10);
    const item = { id, name: draft.name.trim().slice(0, 24) || (en ? `Custom ${customs.length + 1}` : `Màu ${customs.length + 1}`), bg: draft.bg, text: draft.text, accent: draft.accent };
    const list = customs.some((c) => c.id === id) ? customs.map((c) => (c.id === id ? item : c)) : [...customs, item].slice(-MAX_CUSTOM);
    onLook({ termCustom: list, term: id });
    setDraft(null);
  };
  const removeCustom = (id) => onLook({ termCustom: customs.filter((c) => c.id !== id), ...(look.term === id ? { term: 'green' } : {}) });
  const custom = /^#[0-9a-f]{6}$/i.test(look.accent) && !ACCENTS.some((a) => a.id === look.accent);
  return <>
    <h2><T vi="Giao diện" en="Appearance" /></h2>
    {window.supercha?.remote && <PhoneZoom />}
    {window.SuperChaAndroid && <PhoneComputers />}
    <h3 className="set-h3"><T vi="Chủ đề màu" en="Theme" /></h3>
    <div className="theme-grid">
      {options.map(([id, label, t]) => {
        const v = (t ?? THEMES.dark).vars;
        const light = THEMES.light.vars;
        return <button key={id} className={`theme-card ${look.theme === id ? 'on' : ''}`} onClick={() => onLook({ theme: id })}>
          <span className="theme-prev" style={t ? { background: v.bg } : { background: `linear-gradient(135deg, ${v.bg} 50%, ${light.bg} 50%)` }}>
            <span className="tp-side" style={{ background: t ? v.side : `linear-gradient(135deg, ${v.side} 50%, ${light.side} 50%)` }} />
            <span className="tp-bubble" style={{ background: t ? v.surface : light.surface }} />
            <span className="tp-line" style={{ background: t ? v.muted : light.muted }} />
            <span className="tp-dot" />
          </span>
          <span className="theme-name">{label}</span>
        </button>;
      })}
    </div>
    {look.theme === 'terminal' && <>
      <h3 className="set-h3"><T vi="Màu terminal" en="Terminal colors" /></h3>
      <p className="muted"><T vi="Màu chữ và nền của theme Terminal. Màu chủ đạo bên dưới vẫn đổi các điểm nhấn; để “Mặc định” thì điểm nhấn đi theo màu terminal." en="Text and background colors of the Terminal theme. The main color below still sets highlights; on “Default” they follow the terminal colors." /></p>
      <div className="term-grid">
        {[...TERMINAL_PALETTES, ...customs.map(customPalette)].map((p) => <div key={p.id} className={`term-card ${(look.term ?? 'green') === p.id ? 'on' : ''}`} role="button" tabIndex={0}
          onClick={() => onLook({ term: p.id })} onKeyDown={(e) => { if (e.key === 'Enter') onLook({ term: p.id }); }}>
          <TermPreview p={p} />
          <span className="term-name">{en ? p.en : p.vi}{p.custom && <span className="term-actions">
            <button className="term-act" title={en ? 'Edit' : 'Sửa'} onClick={(e) => { e.stopPropagation(); setDraft({ ...customs.find((c) => c.id === p.id) }); }}>✎</button>
            <button className="term-act danger" title={en ? 'Remove' : 'Xóa'} onClick={(e) => { e.stopPropagation(); removeCustom(p.id); }}>✕</button>
          </span>}</span>
        </div>)}
        {!draft && customs.length < MAX_CUSTOM && <button className="term-card term-add" onClick={() => setDraft(newDraft())}>
          <span className="term-add-ic">+</span><span><T vi="Thêm màu" en="Add colors" /></span>
        </button>}
      </div>
      {draft && <div className="term-editor">
        <TermPreview p={customPalette({ ...draft, id: draft.id ?? 'c-preview' })} big />
        <div className="term-fields">
          <label className="term-field term-field-name"><span><T vi="Tên" en="Name" /></span>
            <input value={draft.name} maxLength={24} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder={en ? 'My colors' : 'Màu của tôi'} autoFocus /></label>
          {[['bg', 'Nền', 'Background'], ['text', 'Chữ', 'Text'], ['accent', 'Điểm nhấn', 'Highlight']].map(([k, vi, enL]) => <label key={k} className="term-field">
            <span>{en ? enL : vi}</span>
            <span className="term-color"><input type="color" value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /><code>{draft[k]}</code></span>
          </label>)}
          <div className="term-editor-actions">
            <button className="btn ghost sm" onClick={() => setDraft(null)}><T vi="Hủy" en="Cancel" /></button>
            <button className="btn primary sm" onClick={saveDraft}><T vi="Lưu và dùng" en="Save and use" /></button>
          </div>
        </div>
      </div>}
    </>}
    <h3 className="set-h3"><T vi="Màu chủ đạo" en="Main color" /></h3>
    <p className="muted"><T vi="Dùng cho nút gửi, công tắc, liên kết và các điểm nhấn." en="Used for the send button, switches, links and highlights." /></p>
    <div className="accent-row">
      {ACCENTS.map((a) => <button key={a.id} className={`accent-swatch ${look.accent === a.id ? 'on' : ''}`} title={en ? a.en : a.vi} onClick={() => onLook({ accent: a.id })}
        style={{ background: a.id === 'default' ? `linear-gradient(135deg, ${a.accent} 50%, ${a.blue} 50%)` : a.id }} />)}
      <label className={`accent-swatch custom ${custom ? 'on' : ''}`} title={en ? 'Custom color' : 'Màu tuỳ chọn'} style={custom ? { background: look.accent } : undefined}>
        <input type="color" value={custom ? look.accent : '#4c8bf5'} onChange={(e) => onLook({ accent: e.target.value })} />
        {!custom && '+'}
      </label>
    </div>

    <h3 className="set-h3"><T vi="Hiệu ứng giao diện" en="UI effects" /></h3>
    <div className="fx-row">
      {FX_LEVELS.map((f) => <button key={f.id} className={`fx-opt fx-opt-${f.id} ${(look.fx ?? 'full') === f.id ? 'on' : ''}`} onClick={() => onLook({ fx: f.id })}>
        <span className="fx-opt-prev" aria-hidden="true"><i /></span>{en ? f.en : f.vi}
      </button>)}
    </div>
    <p className="muted small fx-note"><T vi="Viền cầu vồng quanh ô nhập và sóng hạt khi agent làm việc, tin nhắn và menu hiện ra mượt, nút bấm có phản hồi. Hệ điều hành bật “giảm chuyển động” thì hiệu ứng tự tắt." en="A rainbow ring around the composer and a particle wave while an agent works, smooth messages and menus, responsive buttons. They turn off automatically when the OS asks for reduced motion." /></p>
  </>;
}
import { peekResource, readResource, writeResource, invalidateResource } from '../lib/resourceCache.js';
const api = window.supercha;
/** Live log of an install / update / login run inside the app, with an input for codes. */
function CliTask({ task, onClose }) {
  const [input, setInput] = useState('');
  const logRef = useRef(null);
  useEffect(() => { logRef.current?.scrollTo(0, logRef.current.scrollHeight); }, [task.log.length]);
  const ok = task.done && task.code === 0;
  const send = async () => { if (!input.trim()) return; await api.cliTaskInput(task.id, input.trim()); setInput(''); };
  return (
    <div className={`cli-task ${task.done ? (ok ? 'ok' : 'bad') : 'running'}`}>
      <div className="cli-task-head">
        {!task.done && <span className="spinner" />}
        <b>{translateUi(task.label)}</b>
        <span className="muted small">
          {!task.done ? <T vi="đang chạy…" en="running…" /> : ok ? <T vi="xong" en="done" /> : <><T vi="lỗi, mã thoát" en="failed, exit code" /> {task.code}</>}
        </span>
        <span className="grow" />
        {task.url && <button className="btn ghost sm" onClick={() => api.openExternal(task.url)}><IconExternal size={13} /> <T vi="Mở trang đăng nhập" en="Open sign-in page" /></button>}
        {!task.done
          ? <button className="btn ghost sm" onClick={() => api.cliTaskCancel(task.id)}><T vi="Hủy" en="Cancel" /></button>
          : <button className="icon-btn tiny" onClick={onClose} title="Đóng">✕</button>}
      </div>
      <ResizeBox as="pre" max={220} className="cli-log" innerRef={logRef}>
        {task.log.length === 0 && <span className="muted">{task.command}</span>}
        {task.log.map((l, i) => <div key={i} className={`cli-log-${l.stream}`}>{l.line}</div>)}
      </ResizeBox>
      {!task.done && (
        <div className="cli-input">
          <input value={input} onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') send(); }}
            placeholder={translateUi('Dán mã từ trang đăng nhập, hoặc trả lời câu hỏi (Enter để gửi)')} />
          <button className="btn ghost sm" onClick={send} disabled={!input.trim()}><T vi="Gửi" en="Send" /></button>
        </div>
      )}
    </div>
  );
}

/** One account of a CLI: who is signed in, and its sign-in / use / rename / remove actions. */
function AccountRow({ agent, acc, active, defaultStatus, tick, busy, run, onData, en }) {
  const key = `cli-status:${agent.name}@${acc.id}`;
  const isDefault = acc.id === 'default';
  const [st, setSt] = useState(() => (isDefault ? defaultStatus : peekResource(key)) ?? null);
  const [checking, setChecking] = useState(false);
  const [editing, setEditing] = useState(false);
  const [label, setLabel] = useState(acc.label ?? '');
  const [err, setErr] = useState(null);
  const check = async (refresh = true) => {
    setChecking(true);
    try { setSt(await readResource(key, () => api.cliStatus(agent.name, acc.id), refresh)); } catch (e) { setSt({ error: e.message }); }
    setChecking(false);
  };
  useEffect(() => { if (isDefault && defaultStatus) setSt(defaultStatus); }, [defaultStatus]);
  useEffect(() => { if (!isDefault && !peekResource(key)) check(false); }, []);
  useEffect(() => { if (tick) check(); }, [tick]);
  const act = async (fn) => { setErr(null); try { onData(await fn()); } catch (e) { setErr(e.message); } };
  const signedIn = st ? !!st.loggedIn : !!acc.signedIn;
  const email = st?.email ?? acc.email;
  const name = acc.label || email || (isDefault ? (en ? 'Main account' : 'Tài khoản chính') : (en ? 'Account' : 'Tài khoản'));
  const removeIt = () => {
    const msg = en
      ? `Remove "${name}" from SuperCha?\nIts separate config folder (sign-in, session history) is deleted. Your ${agent.label} account itself is not affected.`
      : `Xoá "${name}" khỏi SuperCha?\nThư mục cấu hình riêng của tài khoản này (đăng nhập, lịch sử phiên) sẽ bị xoá. Bản thân tài khoản ${agent.label} của bạn không bị ảnh hưởng.`;
    if (window.confirm(msg)) act(() => api.removeAccount(agent.name, acc.id));
  };
  return <div className={`acct-row ${active ? 'on' : ''}`}>
    <span className={`acct-avatar ${signedIn ? '' : 'off'}`}>{(name || '?').slice(0, 1).toUpperCase()}</span>
    <div className="acct-info">
      {editing
        ? <form className="acct-rename" onSubmit={(e) => { e.preventDefault(); setEditing(false); act(() => api.renameAccount(agent.name, acc.id, label)); }}>
            <input autoFocus value={label} maxLength={40} placeholder={en ? 'Name, e.g. Work' : 'Tên, vd: Công việc'} onChange={(e) => setLabel(e.target.value)} onBlur={() => setEditing(false)} />
          </form>
        : <div className="acct-name">{name}{active && <span className="acct-badge">{en ? 'In use' : 'Đang dùng'}</span>}{isDefault && <span className="acct-tag">{en ? 'CLI default' : 'Mặc định của CLI'}</span>}</div>}
      <div className="acct-sub">
        <span className={`dot-state ${checking && !st ? 'checking' : signedIn ? 'ok' : 'nologin'}`} />
        {checking && !st ? (en ? 'Checking…' : 'Đang kiểm tra…') : signedIn ? [acc.label && email, translateUi(st?.detail ?? acc.detail)].filter(Boolean).join(' · ') || (en ? 'Signed in' : 'Đã đăng nhập') : (en ? 'Not signed in' : 'Chưa đăng nhập')}
      </div>
      {err && <div className="u-err">{err}</div>}
    </div>
    <div className="acct-actions">
      {!signedIn && <button className="btn primary sm" disabled={busy} onClick={() => run('login', acc.id)}>{en ? 'Sign in' : 'Đăng nhập'}</button>}
      {signedIn && !active && <button className="btn ghost sm" onClick={() => act(() => api.setActiveAccount(agent.name, acc.id))}>{en ? 'Use' : 'Dùng'}</button>}
      {signedIn && <button className="btn ghost sm" disabled={busy} onClick={() => {
        const who = email && email !== name ? `${name} (${email})` : name;
        const msg = en ? `Sign out of ${who} in ${agent.label}?\nChats in SuperCha are kept; you can sign in again any time.` : `Đăng xuất ${who} khỏi ${agent.label}?\nCác cuộc trò chuyện trong SuperCha vẫn được giữ; bạn có thể đăng nhập lại bất cứ lúc nào.`;
        if (window.confirm(msg)) run('logout', acc.id);
      }}>{en ? 'Sign out' : 'Đăng xuất'}</button>}
      <Popover title={en ? 'More' : 'Thêm'} className="menu-pop" up={false} triggerClass="icon-btn" trigger={<span>⋯</span>}>
        {(close) => <>
          <button className="pop-item" onClick={() => { close(); setLabel(acc.label ?? ''); setEditing(true); }}><span className="pi"><span>{en ? 'Rename' : 'Đổi tên'}</span></span></button>
          {signedIn && <button className="pop-item" disabled={busy} onClick={() => { close(); run('login', acc.id); }}><span className="pi"><span>{en ? 'Sign in again' : 'Đăng nhập lại'}</span></span></button>}
          <button className="pop-item" onClick={() => { close(); check(); }}><span className="pi"><span>{en ? 'Check again' : 'Kiểm tra lại'}</span></span></button>
          {!isDefault && <button className="pop-item danger" onClick={() => { close(); removeIt(); }}><span className="pi"><span>{en ? 'Remove from SuperCha' : 'Xoá khỏi SuperCha'}</span></span></button>}
        </>}
      </Popover>
    </div>
  </div>;
}

/** Claude Code / Codex: list of accounts (each with its own config folder) + add form. */
function AccountsPanel({ agent, data, onData, defaultStatus, tick, busy, run }) {
  const { language } = useLanguage();
  const en = language === 'en';
  const [adding, setAdding] = useState(false);
  const [label, setLabel] = useState('');
  const [err, setErr] = useState(null);
  const add = async (e) => {
    e.preventDefault();
    setErr(null);
    try {
      const r = await api.addAccount(agent.name, label);
      const { added, ...rest } = r;
      onData(rest);
      setAdding(false); setLabel('');
      run('login', added.id); // straight to the CLI's own sign-in for the new folder
    } catch (e2) { setErr(e2.message); }
  };
  return <div className="acct-panel">
    <div className="acct-head">
      <span className="cli-account-label">{en ? 'Accounts' : 'Tài khoản'}</span>
      <span className="grow" />
      {!adding && <button className="btn ghost sm" disabled={busy} onClick={() => setAdding(true)}>+ {en ? 'Add account' : 'Thêm tài khoản'}</button>}
    </div>
    {(data?.accounts ?? []).map((a) => <AccountRow key={a.id} agent={agent} acc={a} active={data.active === a.id} defaultStatus={defaultStatus} tick={tick} busy={busy} run={run} onData={onData} en={en} />)}
    {adding && <form className="acct-add" onSubmit={add}>
      <input autoFocus value={label} maxLength={40} placeholder={en ? 'Name for this account, e.g. Work' : 'Đặt tên cho tài khoản, vd: Công việc'} onChange={(e) => setLabel(e.target.value)} />
      <button className="btn primary sm" disabled={!label.trim()}>{en ? 'Create & sign in' : 'Tạo & đăng nhập'}</button>
      <button type="button" className="btn ghost sm" onClick={() => { setAdding(false); setErr(null); }}>{en ? 'Cancel' : 'Huỷ'}</button>
    </form>}
    {err && <div className="u-err">{err}</div>}
    <p className="muted small acct-note">
      {en
        ? <>Each account signs in through {agent.label} itself and keeps its own config folder. Pick the account per chat in the message box; chats on different accounts can run at the same time. Use only your own accounts. SuperCha never switches accounts by itself when usage runs out.</>
        : <>Mỗi tài khoản đăng nhập bằng chính {agent.label} và có thư mục cấu hình riêng. Chọn tài khoản cho từng cuộc trò chuyện ở ô nhập tin; các cuộc trò chuyện dùng tài khoản khác nhau có thể chạy cùng lúc. Chỉ dùng tài khoản của chính bạn. SuperCha không tự đổi tài khoản khi hết hạn mức.</>}
      {agent.name === 'codex' && (en ? ' OpenAI limits how many paid ChatGPT accounts one device can use.' : ' OpenAI giới hạn số tài khoản ChatGPT trả phí dùng trên một máy.')}
      {agent.name === 'claude' && (en ? ' A new account starts without your ~/.claude settings, skills and plugins.' : ' Tài khoản mới không có sẵn cài đặt, skill và plugin trong ~/.claude.')}
    </p>
  </div>;
}

function CliCard({ agent, onChanged, accounts, onAccounts }) {
  const key = 'cli-status:' + agent.name;
  const multi = !!accounts; // Claude Code and Codex: several accounts, one config folder each
  const [tick, setTick] = useState(0); // bumps when a sign-in task ends so account rows re-check
  const [st, setSt] = useState(() => peekResource(key) ?? null);
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(() => peekResource('cli-task:' + agent.name) ?? null);
  const [note, setNote] = useState(null);
  const [toggling, setToggling] = useState(false);

  const check = async (refresh = true) => {
    setBusy(true);
    try {
      const s = await readResource(key, () => api.cliStatus(agent.name, 'default'), refresh);
      setSt(s);
      if (s.task && !peekResource('cli-task:' + agent.name)) setTask(s.task); // a task started before this window was opened
    } catch (e) { setSt({ error: e.message }); }
    setBusy(false);
  };
  useEffect(() => { if (agent.enabled !== false && !peekResource(key)) check(false); }, [agent.enabled]);
  // Live task output; re-check status when the task ends (install / login just changed it).
  useEffect(() => api.onCliTask((t) => {
    if (t.agent !== agent.name) return;
    writeResource('cli-task:' + agent.name, t); setTask(t);
    if (t.done) { check(); onChanged(agent.name); setTick(x => x + 1); }
  }), []);

  const run = async (action, account) => {
    setNote(null);
    try {
      const r = await api.cliAction(agent.name, action, account);
      if (r.opened) setNote(translateUi('Đã mở trang tải về trong trình duyệt. Cài xong bấm ↻ để kiểm tra lại.'));
      else { writeResource('cli-task:' + agent.name, r); setTask(r); }
    } catch (e) { setNote(e.message); }
  };

  const s = agent.setup ?? {};
  const installed = st?.installed;
  const running = task && !task.done;
  const anySignedIn = st?.loggedIn || (multi && accounts.accounts.some(a => a.signedIn));
  const state = agent.enabled === false ? 'disabled' : !st ? 'checking' : !installed ? 'missing' : anySignedIn ? 'ok' : 'nologin';
  const stateText = { checking: 'Đang kiểm tra…', missing: 'Chưa cài', nologin: 'Chưa đăng nhập', ok: 'Đã kết nối', disabled: 'Đã tắt trong app' }[state];

  return (
    <div className="cli-card">
      <div className="cli-head">
        <AgentAvatar agent={agent.name} size={34} />
        <div className="cli-title">
          <div className="cli-name">{agent.label}{st?.version && <span className="cli-ver">v{st.version}</span>}</div>
          <div className="cli-sub"><span className={`dot-state ${state}`} />{translateUi(stateText)}</div>
        </div>
        <label className="cli-enable"><span><T vi="Bật CLI" en="Enable CLI" /></span><input type="checkbox" className="switch" role="switch" aria-label={agent.label} checked={agent.enabled !== false} disabled={toggling} onChange={async e => {
          const enabled = e.target.checked; setToggling(true); setNote(null);
          try { await api.setCliEnabled(agent.name, enabled); invalidateResource(key); await onChanged(agent.name); } catch (e) { setNote(e.message); } finally { setToggling(false); }
        }} /></label>
        <button disabled={agent.enabled === false} className={`icon-btn ${busy ? 'spin' : ''}`} title={translateUi('Kiểm tra lại')} onClick={async () => { await check(); onChanged(agent.name); }}><IconRefresh size={16} /></button>
      </div>

      {multi && agent.enabled !== false && installed && <AccountsPanel agent={agent} data={accounts} onData={onAccounts} defaultStatus={st} tick={tick} busy={running} run={run} />}
      {!multi && agent.enabled !== false && st?.loggedIn && (
        <div className="cli-account">
          <span className="cli-account-label"><T vi="Tài khoản" en="Account" /></span>
          <span className="cli-account-name">{translateUi(st.account)}</span>
          {st.detail && <span className="muted small">{translateUi(st.detail)}</span>}
        </div>
      )}
      {state === 'nologin' && st?.error && <div className="cli-warn">{st.error}</div>}

      {agent.enabled !== false && state !== 'checking' && !running && (
        <div className="cli-actions">
          {!installed && s.install && <button className="btn primary sm" onClick={() => run('install')}>{s.install.url && <IconExternal size={14} />}{translateUi(s.install.label)}</button>}
          {!multi && installed && !st?.loggedIn && s.login && <button className="btn primary sm" onClick={() => run('login')}>{translateUi(s.login.label)}</button>}
          {!multi && installed && st?.loggedIn && s.login && <button className="btn ghost sm" onClick={() => run('login')}><T vi="Đổi tài khoản" en="Switch account" /></button>}
          {installed && s.update && <button className="btn ghost sm" onClick={() => run('update')}>{translateUi(s.update.label)}</button>}
          {!multi && installed && st?.loggedIn && s.logout && <button className="btn ghost sm" onClick={() => run('logout')}>{translateUi(s.logout.label)}</button>}
        </div>
      )}
      {agent.enabled === false && <p className="muted small"><T vi="Đã tắt: không chạy tác vụ mới hoặc tự kiểm tra CLI. Tác vụ đang chạy vẫn tiếp tục; bấm Dừng trong chat để hủy." en="Disabled: no new tasks or automatic CLI checks. Existing tasks continue; use Stop in chat to cancel." /></p>}
      {task && <CliTask task={task} onClose={() => { writeResource('cli-task:' + agent.name, null); setTask(null); }} />}
      {note && <div className="cli-note">{note}</div>}
    </div>
  );
}
const IconChat = () => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12z" /></svg>;
export default function SettingsModal({
  projects = [],
  currentProjectId,
  tab,
  setTab,
  onClose,
  agents,
  onAgentsChanged,
  policy,
  onPolicy,
  quota,
  onRefreshQuota,
  busySend = 'queue',
  accountsData,
  onAccountsData,
  look = { theme: 'dark', accent: 'default', fx: 'full', term: 'green' },
  onLook,
  onBusySend
}) {
  const [scrolled, setScrolled] = useState(false); // frosted bar behind the close button once content scrolls
  const [busy, setBusy] = useState({});
  const [err, setErr] = useState({});
  useEffect(() => {
    const esc = e => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  // Phones: the tabs are one sideways strip, so bring the open tab into view.
  useEffect(() => {
    document.querySelector('.settings-nav .nav-item.on')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [tab]);
  const refresh = async (name, agentName = name, account) => {
    setBusy(b => ({
      ...b,
      [name]: true
    }));
    setErr(e => ({
      ...e,
      [name]: null
    }));
    try {
      await onRefreshQuota(agentName, account);
    } catch (e) {
      setErr(x => ({
        ...x,
        [name]: e.message
      }));
    }
    setBusy(b => ({
      ...b,
      [name]: false
    }));
  };
  const {
    language
  } = useLanguage();
  const en = language === 'en';
  const NAV = [['google', 'Đăng nhập Google', <IconTool size={16} />], ['pipelines', 'Pipeline & MCP', <IconTool size={16} />], ['general', en ? 'Language' : translateUi("Ng\xF4n ng\u1EEF"), <IconTool size={16} />], ['appearance', en ? 'Appearance' : 'Giao diện', <IconPalette />], ['chat', en ? 'Chat' : 'Trò chuyện', <IconChat />], ['extensions', 'Plugins & Skills', <IconTool size={16} />], ['computer', 'Computer use', <IconTool size={16} />], ['cli', translateUi("K\u1EBFt n\u1ED1i CLI"), <IconTool size={16} />], ['permissions', translateUi("Quy\u1EC1n"), <IconShield size={16} />], ['usage', translateUi("H\u1EA1n m\u1EE9c"), <IconGauge size={16} />], ...(window.supercha?.remote ? [] : [['remote', en ? 'Phone remote' : 'Điều khiển từ xa', <IconPhone />]])];
  return <div className="modal-backdrop" onMouseDown={e => {
    if (e.target === e.currentTarget) onClose();
  }}>
      <div className={`settings ${scrolled ? 'scrolled' : ''}`}>
        <div className="settings-topbar" aria-hidden="true" />
        {/* Outside the scrolling body: stays in the corner while the content scrolls. */}
        <button className="settings-close icon-btn" onClick={onClose} title={translateUi("\u0110\xF3ng (Esc)")}>✕</button>
        <nav className="settings-nav">
          <div className="settings-h"><T vi="Cài đặt" en="Settings" /></div>
          {NAV.map(([k, l, ic]) => <button key={k} className={`nav-item ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{translateUi(ic)}{translateUi(l)}</button>)}
        </nav>
        <section className="settings-body" onScroll={e => setScrolled(e.currentTarget.scrollTop > 4)}>

          {['general', 'extensions', 'computer'].includes(tab) && <ExtensionsSettings tab={tab} />}
          {tab === 'google' && <div className="pipeline-settings"><h2>Google dùng chung</h2><SharedGoogleSetup /></div>}
          {tab === 'pipelines' && <PipelineSettings projects={projects} currentProjectId={currentProjectId} agents={agents} />}
          {tab === 'appearance' && <AppearanceSettings look={look} onLook={onLook} en={en} />}
          {tab === 'remote' && <RemoteSettings en={en} />}
          {tab === 'chat' && <>
              <h2><T vi="Trò chuyện" en="Chat" /></h2>
              <p className="muted"><T vi="Khi agent đang trả lời mà bạn gửi thêm tin nhắn:" en="When you send a message while the agent is still answering:" /></p>
              <div className="choice-list">
                {[
                  ['queue', <T vi="Đưa vào hàng đợi" en="Add to queue" />, <T vi="Tin nhắn chờ agent trả lời xong rồi mới gửi, theo đúng thứ tự. Bạn có thể bỏ tin đang chờ; bấm Dừng sẽ xoá cả hàng đợi." en="The message waits until the agent finishes, then sends in order. You can remove waiting messages; Stop also clears the queue." />],
                  ['interrupt', <T vi="Gửi ngay lập tức" en="Send immediately" />, <T vi="Dừng câu trả lời hiện tại và gửi tin nhắn mới luôn. Phần agent đã làm vẫn được giữ lại." en="Stops the current answer and sends the new message right away. Work already done is kept." />],
                ].map(([v, label, desc]) => <label key={v} className={`choice-row ${busySend === v ? 'on' : ''}`}>
                    <input type="radio" name="busySend" checked={busySend === v} onChange={() => onBusySend?.(v)} />
                    <span><b>{label}</b><span className="muted">{desc}</span></span>
                  </label>)}
              </div>
            </>}
          {tab === 'cli' && <>
              <h2><T vi="Kết nối CLI" en="CLI connections" /></h2>
              <p className="muted"><T vi="SuperCha dùng chính các CLI đã cài trên máy và tài khoản bạn đã đăng nhập trong đó. Cài đặt, cập nhật và đăng nhập chạy ngay tại đây; đăng nhập sẽ mở trình duyệt để bạn xác nhận." en="SuperCha uses your installed CLIs and their signed-in accounts. Install, update and sign-in run right here; sign-in opens your browser to confirm." /></p>
              <div className="cli-list">
                {agents.map(a => <CliCard key={a.name} agent={a} onChanged={onAgentsChanged} accounts={accountsData?.[a.name]} onAccounts={onAccountsData} />)}
              </div>
            </>}

          {tab === 'permissions' && <>
              <h2><T vi="Quyền" en="Permissions" /></h2>
              <p className="muted"><T vi='Áp dụng cho mọi cuộc trò chuyện khi chế độ là "Hỏi trước". Lệnh nguy hiểm (xóa, git push, --force…) luôn hỏi lại.' en="Applies to all chats in Ask first mode. Dangerous commands (delete, git push, --force…) require approval." /></p>
              <label className="toggle-row">
                <span><b><T vi="Luôn cho phép sửa file" en="Always allow file edits" /></b><span className="muted"><T vi="Không hiện popup khi agent sửa hoặc tạo file" en="Allow agents to edit or create files without a prompt" /></span></span>
                <input type="checkbox" className="switch" checked={!!policy.autoAllowEdits} onChange={e => onPolicy({
              autoAllowEdits: e.target.checked
            })} />
              </label>
              <label className="toggle-row">
                <span><b><T vi="Luôn cho phép lệnh an toàn" en="Always allow safe commands" /></b><span className="muted"><T vi="Lệnh shell không nằm trong danh sách nguy hiểm sẽ chạy luôn" en="Run commands outside the dangerous list automatically" /></span></span>
                <input type="checkbox" className="switch" checked={!!policy.autoAllowExec} onChange={e => onPolicy({
              autoAllowExec: e.target.checked
            })} />
              </label>
              <div className="note-box"><T vi="Antigravity tự sửa file không hỏi trong các thư mục nằm trong" en="Antigravity automatically edits files in folders listed in" /><code>trustedWorkspaces</code><T vi="của" en="in" /><code>~/.gemini/antigravity-cli/settings.json</code>.
              </div>
            </>}

          {tab === 'usage' && <>
              <h2><T vi="Hạn mức" en="Usage" /></h2>
              <p className="muted"><T vi="Phần trăm là mức đã dùng trong từng khung thời gian." en="Percentages show usage within each time window." /></p>
              {agents.filter(a => a.hasQuota && a.path && a.enabled !== false).flatMap(a => {
                // One card per account when the CLI has several (quota is per account).
                const accs = accountsData?.[a.name]?.accounts;
                return accs?.length > 1 ? accs.map(acc => ({ a, acc, k: acc.id === 'default' ? a.name : a.name + '@' + acc.id })) : [{ a, acc: null, k: a.name }];
              }).map(({ a, acc, k }) => <div key={k} className="usage-card">
                  <div className="u-head">
                    <AgentAvatar agent={a.name} size={18} />
                    <span>{translateUi(a.label)}</span>{acc && <span className="msg-account">{accountName(acc)}</span>}
                    {quota[k] && <span className="muted small"><T vi="cập nhật" en="updated" />{timeAgo(quota[k].checkedAt)}</span>}
                    <span className="grow" />
                    <button className={`btn ghost sm ${busy[k] ? 'spin' : ''}`} onClick={() => refresh(k, a.name, acc?.id)}><IconRefresh size={13} /><T vi="Kiểm tra ngay" en="Check now" /></button>
                  </div>
                  {a.name === 'claude' && <div className="muted small"><T vi={'Claude CLI không có lệnh xem hạn mức riêng: "Kiểm tra ngay" gửi 1 tin nhắn rất nhỏ tới Haiku. Hạn mức cũng tự cập nhật sau mỗi lần chat.'} en={'Claude CLI has no usage command: "Check now" sends one tiny message to Haiku. Usage also updates after every chat.'} /></div>}
                  {err[k] && <div className="u-err">{translateUi(err[k])}</div>}
                  {quota[k] ? <UsageBars quota={quota[k]} /> : <div className="u-empty"><T vi="Chưa có dữ liệu." en="No data yet." /></div>}
                </div>)}
            </>}
        </section>
      </div>
    </div>;
}