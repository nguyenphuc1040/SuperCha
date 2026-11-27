import { T, t as translateUi, useLanguage } from "./lib/i18n.jsx";
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Sidebar from './components/Sidebar.jsx';
import SettingsModal from './components/SettingsModal.jsx';
import ContextModal from './components/ContextModal.jsx';
import ProjectDialog from './components/ProjectDialog.jsx';
import Composer from './components/Composer.jsx';
import Message from './components/Message.jsx';
import PermissionModal from './components/PermissionModal.jsx';
import { IconFolder, IconPlus, IconSparkle } from './components/Icons.jsx';
import { handleCopyClick } from './lib/markdown.js';
const api = window.supercha;
function upsert(list, msg) {
  const i = list.findIndex(m => m.id === msg.id);
  if (i < 0) return [...list, msg];
  const next = list.slice();
  next[i] = msg;
  return next;
}
export default function App() {
  const {
    language
  } = useLanguage();
  const [ready, setReady] = useState(false);
  const [projects, setProjects] = useState([]);
  const [threads, setThreads] = useState([]);
  const [agents, setAgents] = useState([]);
  const [quota, setQuota] = useState({});
  const [policy, setPolicy] = useState({});
  const [models, setModels] = useState({});
  const [threadId, setThreadId] = useState(null);
  const [projectId, setProjectId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [agent, setAgent] = useState('claude');
  const [model, setModel] = useState('');
  const [effort, setEffort] = useState('');
  const [settingsTab, setSettingsTab] = useState(null);
  const [contextProjectId, setContextProjectId] = useState(null);
  const [autonomy, setAutonomy] = useState('ask');
  const [team, setTeam] = useState({
    on: false,
    planner: 'claude',
    executors: [],
    reviewer: 'claude'
  });
  const [permQueue, setPermQueue] = useState([]);
  const [error, setError] = useState(null);
  const threadRef = useRef(null);
  const scrollRef = useRef(null);
  const stick = useRef(true);
  const available = agents.filter(a => a.path && a.enabled !== false);
  const loadModels = useCallback(async (name, refresh = false) => {
    try {
      const list = await api.models(name, refresh);
      setModels(m => ({
        ...m,
        [name]: list
      }));
    } catch (e) {
      setModels(m => ({
        ...m,
        [name]: [{
          id: '',
          name: translateUi("M\u1EB7c \u0111\u1ECBnh")
        }]
      }));
    }
  }, []);
  useEffect(() => {
    if (!api) return;
    (async () => {
      const d = await api.init();
      setProjects(d.projects);
      setThreads(d.threads);
      setAgents(d.agents);
      setQuota(d.quota ?? {});
      setPolicy(d.policy ?? {});
      const ok = d.agents.filter(a => a.path && a.enabled !== false).map(a => a.name);
      const pref = d.prefs ?? {};
      const startAgent = ok.includes(pref.agent) ? pref.agent : ok[0] ?? 'claude';
      setAgent(startAgent);
      setModel(ok.includes(pref.agent) ? pref.model ?? '' : '');
      setEffort(ok.includes(pref.agent) ? pref.effort ?? '' : '');
      if (pref.autonomy) setAutonomy(pref.autonomy);
      const others = ok.filter(n => n !== 'claude');
      setTeam(t => ({
        ...t,
        planner: ok.includes('claude') ? 'claude' : ok[0],
        reviewer: ok.includes('claude') ? 'claude' : ok[0],
        executors: others.length ? others : ok.slice(0, 1)
      }));
      setProjectId(d.projects[0]?.id ?? null);
      ok.forEach(n => loadModels(n));
      setReady(true);
    })().catch(e => setError(e.message));
    const offs = [api.onMessage(({
      threadId: tid,
      message
    }) => {
      if (tid === threadRef.current) setMessages(list => upsert(list, message));
    }), api.onThreads(setThreads), api.onQuota(({
      agent: a,
      quota: q
    }) => setQuota(x => ({
      ...x,
      [a]: q
    }))), api.onPermission(req => setPermQueue(q => [...q, req])), api.onPermissionCancelled(({
      id
    }) => setPermQueue(q => q.filter(r => r.id !== id)))];
    return () => offs.forEach(f => f());
  }, []);

  // Keep the view pinned to the bottom while streaming, unless the user scrolled up.
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages]);
  const onScroll = () => {
    const el = scrollRef.current;
    stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
  };
  const selectThread = async id => {
    const t = await api.getThread(id);
    if (!t) return;
    threadRef.current = id;
    setThreadId(id);
    setProjectId(t.projectId);
    setMessages(t.messages);
    if (agents.find(a => a.name === t.agent && a.path && a.enabled !== false)) {
      setAgent(t.agent);
      setModel(t.model ?? '');
      setEffort(t.effort ?? '');
    }
    stick.current = true;
  };
  const newChat = pid => {
    threadRef.current = null;
    setThreadId(null);
    setMessages([]);
    if (pid) setProjectId(pid);
  };
  // Create / edit project dialog: { project?: existing } or null when closed.
  const [projectDialog, setProjectDialog] = useState(null);
  const addProjects = () => setProjectDialog({});
  const projectSaved = async (p) => {
    const created = !projectDialog?.project;
    setProjectDialog(null);
    const d = await api.init();
    setProjects(d.projects);
    if (created) newChat(p.id);
  };
  const removeProject = async p => {
    if (!window.confirm(`Gỡ "${p.name}" khỏi SuperCha?\nCác cuộc trò chuyện của dự án này sẽ bị xóa khỏi app. Thư mục và file trên ổ đĩa không bị đụng tới.`)) return;
    const list = await api.removeProject(p.id);
    setProjects(list);
    if (projectId === p.id) newChat(list[0]?.id ?? null);
  };
  const deleteThread = async id => {
    await api.deleteThread(id);
    if (id === threadId) newChat(projectId);
  };
  const changeModel = (a, m) => {
    // Keep the effort if the new model supports it, otherwise fall back to the CLI default.
    const efforts = models[a]?.find(x => x.id === m)?.efforts ?? [];
    const e = efforts.includes(effort) ? effort : '';
    setAgent(a);
    setModel(m);
    setEffort(e);
    api.setThreadAgent(threadId, a, m, e);
  };
  const changeEffort = e => {
    setEffort(e);
    api.setThreadAgent(threadId, agent, model, e);
  };
  const reloadAgents = async () => {
    const d = await api.init();
    setAgents(d.agents);
    d.agents.filter(a => a.path && a.enabled !== false).forEach(a => loadModels(a.name, true));
  };
  useEffect(() => {
    const names = agents.filter(a => a.path && a.enabled !== false).map(a => a.name);
    if (!names.includes(agent)) { setAgent(names[0] ?? ''); setModel(''); setEffort(''); }
    setTeam(t => ({ ...t, planner: names.includes(t.planner) ? t.planner : names[0] ?? '', reviewer: names.includes(t.reviewer) ? t.reviewer : names[0] ?? '', executors: t.executors.filter(n => names.includes(n)).length ? t.executors.filter(n => names.includes(n)) : names.slice(0, 1) }));
  }, [agents]);
  const send = async (text, attachments = []) => {
    setError(null);
    if (!available.some(a => a.name === agent)) { setSettingsTab('cli'); return; }
    if (!projectId) {
      setError(translateUi("H\xE3y th\xEAm m\u1ED9t th\u01B0 m\u1EE5c d\u1EF1 \xE1n tr\u01B0\u1EDBc."));
      return;
    }
    try {
      let tid = threadId;
      if (!tid) {
        const t = await api.createThread(projectId, {
          agent,
          model
        });
        tid = t.id;
        threadRef.current = tid;
        setThreadId(tid);
        setMessages([]);
      }
      stick.current = true;
      await api.send({
        threadId: tid,
        text,
        attachments,
        agent,
        model,
        effort,
        autonomy,
        mode: team.on ? 'team' : 'single',
        team: {
          planner: team.planner,
          executors: team.executors,
          reviewer: team.reviewer
        }
      });
    } catch (e) {
      setError(e.message);
    }
  };
  const decide = async (id, decision) => {
    setPermQueue(q => q.filter(r => r.id !== id));
    await api.decide(id, decision);
  };
  const project = projects.find(p => p.id === projectId);
  const summary = threads.find(t => t.id === threadId);
  const busy = !!summary?.running || messages.some(m => m.status === 'running');
  const empty = messages.length === 0;
  if (!api) return <div className="pad">SuperCha cần chạy trong Electron (npm run dev).</div>;
  if (!ready) return <div className="boot">{error ?? translateUi("\u0110ang kh\u1EDFi \u0111\u1ED9ng\u2026")}</div>;
  const composer = <Composer disabled={!project || !available.length} busy={busy} onSend={send} onStop={() => api.stop(threadId)} autonomy={autonomy} setAutonomy={setAutonomy} team={team} setTeam={setTeam} available={available} autoFocusKey={threadId ?? `new-${projectId}`} agents={agents} models={models} agent={agent} model={model} effort={effort} onModel={changeModel} onEffort={changeEffort} quota={quota} onRefreshQuota={a => api.refreshQuota(a)} onOpenSettings={setSettingsTab} onModelsUpdate={(a, list) => setModels(m => ({ ...m, [a]: list }))} placeholder={!available.length ? (language === 'en' ? 'Enable a CLI in Settings to start' : 'Bật một CLI trong Cài đặt để bắt đầu') : project ? team.on ? translateUi("M\xF4 t\u1EA3 m\u1EE5c ti\xEAu, nh\xF3m agent s\u1EBD l\xEAn k\u1EBF ho\u1EA1ch, l\xE0m v\xE0 review\u2026") : `${language === 'en' ? 'Message' : 'Nhắn cho'} ${available.find(a => a.name === agent)?.label ?? agent}…` : translateUi("Th\xEAm th\u01B0 m\u1EE5c d\u1EF1 \xE1n \u0111\u1EC3 b\u1EAFt \u0111\u1EA7u")} />;
  return <div className="app">
      <Sidebar projects={projects} threads={threads} currentThreadId={threadId} currentProjectId={projectId} agents={agents} onOpenSettings={setSettingsTab} onNewChat={newChat} onSelectThread={selectThread} onAddProjects={addProjects} onRemoveProject={removeProject} onRevealProject={id => api.revealProject(id)} onProjectContext={setContextProjectId} onEditProject={(p) => setProjectDialog({ project: p })} onRenameThread={(id, t) => api.renameThread(id, t)} onDeleteThread={deleteThread} />

      <main className="main">
        <header className="topbar">
          <span className="top-title">{summary?.title ?? ''}</span>
          <span className="grow" />
          {project && <button className="chip-project ctx-chip" title={translateUi("Ng\u1EEF c\u1EA3nh d\u1EF1 \xE1n m\xE0 agent nh\u1EADn \u0111\u01B0\u1EE3c")} onClick={() => setContextProjectId(project.id)}>
              <IconSparkle size={14} /><T vi="Ngữ cảnh" en="Context" /></button>}
          {project && <span className="chip-project" title={project.path}><IconFolder size={14} /> {translateUi(project.name)}</span>}
        </header>

        {error && <div className="banner" onClick={() => setError(null)}>{translateUi(error)}</div>}

        {projects.length === 0 ? <div className="welcome">
            <h1><T vi="Chào mừng tới SuperCha" en="Welcome to SuperCha" /></h1>
            <p><T vi="Một khung chat cho Claude Code, Antigravity và Codex. Thêm thư mục dự án để bắt đầu, mỗi dự án có nhiều cuộc trò chuyện riêng." en="One chat for Claude Code, Antigravity and Codex. Add a project folder to start, with separate chats for each project." /></p>
            <button className="btn primary big" onClick={addProjects}><IconPlus size={18} /><T vi="Thêm thư mục dự án" en="Add project folder" /></button>
          </div> : empty ? <div className="hero">
            <h1>{project ? <><T vi="Hôm nay làm gì với" en="What shall we work on in" /><span className="accent">{translateUi(project.name)}</span>?</> : translateUi("Ch\u1ECDn m\u1ED9t d\u1EF1 \xE1n")}</h1>
            {translateUi(composer)}
          </div> : <>
            <div className="scroll" ref={scrollRef} onScroll={onScroll} onClick={handleCopyClick}>
              <div className="thread-view">
                {messages.map(m => <Message key={m.id} msg={m} models={models} language={language} onReject={async () => (await api.reject(threadId)).message} />)}
              </div>
            </div>
            <div className="dock">{translateUi(composer)}</div>
          </>}
      </main>

      {projectDialog && <ProjectDialog project={projectDialog.project} onClose={() => setProjectDialog(null)} onSaved={projectSaved} />}

      {contextProjectId && projects.find(p => p.id === contextProjectId) && <ContextModal project={projects.find(p => p.id === contextProjectId)} agents={agents} defaultAgent={agents.find(a => a.name === 'claude' && a.path && a.enabled !== false) ? 'claude' : agents.find(a => a.path && a.enabled !== false)?.name} onClose={() => setContextProjectId(null)} onDeepStarted={tid => {
      setContextProjectId(null);
      selectThread(tid);
    }} />}

      {settingsTab && <SettingsModal tab={settingsTab} setTab={setSettingsTab} onClose={() => setSettingsTab(null)} agents={agents} onAgentsChanged={reloadAgents} policy={policy} onPolicy={async p => setPolicy(await api.setPolicy(p))} quota={quota} onRefreshQuota={a => api.refreshQuota(a)} />}

      {permQueue[0] && <PermissionModal req={permQueue[0]} queued={permQueue.length - 1} onDecide={decide} />}
    </div>;
}