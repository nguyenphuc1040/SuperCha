import { ResizeBox } from './Splitter.jsx';
import { LocalImage } from './ImageActions.jsx';
import AttachmentList from './Attachments.jsx';
import { T, t as translateUi, isEn } from "../lib/i18n.jsx";
import React, { memo, useState } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { IconCheck, IconChevron, IconCopy, IconTool } from './Icons.jsx';
import { renderMarkdown } from '../lib/markdown.js';
import { agentMeta, modelName, clockTime, fullTime } from '../lib/agents.js';
import RichContent from './RichContent.jsx';
import { accountName } from './AccountMenu.jsx';
const Markdown = RichContent;
function ToolGroup({
  tools,
  running
}) {
  const [open, setOpen] = useState(false);
  const [openItem, setOpenItem] = useState(null);
  const errors = tools.filter(t => t.status === 'error').length;
  const active = tools.find(t => t.status === 'running');
  return <div className="tools">
      <button className="tools-head" onClick={() => setOpen(!open)}>
        <IconTool size={15} />
        {active && running ? <span className="shimmer">{translateUi(active.tool)}: {active.input.slice(0, 70)}</span> : <span>{isEn()
            ? `Used ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}${errors ? ` · ${errors} ${errors === 1 ? 'error' : 'errors'}` : ''}`
            : `Đã dùng ${tools.length} công cụ${errors ? ` · ${errors} lỗi` : ''}`}</span>}
        <IconChevron size={14} className={`chev ${open ? 'down' : ''}`} />
      </button>
      {open && <ResizeBox max={360} className="tools-list">
          {tools.map((t, i) => <div key={t.id ?? i} className={`tool tool-${t.status}`}>
              <button className="tool-line" onClick={() => setOpenItem(openItem === i ? null : i)}>
                <span className="tool-dot" />
                <span className="tool-name">{translateUi(t.tool)}</span>
                <span className="tool-arg">{translateUi(t.input)}</span>
              </button>
              {openItem === i && t.output && <pre className="tool-out">{translateUi(t.output)}</pre>}
            </div>)}
        </ResizeBox>}
    </div>;
}

/** Group consecutive tool blocks so the chat reads like prose, not a log. */
/** The agent's step-by-step plan, updated live (update_plan / TodoWrite / todo_list / ACP plan). */
function PlanCard({ steps, note, running }) {
  const done = steps.filter((s) => s.status === 'completed').length;
  const [open, setOpen] = useState(true);
  return (
    <div className={`plan-card ${running ? 'live' : ''}`}>
      <button className="plan-head" onClick={() => setOpen(!open)}>
        <span className="plan-title">{isEn() ? 'Progress' : 'Tiến trình'}</span>
        <span className="plan-count">{done}/{steps.length}</span>
        <span className="plan-bar"><span style={{ width: `${(done / steps.length) * 100}%` }} /></span>
        <IconChevron size={14} className={`chev ${open ? 'down' : ''}`} />
      </button>
      {open && (
        <ol className="plan-steps">
          {steps.map((s, i) => {
            // A step still "in progress" after the answer ended is shown as interrupted, not spinning.
            const state = s.status === 'in_progress' && !running ? 'stalled' : s.status;
            return (
              <li key={i} className={`plan-step ${state}`}>
                <span className="plan-ic">
                  {state === 'completed' ? (
                    <svg width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10" fill="currentColor" /><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="#1b1b1b" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                  ) : state === 'in_progress' ? <span className="plan-spin" /> : (
                    <svg width="16" height="16" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="3.2 2.6" /></svg>
                  )}
                </span>
                <span className={`plan-text ${state === 'in_progress' ? 'shimmer' : ''}`}>{state === 'in_progress' && s.active ? s.active : s.title}</span>
              </li>
            );
          })}
        </ol>
      )}
      {open && note && <div className="plan-note">{note}</div>}
    </div>
  );
}

