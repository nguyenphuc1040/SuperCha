import { T, t as translateUi } from "../lib/i18n.jsx";
import React, { useEffect } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { agentMeta } from '../lib/agents.js';
const RISK = {
  edit: [translateUi("mu\u1ED1n s\u1EEDa file"), ''],
  exec: [translateUi("mu\u1ED1n ch\u1EA1y l\u1EC7nh"), ''],
  danger: [translateUi("mu\u1ED1n ch\u1EA1y l\u1EC7nh NGUY HI\u1EC2M"), 'danger'],
  other: [translateUi("mu\u1ED1n d\xF9ng c\xF4ng c\u1EE5"), '']
};
export default function PermissionModal({
  req,
  queued,
  onDecide
}) {
  useEffect(() => {
    const key = e => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onDecide(req.id, 'allow');
      if (e.key === 'Escape') onDecide(req.id, 'deny');
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [req.id]);
  const i = req.input ?? {};
  const detail = i.command ?? i.CommandLine ?? i.file_path ?? i.Path ?? i.AbsolutePath ?? i.url ?? i.Url ?? req.title ?? '';
  const content = i.content ?? i.Content;
  const [verb, cls] = RISK[req.risk] ?? RISK.other;
  return <div className="modal-backdrop permission-layer">
      <div className={`modal ${cls}`}>
        <div className="modal-title">
          <AgentAvatar agent={req.agentName} size={24} />
          <div>
            <div><b>{translateUi(agentMeta(req.agentName).name)}</b> {translateUi(verb)}</div>
            <div className="muted small">{translateUi(req.projectName)}{req.threadTitle ? ` · ${req.threadTitle}` : ''} · <code>{translateUi(req.tool)}</code></div>
          </div>
        </div>
        {detail && <pre className="modal-detail">{translateUi(detail)}</pre>}
        {i.old_string != null && <div className="mini-diff">
            <pre className="d-del">{String(i.old_string).slice(0, 3000)}</pre>
            <pre className="d-add">{String(i.new_string ?? '').slice(0, 3000)}</pre>
          </div>}
        {content != null && <pre className="d-add mini-diff">{String(content).slice(0, 3000)}</pre>}
        {!detail && i.old_string == null && content == null && <pre className="modal-detail">{JSON.stringify(i, null, 2).slice(0, 3000)}</pre>}
        {req.risk === 'danger' && <div className="err-box"><T vi="Lệnh này có thể xóa dữ liệu hoặc đẩy code lên server. Đọc kỹ trước khi cho phép." en="This command may delete data or push code. Read it before allowing." /></div>}
        <div className="modal-actions">
          {queued > 0 && <span className="muted small"><T vi="còn" en="remaining" />{translateUi(queued)}<T vi="yêu cầu chờ" en="pending requests" /></span>}
          <span className="grow" />
          <button autoFocus className="btn ghost" onClick={() => onDecide(req.id, 'deny')}><T vi="Từ chối" en="Deny" /><kbd>Esc</kbd></button>
          <button className={`btn ${cls === 'danger' ? 'danger' : 'primary'}`} onClick={() => onDecide(req.id, 'allow')}><T vi="Cho phép" en="Allow" /><kbd>Ctrl ↵</kbd></button>
        </div>
      </div>
    </div>;
}
