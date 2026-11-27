import { T, t as translateUi, isEn, locale } from "../lib/i18n.jsx";
import React, { useMemo, useState } from 'react';
import Popover from './Popover.jsx';
import AgentAvatar from './AgentAvatar.jsx';
import { IconCheck, IconChevron, IconRefresh, IconSearch } from './Icons.jsx';
import { agentMeta } from '../lib/agents.js';
export const EFFORT_LABEL = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra'
};
const EFFORT_DESC = {
  low: translateUi("Nhanh nh\u1EA5t, \xEDt suy ngh\u0129"),
  medium: translateUi("C\xE2n b\u1EB1ng"),
  high: translateUi("Suy ngh\u0129 k\u1EF9 h\u01A1n"),
  xhigh: translateUi("R\u1EA5t k\u1EF9, ch\u1EADm h\u01A1n"),
  max: translateUi("T\u1ED1i \u0111a, t\u1ED1n h\u1EA1n m\u1EE9c nh\u1EA5t"),
  ultra: translateUi("Cao nh\u1EA5t, r\u1EA5t ch\u1EADm v\u00E0 t\u1ED1n h\u1EA1n m\u1EE9c")
};
export const MODES = [['ask', translateUi("H\u1ECFi tr\u01B0\u1EDBc"), translateUi("H\u1ECFi tr\u01B0\u1EDBc khi s\u1EEDa file ho\u1EB7c ch\u1EA1y l\u1EC7nh")], ['edits', translateUi("T\u1EF1 s\u1EEDa file"), translateUi("T\u1EF1 duy\u1EC7t s\u1EEDa file, v\u1EABn h\u1ECFi tr\u01B0\u1EDBc khi ch\u1EA1y l\u1EC7nh")], ['full', 'Auto', translateUi("T\u1EF1 \u0111\u1ED9ng ho\xE0n to\xE0n, kh\xF4ng h\u1ECFi g\xEC")]];