function groupBlocks(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.type === 'tool') {
      const last = out[out.length - 1];
      if (last?.type === 'tools') last.items.push(b);else out.push({
        type: 'tools',
        items: [b]
      });
    } else if (!(b.type === 'text' || b.type === 'thought') || b.text) out.push(b);
  }
  return out;
}
export function RunBody({
  msg
}) {
  const running = msg.status === 'running';
  const groups = groupBlocks(msg.blocks ?? []);
  const images = [...new Set((msg.blocks ?? []).flatMap(b => {
    if (b.type === 'image') return [b.src];
    if (b.type !== 'tool') return [];
    return [...(b.output ?? '').matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map(m => m[1]);
  }))];
  const last = groups[groups.length - 1];
  return <div className="run-body">
      {groups.map((g, i) => {
      if (g.type === 'text') return <Markdown key={i} text={g.text} />;
      if (g.type === 'thought') {
        return <details key={i} className="thought" open={running && i === groups.length - 1}>
              <summary>{running && i === groups.length - 1 ? <span className="shimmer"><T vi="Đang suy nghĩ…" en="Thinking…" /></span> : translateUi("\u0110\xE3 suy ngh\u0129")}</summary>
              <ResizeBox max={320} className="thought-text">{translateUi(g.text)}</ResizeBox>
            </details>;
      }
      if (g.type === 'tools') return <ToolGroup key={i} tools={g.items} running={running && i === groups.length - 1} />;
      if (g.type === 'plan') return <PlanCard key={i} steps={g.steps} note={g.note} running={running} />;
      if (g.type === 'error') return <div key={i} className="err-box">{translateUi(g.text)}</div>;
      return null;
    })}
      {running && (!last || last.type !== 'text') && !(last?.type === 'thought') && <div className="typing"><span /><span /><span /></div>}
      {running && last?.type === 'text' && <span className="caret" />}
      {images.length > 0 && <div className="msg-images">{images.map(src => <LocalImage key={src} path={src} />)}</div>}
    </div>;
}
function CopyButton({
  text
}) {
  const [done, setDone] = useState(false);
  return <button className="icon-btn tiny" title={translateUi("Sao ch\xE9p")} onClick={() => {
    navigator.clipboard.writeText(text);
    setDone(true);
    setTimeout(() => setDone(false), 1200);
  }}>
      {done ? <IconCheck size={15} /> : <IconCopy size={15} />}
    </button>;
}
/** When the answer finished (older answers: start + duration). */
function ReplyTime({ msg }) {
  const at = msg.doneAt ?? (msg.durationMs != null && msg.ts ? msg.ts + msg.durationMs : null);
  if (!at) return null;
  return <span title={fullTime(at)}><T vi="Trả lời lúc" en="Replied at" /> {clockTime(at)}</span>;
}

/** A message waiting for the current answer to finish. */
export function QueuedMessage({ item, onRemove }) {
  const auto = !item.text?.trim() && item.attachments?.length;
  return <div className="msg user queued">
      <AttachmentList items={item.attachments} className="in-bubble" />
      {!auto && <div className="bubble">{item.display ?? item.text}</div>}
      <div className="bubble-tag">
        <span className="queued-dot" /><span title={fullTime(item.queuedAt)}><T vi="Đang chờ gửi · xếp hàng lúc" en="Waiting to send · queued at" /> {clockTime(item.queuedAt)}</span>
        <button className="queued-x" onClick={onRemove} title={translateUi('Bỏ khỏi hàng đợi')}>✕</button>
      </div>
    </div>;
}

function RunMessage({
  msg,
  models,
  accounts
}) {
  // Which account answered, when the CLI has more than one.
  const list = accounts?.[msg.agent]?.accounts;
  const acc = list?.length > 1 && msg.account ? list.find(a => a.id === msg.account) : null;
  const meta = agentMeta(msg.agent);
  const text = (msg.blocks ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n\n');
  return <div className="msg assistant">
      <AgentAvatar agent={msg.agent} status={msg.status} phase={msg.blocks?.some(b => b.type === 'tool' && b.status === 'running') ? 'working' : msg.blocks?.at(-1)?.type === 'text' ? 'writing' : 'thinking'} />
      <div className="msg-main">
        <div className="msg-who">{translateUi(meta.name)}<span className="msg-model">{modelName(models, msg.agent, msg.model)}</span>{acc && <span className="msg-account" title={acc.email ?? ''}>{accountName(acc)}</span>}</div>
        <RunBody msg={msg} />
        {msg.status !== 'running' && <div className="msg-foot">
            {text && <CopyButton text={text} />}
            {msg.status === 'stopped' && <span className="tag"><T vi="đã dừng" en="stopped" /></span>}
            {msg.status === 'failed' && <span className="tag bad"><T vi="lỗi" en="error" /></span>}
            <ReplyTime msg={msg} />
            {msg.durationMs != null && <span>{(msg.durationMs / 1000).toFixed(1)}s</span>}
            {msg.costUsd != null && <span title={translateUi("Chi phí quy đổi API (gói thuê bao không bị trừ tiền)")}>≈ ${msg.costUsd.toFixed(3)}</span>}
          </div>}
      </div>
    </div>;
}
const STAGES = [['plan', translateUi("L\u1EADp k\u1EBF ho\u1EA1ch")], ['execute', translateUi("Th\u1EF1c thi song song")], ['review', translateUi("Review ch\xE9o")]];
const icon = s => s === 'done' ? '✓' : s === 'failed' ? '✕' : s === 'running' ? '' : '';
function PipelineMessage({
  msg,
  models,
  onReject
}) {
  const [openRun, setOpenRun] = useState(null);
  const [rejected, setRejected] = useState(null);
  return <div className="msg assistant">
      <span className="avatar team"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></svg></span>
      <div className="msg-main">
        <div className="msg-who"><T vi="Nhóm agent" en="Agent team" /><span className="msg-model">{translateUi(msg.planner)} → {(msg.executors ?? []).join(' + ')} → {translateUi(msg.reviewer)}</span></div>
        <div className="pipe">
          <div className="stages">
            {STAGES.map(([k, label]) => <div key={k} className={`stage ${msg.stages?.[k] ?? 'pending'}`}>
                <span className="stage-ic">{msg.stages?.[k] === 'running' ? <span className="spinner" /> : icon(msg.stages?.[k])}</span>{translateUi(label)}
              </div>)}
          </div>
          {msg.tasks?.length > 0 && <div className="ptasks">
              {msg.tasks.map((t, i) => <div key={i} className={`ptask ${t.status}`}>
                  <span className="stage-ic">{t.status === 'running' ? <span className="spinner" /> : icon(t.status) || '○'}</span>
                  <span className="ptask-title">{translateUi(t.title)}</span>
                  {t.agent && <span className="ptask-agent" style={{
              color: agentMeta(t.agent).color
            }}>{translateUi(agentMeta(t.agent).name)}</span>}
                </div>)}
            </div>}
          <div className="pruns">
            {(msg.runs ?? []).map(r => <div key={r.id} className="prun">
                <button className="prun-head" onClick={() => setOpenRun(openRun === r.id ? null : r.id)}>
                  <AgentAvatar agent={r.agent} size={18} status={r.status} />
                  <span>{translateUi(r.label)}</span>
                  <span className={`tag ${r.status === 'failed' ? 'bad' : ''}`}>{r.status === 'running' ? translateUi("\u0111ang ch\u1EA1y") : r.status === 'done' ? 'xong' : r.status === 'stopped' ? translateUi("\u0111\xE3 d\u1EEBng") : translateUi("l\u1ED7i")}</span>
                  <IconChevron size={14} className={`chev ${openRun === r.id ? 'down' : ''}`} />
                </button>
                {openRun === r.id && <div className="prun-body"><RunBody msg={r} /></div>}
              </div>)}
          </div>
          {msg.error && <div className="err-box">{translateUi(msg.error)}</div>}
          {msg.status === 'stopped' && <div className="muted"><T vi="Đã dừng nhóm agent." en="Agent team stopped." /></div>}
          {['done','needs_changes','failed'].includes(msg.status) && <div className={`verdict ${msg.approved ? 'ok' : 'warn'}`}>
              <b>{msg.approved ? translateUi("Reviewer \u0111\xE3 duy\u1EC7t c\xE1c thay \u0111\u1ED5i.") : translateUi("Reviewer y\xEAu c\u1EA7u s\u1EEDa th\xEAm.")}</b>
              {msg.review && <Markdown text={msg.review.slice(0, 3000)} />}
              {msg.verification && <p><T vi="Kiểm tra từ ứng dụng: " en="App checks: " />{msg.verification.status === 'passed' ? <T vi="Đạt" en="Passed" /> : msg.verification.status === 'unverified' ? <T vi="Chưa kiểm chứng" en="Unverified" /> : <T vi="Chưa đạt" en="Failed" />}</p>}
              {msg.isGit && msg.workItemId && msg.workspaceMode==='isolated' && (rejected ? <div className="muted">{translateUi(rejected)}</div> : <button className="btn ghost" onClick={async () => {try {setRejected(await onReject());}catch(e){setRejected(e.message);}}}><T vi="Cất bản làm việc riêng" en="Archive isolated workspace" /></button>)}
            </div>}
        </div>
        {msg.status !== 'running' && <div className="msg-foot"><ReplyTime msg={msg} /></div>}
      </div>
    </div>;
}
function Message({
  msg,
  models,
  accounts,
  onReject
}) {
  if (msg.role === 'user') {
    // The user's own words are never translated; only the app's placeholder for "files only".
    const auto = msg.text === 'Xem các file đính kèm.' && msg.attachments?.length;
    return <div className="msg user">
        <AttachmentList items={msg.attachments} className="in-bubble" />
        {!auto && <div className="bubble">{msg.text}</div>}
        <div className="bubble-tag">
          {msg.mode === 'team' && <span><T vi="giao cho nhóm agent" en="assigned to team" /> · </span>}
          {msg.ts && <span title={fullTime(msg.ts)}><T vi="Đã gửi" en="Sent" /> {clockTime(msg.ts)}</span>}
          {msg.queuedAt && <span title={fullTime(msg.queuedAt)}> · <T vi="xếp hàng lúc" en="queued at" /> {clockTime(msg.queuedAt)}</span>}
        </div>
      </div>;
  }
  if (msg.kind === 'pipeline') return <PipelineMessage msg={msg} models={models} onReject={onReject} />;
  return <RunMessage msg={msg} models={models} accounts={accounts} />;
}
export default memo(Message);
