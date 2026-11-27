import React, { useEffect, useState } from 'react';
import { useLanguage } from '../lib/i18n.jsx';
import { peekResource, readResource, writeResource } from '../lib/resourceCache.js';
const api = window.supercha;
export default function ExtensionsSettings({ tab }) {
  const { language, setLanguage } = useLanguage(); const en = language === 'en';
  const [data,setData] = useState(() => peekResource('extensions') ?? null); const [error,setError] = useState(''); const [busy,setBusy] = useState(false);
  const run = async fn => { setBusy(true); setError(''); try { setData(writeResource('extensions', await fn())); } catch(e) { setError(e.message); } finally { setBusy(false); } };
  useEffect(() => { if (tab === 'general') return; const cached = peekResource('extensions'); if (cached) setData(cached); else run(() => readResource('extensions', () => api.extensions())); }, [tab]);
  if (tab === 'general') return <><h2>{en ? 'Language' : 'Ngôn ngữ'}</h2><select aria-label="Language" value={language} onChange={e => { setError(''); setLanguage(e.target.value).catch(e=>setError(e.message)); }}><option value="vi">Tiếng Việt</option><option value="en">English</option></select>{error && <p role="alert">{error}</p>}</>;
  return <><h2>{tab === 'computer' ? 'Computer use' : 'Plugins & Skills'}</h2>
    {error && <p className="err-box" role="alert">{error}</p>}
    {tab === 'computer' ? <>
      <p>{en ? 'Allow agents to capture the primary screen, click, type, and press keys on Windows through the bundled MCP server. Actions follow the active agent’s permission mode. Enable only for trusted tasks.' : 'Cho agent chụp màn hình chính, nhấp chuột, nhập chữ và bấm phím trên Windows qua MCP tích hợp. Thao tác tuân theo chế độ quyền của agent đang dùng. Chỉ bật cho tác vụ đáng tin cậy.'}</p>
      <label className="toggle-row">{en ? 'Enable computer use' : 'Bật computer use'}<input type="checkbox" className="switch" disabled={busy || !data} checked={!!data?.computerUse} onChange={e => run(() => api.setComputerUse(e.target.checked))} /></label>
    </> : <>
      <p>{en ? 'Install SKILL.md instructions or a JSON plugin containing stdio MCP servers. Enabled extensions apply to all agents on their next message. MCP commands run on this computer: install trusted sources only.' : 'Cài hướng dẫn SKILL.md hoặc plugin JSON chứa MCP server stdio. Tiện ích được bật áp dụng cho mọi agent từ tin nhắn kế tiếp. Lệnh MCP chạy trên máy này: chỉ cài nguồn đáng tin cậy.'}</p>
      <pre>{'{ "mcpServers": { "my_plugin": { "command": "npx", "args": ["-y", "package-name"] } } }'}</pre>
      <button className="btn" disabled={busy} onClick={() => run(() => api.installExtension('plugin'))}>{en ? 'Install plugin JSON' : 'Cài plugin JSON'}</button>{' '}
      <button className="btn" disabled={busy} onClick={() => run(() => api.installExtension('skill'))}>{en ? 'Install SKILL.md' : 'Cài SKILL.md'}</button>
      {['plugins','skills'].map(kind => <section key={kind}><h3>{kind === 'plugins' ? 'Plugins' : 'Skills'}</h3>{!data?.[kind]?.length && <p className="muted">{en ? 'None installed' : 'Chưa cài tiện ích nào'}</p>}{data?.[kind]?.map(item => <div className="toggle-row" key={item.id}><span>{item.name}</span><input aria-label={item.name} type="checkbox" className="switch" disabled={busy} checked={item.enabled} onChange={e => run(() => api.updateExtension(kind,item.id,e.target.checked))} /><button className="btn ghost" disabled={busy} onClick={() => run(() => api.updateExtension(kind,item.id,null))}>{en ? 'Remove' : 'Gỡ'}</button></div>)}</section>)}
    </>}
    <p className="muted">{en ? 'Start a new chat if your CLI caches its MCP connections.' : 'Tạo chat mới nếu CLI lưu kết nối MCP của phiên trước.'}</p>
  </>;
}
