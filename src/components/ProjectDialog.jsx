import React, { useEffect, useState } from 'react';
import { T, t as translateUi } from '../lib/i18n.jsx';
import { IconFolder, IconPlus } from './Icons.jsx';

const api = window.supercha;
const base = (p) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;

/**
 * Create or edit a project: a name and one or more source folders.
 * The first folder is the primary one (agents start there, .supercha/ lives there);
 * the others are given to the agents as additional folders.
 */
export default function ProjectDialog({ project, onClose, onSaved }) {
  const editing = !!project;
  const [name, setName] = useState(project?.name ?? '');
  const [folders, setFolders] = useState(project?.folders ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    const esc = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, []);
  // A new project opens the folder picker straight away, like Claude Desktop.
  useEffect(() => { if (!editing) addFolders(); }, []);

  async function addFolders() {
    const picked = await api.pickFolders();
    if (!picked.length) return;
    setFolders((list) => {
      const next = [...list];
      for (const p of picked) if (!next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
      return next;
    });
    setName((n) => n || base(picked[0]));
  }
  const remove = (i) => setFolders((list) => list.filter((_, j) => j !== i));
  const makePrimary = (i) => setFolders((list) => [list[i], ...list.filter((_, j) => j !== i)]);

  const save = async () => {
    setBusy(true); setError(null);
    try {
      const data = { name: name.trim() || base(folders[0]), folders };
      const p = editing ? await api.updateProject(project.id, data) : await api.createProject(data);
      onSaved(p);
    } catch (e) { setError(e.message); setBusy(false); }
  };

  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="project-dialog">
        <div className="pd-head">
          <h2>{editing ? <T vi="Chỉnh sửa dự án" en="Edit project" /> : <T vi="Tạo dự án" en="Create project" />}</h2>
          <button className="icon-btn" onClick={onClose} title="Esc">✕</button>
        </div>

        <label className="pd-label"><T vi="Tên dự án" en="Project name" /></label>
        <div className="pd-name">
          <IconFolder size={16} />
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder={folders[0] ? base(folders[0]) : translateUi('Ví dụ: Xóm nhỏ tuổi thơ')} autoFocus={editing} />
        </div>

        <div className="pd-label row-between">
          <span><T vi="Thư mục nguồn" en="Source folders" /></span>
          <span className="muted small"><T vi="Máy này" en="This computer" /></span>
        </div>
        <div className="pd-folders">
          {folders.map((f, i) => (
            <div key={f} className="pd-folder" title={f}>
              <IconFolder size={17} />
              <div className="pd-folder-text">
                <span className="pd-folder-name">{base(f)}{i === 0 && folders.length > 1 && <span className="pd-primary"><T vi="chính" en="primary" /></span>}</span>
                <span className="pd-folder-path">{f}</span>
              </div>
              {i > 0 && <button className="pd-link" onClick={() => makePrimary(i)}><T vi="Đặt làm chính" en="Make primary" /></button>}
              <button className="icon-btn tiny" onClick={() => remove(i)} title={translateUi('Bỏ thư mục này')}>✕</button>
            </div>
          ))}
          <button className="pd-add" onClick={addFolders}><IconPlus size={17} /> <T vi="Thêm thư mục" en="Add folder" /></button>
        </div>
        {folders.length > 1 && (
          <p className="muted small pd-hint">
            <T vi="Agent làm việc trong thư mục chính và được quyền đọc/sửa các thư mục còn lại. Ngữ cảnh dự án quét tất cả các thư mục."
               en="Agents work in the primary folder and can read/edit the others. Project context scans every folder." />
          </p>
        )}
        {error && <div className="err-box">{error}</div>}

        <div className="pd-actions">
          <button className="btn primary" disabled={!folders.length || busy} onClick={save}>
            {editing ? <T vi="Lưu" en="Save" /> : <T vi="Tạo dự án" en="Create project" />}
          </button>
        </div>
      </div>
    </div>
  );
}
