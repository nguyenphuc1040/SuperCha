import React,{useState,useEffect,useRef} from 'react';
import {useLanguage} from '../lib/i18n.jsx';
import './workbench.css';
const api=window.supercha;
const FINISHED=['done','needs_changes','failed','stopped','interrupted'];
const names={backlog:['Chưa làm','Backlog'],preparing:['Chuẩn bị','Preparing'],running:['Đang làm','Running'],done:['Đã làm xong','Completed'],needs_changes:['Cần sửa','Needs changes'],failed:['Có lỗi','Failed'],stopped:['Đã dừng','Stopped'],interrupted:['Bị gián đoạn','Interrupted'],applied:['Đã nhận vào dự án','Applied'],archived:['Đã cất','Archived'],blocked:['Chờ phụ thuộc','Blocked'],pending:['Đang chờ','Pending'],passed:['Đã đạt','Passed'],unverified:['Chưa kiểm chứng','Unverified'],sent:['Đã gửi','Sent'],addressed:['Đã xử lý','Addressed'],open:['Chưa gửi','Open'],dispatched:['Đã giao','Dispatched']};

export default function WorkBench({project,agents,initialId,onClose,onOpenThread,onPreview,onProfile}){
  const {language}=useLanguage(), en=language==='en',L=(vi,enText)=>en?enText:vi;
  const label=s=>names[s]?.[en?1:0] || s;
  const [items,setItems]=useState([]),[selected,setSelected]=useState(initialId || null),[item,setItem]=useState(null);
  const [tab,setTab]=useState(initialId?'run':'board'),[settings,setSettings]=useState(null);
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState('');
  const [title,setTitle]=useState(''),[goal,setGoal]=useState(''),[profile,setProfile]=useState(''),[repoIndex,setRepoIndex]=useState(0);
  const [profileName,setProfileName]=useState('');
  const [profileAgent,setProfileAgent]=useState(agents[0]?.name || ''),[profileModel,setProfileModel]=useState(''),[profileEffort,setProfileEffort]=useState('');
  const [profileMode,setProfileMode]=useState('single'),[profileAutonomy,setProfileAutonomy]=useState('ask');
  const dialog=useRef(null),latest=useRef(selected);
  latest.current=selected;
  const load=async()=>{const list=await api.workList(project.id);setItems(list);if(latest.current)setItem(list.find(w=>w.id===latest.current)||null);};
  const action=async(fn)=>{
    setPending(true);setError('');setNotice('');
    try{const result=await fn();await load();if(result?.text)setNotice(result.text);return result;}
    catch(e){setError(e.message);return null;}finally{setPending(false);}
  };
  useEffect(()=>{
    let disposed=false,timer;
    api.workList(project.id).then(x=>{if(!disposed)setItems(x);}).catch(e=>setError(e.message));
    api.workSettings(project.id).then(x=>{if(!disposed)setSettings({scripts:{},profiles:[],...x});}).catch(e=>setError(e.message));
    const off=api.onWorkChanged?.(e=>{if(e.projectId!==project.id || timer)return;timer=setTimeout(()=>{timer=null;load().catch(e=>setError(e.message));},350);});
    return()=>{disposed=true;clearTimeout(timer);off?.();};
  },[project.id]);
  useEffect(()=>{
    const before=document.activeElement;dialog.current?.focus();
    const key=e=>{
      if(document.querySelector('.permission-layer'))return;
      if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}
      if(e.key==='Tab'){
        const nodes=[...dialog.current.querySelectorAll('button:not(:disabled),input,textarea,select,[tabindex="0"]')].filter(n=>n.offsetParent!==null);
        const first=nodes[0],last=nodes.at(-1);
        if(e.shiftKey && (document.activeElement===first || document.activeElement===dialog.current)){e.preventDefault();last?.focus();}
        else if(!e.shiftKey && document.activeElement===last){e.preventDefault();first?.focus();}
      }
    };window.addEventListener('keydown',key);
    return()=>{window.removeEventListener('keydown',key);before?.focus?.();};
  },[]);
  useEffect(()=>{
    setRepoIndex(0);
    if(selected)api.workGet(selected).then(w=>{if(latest.current===selected)setItem(w);}).catch(e=>setError(e.message));
  },[selected]);
  const open=w=>{setSelected(w.id);setTab(w.status==='backlog'?'board':'run');setError('');};
  const visible=items.filter(w=>w.status!=='dispatched' && `${w.title} ${w.goal}`.toLowerCase().includes(query.toLowerCase()));
  const current=items.find(w=>w.id===selected)||item;
  const completed=current && FINISHED.includes(current.status),closed=current && ['applied','archived'].includes(current.status);
  return <div className="modal-backdrop wb-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="workbench" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="wb-title">
      <header className="wb-header"><div><h2 id="wb-title">{L('Công việc','Work')} · {project.name}</h2><p>{L('Giao việc, theo dõi và chạy lệnh kiểm tra','Delegate, track and run checks')}</p></div><button className="btn ghost" onClick={onClose}>{L('Đóng','Close')}</button></header>
      <nav className="wb-tabs" aria-label={L('Mục công việc','Work sections')}>{[['board',L('Bảng công việc','Board')],['run',L('Chi tiết & lệnh','Details & commands')],['settings',L('Thiết lập','Setup')]].map(([id,text])=><button key={id} className={tab===id?'active':''} onClick={()=>setTab(id)}>{text}</button>)}</nav>
      <div className="wb-feedback" aria-live="polite">{pending && <span>{L('Đang xử lý…','Working…')}</span>}{error && <div role="alert" className="err-box">{error}</div>}{notice && <pre>{notice}</pre>}</div>
      <div className="wb-body" aria-busy={pending}>
      {tab==='board' && <>
        <form className="wb-create" onSubmit={e=>{e.preventDefault();action(async()=>{const w=await api.workDraft(project.id,title,goal);setTitle('');setGoal('');setSelected(w.id);return w;});}}>
          <label>{L('Tên công việc','Task title')}<input required value={title} onChange={e=>setTitle(e.target.value)} /></label>
          <label>{L('Kết quả mong muốn','Desired outcome')}<textarea value={goal} onChange={e=>setGoal(e.target.value)} rows={2}/></label>
          <button className="btn primary" disabled={pending || !title.trim()}>{L('Thêm công việc','Add task')}</button>
        </form>
        <div className="wb-toolbar"><label>{L('Tìm công việc','Find task')}<input type="search" value={query} onChange={e=>setQuery(e.target.value)} /></label><label>{L('Cách giao việc','Work profile')}<select value={profile} onChange={e=>setProfile(e.target.value)}><option value="">{L('Tự chọn agent đang sẵn sàng','Choose an available agent')}</option>{settings?.profiles?.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label></div>
        <div className="wb-board">{[
          [L('Chưa làm','Backlog'),w=>w.status==='backlog'],[L('Đang làm','In progress'),w=>['preparing','running'].includes(w.status)],
          [L('Cần xem','Needs attention'),w=>FINISHED.includes(w.status)],[L('Đã đóng','Closed'),w=>['applied','archived','dispatched'].includes(w.status)],
        ].map(([name,filter])=><section className="wb-column" key={name}><h3>{name} <span>{visible.filter(filter).length}</span></h3>{visible.filter(filter).map(w=><article key={w.id} className={`wb-card ${selected===w.id?'selected':''}`}>
          <button className="wb-card-title" onClick={()=>open(w)}>{w.title}</button><span className={`wb-status ${w.status}`}>{label(w.status)}</span>
          <p>{w.goal?.slice(0,160)}</p>{w.error && <p className="wb-error">{w.error}</p>}
          {w.status==='backlog' && <button className="btn primary" disabled={pending} onClick={()=>action(async()=>{const thread=await api.workStart(w.id,{profileId:profile});onOpenThread(thread.id);setNotice(L('Đã giao việc.','Task started.'));return thread;})}>{L('Bắt đầu','Start')}</button>}
          {w.threadId && <button className="btn ghost" onClick={()=>{onOpenThread(w.threadId);onClose();}}>{L('Mở chat','Open chat')}</button>}
        </article>)}{!visible.some(filter) && <p className="muted">{L('Chưa có công việc','No tasks')}</p>}</section>)}</div>
      </>}
      {tab==='run' && <>
        <div className="wb-toolbar"><label>{L('Công việc','Task')}<select value={selected || ''} onChange={e=>setSelected(e.target.value)}><option value="">{L('Chọn công việc','Select task')}</option>{items.filter(w=>w.cwd).map(w=><option key={w.id} value={w.id}>{w.title} · {label(w.status)}</option>)}</select></label>
          {current?.cwd && <><span className={`wb-status ${current.status}`}>{label(current.status)}</span><button className="btn ghost" disabled={pending} onClick={()=>action(load)}>{L('Làm mới','Refresh')}</button>{!api.remote && <button className="btn ghost" onClick={()=>action(()=>api.openFile(current.cwd))}>{L('Mở thư mục','Open folder')}</button>}</>}
        </div>
        {current?.cwd ? <>
          <p className="wb-summary">{L('Agent làm trực tiếp trong thư mục dự án.','Agents work directly in the project folder.')}</p>
          <div className="wb-toolbar">
            {completed && <button className="btn ghost" disabled={pending} onClick={()=>action(()=>api.workRetry(selected))}>{L(current.team?'Tiếp tục / chạy lại phần lỗi':'Tiếp tục tác vụ',current.team?'Resume / retry failed tasks':'Continue task')}</button>}
            {['preparing','running'].includes(current.status) && <button className="btn ghost" disabled={pending} onClick={()=>action(()=>api.stop(current.threadId))}>{L('Dừng tác vụ','Stop task')}</button>}
            <span className="wb-status">{L('Kiểm tra từ app: ','App checks: ')}{label(current.verification?.status || 'unverified')}</span>
          </div>
          {current.tasks?.length>0 && <details className="wb-task-list"><summary>{L('Kế hoạch và tiến độ','Plan and progress')}</summary>{current.tasks.map(t=><div key={t.id}>{label(t.status)} · {t.title}{t.dependsOn?.length>0 && <small> ← {t.dependsOn.join(', ')}</small>}</div>)}</details>}
          {current.review && <details><summary>{L('Báo cáo reviewer','Reviewer report')}</summary><pre className="wb-report">{current.review}</pre></details>}
          {<>
            <label>{L('Thư mục chạy','Repository')}<select value={repoIndex} onChange={e=>setRepoIndex(Number(e.target.value))}>{current.repos?.map((r,i)=><option key={i} value={i}>{r.source}</option>)}</select></label>
            <div className="wb-jobs">{['setup','dev','test','cleanup'].map(kind=>{const job=current.jobs?.[`${repoIndex}:${kind}`];return <section key={kind}><h3>{({setup:L('Chuẩn bị','Setup'),dev:L('Chạy ứng dụng','Run app'),test:L('Kiểm tra','Test'),cleanup:L('Dọn tiến trình','Cleanup')})[kind]}</h3><p>{settings?.scripts?.[kind] || L('Chưa cấu hình lệnh','No command configured')}</p><span>{job && label(job.status)}</span><div className="wb-toolbar"><button className="btn ghost" disabled={pending || (closed && kind!=='cleanup') || job?.status==='running' || !settings?.scripts?.[kind]} onClick={()=>action(()=>api.workJob(selected,kind,repoIndex))}>{L('Chạy','Run')}</button><button className="btn ghost" disabled={pending || job?.status!=='running'} onClick={()=>action(()=>api.workStopJob(selected,kind,repoIndex))}>{L('Dừng','Stop')}</button>{job?.url && !api.remote && <button className="btn primary" onClick={()=>onPreview(job.url)}>{L('Xem ứng dụng','Preview app')}</button>}</div>{job?.log && <pre className="wb-log">{job.log}</pre>}</section>;})}</div>
          </>}
        </>:<p className="pad muted">{L('Chọn một công việc đã bắt đầu.','Select a task that has started.')}</p>}
      </>}
      {tab==='settings' && settings && <div className="wb-settings">
        <h3>{L('Lệnh theo dự án','Project commands')}</h3><p className="muted">{L('Lệnh chạy trên máy tính trong thư mục của tác vụ. Chuẩn bị chạy khi bắt đầu công việc; kiểm tra chạy trước review của nhóm agent. Các lệnh khác chạy khi bạn bấm nút.','Commands run on your PC in the task folder. Setup runs for new work; tests run before team review. Other commands run when you select Run.')}</p>
        {['setup','dev','test','cleanup'].map(kind=><label key={kind}>{({setup:L('Chuẩn bị','Setup'),dev:L('Chạy ứng dụng','Run app'),test:L('Kiểm tra','Test'),cleanup:L('Dọn tiến trình','Cleanup')})[kind]}<textarea value={settings.scripts?.[kind] || ''} rows={2} spellCheck={false} onChange={e=>setSettings(s=>({...s,scripts:{...s.scripts,[kind]:e.target.value}}))}/></label>)}
        <h3>{L('Cấu hình giao việc dùng lại','Reusable work profiles')}</h3><div className="wb-profiles">{settings.profiles?.map(p=><div key={p.id}><b>{p.name}</b><span>{p.agent} · {p.model || L('Mặc định','Default')} · {p.mode}</span><button className="btn ghost" onClick={()=>{onProfile(p);setNotice(L('Đã áp dụng cho khung chat.','Applied to the composer.'));}}>{L('Dùng trong chat','Use in chat')}</button><button className="btn ghost" onClick={()=>setSettings(s=>({...s,profiles:s.profiles.filter(x=>x.id!==p.id)}))}>{L('Gỡ','Remove')}</button></div>)}</div>
        <div className="wb-profile-form"><label>{L('Tên cấu hình','Profile name')}<input value={profileName} onChange={e=>setProfileName(e.target.value)}/></label><label>Agent<select value={profileAgent} onChange={e=>setProfileAgent(e.target.value)}>{agents.map(a=><option key={a.name} value={a.name}>{a.label || a.name}</option>)}</select></label><label>Model<input value={profileModel} onChange={e=>setProfileModel(e.target.value)} placeholder={L('Để trống dùng mặc định','Leave empty for default')}/></label><label>{L('Mức suy nghĩ','Reasoning effort')}<select value={profileEffort} onChange={e=>setProfileEffort(e.target.value)}>{['','low','medium','high','xhigh'].map(v=><option key={v} value={v}>{v || L('Mặc định','Default')}</option>)}</select></label><label>{L('Cách làm','Mode')}<select value={profileMode} onChange={e=>setProfileMode(e.target.value)}><option value="single">{L('Một agent','Single agent')}</option><option value="team">{L('Lập kế hoạch → làm → review','Plan → execute → review')}</option></select></label><label>{L('Quyền','Permissions')}<select value={profileAutonomy} onChange={e=>setProfileAutonomy(e.target.value)}><option value="ask">{L('Hỏi trước','Ask')}</option><option value="edits">{L('Tự sửa file','Allow edits')}</option><option value="full">{L('Tự thực hiện','Full autonomy')}</option></select></label><button className="btn ghost" disabled={!profileName.trim() || !profileAgent} onClick={()=>{setSettings(s=>({...s,profiles:[...(s.profiles || []),{id:globalThis.crypto?.randomUUID?.() || 'profile-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),name:profileName,agent:profileAgent,model:profileModel,effort:profileEffort,mode:profileMode,autonomy:profileAutonomy}]}));setProfileName('');}}>{L('Thêm cấu hình','Add profile')}</button></div>
        <button className="btn primary" disabled={pending} onClick={()=>action(async()=>{setSettings(await api.workSaveSettings(project.id,settings));setNotice(L('Đã lưu thiết lập dự án.','Project settings saved.'));})}>{L('Lưu thiết lập','Save settings')}</button>
      </div>}
      </div>
    </section>
  </div>;
}