// ------------------------------------------------------------ model menu
export function ModelMenu({
  agents,
  models,
  agent,
  model,
  onChange,
  onOpenSettings,
  onModelsUpdate
}) {
  const [q, setQ] = useState('');
  const [expanded, setExpanded] = useState(null);
  const [adding, setAdding] = useState(null); // agent whose "other model" input is open
  const [customName, setCustomName] = useState('');
  const [customError, setCustomError] = useState(null);
  const current = models[agent]?.find(m => m.id === model);
  const label = current?.name && current.id ? current.name : `${agentMeta(agent).name}`;
  const total = agents.reduce((n, a) => n + (models[a.name]?.length ?? 0), 0);
  return <Popover title={translateUi("Ch\u1ECDn model")} className="menu-pop model-pop" trigger={<><AgentAvatar agent={agent} size={14} /><span>{translateUi(label)}</span></>}>
      {close => <>
          {total > 0 && <div className="pop-search"><IconSearch size={14} /><input autoFocus placeholder={translateUi("T\xECm model\u2026")} value={q} onChange={e => setQ(e.target.value)} /></div>}
          <div className="pop-scroll">
            {agents.map(a => {
          const list = (models[a.name] ?? []).filter(m => !q || m.name.toLowerCase().includes(q.toLowerCase()) || m.id.toLowerCase().includes(q.toLowerCase()));
          const connected = !!a.path && a.enabled !== false;
          const isOpen = q || expanded === a.name || expanded == null && a.name === agent;
          return <div key={a.name} className="pop-group">
                  <button className="pop-group-head" onClick={() => setExpanded(isOpen && !q ? '' : a.name)}>
                    <AgentAvatar agent={a.name} size={16} />
                    <span>{translateUi(a.label)}</span>
                    {!connected && <span className="pill-mini">{a.enabled === false ? <T vi="đã tắt" en="disabled" /> : <T vi="chưa kết nối" en="disconnected" />}</span>}
                    <IconChevron size={13} className={`chev ${isOpen ? 'down' : ''}`} />
                  </button>
                  {isOpen && !connected && <button className="pop-item muted" onClick={() => {
              close();
              onOpenSettings('cli');
            }}><T vi="Kết nối" en="Connect" />{translateUi(a.label)}<T vi="trong Cài đặt →" en="in Settings →" /></button>}
                  {isOpen && connected && !models[a.name] && <div className="pop-note"><T vi="Đang tải model…" en="Loading models…" /></div>}
                  {isOpen && connected && list.map(m => <button key={m.id || 'default'} className="pop-item" title={[translateUi(m.name), translateUi(m.desc)].filter(Boolean).join(" — ")} onClick={() => {
              onChange(a.name, m.id);
              close();
            }}>
                      <span className="pi">
                        <span>{translateUi(m.name)}</span>
                        {m.desc && <span className="pi-desc">{translateUi(m.desc)}</span>}
                      </span>
                      {a.name === agent && m.id === model && <IconCheck size={15} />}
                      {m.custom && <span className="pi-remove" title={translateUi('Xóa model này khỏi danh sách')} onClick={async (e) => {
                e.stopPropagation();
                onModelsUpdate?.(a.name, await window.supercha.removeCustomModel(a.name, m.id));
                if (a.name === agent && m.id === model) onChange(a.name, '');
              }}>✕</span>}
                    </button>)}
                  {isOpen && connected && models[a.name] && !q && (adding === a.name ? (
                    <div className="pop-custom">
                      <input autoFocus value={customName} placeholder={translateUi('Tên model, ví dụ gpt-6.2-sol')}
                        onChange={(e) => { setCustomName(e.target.value); setCustomError(null); }}
                        onKeyDown={async (e) => {
                          if (e.key === 'Escape') { e.stopPropagation(); setAdding(null); return; }
                          if (e.key !== 'Enter' || !customName.trim()) return;
                          try {
                            onModelsUpdate?.(a.name, await window.supercha.addCustomModel(a.name, customName.trim()));
                            onChange(a.name, customName.trim());
                            setAdding(null); setCustomName(''); close();
                          } catch (err) { setCustomError(err.message.replace(/^Error invoking remote method '[^']+': /, '')); }
                        }} />
                      <span className="pi-desc">{customError ?? translateUi('Enter để thêm và chọn. Tên phải đúng như CLI nhận (--model).')}</span>
                    </div>
                  ) : (
                    <button className="pop-item muted" onClick={() => { setAdding(a.name); setCustomName(''); setCustomError(null); }}>＋ <T vi="Model khác…" en="Other model…" /></button>
                  ))}
                </div>;
        })}
          </div>
          <button className="pop-foot" onClick={() => {
        close();
        onOpenSettings('cli');
      }}><T vi="Quản lý kết nối CLI…" en="Manage CLI connections…" /></button>
        </>}
    </Popover>;
}

// ------------------------------------------------------------ effort menu
export function EffortMenu({
  efforts,
  effort,
  onChange
}) {
  if (!efforts?.length) return null;
  const label = effort ? EFFORT_LABEL[effort] : translateUi("M\u1EB7c \u0111\u1ECBnh");
  return <Popover title={translateUi("M\u1EE9c suy ngh\u0129")} className="menu-pop" trigger={<span>{translateUi(label)}</span>}>
      {close => <>
          <div className="pop-title"><T vi="Mức suy nghĩ" en="Reasoning effort" /></div>
          {['', ...efforts].map(e => <button key={e || 'default'} className="pop-item" onClick={() => {
        onChange(e);
        close();
      }}>
              <span className="pi"><span>{e ? EFFORT_LABEL[e] : translateUi("M\u1EB7c \u0111\u1ECBnh")}</span><span className="pi-desc">{e ? translateUi(EFFORT_DESC[e]) : translateUi("\u0110\u1EC3 CLI t\u1EF1 ch\u1ECDn")}</span></span>
              {effort === e && <IconCheck size={15} />}
            </button>)}
        </>}
    </Popover>;
}

// ------------------------------------------------------------ permission mode
export function ModeMenu({
  mode,
  onChange
}) {
  const cur = MODES.find(m => m[0] === mode) ?? MODES[0];
  return <Popover title={translateUi("Ch\u1EBF \u0111\u1ED9 quy\u1EC1n")} className="menu-pop" trigger={<span className={mode === 'full' ? 'warn-text' : ''}>{translateUi(cur[1])}</span>}>
      {close => <>
          <div className="pop-title"><T vi="Chế độ quyền" en="Permission mode" /></div>
          {MODES.map(([v, l, d]) => <button key={v} className="pop-item" onClick={() => {
        onChange(v);
        close();
      }}>
              <span className="pi"><span>{translateUi(l)}</span><span className="pi-desc">{translateUi(d)}</span></span>
              {mode === v && <IconCheck size={15} />}
            </button>)}
        </>}
    </Popover>;
}

// ------------------------------------------------------------ usage ring
export function quotaBuckets(q) {
  return (q?.groups ?? []).flatMap(g => g.buckets.map(b => ({
    ...b,
    group: q.groups.length > 1 ? g.name : null
  })));
}
export function resetLabel(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const sameDay = d.toDateString() === new Date().toDateString();
  const time = d.toLocaleTimeString(locale(), {
    hour: '2-digit',
    minute: '2-digit'
  });
  const day = d.toLocaleDateString(locale(), { weekday: 'short', day: '2-digit', month: '2-digit' });
  if (isEn()) return sameDay ? `Resets at ${time}` : `Resets ${day} ${time}`;
  return sameDay ? `Làm mới lúc ${time}` : `Làm mới ${day} ${time}`;
}
function Ring({
  used
}) {
  const r = 7,
    c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(1, used ?? 0));
  const color = pct > 0.9 ? 'var(--err)' : pct > 0.7 ? 'var(--warn)' : 'var(--blue)';
  return <svg width="18" height="18" viewBox="0 0 18 18">
      <circle cx="9" cy="9" r={r} fill="none" stroke="#4a4a4a" strokeWidth="2.4" />
      <circle cx="9" cy="9" r={r} fill="none" stroke={color} strokeWidth="2.4" strokeLinecap="round" strokeDasharray={`${c * pct} ${c}`} transform="rotate(-90 9 9)" />
    </svg>;
}
export function UsageBars({
  quota
}) {
  const buckets = quotaBuckets(quota);
  let lastGroup = null;
  return buckets.map((b, i) => {
    const used = b.remaining == null ? null : 1 - b.remaining;
    const showGroup = b.group && b.group !== lastGroup;
    lastGroup = b.group;
    return <React.Fragment key={i}>
        {showGroup && <div className="u-group">{translateUi(b.group)}</div>}
        <div className="u-row">
          <div className="u-top">
            <span className="u-name">{translateUi(b.name)}</span>
            <span className="u-meta">{resetLabel(b.resetsAt)}<b>{used == null ? '—' : `${Math.round(used * 100)}%`}</b></span>
          </div>
          <div className="u-track"><div className={`u-fill ${used > 0.9 ? 'bad' : used > 0.7 ? 'mid' : ''}`} style={{
            width: `${Math.round((used ?? 0) * 100)}%`
          }} /></div>
        </div>
      </React.Fragment>;
  });
}
export function UsageRing({
  agent,
  agentLabel,
  quota,
  hasQuota,
  onRefresh,
  onSeeAll
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const buckets = useMemo(() => quotaBuckets(quota), [quota]);
  if (!hasQuota) return null;
  const worst = buckets.reduce((m, b) => b.remaining != null && (m == null || b.remaining < m.remaining) ? b : m, null);
  const refresh = async () => {
    setBusy(true);
    setErr(null);
    try {
      await onRefresh(agent);
    } catch (e) {
      setErr(e.message);
    }
    setBusy(false);
  };
  return <Popover title={translateUi("H\u1EA1n m\u1EE9c s\u1EED d\u1EE5ng")} className="usage-pop" triggerClass="foot-btn ring-btn" trigger={<Ring used={worst ? 1 - worst.remaining : 0} />}>
      {close => <>
          <div className="u-head">
            <span><T vi="Hạn mức sử dụng ·" en="Usage ·" />{translateUi(agentLabel)}</span>
            <button className={`icon-btn tiny ${busy ? 'spin' : ''}`} onClick={refresh} title={agent === 'claude' ? translateUi('Kiểm tra ngay (gửi 1 tin nhắn rất nhỏ tới Haiku)') : translateUi("Ki\u1EC3m tra ngay")}><IconRefresh size={13} /></button>
            <button className="u-all" onClick={() => {
          close();
          onSeeAll();
        }}><T vi="Xem tất cả →" en="View all →" /></button>
          </div>
          {err && <div className="u-err">{translateUi(err)}</div>}
          {!buckets.length && !err && <div className="u-empty"><T vi="Chưa có dữ liệu. Bấm ↻ để kiểm tra" en="No data yet. Click ↻ to check" />{agent === 'claude' ? translateUi(", ho\u1EB7c g\u1EEDi m\u1ED9t tin nh\u1EAFn") : ''}.</div>}
          <UsageBars quota={quota} />
        </>}
    </Popover>;
}