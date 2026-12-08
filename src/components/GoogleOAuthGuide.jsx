import React,{useState} from 'react';
import {PipelineIcon} from './PipelineVisuals.jsx';
const platforms={
 'google-play':{api:'Google Play Android Developer API',apiId:'androidpublisher.googleapis.com',scope:'https://www.googleapis.com/auth/androidpublisher',note:'Tài khoản đăng nhập cần được cấp quyền đối với ứng dụng trong Play Console. OAuth client không tự cấp quyền phát hành.'},
 admob:{api:'AdMob API',apiId:'admob.googleapis.com',scope:'https://www.googleapis.com/auth/admob.report',note:'Đăng nhập đúng tài khoản có quyền truy cập AdMob. SuperCha chỉ xin quyền đọc báo cáo.'},
 firebase:{api:'Firebase Management API',apiId:'firebase.googleapis.com',scope:'https://www.googleapis.com/auth/cloud-platform',note:'Tài khoản cần quyền IAM trên Firebase project. Scope cloud-platform rộng; quyền thao tác thực tế vẫn do IAM quyết định.'},
};
export default function GoogleOAuthGuide({service,onImport,busy,shared=false}){
 const config=platforms[service];const [error,setError]=useState('');
 const open=async url=>{setError('');try{await window.supercha.openExternal(url);}catch(e){setError(e.message);}};
 const link=(label,url)=><button className="oauth-cloud-link" type="button" onClick={()=>open(url)}><PipelineIcon name="link" size={14}/>{label}<span aria-hidden="true">↗</span></button>;
 return <div className="oauth-setup-guide"><div className="oauth-guide-intro"><span className="google-letter">G</span><div><h4>Đăng nhập bằng tài khoản Google của bạn</h4><p>OAuth client nhận diện SuperCha; tài khoản Google xác định ai cấp quyền. SuperCha cho phép thiết lập client chung một lần cho toàn ứng dụng, hoặc dùng client riêng cho project nếu cần.</p></div></div>
 <ol className="oauth-steps">
 <li><div><h5>Chọn hoặc tạo Google Cloud project</h5><p>Dùng một Cloud project bạn quản lý, ví dụ “SuperCha Integrations”. Giữ cùng project này trong các bước tiếp theo.</p>{link('Mở Google Cloud','https://console.cloud.google.com/projectselector2/home/dashboard')}</div></li>
 <li><div><h5>Bật {config.api}</h5><p>Chọn đúng Cloud project ở thanh trên cùng rồi bấm Enable. Với Firebase deploy, có thể cần thêm API tùy dịch vụ.</p>{link('Mở trang bật API','https://console.cloud.google.com/apis/library/'+config.apiId)}</div></li>
 <li><div><h5>Thiết lập màn hình cấp quyền</h5><p>Trong Google Auth Platform, bấm Get started nếu chưa thiết lập. Điền tên ứng dụng “SuperCha Personal”, email hỗ trợ và email liên hệ. Với Gmail cá nhân, chọn External. Trong Audience → Test users, thêm email bạn sẽ đăng nhập.</p><div>{link('Branding','https://console.cloud.google.com/auth/branding')}{link('Audience & Test users','https://console.cloud.google.com/auth/audience')}</div><p>Trong Data Access, thêm quyền tương ứng:</p><code>{config.scope}</code>{link('Mở Data Access','https://console.cloud.google.com/auth/scopes')}</div></li>
 <li><div><h5>Tạo client loại Desktop app</h5><p>Clients → Create client → Application type: Desktop app → đặt tên “SuperCha Desktop” → Create. Tải file JSON của client về máy. Không chọn Web application; không cần tự nhập redirect URI cho Desktop app.</p>{link('Mở Clients để tạo OAuth client','https://console.cloud.google.com/auth/clients')}</div></li>
 <li><div><h5>{shared?"Thiết lập client chung rồi đăng nhập từng dịch vụ":"Import JSON và đăng nhập trong SuperCha"}</h5><p>Chọn file JSON vừa tải bằng nút dưới đây. Sau đó bấm Đăng nhập Google, chọn tài khoản đã thêm vào Test users và chấp thuận quyền trong trình duyệt. Quay lại app bấm Kiểm tra kết nối.</p><button className="pipeline-primary" disabled={busy} onClick={onImport}><PipelineIcon name="key" size={15}/>{shared?"Import OAuth client chung cho SuperCha":"Import OAuth Desktop client JSON"}</button></div></li>
 </ol>
 <div className="pipeline-tip"><PipelineIcon name="shield" size={18}/><span>Không nhập mật khẩu Google vào SuperCha. File JSON và refresh token được mã hóa riêng cho project; không dán chúng vào chat hoặc commit vào Git.</span></div>
 <p className="oauth-guide-note">{config.note} Với các quyền này, chế độ Testing thường làm refresh token hết hạn sau 7 ngày; bạn có thể cần đăng nhập lại.</p>
 <details><summary>Nếu đăng nhập bị lỗi</summary><ul><li><b>Access blocked / 403:</b> kiểm tra email đã nằm trong Test users và có quyền trên dịch vụ.</li><li><b>redirect_uri_mismatch:</b> tạo lại client đúng loại Desktop app rồi import lại.</li><li><b>API disabled:</b> bật API trong Cloud project đã tạo OAuth client.</li><li><b>Ứng dụng chưa được xác minh:</b> chỉ tiếp tục khi bạn nhận diện đúng client do mình tạo; không vượt qua cảnh báo với ứng dụng lạ.</li></ul></details>
 {link('Tài liệu OAuth Desktop của Google','https://developers.google.com/identity/protocols/oauth2/native-app')}
 {error&&<p role="alert" className="platform-auth-error">{error}</p>}
 </div>;
}
