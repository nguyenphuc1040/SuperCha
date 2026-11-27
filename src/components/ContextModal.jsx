import { T, t as translateUi, isEn } from "../lib/i18n.jsx";
import React, { useEffect, useState } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { IconRefresh, IconSparkle, IconFolder, IconEdit } from './Icons.jsx';
import { agentMeta, timeAgo } from '../lib/agents.js';
import { peekResource, readResource } from '../lib/resourceCache.js';
const api = window.supercha;
const tokens = chars => `~${Math.round(chars / 3.6 / 100) / 10}k token`;
const PART_LABEL = {
  'Quét dự án': translateUi("B\u1EA3n qu\xE9t t\u1EF1 \u0111\u1ED9ng"),
  'PROJECT.md': translateUi("T\xF3m t\u1EAFt d\u1EF1 \xE1n"),
  'MEMORY.md': translateUi("B\u1ED9 nh\u1EDB chung")
};
function Editor({
  value,
  onSave,
  placeholder,
  hint
}) {
  const [text, setText] = useState(value ?? '');
  const [saved, setSaved] = useState(false);
  useEffect(() => setText(value ?? ''), [value]);
  const dirty = text !== (value ?? '');
  return <div className="ctx-editor">
      {hint && <p className="muted small">{translateUi(hint)}</p>}
      <textarea value={text} onChange={e => {
      setText(e.target.value);
      setSaved(false);
    }} placeholder={placeholder} spellCheck={false} />
      <div className="ctx-editor-bar">
        <span className="muted small">{text.length.toLocaleString()}<T vi="ký tự ·" en="characters ·" />{tokens(text.length)}</span>
        <span className="grow" />
        {saved && <span className="ok-text small"><T vi="Đã lưu" en="Saved" /></span>}
        <button className="btn ghost sm" disabled={!dirty} onClick={() => setText(value ?? '')}><T vi="Hoàn tác" en="Undo" /></button>
        <button className="btn primary sm" disabled={!dirty} onClick={async () => {
        await onSave(text);
        setSaved(true);
      }}><T vi="Lưu" en="Save" /></button>
      </div>
    </div>;
}
export default function ContextModal({
  project,
  agents,
  defaultAgent,
  onClose,
  onDeepStarted
}) {
  const [scrolled, setScrolled] = useState(false); // frosted bar behind the close button once content scrolls
  const [tab, setTab] = useState('overview');
  const cacheKey = 'context:' + project.id + ':' + JSON.stringify(project.folders ?? [project.path]);
  const [data, setData] = useState(() => peekResource(cacheKey) ?? null);
  const [busy, setBusy] = useState(false);
  const [deepAgent, setDeepAgent] = useState(defaultAgent);
  const [err, setErr] = useState(null);
  const load = async (refresh = true) => {
    try {
      setData(await readResource(cacheKey, () => api.contextGet(project.id), refresh));
      setErr(null);
    } catch (e) {
      setErr(e.message);
    }
  };
  useEffect(() => {
    load(false);
  }, [cacheKey]);
  useEffect(() => {
    const esc = e => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  const rescan = async () => {
    setBusy(true);
    try { await api.contextRescan(project.id); await load(); } catch(e) { setErr(e.message); } finally { setBusy(false); }
  };
  const toggle = async v => {
    await api.contextToggle(project.id, v);
    await load();
  };
  const deep = async () => {
    const t = await api.contextDeep(project.id, {
      agent: deepAgent,
      model: '',
      effort: ''
    });
    onDeepStarted(t.id);
  };
  const ready = agents.filter(a => a.path && a.enabled !== false);
  const hasBrief = !!data?.projectMd?.trim();
  const NAV = [['overview', translateUi("T\u1ED5ng quan")], ['project', translateUi("T\xF3m t\u1EAFt d\u1EF1 \xE1n")], ['memory', translateUi("B\u1ED9 nh\u1EDB chung")], ['scan', translateUi("B\u1EA3n qu\xE9t")], ['preview', translateUi("Agent nh\u1EADn g\xEC")]];
  return <div className="modal-backdrop" onMouseDown={e => {
    if (e.target === e.currentTarget) onClose();
  }}>
      <div className={`settings ${scrolled ? 'scrolled' : ''}`}>
        <div className="settings-topbar" aria-hidden="true" />
        {/* Outside the scrolling body: stays in the corner while the content scrolls. */}
        <button className="settings-close icon-btn" onClick={onClose} title={translateUi("\u0110\xF3ng (Esc)")}>✕</button>
        <button className={`context-refresh icon-btn ${busy ? 'spin' : ''}`} disabled={busy} title={isEn() ? 'Refresh context' : 'Làm mới ngữ cảnh'} onClick={async () => { setBusy(true); try { await load(); } finally { setBusy(false); } }}><IconRefresh size={15} /></button>
        <nav className="settings-nav">
          <div className="settings-h"><T vi="Ngữ cảnh dự án" en="Project context" /></div>
          <div className="ctx-proj"><IconFolder size={14} /> {translateUi(project.name)}</div>
          {NAV.map(([k, l]) => <button key={k} className={`nav-item ${tab === k ? 'on' : ''}`} onClick={() => setTab(k)}>{translateUi(l)}</button>)}
        </nav>
        <section className="settings-body" onScroll={e => setScrolled(e.currentTarget.scrollTop > 4)}>
          {err && <div className="err-box">{translateUi(err)}</div>}
          {!data && !err && <div className="muted"><T vi="Đang quét dự án…" en="Scanning project…" /></div>}

          {data && tab === 'overview' && <>
              <h2><T vi="Ngữ cảnh dự án" en="Project context" /></h2>
              <p className="muted"><T
                vi={<>Trước mỗi lần làm việc, SuperCha đưa phần này vào system prompt của agent: Claude qua <code>--append-system-prompt-file</code>, Antigravity qua ACP. Agent hiểu dự án ngay, không phải mò lại từ đầu. Không có file nào được ghi vào dự án ngoài thư mục <code>.supercha/</code>.</>}
                en={<>Before every task SuperCha adds this to the agent's system prompt: Claude via <code>--append-system-prompt-file</code>, Antigravity via ACP. Agents understand the project right away instead of rediscovering it. Nothing is written into the project except the <code>.supercha/</code> folder.</>} /></p>

              <label className="toggle-row">
                <span><b><T vi="Gửi ngữ cảnh cho agent" en="Send context to agents" /></b><span className="muted">{data.enabled ? (isEn() ? `On · ${data.chars.toLocaleString()} characters (${tokens(data.chars)}) per session` : `Đang bật · ${data.chars.toLocaleString()} ký tự (${tokens(data.chars)}) mỗi phiên`) : translateUi("\u0110ang t\u1EAFt: agent ch\u1EC9 nh\u1EADn tin nh\u1EAFn c\u1EE7a b\u1EA1n")}</span></span>
                <input type="checkbox" className="switch" checked={data.enabled} onChange={e => toggle(e.target.checked)} />
              </label>

              <div className="ctx-parts">
                {data.parts.map(p => <div key={p.name} className="ctx-part">
                    <span className="ctx-part-name">{translateUi(PART_LABEL[p.name] ?? p.name)}</span>
                    <span className="ctx-bar"><span style={{
                  width: `${Math.min(100, p.chars / Math.max(...data.parts.map(x => x.chars)) * 100)}%`
                }} /></span>
                    <span className="muted small">{p.chars.toLocaleString()}</span>
                  </div>)}
              </div>

              <div className={`ctx-card ${hasBrief ? '' : 'highlight'}`}>
                <div className="ctx-card-head"><IconSparkle size={16} /> <b><T vi="Tóm tắt dự án (PROJECT.md)" en="Project summary (PROJECT.md)" /></b>{hasBrief && <span className="tag"><T vi="đã có" en="available" /></span>}</div>
                <p className="muted small">
                  {hasBrief
                    ? <T vi='Agent đọc bản tóm tắt này trước mọi việc. Chạy lại khi kiến trúc thay đổi nhiều, hoặc tự sửa ở mục "Tóm tắt dự án".' en='Agents read this summary before every task. Run it again after big architecture changes, or edit it under "Project summary".' />
                    : <T vi="Chưa có. Đây là phần giúp agent hiểu sâu nhất: một agent đọc code rồi viết ra kiến trúc, vị trí các phần quan trọng, quy ước code, cách build/test và các chỗ dễ hỏng. Chạy một lần (tốn hạn mức một lần), sau đó mọi agent dùng lại."
                         en="Not created yet. This helps agents the most: one agent reads the code and writes down the architecture, where the important parts live, code conventions, how to build/test and what breaks easily. Run it once (uses quota once); every agent reuses it." />}
                </p>
                <div className="row">
                  <select className="sel" value={deepAgent} onChange={e => setDeepAgent(e.target.value)}>
                    {ready.map(a => <option key={a.name} value={a.name}>{translateUi(a.label)}</option>)}
                  </select>
                  <button className="btn primary sm" onClick={deep}>{hasBrief ? translateUi("Ph\xE2n t\xEDch l\u1EA1i") : translateUi("Ph\xE2n t\xEDch s\xE2u d\u1EF1 \xE1n")}</button>
                  <button className="btn ghost sm" onClick={() => setTab('project')}><IconEdit size={13} /><T vi="Tự viết" en="Write manually" /></button>
                </div>
              </div>

              <div className="ctx-card">
                <div className="ctx-card-head"><b><T vi="Bản quét tự động" en="Automatic scan" /></b><span className="muted small">{timeAgo(data.scanAt)} <T vi="· miễn phí" en="· free" /></span></div>
                <p className="muted small"><T vi="Công nghệ, package, sơ đồ thư mục (thư mục nhiều code đứng trước), lệnh build, git. Tự làm mới sau 6 giờ."
                  en="Tech stack, packages, folder map (code-heavy folders first), build commands, git. Refreshes every 6 hours." /></p>
                <div className="row"><button className={`btn ghost sm ${busy ? 'spin' : ''}`} onClick={rescan}><IconRefresh size={13} /><T vi="Quét lại" en="Rescan" /></button></div>
              </div>

              <div className="ctx-card">
                <div className="ctx-card-head"><b><T vi="Quy tắc từ các công cụ AI khác" en="Rules from other AI tools" /></b></div>
                {data.rules.length === 0 && <p className="muted small"><T vi="Không thấy CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules hay .cursor/rules trong dự án." en="No CLAUDE.md, AGENTS.md, GEMINI.md, .cursorrules or .cursor/rules found in the project." /></p>}
                {data.rules.map(r => <div key={r.path} className="ctx-rule">
                    <code>{translateUi(r.path)}</code>
                    <span className="muted small">{r.chars.toLocaleString()} <T vi="ký tự" en="characters" /></span>
                    <span className="grow" />
                    <span className="small"><T vi="gửi cho" en="sent to" /> {agents.filter(a => !r.readsItself.includes(a.name)).map(a => <span key={a.name} className="ctx-agent"><AgentAvatar agent={a.name} size={13} /></span>)}
                    </span>
                  </div>)}
                {data.rules.length > 0 && <p className="muted small"><T vi="Mỗi agent nhận quy tắc của các công cụ khác. File agent đó vốn tự đọc thì không gửi lại, ví dụ Claude tự đọc CLAUDE.md." en="Each agent gets the other tools' rules. Files an agent already reads itself are not sent again, e.g. Claude reads CLAUDE.md on its own." /></p>}
              </div>
            </>}

          {data && tab === 'project' && <>
              <h2><T vi="Tóm tắt dự án" en="Project summary" /></h2>
              <Editor value={data.projectMd} onSave={async t => {
            await api.contextSave(project.id, {
              projectMd: t
            });
            await load();
          }} hint={isEn() ? 'Saved in .supercha/PROJECT.md. Write what a new developer needs to know: architecture, key files, conventions, how to test, what breaks easily.' : 'Lưu ở .supercha/PROJECT.md. Viết những gì một lập trình viên mới cần biết: kiến trúc, file quan trọng, quy ước, cách test, chỗ dễ hỏng.'}
             placeholder={isEn() ? '# Project\n\n## Architecture\n…\n\n## Conventions\n…' : '# Dự án\n\n## Kiến trúc\n…\n\n## Quy ước\n…'} />
            </>}

          {data && tab === 'memory' && <>
              <h2><T vi="Bộ nhớ chung" en="Shared memory" /></h2>
              <Editor value={data.memoryMd} onSave={async t => {
            await api.contextSave(project.id, {
              memoryMd: t
            });
            await load();
          }} hint={isEn() ? 'Saved in .supercha/MEMORY.md. Agents add a line when they learn something worth keeping (build commands, conventions, common errors). You can edit or delete it.' : 'Lưu ở .supercha/MEMORY.md. Agent tự thêm một dòng khi học được điều đáng nhớ (lệnh build, quy ước, lỗi hay gặp). Bạn có thể sửa hoặc xóa.'} />
            </>}

          {data && tab === 'scan' && <>
              <h2><T vi="Bản quét tự động" en="Automatic scan" /></h2>
              <div className="row" style={{
            marginBottom: 10
          }}><button className={`btn ghost sm ${busy ? 'spin' : ''}`} onClick={rescan}><IconRefresh size={13} /><T vi="Quét lại" en="Rescan" /></button></div>
              <pre className="ctx-pre">{translateUi(data.scanMd)}</pre>
            </>}

          {data && tab === 'preview' && <>
              <h2><T vi="Agent nhận gì" en="Agent context" /></h2>
              <p className="muted">{isEn()
                ? `Exactly what Claude Code gets added to its system prompt (${data.chars.toLocaleString()} characters). Antigravity and Codex get the same, except for the rules section.`
                : `Nội dung chính xác Claude Code nhận thêm vào system prompt (${data.chars.toLocaleString()} ký tự). Antigravity và Codex nhận tương tự, chỉ khác phần quy tắc.`}</p>
              <pre className="ctx-pre">{translateUi(data.preview)}</pre>
            </>}
        </section>
      </div>
    </div>;
}