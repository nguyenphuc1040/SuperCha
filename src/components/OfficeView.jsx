import React, { useEffect, useMemo, useState } from 'react';
import { agentMeta } from '../lib/agents.js';
import { T, isEn, t as translateUi } from '../lib/i18n.jsx';
import ParticleWave from './ParticleWave.jsx';

// "The office": every project is a department room, every running agent sits at a desk in the
// room of the project it works on; idle agents wait in the lounge. Built from the live activity
// map (lib/activity.js) and the thread summaries.


const ACTION = {
  read: { vi: 'Đang đọc', en: 'Reading', icon: 'M4 5h7a3 3 0 0 1 3 3v11a2 2 0 0 0-2-2H4ZM20 5h-5a3 3 0 0 0-1 .2M20 5v12h-6' },
  write: { vi: 'Đang viết code', en: 'Writing code', icon: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' },
  run: { vi: 'Đang chạy lệnh', en: 'Running a command', icon: 'm4 17 6-5-6-5M12 19h8' },
  search: { vi: 'Đang tìm kiếm', en: 'Searching', icon: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM20 20l-3.5-3.5' },
  web: { vi: 'Đang lướt web', en: 'Browsing', icon: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18' },
  delegate: { vi: 'Đang giao việc', en: 'Delegating', icon: 'M9 8a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 7' },
  tool: { vi: 'Đang dùng công cụ', en: 'Using a tool', icon: 'M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4Z' },
  thinking: { vi: 'Đang suy nghĩ', en: 'Thinking', icon: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9V16h7v-2.1A6 6 0 0 0 12 3Z' },
  writing: { vi: 'Đang trả lời', en: 'Replying', icon: 'M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z' },
  done: { vi: 'Xong việc!', en: 'Done!', icon: 'm5 12 5 5L20 7' },
  failed: { vi: 'Gặp lỗi', en: 'Hit an error', icon: 'M12 8v5M12 16.5v.5M10.3 3.9 2.6 17a2 2 0 0 0 1.7 3h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z' },
  stopped: { vi: 'Đã dừng', en: 'Stopped', icon: 'M7 7h10v10H7Z' },
};

const Ico = ({ d, size = 13 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>;

function actionOf(e) {
  if (e.status === 'done') return 'done';
  if (e.status === 'failed') return 'failed';
  if (e.status === 'stopped') return 'stopped';
  if (e.phase === 'working') return e.kind ?? 'tool';
  return e.phase === 'writing' ? 'writing' : 'thinking';
}

const elapsed = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m ${String(s % 60).padStart(2, '0')}s` : `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

/** A little robot. pose: work | idle | done | failed. */
function Bot({ agent, pose, kind }) {
  const m = agentMeta(agent);
  return <div className={`bot bot-${pose} ${kind ? 'bot-k-' + kind : ''}`} style={{ '--c': m.color }}>
    <div className="bot-antenna"><i /></div>
    <div className="bot-head">
      <div className="bot-visor"><i /><i /></div>
    </div>
    <div className="bot-body">
      {m.logo ? <img src={m.logo} alt="" draggable="false" /> : <b>{m.short}</b>}
    </div>
    <div className="bot-arm l" /><div className="bot-arm r" />
  </div>;
}

function Monitor({ action, agent }) {
  const color = agentMeta(agent).color;
  return <div className={`monitor m-${action}`} style={{ '--c': color }}>
    <div className="screen">
      {action === 'run' ? <div className="scr-term"><span>&gt;_</span><i /></div>
        : action === 'web' ? <div className="scr-globe" />
        : action === 'search' ? <div className="scr-radar" />
        : action === 'done' ? <div className="scr-check">✓</div>
        : action === 'failed' ? <div className="scr-alert">!</div>
        : <div className="scr-code">{Array.from({ length: 7 }, (_, i) => <i key={i} style={{ '--w': `${35 + ((i * 37) % 55)}%`, '--d': `${i * 0.18}s` }} />)}</div>}
      <div className="scr-glare" />
    </div>
    <div className="stand" />
  </div>;
}

function Desk({ entry, thread, now, onOpen, index }) {
  const action = actionOf(entry);
  const a = ACTION[action];
  const en = isEn();
  const m = agentMeta(entry.agent);
  const pose = entry.status === 'running' ? 'work' : entry.status === 'done' ? 'done' : entry.status === 'failed' ? 'failed' : 'idle';
  const pct = entry.total ? Math.round((entry.done / entry.total) * 100) : null;
  return <button className={`desk d-${pose}`} style={{ '--c': m.color, '--i': index }} onClick={() => onOpen(entry.threadId)} title={en ? 'Open this chat' : 'Mở cuộc trò chuyện này'}>
    <div className={`bubble-say s-${action}`}>
      <span className="say-head"><Ico d={a.icon} />{en ? a.en : a.vi}</span>
      {(entry.step || entry.detail) && <span className="say-detail">{entry.step && entry.status === 'running' ? entry.step : entry.detail}</span>}
    </div>
    <div className="desk-scene">
      <div className="desk-glow" />
      <Monitor action={action} agent={entry.agent} />
      <Bot agent={entry.agent} pose={pose} kind={entry.kind} />
      <div className="desk-top"><i className="mug" /><i className="papers" /></div>
      {pose === 'work' && <div className="packets" aria-hidden="true"><i /><i /><i /><i /></div>}
    </div>
    <div className="nameplate">
      <span className="np-name">{m.name}{entry.label ? <em> · {translateUi(entry.label)}</em> : null}</span>
      <span className="np-thread">{thread?.title ?? (en ? 'Chat' : 'Cuộc trò chuyện')}</span>
      <span className="np-meta">
        {entry.status === 'running' ? <><span className="np-live" />{elapsed(now - (entry.startedAt ?? now))}</> : <span>{en ? a.en : a.vi}</span>}
        {entry.tools > 0 && <span>· {entry.tools} {en ? 'tools' : 'công cụ'}</span>}
      </span>
      {pct != null && <span className="np-bar"><i style={{ width: `${pct}%` }} /></span>}
    </div>
  </button>;
}

function Room({ project, desks, threads, now, onOpen, index }) {
  const working = desks.filter((d) => d.status === 'running').length;
  return <section className={`room ${working ? 'busy' : desks.length ? 'recent' : 'quiet'}`} style={{ '--ri': index }}>
    <header className="room-sign">
      <span className={`room-led ${working ? 'on' : ''}`} />
      <span className="room-name">{translateUi(project.name)}</span>
      <span className="room-count">{working ? <>{working} <T vi="đang làm" en="working" /></> : <T vi="yên tĩnh" en="quiet" />}</span>
    </header>
    <div className="room-floor">
      <div className="room-window" aria-hidden="true"><i /><i /><i /></div>
      {desks.length ? <div className="desks">{desks.map((d, i) => <Desk key={d.threadId + d.agent} entry={d} index={i} thread={threads.find((t) => t.id === d.threadId)} now={now} onOpen={onOpen} />)}</div>
        : <div className="room-empty"><span className="plant" aria-hidden="true" /><T vi="Chưa có ai làm việc ở phòng này" en="Nobody is working in this room" /></div>}
    </div>
  </section>;
}

function Lounge({ idle }) {
  return <section className="room lounge">
    <header className="room-sign"><span className="room-led cafe" /><span className="room-name"><T vi="Phòng nghỉ" en="Lounge" /></span><span className="room-count">{idle.length} <T vi="đang rảnh" en="free" /></span></header>
    <div className="room-floor lounge-floor">
      <div className="coffee-machine" aria-hidden="true"><i /><span className="steam"><i /><i /><i /></span></div>
      {idle.length ? idle.map((a, i) => <div key={a.name} className="lounger" style={{ '--i': i }}>
        <Bot agent={a.name} pose="idle" />
        <span className="cup" aria-hidden="true"><span className="steam"><i /><i /></span></span>
        <span className="lounger-name">{agentMeta(a.name).name}</span>
      </div>) : <div className="room-empty"><T vi="Cả đội đang bận" en="The whole team is busy" /></div>}
    </div>
  </section>;
}

export default function OfficeView({ projects, threads, agents, activity, feed, onOpenThread, onClose }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(id); }, []);
  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onClose]);
  const en = isEn();

  const { rooms, idle, stats } = useMemo(() => {
    const byProject = new Map(projects.map((p) => [p.id, []]));
    const busyAgents = new Set();
    let tools = 0; let done = 0;
    for (const th of threads) {
      const entries = Object.values(activity[th.id] ?? {});
      for (const e of entries) {
        tools += e.tools ?? 0;
        if (e.status === 'done') done++;
        if (e.status !== 'running' || !th.running) continue; // only work in progress gets a desk
        busyAgents.add(e.agent);
        byProject.get(th.projectId)?.push(e);
      }
      // Running before this window saw any event: show the thread's agent at work anyway.
      if (th.running && !entries.some((e) => e.status === 'running')) {
        busyAgents.add(th.agent);
        byProject.get(th.projectId)?.push({ threadId: th.id, agent: th.agent, status: 'running', phase: 'thinking', ts: now, startedAt: th.updatedAt ?? now, tools: 0 });
      }
    }
    // Only projects with an agent at work get a room.
    const list = projects.map((p) => ({ project: p, desks: byProject.get(p.id) ?? [] }))
      .filter((r) => r.desks.length)
      .sort((a, b) => b.desks.length - a.desks.length);
    const ready = agents.filter((a) => a.path && a.enabled !== false);
    const working = list.reduce((n, r) => n + r.desks.length, 0);
    return { rooms: list, idle: ready.filter((a) => !busyAgents.has(a.name)), stats: { working, team: ready.length, tools, done } };
  }, [projects, threads, agents, activity, now]);

  const clock = new Date(now).toLocaleTimeString(en ? 'en-US' : 'vi-VN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return <div className={`office ${stats.working ? 'office-busy' : ''}`} role="dialog" aria-label={en ? 'Agent office' : 'Văn phòng agent'}>
    <header className="office-hud">
      <div className="hud-title">
        <span className="hud-logo"><img src="./brand/supercha-logo.png" alt="" draggable="false" /></span>
        <div><b><T vi="Văn phòng SuperCha" en="SuperCha HQ" /></b><span className="muted small"><T vi="Ai đang làm gì, ở dự án nào" en="Who is doing what, in which project" /></span></div>
        <ParticleWave className="hud-wave" height={26} active={stats.working > 0} />
      </div>
      <div className="hud-stats">
        <div className="stat hot"><b>{stats.working}</b><span><T vi="đang làm việc" en="working" /></span></div>
        <div className="stat"><b>{stats.team}</b><span><T vi="agent sẵn sàng" en="agents ready" /></span></div>
        <div className="stat"><b>{stats.tools}</b><span><T vi="lần dùng công cụ" en="tool calls" /></span></div>
        <div className="stat"><b>{stats.done}</b><span><T vi="việc đã xong" en="tasks done" /></span></div>
        <div className="stat clock"><b>{clock}</b><span><T vi="giờ văn phòng" en="office time" /></span></div>
      </div>
      <button className="icon-btn office-close" onClick={onClose} title={en ? 'Back to chat (Esc)' : 'Về khung chat (Esc)'}>✕</button>
    </header>
    <div className="office-body">
      <div className="floor">
        {rooms.length ? rooms.map((r, i) => <Room key={r.project.id} index={i} project={r.project} desks={r.desks} threads={threads} now={now} onOpen={(id) => { onOpenThread(id); onClose(); }} />)
          : <div className="room-empty big"><ParticleWave height={30} /><T vi="Chưa có dự án nào đang chạy. Gửi việc cho agent, phòng của dự án sẽ mở ra ở đây." en="No project is running. Give an agent some work and its project's room opens here." /></div>}
        <Lounge idle={idle} />
      </div>
      <aside className="feed">
        <div className="feed-head"><span className="feed-dot" /><T vi="Bảng tin trực tiếp" en="Live feed" /></div>
        <div className="feed-list">
          {feed.length ? feed.map((f) => {
            const m = agentMeta(f.agent); const a = ACTION[f.action] ?? ACTION.tool;
            const th = threads.find((x) => x.id === f.threadId); const p = projects.find((x) => x.id === th?.projectId);
            return <button key={f.id} className={`feed-item f-${f.action}`} style={{ '--c': m.color }} onClick={() => { onOpenThread(f.threadId); onClose(); }}>
              <span className="feed-ic"><Ico d={a.icon} size={12} /></span>
              <span className="feed-text"><b>{m.name}</b> {en ? a.en.toLowerCase() : a.vi.toLowerCase()}{f.detail ? <code>{f.detail}</code> : null}
                <span className="feed-where">{p ? translateUi(p.name) : ''}{th?.title ? ` · ${th.title}` : ''} · {elapsed(now - f.ts)}</span></span>
            </button>;
          }) : <div className="feed-empty muted small"><T vi="Gửi một tin nhắn cho agent, hoạt động sẽ hiện ở đây." en="Message an agent and its activity shows up here." /></div>}
        </div>
      </aside>
    </div>
  </div>;
}

export { actionOf };
