import React,{useState,useEffect,useRef,useMemo} from 'react';
import {useLanguage} from '../lib/i18n.jsx';
import {parseDiff,splitDiff} from '../lib/diff.mjs';
import './workbench.css';
const api=window.supercha;
const FINISHED=['done','needs_changes','failed','stopped','interrupted'];
const names={backlog:['Chưa làm','Backlog'],preparing:['Chuẩn bị','Preparing'],running:['Đang làm','Running'],done:['Đã làm xong','Completed'],needs_changes:['Cần sửa','Needs changes'],failed:['Có lỗi','Failed'],stopped:['Đã dừng','Stopped'],interrupted:['Bị gián đoạn','Interrupted'],applied:['Đã nhận vào dự án','Applied'],archived:['Đã cất','Archived'],blocked:['Chờ phụ thuộc','Blocked'],pending:['Đang chờ','Pending'],passed:['Đã đạt','Passed'],unverified:['Chưa kiểm chứng','Unverified'],sent:['Đã gửi','Sent'],addressed:['Đã xử lý','Addressed'],open:['Chưa gửi','Open'],dispatched:['Đã giao','Dispatched']};

export default function WorkBench({project,agents,initialId,onClose,onOpenThread,onPreview,onProfile}){
  const {language}=useLanguage(), en=language==='en',L=(vi,enText)=>en?enText:vi;
  const label=s=>names[s]?.[en?1:0] || s;
  const [items,setItems]=useState([]),[selected,setSelected]=useState(initialId || null),[item,setItem]=useState(null);
  const [tab,setTab]=useState(initialId?'review':'board'),[settings,setSettings]=useState(null);
  const [pending,setPending]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[query,setQuery]=useState('');
  const [changes,setChanges]=useState(null),[file,setFile]=useState(null),[diff,setDiff]=useState(''),[tree,setTree]=useState('');
  const [split,setSplit]=useState(false),[since,setSince]=useState(false),[location,setLocation]=useState(null),[comment,setComment]=useState('');
  const [title,setTitle]=useState(''),[goal,setGoal]=useState(''),[profile,setProfile]=useState(''),[repoIndex,setRepoIndex]=useState(0);
  const [gitInfo,setGitInfo]=useState([]),[commitMessage,setCommitMessage]=useState(''),[profileName,setProfileName]=useState('');
  const [profileAgent,setProfileAgent]=useState(agents[0]?.name || ''),[profileModel,setProfileModel]=useState(''),[profileEffort,setProfileEffort]=useState('');
  const [profileMode,setProfileMode]=useState('single'),[profileAutonomy,setProfileAutonomy]=useState('ask');
  const dialog=useRef(null),latest=useRef(selected),diffRequest=useRef(0);
  latest.current=selected;
  const load=async()=>{const list=await api.workList(project.id);setItems(list);if(latest.current)setItem(list.find(w=>w.id===latest.current)||null);};
  const loadChanges=async(id=selected)=>{if(!id)return;const result=await api.workChanges(id);if(latest.current!==id)return;setChanges(result);setItem(result.item);};
  const action=async(fn)=>{
    setPending(true);setError('');setNotice('');
    try{const result=await fn();await load();if(result?.text)setNotice(result.text);return result;}
    catch(e){setError(e.message);return null;}finally{setPending(false);}
  };
  useEffect(()=>{
    let disposed=false,timer;
    api.workList(project.id).then(x=>{if(!disposed)setItems(x);}).catch(e=>setError(e.message));
    api.workSettings(project.id).then(x=>{if(!disposed)setSettings({workspaceMode:'direct',scripts:{},profiles:[],...x});}).catch(e=>setError(e.message));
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
    setChanges(null);setFile(null);setDiff('');setLocation(null);setRepoIndex(0);
    if(selected)api.workGet(selected).then(w=>{if(latest.current===selected){setItem(w);setCommitMessage(w.title);if(w.cwd)loadChanges(selected).catch(e=>setError(e.message));}}).catch(e=>setError(e.message));
  },[selected]);
  useEffect(()=>{
    const token=++diffRequest.current;setDiff('');setLocation(null);
    if(!selected || !file)return;
    api.workDiff(selected,file.repoIndex,file.path,since).then(d=>{if(token===diffRequest.current){setDiff(d.text);setTree(d.tree);}}).catch(e=>{if(token===diffRequest.current)setError(e.message);});
  },[selected,file,since,changes]);
  const rows=useMemo(()=>parseDiff(diff).slice(0,6000),[diff]);
  const open=w=>{setSelected(w.id);setTab(w.status==='backlog'?'board':'review');setError('');};
  const visible=items.filter(w=>w.status!=='dispatched' && `${w.title} ${w.goal}`.toLowerCase().includes(query.toLowerCase()));
  const current=items.find(w=>w.id===selected)||item;
  const completed=current && FINISHED.includes(current.status),closed=current && ['applied','archived'].includes(current.status);
  const gitRepo=current?.repos?.[repoIndex];
  const refreshGit=async()=>setGitInfo(await api.workGit(selected));
  const gitAction=(name,input={})=>action(async()=>{const r=await api.workGitAction(selected,repoIndex,name,input);await refreshGit();await loadChanges();return r;});
  const lineButton=(row,side)=>{
    if(!row)return <span className="wb-diff-line wb-empty"/>;
    const number=side==='old'?row.oldLine:row.newLine;
    if(!number)return <div className={`wb-diff-line ${row.type}`}><span className="wb-code">{row.text}</span></div>;
    return <button type="button" className={`wb-diff-line ${row.type}`} title={L('Góp ý dòng','Comment on line')+' '+number} onClick={()=>setLocation({line:number,side})}>
      <span className="wb-number">{side==='old'?number:row.oldLine || ''}</span><span className="wb-number">{side==='new'?number:''}</span><span className="wb-code">{row.text}</span>
    </button>;
  };
  return <div className="modal-backdrop wb-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)onClose();}}>
    <section className="workbench" ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="wb-title">
      <header className="wb-header"><div><h2 id="wb-title">{L('Công việc','Work')} · {project.name}</h2><p>{L('Giao việc, kiểm tra và nhận thay đổi','Delegate, review and apply changes')}</p></div><button className="btn ghost" onClick={onClose}>{L('Đóng','Close')}</button></header>
      <nav className="wb-tabs" aria-label={L('Mục công việc','Work sections')}>{[['board',L('Bảng công việc','Board')],['review',L('Xem thay đổi','Changes')],['run',L('Chạy & Git','Run & Git')],['settings',L('Thiết lập','Setup')]].map(([id,text])=><button key={id} className={tab===id?'active':''} onClick={()=>{setTab(id);if(id==='run' && selected)action(refreshGit);}}>{text}</button>)}</nav>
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
          [L('Cần xem','Needs attention'),w=>FINISHED.includes(w.status)],[L('Đã nhận / đã cất','Applied / archived'),w=>['applied','archived','dispatched'].includes(w.status)],
        ].map(([name,filter])=><section className="wb-column" key={name}><h3>{name} <span>{visible.filter(filter).length}</span></h3>{visible.filter(filter).map(w=><article key={w.id} className={`wb-card ${selected===w.id?'selected':''}`}>
          <button className="wb-card-title" onClick={()=>open(w)}>{w.title}</button><span className={`wb-status ${w.status}`}>{label(w.status)}</span>
          <p>{w.goal?.slice(0,160)}</p><span className="muted small">{w.mode==='isolated'?L('Bản riêng','Isolated'):w.cwd?L('Làm trực tiếp','Direct'):''}</span>
          {w.error && <p className="wb-error">{w.error}</p>}
          {w.status==='backlog' && <button className="btn primary" disabled={pending} onClick={()=>action(async()=>{const thread=await api.workStart(w.id,{profileId:profile});onOpenThread(thread.id);setNotice(L('Đã giao việc.','Task started.'));return thread;})}>{L('Bắt đầu','Start')}</button>}
          {w.threadId && <button className="btn ghost" onClick={()=>{onOpenThread(w.threadId);onClose();}}>{L('Mở chat','Open chat')}</button>}
        </article>)}{!visible.some(filter) && <p className="muted">{L('Chưa có công việc','No tasks')}</p>}</section>)}</div>
      </>}
      {['review','run'].includes(tab) && <>
        <div className="wb-toolbar"><label>{L('Công việc','Task')}<select value={selected || ''} onChange={e=>setSelected(e.target.value)}><option value="">{L('Chọn công việc','Select task')}</option>{items.filter(w=>w.cwd).map(w=><option key={w.id} value={w.id}>{w.title} · {label(w.status)}</option>)}</select></label>
          {current?.cwd && <><span className={`wb-status ${current.status}`}>{label(current.status)}</span><button className="btn ghost" disabled={pending} onClick={()=>action(()=>loadChanges())}>{L('Cập nhật thay đổi','Refresh changes')}</button>{!api.remote && <button className="btn ghost" onClick={()=>action(()=>api.openFile(current.cwd))}>{L('Mở thư mục','Open folder')}</button>}</>}
        </div>
        {current?.cwd ? <>
          <p className="wb-summary">{current.status==='applied'?L('Thay đổi đã được nhận vào thư mục gốc. Bản riêng được giữ để tra cứu.','Changes have been applied to the source folder. The isolated workspace is retained for reference.'):current.status==='archived'?L('Bản làm việc đã được cất; file gốc không bị thay đổi.','Workspace archived; source files are unchanged.'):current.mode==='isolated'?L('Thay đổi nằm trong bản riêng. Nhận thay đổi sẽ kiểm tra xung đột rồi đưa vào thư mục gốc.','Changes are in an isolated workspace. Applying checks for conflicts before updating the source folder.'):L('Đang làm trực tiếp trong thư mục gốc. Diff chỉ hiển thị phần thay đổi kể từ lúc bắt đầu.','Working directly in the source folder. Diff shows changes since this task started.')}</p>
          <div className="wb-toolbar">
            {completed && <button className="btn ghost" disabled={pending} onClick={()=>action(()=>api.workRetry(selected,false))}>{L(current.team?'Tiếp tục / chạy lại phần lỗi':'Tiếp tục tác vụ',current.team?'Resume / retry failed tasks':'Continue task')}</button>}
            {['preparing','running'].includes(current.status) && <button className="btn ghost" disabled={pending} onClick={()=>action(()=>api.stop(current.threadId))}>{L('Dừng tác vụ','Stop task')}</button>}
            {completed && current.mode==='isolated' && <><button className="btn primary" disabled={pending} onClick={()=>action(()=>api.workApply(selected))}>{L('Nhận thay đổi vào dự án','Apply to project')}</button><button className="btn ghost" disabled={pending} onClick={()=>action(()=>api.workDiscard(selected))}>{L('Cất bản riêng','Archive workspace')}</button></>}
            <span className="wb-status">{L('Kiểm tra từ app: ','App checks: ')}{label(current.verification?.status || 'unverified')}</span>
          </div>
          {current.tasks?.length>0 && <details className="wb-task-list"><summary>{L('Kế hoạch và tiến độ','Plan and progress')}</summary>{current.tasks.map(t=><div key={t.id}>{label(t.status)} · {t.title}{t.dependsOn?.length>0 && <small> ← {t.dependsOn.join(', ')}</small>}</div>)}</details>}
          {tab==='review' && <>
            <div className="wb-toolbar"><label><input type="checkbox" checked={split} onChange={e=>setSplit(e.target.checked)}/>{L('Xem hai cột','Side by side')}</label><label><input type="checkbox" checked={since} onChange={e=>setSince(e.target.checked)}/>{L('Từ lần xem trước','Since last review')}</label><button className="btn ghost" disabled={pending} onClick={()=>action(async()=>{await api.workReviewed(selected);await loadChanges();setNotice(L('Đã lưu mốc review.','Review checkpoint saved.'));})}>{L('Lưu mốc đã xem','Save review checkpoint')}</button></div>
            <div className="wb-review">
              <aside className="wb-files">{changes?.repos?.map(r=><div key={r.index}><strong title={`${r.source} · ${r.branch || ''}`}>{r.source.split(/[\\/]/).filter(Boolean).at(-1)}</strong>{r.files.map(f=><button key={f.path} className={file?.repoIndex===r.index && file.path===f.path?'active':''} onClick={()=>setFile({...f,repoIndex:r.index})}><b>{f.status}</b> {f.path}</button>)}{!r.files.length && <p className="muted">{L('Không có thay đổi','No changes')}</p>}</div>)}{!changes?.repos?.length && <p>{L('Xem thay đổi cần dự án Git.','Changes view requires Git.')}</p>}</aside>
              <div className="wb-diff" aria-label={L('Nội dung thay đổi','Code changes')}>{file ? diff ? split ? splitDiff(rows).map((pair,i)=><div className="wb-diff-pair" key={i}>{lineButton(pair.left,'old')}{lineButton(pair.right,'new')}</div>):rows.map(row=><React.Fragment key={row.index}>{lineButton(row,row.side || 'new')}</React.Fragment>):<p className="pad muted">{L('Không có thay đổi văn bản ở mốc này.','No text changes at this checkpoint.')}</p>:<p className="pad muted">{L('Chọn file để xem thay đổi. Bấm dòng code để góp ý.','Choose a file. Select a code line to comment.')}</p>}</div>
            </div>
            {location && file && <form className="wb-comment" onSubmit={e=>{e.preventDefault();action(async()=>{await api.workComment(selected,{...location,file:file.path,repoIndex:file.repoIndex,text:comment,tree});setComment('');setLocation(null);});}}><label>{file.path}:{location.line} · {location.side==='old'?L('Bản cũ','Old'):L('Bản mới','New')}<textarea required autoFocus value={comment} onChange={e=>setComment(e.target.value)} placeholder={L('Mô tả điều cần sửa','Describe the requested change')}/></label><button className="btn primary" disabled={pending || !comment.trim()}>{L('Thêm góp ý','Add comment')}</button><button type="button" className="btn ghost" onClick={()=>setLocation(null)}>{L('Hủy','Cancel')}</button></form>}
            <div className="wb-comments"><h3>{L('Góp ý cho agent','Review comments')}</h3>{current.comments?.map(c=><div key={c.id}><b>{c.file}:{c.line}</b> · {label(c.status)}<p>{c.text}</p></div>)}{!current.comments?.length && <p className="muted">{L('Chưa có góp ý.','No comments yet.')}</p>}
              <button className="btn primary" disabled={pending || !completed || !current.comments?.some(c=>c.status==='open')} onClick={()=>action(async()=>{await api.workReviewed(selected);return api.workRetry(selected,true);})}>{L('Gửi góp ý và sửa lại','Send feedback and repair')}</button>
            </div>
            {current.review && <details><summary>{L('Báo cáo reviewer','Reviewer report')}</summary><pre className="wb-report">{current.review}</pre></details>}
          </>}
          {tab==='run' && <>
            <label>{L('Thư mục chạy','Repository')}<select value={repoIndex} onChange={e=>setRepoIndex(Number(e.target.value))}>{current.repos?.map((r,i)=><option key={i} value={i}>{r.source}</option>)}</select></label>
            <div className="wb-jobs">{['setup','dev','test','cleanup'].map(kind=>{const job=current.jobs?.[`${repoIndex}:${kind}`];return <section key={kind}><h3>{({setup:L('Chuẩn bị','Setup'),dev:L('Chạy ứng dụng','Run app'),test:L('Kiểm tra','Test'),cleanup:L('Dọn tiến trình','Cleanup')})[kind]}</h3><p>{settings?.scripts?.[kind] || L('Chưa cấu hình lệnh','No command configured')}</p><span>{job && label(job.status)}</span><div className="wb-toolbar"><button className="btn ghost" disabled={pending || (closed && kind!=='cleanup') || job?.status==='running' || !settings?.scripts?.[kind]} onClick={()=>action(()=>api.workJob(selected,kind,repoIndex))}>{L('Chạy','Run')}</button><button className="btn ghost" disabled={pending || job?.status!=='running'} onClick={()=>action(()=>api.workStopJob(selected,kind,repoIndex))}>{L('Dừng','Stop')}</button>{job?.url && !api.remote && <button className="btn primary" onClick={()=>onPreview(job.url)}>{L('Xem ứng dụng','Preview app')}</button>}</div>{job?.log && <pre className="wb-log">{job.log}</pre>}</section>;})}</div>
            <section className="wb-git"><h3>Git</h3><div className="wb-toolbar"><button className="btn ghost" disabled={pending} onClick={()=>action(refreshGit)}>{L('Cập nhật trạng thái Git','Refresh Git status')}</button><input aria-label={L('Nội dung commit','Commit message')} value={commitMessage} onChange={e=>setCommitMessage(e.target.value)}/></div>
              <div className="wb-toolbar">{[['commit','Commit'],['push','Push'],['pr',L('Tạo PR nháp','Create draft PR')],['rebase','Rebase'],['merge','Merge']].map(([name,text])=><button className="btn ghost" key={name} disabled={pending || !completed || current.mode!=='isolated' || !gitRepo?.isGit} onClick={()=>gitAction(name,{message:commitMessage,target:gitRepo?.base})}>{text}</button>)}</div>
              {gitInfo.map(r=><div key={r.index}><b>{r.source} · {r.branch}</b><pre className="wb-log">{r.status || L('Không có thay đổi','Clean')}</pre>{r.conflicts && <><p>{L('Sửa các file xung đột trong trình soạn thảo, rồi đánh dấu đã sửa.','Resolve conflicting files in your editor, then mark them resolved.')}</p>{r.conflicts.split('\n').filter(Boolean).map(f=><button className="btn ghost" key={f} onClick={()=>{setRepoIndex(r.index);action(async()=>{await api.workGitAction(selected,r.index,'resolve',{file:f});await refreshGit();});}}>{L('Đã sửa: ','Resolved: ')}{f}</button>)}</>}</div>)}
              <div className="wb-toolbar">{[['continue-rebase',L('Tiếp tục rebase','Continue rebase')],['abort-rebase',L('Hủy rebase','Abort rebase')],['abort-merge',L('Hủy merge','Abort merge')]].map(([name,text])=><button key={name} className="btn ghost" disabled={pending || !completed || current.mode!=='isolated'} onClick={()=>gitAction(name)}>{text}</button>)}</div>
            </section>
          </>}
        </>:<p className="pad muted">{L('Chọn một công việc đã bắt đầu.','Select a task that has started.')}</p>}
      </>}
      {tab==='settings' && settings && <div className="wb-settings">
        <h3>{L('Nơi agent làm việc','Where agents work')}</h3><label>{L('Mặc định của dự án','Project default')}<select value={settings.workspaceMode} onChange={e=>setSettings(s=>({...s,workspaceMode:e.target.value}))}><option value="direct">{L('Làm trực tiếp','Direct')}</option><option value="isolated">{L('Bản riêng bằng Git','Isolated Git workspace')}</option></select></label><p className="muted">{L('Bản riêng bắt đầu từ commit hiện tại, không mang theo thay đổi chưa commit. Mỗi repository có nhánh và thư mục riêng. Chọn làm trực tiếp cho dự án không dùng Git hoặc cần giữ môi trường đang mở.','Isolated work starts at the current commit and excludes uncommitted edits. Each repository has its own branch and directory. Use direct mode for non-Git projects or an existing running environment.')}</p>
        <h3>{L('Lệnh theo dự án','Project commands')}</h3><p className="muted">{L('Lệnh chạy trên máy tính trong thư mục của tác vụ. Chuẩn bị chạy khi tạo bản làm việc; kiểm tra chạy trước review của nhóm agent. Các lệnh khác chạy khi bạn bấm nút.','Commands run on your PC in the task folder. Setup runs for new work; tests run before team review. Other commands run when you select Run.')}</p>
        {['setup','dev','test','cleanup'].map(kind=><label key={kind}>{({setup:L('Chuẩn bị','Setup'),dev:L('Chạy ứng dụng','Run app'),test:L('Kiểm tra','Test'),cleanup:L('Dọn tiến trình','Cleanup')})[kind]}<textarea value={settings.scripts?.[kind] || ''} rows={2} spellCheck={false} onChange={e=>setSettings(s=>({...s,scripts:{...s.scripts,[kind]:e.target.value}}))}/></label>)}
        <h3>{L('Cấu hình giao việc dùng lại','Reusable work profiles')}</h3><div className="wb-profiles">{settings.profiles?.map(p=><div key={p.id}><b>{p.name}</b><span>{p.agent} · {p.model || L('Mặc định','Default')} · {p.mode}</span><button className="btn ghost" onClick={()=>{onProfile(p);setNotice(L('Đã áp dụng cho khung chat.','Applied to the composer.'));}}>{L('Dùng trong chat','Use in chat')}</button><button className="btn ghost" onClick={()=>setSettings(s=>({...s,profiles:s.profiles.filter(x=>x.id!==p.id)}))}>{L('Gỡ','Remove')}</button></div>)}</div>
        <div className="wb-profile-form"><label>{L('Tên cấu hình','Profile name')}<input value={profileName} onChange={e=>setProfileName(e.target.value)}/></label><label>Agent<select value={profileAgent} onChange={e=>setProfileAgent(e.target.value)}>{agents.map(a=><option key={a.name} value={a.name}>{a.label || a.name}</option>)}</select></label><label>Model<input value={profileModel} onChange={e=>setProfileModel(e.target.value)} placeholder={L('Để trống dùng mặc định','Leave empty for default')}/></label><label>{L('Mức suy nghĩ','Reasoning effort')}<select value={profileEffort} onChange={e=>setProfileEffort(e.target.value)}>{['','low','medium','high','xhigh'].map(v=><option key={v} value={v}>{v || L('Mặc định','Default')}</option>)}</select></label><label>{L('Cách làm','Mode')}<select value={profileMode} onChange={e=>setProfileMode(e.target.value)}><option value="single">{L('Một agent','Single agent')}</option><option value="team">{L('Lập kế hoạch → làm → review','Plan → execute → review')}</option></select></label><label>{L('Quyền','Permissions')}<select value={profileAutonomy} onChange={e=>setProfileAutonomy(e.target.value)}><option value="ask">{L('Hỏi trước','Ask')}</option><option value="edits">{L('Tự sửa file','Allow edits')}</option><option value="full">{L('Tự thực hiện','Full autonomy')}</option></select></label><button className="btn ghost" disabled={!profileName.trim() || !profileAgent} onClick={()=>{setSettings(s=>({...s,profiles:[...(s.profiles || []),{id:globalThis.crypto?.randomUUID?.() || 'profile-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2),name:profileName,agent:profileAgent,model:profileModel,effort:profileEffort,mode:profileMode,autonomy:profileAutonomy}]}));setProfileName('');}}>{L('Thêm cấu hình','Add profile')}</button></div>
        <button className="btn primary" disabled={pending} onClick={()=>action(async()=>{setSettings(await api.workSaveSettings(project.id,settings));setNotice(L('Đã lưu thiết lập dự án.','Project settings saved.'));})}>{L('Lưu thiết lập','Save settings')}</button>
      </div>}
      </div>
    </section>
  </div>;
}
