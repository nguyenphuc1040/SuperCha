import AttachmentList from './Attachments.jsx';
import { T, t as translateUi, isEn } from "../lib/i18n.jsx";
import React, { memo, useState } from 'react';
import AgentAvatar from './AgentAvatar.jsx';
import { IconCheck, IconChevron, IconCopy, IconTool } from './Icons.jsx';
import { renderMarkdown } from '../lib/markdown.js';
import { agentMeta, modelName } from '../lib/agents.js';
import RichContent from './RichContent.jsx';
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
      {open && <div className="tools-list">
          {tools.map((t, i) => <div key={t.id ?? i} className={`tool tool-${t.status}`}>
              <button className="tool-line" onClick={() => setOpenItem(openItem === i ? null : i)}>
                <span className="tool-dot" />
                <span className="tool-name">{translateUi(t.tool)}</span>
                <span className="tool-arg">{translateUi(t.input)}</span>
              </button>
              {openItem === i && t.output && <pre className="tool-out">{translateUi(t.output)}</pre>}
            </div>)}
        </div>}
    </div>;
}

/** Group consecutive tool blocks so the chat reads like prose, not a log. */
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
              <div className="thought-text">{translateUi(g.text)}</div>
            </details>;
      }
      if (g.type === 'tools') return <ToolGroup key={i} tools={g.items} running={running && i === groups.length - 1} />;
      if (g.type === 'error') return <div key={i} className="err-box">{translateUi(g.text)}</div>;
      return null;
    })}
      {running && (!last || last.type !== 'text') && !(last?.type === 'thought') && <div className="typing"><span /><span /><span /></div>}
      {running && last?.type === 'text' && <span className="caret" />}
      {images.length > 0 && <div className="msg-images">{images.map(src => (
        // Markdown treats "\" as an escape: give it forward slashes (fine for Windows paths too).
        <RichContent key={src} text={`![Image](<${src.startsWith('data:') ? src : src.replaceAll('\\', '/')}>)`} />
      ))}</div>}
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
function RunMessage({
  msg,
  models
}) {
  const meta = agentMeta(msg.agent);
  const text = (msg.blocks ?? []).filter(b => b.type === 'text').map(b => b.text).join('\n\n');
  return <div className="msg assistant">
      <AgentAvatar agent={msg.agent} />
      <div className="msg-main">
        <div className="msg-who">{translateUi(meta.name)}<span className="msg-model">{modelName(models, msg.agent, msg.model)}</span></div>
        <RunBody msg={msg} />
        {msg.status !== 'running' && <div className="msg-foot">
            {text && <CopyButton text={text} />}
            {msg.status === 'stopped' && <span className="tag"><T vi="đã dừng" en="stopped" /></span>}
            {msg.status === 'failed' && <span className="tag bad"><T vi="lỗi" en="error" /></span>}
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
                  <AgentAvatar agent={r.agent} size={18} />
                  <span>{translateUi(r.label)}</span>
                  <span className={`tag ${r.status === 'failed' ? 'bad' : ''}`}>{r.status === 'running' ? translateUi("\u0111ang ch\u1EA1y") : r.status === 'done' ? 'xong' : r.status === 'stopped' ? translateUi("\u0111\xE3 d\u1EEBng") : translateUi("l\u1ED7i")}</span>
                  <IconChevron size={14} className={`chev ${openRun === r.id ? 'down' : ''}`} />
                </button>
                {openRun === r.id && <div className="prun-body"><RunBody msg={r} /></div>}
              </div>)}
          </div>
          {msg.error && <div className="err-box">{translateUi(msg.error)}</div>}
          {msg.status === 'stopped' && <div className="muted"><T vi="Đã dừng nhóm agent." en="Agent team stopped." /></div>}
          {msg.status === 'done' && <div className={`verdict ${msg.approved ? 'ok' : 'warn'}`}>
              <b>{msg.approved ? translateUi("Reviewer \u0111\xE3 duy\u1EC7t c\xE1c thay \u0111\u1ED5i.") : translateUi("Reviewer y\xEAu c\u1EA7u s\u1EEDa th\xEAm.")}</b>
              {msg.review && <Markdown text={msg.review.slice(0, 3000)} />}
              {msg.isGit && (rejected ? <div className="muted">{translateUi(rejected)}</div> : <button className="btn ghost" onClick={async () => setRejected(await onReject())}><T vi="Hoàn tác thay đổi (git stash)" en="Undo changes (git stash)" /></button>)}
            </div>}
        </div>
      </div>
    </div>;
}
function Message({
  msg,
  models,
  onReject
}) {
  if (msg.role === 'user') {
    // The user's own words are never translated; only the app's placeholder for "files only".
    const auto = msg.text === 'Xem các file đính kèm.' && msg.attachments?.length;
    return <div className="msg user">
        <AttachmentList items={msg.attachments} className="in-bubble" />
        {!auto && <div className="bubble">{msg.text}</div>}
        {msg.mode === 'team' && <div className="bubble-tag"><T vi="giao cho nhóm agent" en="assigned to team" /></div>}
      </div>;
  }
  if (msg.kind === 'pipeline') return <PipelineMessage msg={msg} models={models} onReject={onReject} />;
  return <RunMessage msg={msg} models={models} />;
}
export default memo(Message);