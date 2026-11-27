import React, { useEffect, useRef, useState } from 'react';
import { agentMeta } from '../lib/agents.js';
import { isEn } from '../lib/i18n.jsx';

/** Original provider marks stay still; decorative activity lives around the avatar. */
export default function AgentAvatar({ agent, size = 26, status = 'idle', phase = 'thinking' }) {
  const m = agentMeta(agent);
  const [failed, setFailed] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const previous = useRef(status);
  useEffect(() => { setFailed(false); }, [agent]);
  useEffect(() => {
    let timer;
    if (previous.current === 'running' && status === 'done') {
      setCelebrate(true); timer = setTimeout(() => setCelebrate(false), 1100);
    } else setCelebrate(false);
    previous.current = status;
    return () => clearTimeout(timer);
  }, [status]);
  const active = status === 'running';
  const labels = isEn()
    ? { thinking: 'Thinking', working: 'Using tools', writing: 'Writing', failed: 'Failed', stopped: 'Stopped', done: 'Done' }
    : { thinking: 'Đang suy nghĩ', working: 'Đang dùng công cụ', writing: 'Đang trả lời', failed: 'Lỗi', stopped: 'Đã dừng', done: 'Hoàn tất' };
  const label = `${m.name}${status === 'idle' ? '' : ': ' + (active ? labels[phase] : labels[status])}`;
  return <span className={`avatar agent-avatar agent-${agent || 'custom'} ${active ? 'agent-active' : ''} ${celebrate ? 'agent-celebrate' : ''}`} role="img" aria-label={label} title={label}
    data-agent={agent} data-status={status} data-phase={phase}
    style={{ '--agent-color': m.color, width: size, height: size, fontSize: size * 0.44, background: m.logo ? undefined : m.color }}>
    {m.logo && !failed
      ? <img className="agent-logo" src={m.logo} alt="" aria-hidden="true" draggable="false" onError={() => setFailed(true)} />
      : <span className="agent-initial" aria-hidden="true">{m.short}</span>}
    {active && <span className="agent-activity" aria-hidden="true"><i /><i /><i /></span>}
    {celebrate && <span className="agent-complete" aria-hidden="true">✓</span>}
  </span>;
}
