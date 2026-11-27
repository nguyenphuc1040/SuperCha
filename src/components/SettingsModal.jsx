import { T, t as translateUi } from "../lib/i18n.jsx";
import React, { useEffect, useRef, useState } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { IconRefresh, IconShield, IconGauge, IconTool, IconExternal } from './Icons.jsx';
import { UsageBars } from './ComposerControls.jsx';
import { timeAgo } from '../lib/agents.js';
import ExtensionsSettings from './ExtensionsSettings.jsx';
import { useLanguage } from '../lib/i18n.jsx';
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
      <pre className="cli-log" ref={logRef}>
        {task.log.length === 0 && <span className="muted">{task.command}</span>}
        {task.log.map((l, i) => <div key={i} className={`cli-log-${l.stream}`}>{l.line}</div>)}
      </pre>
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

function CliCard({ agent, onChanged }) {
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(false);
  const [task, setTask] = useState(null);
  const [note, setNote] = useState(null);
  const [toggling, setToggling] = useState(false);

  const check = async () => {
    setBusy(true);
    try {
      const s = await api.cliStatus(agent.name);
      setSt(s);
      if (s.task) setTask(s.task); // a task started before this window was opened
    } catch (e) { setSt({ error: e.message }); }
    setBusy(false);
  };
  useEffect(() => { if (agent.enabled !== false) check(); }, [agent.enabled]);
  // Live task output; re-check status when the task ends (install / login just changed it).
  useEffect(() => api.onCliTask((t) => {
    if (t.agent !== agent.name) return;
    setTask(t);
    if (t.done) { check(); onChanged(); }
  }), []);

  const run = async (action) => {
    setNote(null);
    try {
      const r = await api.cliAction(agent.name, action);
      if (r.opened) setNote(translateUi('Đã mở trang tải về trong trình duyệt. Cài xong bấm ↻ để kiểm tra lại.'));
      else setTask(r);
    } catch (e) { setNote(e.message); }
  };

  const s = agent.setup ?? {};
  const installed = st?.installed;
  const running = task && !task.done;
  const state = agent.enabled === false ? 'disabled' : !st ? 'checking' : !installed ? 'missing' : st.loggedIn ? 'ok' : 'nologin';
  const stateText = { checking: 'Đang kiểm tra…', missing: 'Chưa cài', nologin: 'Chưa đăng nhập', ok: 'Đã kết nối', disabled: 'Đã tắt trong app' }[state];

  return (
    <div className="cli-card">
      <div className="cli-head">
        <AgentAvatar agent={agent.name} size={34} />
        <div className="cli-title">
          <div className="cli-name">{agent.label}{st?.version && <span className="cli-ver">v{st.version}</span>}</div>
          <div className="cli-sub"><span className={`dot-state ${state}`} />{translateUi(stateText)}</div>
        </div>
        <label className="cli-enable"><span><T vi="Bật CLI" en="Enable CLI" /></span><input type="checkbox" role="switch" aria-label={agent.label} checked={agent.enabled !== false} disabled={toggling} onChange={async e => {
          const enabled = e.target.checked; setToggling(true); setNote(null);
          try { await api.setCliEnabled(agent.name, enabled); await onChanged(); } catch (e) { setNote(e.message); } finally { setToggling(false); }
        }} /></label>
        <button disabled={agent.enabled === false} className={`icon-btn ${busy ? 'spin' : ''}`} title={translateUi('Kiểm tra lại')} onClick={async () => { await check(); onChanged(); }}><IconRefresh size={16} /></button>
      </div>

      {agent.enabled !== false && st?.loggedIn && (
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
          {installed && !st?.loggedIn && s.login && <button className="btn primary sm" onClick={() => run('login')}>{translateUi(s.login.label)}</button>}
          {installed && st?.loggedIn && s.login && <button className="btn ghost sm" onClick={() => run('login')}><T vi="Đổi tài khoản" en="Switch account" /></button>}
          {installed && s.update && <button className="btn ghost sm" onClick={() => run('update')}>{translateUi(s.update.label)}</button>}
          {installed && st?.loggedIn && s.logout && <button className="btn ghost sm" onClick={() => run('logout')}>{translateUi(s.logout.label)}</button>}
        </div>
      )}
      {agent.enabled === false && <p className="muted small"><T vi="Đã tắt: không chạy tác vụ mới hoặc tự kiểm tra CLI. Tác vụ đang chạy vẫn tiếp tục; bấm Dừng trong chat để hủy." en="Disabled: no new tasks or automatic CLI checks. Existing tasks continue; use Stop in chat to cancel." /></p>}
      {task && <CliTask task={task} onClose={() => setTask(null)} />}
      {note && <div className="cli-note">{note}</div>}
    </div>
  );
}
export default function SettingsModal({
  tab,
  setTab,
  onClose,
  agents,
  onAgentsChanged,
  policy,
  onPolicy,
  quota,
  onRefreshQuota
}) {
  const [busy, setBusy] = useState({});
  const [err, setErr] = useState({});
  useEffect(() => {
    const esc = e => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const refresh = async name => {
    setBusy(b => ({
      ...b,
      [name]: true
    }));
    setErr(e => ({
      ...e,
      [name]: null
    }));
    try {
      await onRefreshQuota(name);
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
  const NAV = [['general', en ? 'Language' : translateUi("Ng\xF4n ng\u1EEF"), <IconTool size={16} />], ['extensions', 'Plugins & Skills', <IconTool size={16} />], ['computer', 'Computer use', <IconTool size={16} />], ['cli', translateUi("K\u1EBFt n\u1ED1i CLI"), <IconTool size={16} />], ['permissions', translateUi("Quy\u1EC1n"), <IconShield size={16} />], ['usage', translateUi("H\u1EA1n m\u1EE9c"), <IconGauge size={16} />]];
  return <div className="modal-backdrop" onMouseDown={e => {
    if (e.target === e.currentTarget) onClose();
  }}>
      <div className="settings">
        <nav className="settings-nav">
          <div className="settings-h"><T vi="Cài đặt" en="Settings" /></div>
          {NAV.map(([k, l, ic]) => <button key={k} className={`nav-item ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{translateUi(ic)}{translateUi(l)}</button>)}
        </nav>
        <section className="settings-body">
          <button className="settings-close icon-btn" onClick={onClose} title={translateUi("\u0110\xF3ng (Esc)")}>✕</button>

          {['general', 'extensions', 'computer'].includes(tab) && <ExtensionsSettings tab={tab} />}
          {tab === 'cli' && <>
              <h2><T vi="Kết nối CLI" en="CLI connections" /></h2>
              <p className="muted"><T vi="SuperCha dùng chính các CLI đã cài trên máy và tài khoản bạn đã đăng nhập trong đó. Cài đặt, cập nhật và đăng nhập chạy ngay tại đây; đăng nhập sẽ mở trình duyệt để bạn xác nhận." en="SuperCha uses your installed CLIs and their signed-in accounts. Install, update and sign-in run right here; sign-in opens your browser to confirm." /></p>
              <div className="cli-list">
                {agents.map(a => <CliCard key={a.name} agent={a} onChanged={onAgentsChanged} />)}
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
              {agents.filter(a => a.hasQuota && a.path && a.enabled !== false).map(a => <div key={a.name} className="usage-card">
                  <div className="u-head">
                    <AgentAvatar agent={a.name} size={18} />
                    <span>{translateUi(a.label)}</span>
                    {quota[a.name] && <span className="muted small"><T vi="cập nhật" en="updated" />{timeAgo(quota[a.name].checkedAt)}</span>}
                    <span className="grow" />
                    <button className={`btn ghost sm ${busy[a.name] ? 'spin' : ''}`} onClick={() => refresh(a.name)}><IconRefresh size={13} /><T vi="Kiểm tra ngay" en="Check now" /></button>
                  </div>
                  {a.name === 'claude' && <div className="muted small"><T vi={'Claude CLI không có lệnh xem hạn mức riêng: "Kiểm tra ngay" gửi 1 tin nhắn rất nhỏ tới Haiku. Hạn mức cũng tự cập nhật sau mỗi lần chat.'} en={'Claude CLI has no usage command: "Check now" sends one tiny message to Haiku. Usage also updates after every chat.'} /></div>}
                  {err[a.name] && <div className="u-err">{translateUi(err[a.name])}</div>}
                  {quota[a.name] ? <UsageBars quota={quota[a.name]} /> : <div className="u-empty"><T vi="Chưa có dữ liệu." en="No data yet." /></div>}
                </div>)}
            </>}
        </section>
      </div>
    </div>;
}