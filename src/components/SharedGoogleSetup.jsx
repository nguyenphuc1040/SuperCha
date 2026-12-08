import React,{useEffect,useState} from 'react';
import GoogleOAuthGuide from './GoogleOAuthGuide.jsx';
import {PipelineIcon} from './PipelineVisuals.jsx';
export default function SharedGoogleSetup(){
 const api=window.supercha;const [info,setInfo]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[help,setHelp]=useState(false);
 useEffect(()=>{const refresh=()=>api.sharedGoogle().then(setInfo).catch(e=>setError(e.message));refresh();return api.onPipelinesChanged?.(refresh);},[]);
 const run=async fn=>{setError('');setBusy(true);try{setInfo(await fn());}catch(e){setError(e.message);}finally{setBusy(false);}};
 return <div className="pipeline-ai-card shared-google-setup"><div className="pipeline-ai-heading"><span className="pipeline-ai-icon google-letter">G</span><div><span className="pipeline-eyebrow">DÙNG CHUNG TOÀN ỨNG DỤNG</span><h3>Đăng nhập Google cho SuperCha</h3></div><span className="pipeline-preview-badge">{info?.configured?'Đã thiết lập client chung':'Cần thiết lập một lần'}</span></div>
 <p>{info?.configured?'Các project dùng chung OAuth client này. Bấm Đăng nhập Google ở dịch vụ bên dưới để chọn tài khoản; không cần import lại JSON.':'Chưa có OAuth client đăng ký sẵn. Import OAuth Desktop client một lần tại đây; mọi project sau đó chỉ cần bấm Đăng nhập Google.'} Tài khoản, refresh token và quyền vẫn tách riêng theo project và dịch vụ.</p>
 {info?.configured&&<code className="shared-google-client-id">{info.clientId}</code>}
 <button className="pipeline-primary" disabled={busy} onClick={()=>run(()=>api.importSharedGoogle())}><PipelineIcon name="key" size={15}/>{info?.configured?'Thay OAuth client chung':'Thiết lập Google một lần (import JSON)'}</button>
 <button aria-expanded={help} onClick={()=>setHelp(v=>!v)}>{help?'Ẩn hướng dẫn thiết lập chung':'Hướng dẫn thiết lập client chung'}</button>
 {info?.configured&&<details><summary>Thay hoặc xóa client chung</summary><p>Thay/xóa cấu hình này sẽ ngắt các phiên dùng client chung và hủy phê duyệt liên quan. Service Account và client riêng của project được giữ nguyên. Thao tác này không thu hồi token trên Google.</p><button disabled={busy} onClick={()=>run(()=>api.removeSharedGoogle())}>Xóa client chung và ngắt các phiên dùng chung</button></details>}
 {help&&<><div className="pipeline-tip"><PipelineIcon name="grid" size={17}/><span>Dùng cùng một Cloud project cho client chung. Bật AdMob API, Google Play Android Developer API và Firebase Management API theo dịch vụ bạn sử dụng. Trong Data Access thêm các scope admob.report, androidpublisher và cloud-platform tương ứng. Google vẫn xin cấp quyền riêng khi đăng nhập từng dịch vụ.</span></div><GoogleOAuthGuide service="admob" busy={busy} onImport={()=>run(()=>api.importSharedGoogle())} shared/></>}
 {error&&<p className="platform-auth-error" role="alert">{error}</p>}
 </div>;
}
