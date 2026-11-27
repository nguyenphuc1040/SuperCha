import { T, t as translateUi } from "../lib/i18n.jsx";
import React, { useEffect, useRef, useState } from 'react';
import Popover from './Popover.jsx';
import { IconArrowUp, IconPlus, IconStop, IconUsers, IconCheck } from './Icons.jsx';
import { ModelMenu, EffortMenu, ModeMenu, UsageRing } from './ComposerControls.jsx';
import AttachmentList, { saveBrowserFiles } from './Attachments.jsx';
export default function Composer({
  disabled,
  busy,
  onSend,
  onStop,
  placeholder,
  autoFocusKey,
  team,
  setTeam,
  available,
  agents,
  models,
  agent,
  model,
  effort,
  onModel,
  onEffort,
  autonomy,
  setAutonomy,
  quota,
  onRefreshQuota,
  onOpenSettings,
  onModelsUpdate
}) {
  const [text, setText] = useState('');
  const [files, setFiles] = useState([]);   // saved attachments waiting to be sent
  const [dragging, setDragging] = useState(false);
  const [attachError, setAttachError] = useState(null);
  const ref = useRef(null);
  const addFiles = async (list) => {
    setAttachError(null);
    try {
      const saved = await saveBrowserFiles(list);
      setFiles((f) => [...f, ...saved].slice(0, 10));
    } catch (e) { setAttachError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  };
  const pickFiles = async () => {
    setAttachError(null);
    try { const saved = await window.supercha.pickAttachments(); setFiles((f) => [...f, ...saved].slice(0, 10)); }
    catch (e) { setAttachError(e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')); }
  };
  const onPaste = (e) => {
    const list = [...(e.clipboardData?.files ?? [])];
    if (list.length) { e.preventDefault(); addFiles(list); }
  };
  useEffect(() => {
    ref.current?.focus();
  }, [autoFocusKey]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 280) + 'px';
  }, [text]);
  const submit = () => {
    const t = text.trim();
    if ((!t && !files.length) || disabled || busy) return;
    onSend(t, files);
    setText('');
    setFiles([]);
  };
  const toggleExec = n => {
    const ex = team.executors.includes(n) ? team.executors.filter(x => x !== n) : [...team.executors, n];
    setTeam({
      ...team,
      executors: ex
    });
  };
  const currentModel = models[agent]?.find(m => m.id === model);
  const agentInfo = agents.find(a => a.name === agent);
  return <div className="composer-wrap">
      <div className={`composer ${dragging ? 'dragging' : ''}`}
        onDragOver={(e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setDragging(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); }}
        onDrop={(e) => { e.preventDefault(); setDragging(false); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); }}>
        <AttachmentList items={files} onRemove={(i) => setFiles((f) => f.filter((_, j) => j !== i))} className="in-composer" />
        {attachError && <div className="att-error">{attachError}</div>}
        {team.on && <div className="team-bar">
            <span className="team-label"><IconUsers size={15} /><T vi="Nhóm agent" en="Agent team" /></span>
            <label><T vi="Lập kế hoạch" en="Plan" /><select value={team.planner} onChange={e => setTeam({
            ...team,
            planner: e.target.value
          })}>{available.map(a => <option key={a.name} value={a.name}>{translateUi(a.label)}</option>)}</select>
            </label>
            <label><T vi="Thực thi" en="Execute" />{available.map(a => <span key={a.name} className={`chip ${team.executors.includes(a.name) ? 'on' : ''}`} onClick={() => toggleExec(a.name)}>{translateUi(a.label)}</span>)}
            </label>
            <label>Review
              <select value={team.reviewer} onChange={e => setTeam({
            ...team,
            reviewer: e.target.value
          })}>{available.map(a => <option key={a.name} value={a.name}>{translateUi(a.label)}</option>)}</select>
            </label>
            <button className="team-off" onClick={() => setTeam({
          ...team,
          on: false
        })}><T vi="Tắt" en="Off" /></button>
          </div>}
        <div className="composer-row">
          <Popover up align="left" className="menu-pop" triggerClass="icon-btn plus-btn" title={translateUi("Th\xEAm")} trigger={<IconPlus size={20} />}>
            {close => <><button className="pop-item" onClick={() => { close(); pickFiles(); }}>
                <span className="pi"><span>📎 <T vi="Đính kèm ảnh / file" en="Attach images / files" /></span><span className="pi-desc"><T vi="Hoặc dán (Ctrl+V) / kéo thả vào khung chat" en="Or paste (Ctrl+V) / drop into the chat box" /></span></span>
              </button><button className="pop-item" onClick={() => {
            setTeam({
              ...team,
              on: !team.on
            });
            close();
          }}>
                <span className="pi"><span><IconUsers size={14} /><T vi="Nhóm agent" en="Agent team" /></span><span className="pi-desc"><T vi="Lập kế hoạch → làm song song → review chéo" en="Plan → parallel execution → cross review" /></span></span>
                {team.on && <IconCheck size={15} />}
              </button></>}
          </Popover>
          <textarea ref={ref} rows={1} value={text} disabled={disabled} placeholder={placeholder} onPaste={onPaste} onChange={e => setText(e.target.value)} onKeyDown={e => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            submit();
          }
        }} />
          {busy ? <button className="send stop" onClick={onStop} title={translateUi("D\u1EEBng")}><IconStop /></button> : <button className="send" onClick={submit} disabled={(!text.trim() && !files.length) || disabled} title={translateUi("G\u1EEDi (Enter)")}><IconArrowUp size={17} /></button>}
        </div>
      </div>
      <div className="composer-foot">
        <span className="grow" />
        <ModelMenu agents={agents} models={models} agent={agent} model={model} onChange={onModel} onOpenSettings={onOpenSettings} onModelsUpdate={onModelsUpdate} />
        <EffortMenu efforts={currentModel?.efforts} effort={effort} onChange={onEffort} />
        <ModeMenu mode={autonomy} onChange={setAutonomy} />
        <UsageRing agent={agent} agentLabel={agentInfo?.label ?? agent} quota={quota[agent]} hasQuota={agentInfo?.hasQuota && agentInfo?.path} onRefresh={onRefreshQuota} onSeeAll={() => onOpenSettings('usage')} />
      </div>
    </div>;
}