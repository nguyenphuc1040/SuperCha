import { T, t as translateUi } from "../lib/i18n.jsx";
import React, { useEffect, useRef, useState } from 'react';
import { IconChevron, IconDots, IconEdit, IconExternal, IconFolder, IconFolderOpen, IconPlus, IconSparkle, IconTrash, IconSettings } from './Icons.jsx';
function Menu({
  items,
  onClose
}) {
  const ref = useRef(null);
  useEffect(() => {
    const close = e => {
      if (!ref.current?.contains(e.target)) onClose();
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, []);
  return <div className="menu" ref={ref}>
      {items.map(it => <button key={it.label} className={`menu-item ${it.danger ? 'danger' : ''}`} onClick={() => {
      onClose();
      it.onClick();
    }}>
          {translateUi(it.icon)}{translateUi(it.label)}
        </button>)}
    </div>;
}
function ThreadRow({
  t,
  active,
  onSelect,
  onRename,
  onDelete
}) {
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(t.title);
  const [menu, setMenu] = useState(false);
  useEffect(() => setTitle(t.title), [t.title]);
  const commit = () => {
    setEditing(false);
    if (title.trim() && title !== t.title) onRename(t.id, title.trim());
  };
  return <div className={`thread ${active ? 'active' : ''}`} onClick={() => !editing && onSelect(t.id)} onDoubleClick={() => setEditing(true)}>
      {editing ? <input className="thread-edit" autoFocus value={title} onChange={e => setTitle(e.target.value)} onBlur={commit} onKeyDown={e => {
      if (e.key === 'Enter') commit();
      if (e.key === 'Escape') {
        setTitle(t.title);
        setEditing(false);
      }
    }} onClick={e => e.stopPropagation()} /> : <span className="thread-title">{translateUi(t.title)}</span>}
      {t.running && <span className="live-dot" title={translateUi("\u0110ang ch\u1EA1y")} />}
      <button className="icon-btn row-action" onClick={e => {
      e.stopPropagation();
      setMenu(true);
    }}><IconDots size={16} /></button>
      {menu && <Menu onClose={() => setMenu(false)} items={[{
      label: translateUi("\u0110\u1ED5i t\xEAn"),
      icon: <IconEdit size={15} />,
      onClick: () => setEditing(true)
    }, {
      label: translateUi("X\xF3a"),
      icon: <IconTrash size={15} />,
      danger: true,
      onClick: () => onDelete(t.id)
    }]} />}
    </div>;
}
export default function Sidebar({
  projects,
  threads,
  currentThreadId,
  currentProjectId,
  agents,
  onNewChat,
  onSelectThread,
  onAddProjects,
  onRemoveProject,
  onRevealProject,
  onProjectContext,
  onEditProject,
  onProjectSettings,
  onRenameThread,
  onDeleteThread,
  onOpenSettings
}) {
  const [collapsed, setCollapsed] = useState({});
  const [menu, setMenu] = useState(null);
  const [showAll, setShowAll] = useState({});
  return <aside className="sidebar">
      <div className="side-top">
        <span className="side-top-label"><T vi="Dự án & trò chuyện" en="Projects & chats" /></span>
        <button className="icon-btn" title={translateUi("Cu\u1ED9c tr\xF2 chuy\u1EC7n m\u1EDBi")} onClick={() => onNewChat(currentProjectId)}><IconEdit /></button>
      </div>

      <div className="side-scroll">
        <div className="side-section">
          <span><T vi="Dự án" en="Projects" /></span>
          <button className="icon-btn tiny" title={translateUi("Th\xEAm th\u01B0 m\u1EE5c d\u1EF1 \xE1n")} onClick={onAddProjects}><IconPlus size={16} /></button>
        </div>
        {projects.length === 0 && <button className="add-project" onClick={onAddProjects}><IconPlus size={16} /><T vi="Thêm thư mục dự án" en="Add project folder" /></button>}
        {projects.map(p => {
        const pts = threads.filter(t => t.projectId === p.id);
        const isOpen = !collapsed[p.id];
        const visible = showAll[p.id] ? pts : pts.slice(0, 8);
        return <div key={p.id} className="project">
              <div className={`project-row ${currentProjectId === p.id && !currentThreadId ? 'active' : ''}`} onClick={() => setCollapsed(c => ({
            ...c,
            [p.id]: !c[p.id]
          }))} title={(p.folders ?? [p.path]).join('\n')}>
                <span className="project-icon">{isOpen ? <IconFolderOpen size={17} /> : <IconFolder size={17} />}</span>
                <span className="project-name">{p.name}</span>
                {(p.folders?.length ?? 1) > 1 && <span className="project-count" title={p.folders.join('\n')}>{p.folders.length}</span>}
                <button className="icon-btn project-settings-action" title={translateUi('Cài đặt dự án') + ': ' + p.name} aria-label={translateUi('Cài đặt dự án') + ': ' + p.name} onClick={e => {
                  e.stopPropagation();
                  onProjectSettings(p.id);
                }}><IconSettings size={15} /></button>
                <button className="icon-btn row-action" title={translateUi("Chat m\u1EDBi trong d\u1EF1 \xE1n")} onClick={e => {
              e.stopPropagation();
              onNewChat(p.id);
            }}><IconEdit size={15} /></button>
                <button className="icon-btn row-action" onClick={e => {
              e.stopPropagation();
              setMenu(p.id);
            }}><IconDots size={16} /></button>
                {menu === p.id && <Menu onClose={() => setMenu(null)} items={[{
              label: translateUi('Cài đặt dự án'),
              icon: <IconSettings size={15} />,
              onClick: () => onProjectSettings(p.id)
            }, {
              label: translateUi('Chỉnh sửa dự án'),
              icon: <IconEdit size={15} />,
              onClick: () => onEditProject(p)
            }, {
              label: translateUi("Ng\u1EEF c\u1EA3nh d\u1EF1 \xE1n"),
              icon: <IconSparkle size={15} />,
              onClick: () => onProjectContext(p.id)
            }, {
              label: translateUi("M\u1EDF th\u01B0 m\u1EE5c"),
              icon: <IconExternal size={15} />,
              onClick: () => onRevealProject(p.id)
            }, {
              label: translateUi("G\u1EE1 kh\u1ECFi danh s\xE1ch"),
              icon: <IconTrash size={15} />,
              danger: true,
              onClick: () => onRemoveProject(p)
            }]} />}
              </div>
              {isOpen && <div className="threads">
                  {pts.length === 0 && <button className="thread empty" onClick={() => onNewChat(p.id)}><T vi="+ Cuộc trò chuyện mới" en="+ New chat" /></button>}
                  {visible.map(t => <ThreadRow key={t.id} t={t} active={t.id === currentThreadId} onSelect={onSelectThread} onRename={onRenameThread} onDelete={onDeleteThread} />)}
                  {pts.length > 8 && <button className="thread more" onClick={() => setShowAll(s => ({
              ...s,
              [p.id]: !s[p.id]
            }))}>
                      {showAll[p.id] ? translateUi("Thu g\u1ECDn") : `Xem thêm ${pts.length - 8}`}
                    </button>}
                </div>}
            </div>;
      })}
      </div>

      <div className="side-bottom">
        <button className="settings-btn" onClick={() => onOpenSettings('cli')}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></svg><T vi="Cài đặt" en="Settings" /><span className="cli-dots">
            {agents.map(a => <span key={a.name} className={`cli-dot ${a.path && a.enabled !== false ? 'on' : ''}`} title={`${a.label}: ${a.path ? translateUi("\u0111\xE3 c\xE0i") : translateUi("ch\u01B0a c\xE0i")}`} />)}
          </span>
        </button>
      </div>
    </aside>;
}