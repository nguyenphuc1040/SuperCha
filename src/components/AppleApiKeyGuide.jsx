import React,{useState} from 'react';
import {PipelineIcon,ServiceIcon} from './PipelineVisuals.jsx';
export default function AppleApiKeyGuide({onImport,busy,canImport}){
 const [error,setError]=useState('');
 const open=async url=>{setError('');try{await window.supercha.openExternal(url);}catch(e){setError(e.message);}};
 const link=(label,url)=><button type="button" className="oauth-cloud-link" onClick={()=>open(url)}><PipelineIcon name="link" size={14}/>{label}<span aria-hidden="true">↗</span></button>;
 const portal='https://appstoreconnect.apple.com/';
 return <div className="oauth-setup-guide apple-key-guide"><div className="oauth-guide-intro"><span className="pipeline-service-icon"><ServiceIcon service="app-store"/></span><div><h4>Kết nối Apple bằng Team API key</h4><p>Form này dùng Key ID, Issuer ID và file .p8. Bạn đăng nhập Apple trên website; SuperCha không yêu cầu mật khẩu hoặc mã 2FA của bạn.</p></div></div>
 <ol className="oauth-steps">
 <li><div><h5>Đăng nhập App Store Connect</h5><p>Chọn đúng team đang quản lý ứng dụng, rồi vào Users and Access → Integrations → App Store Connect API.</p>{link('Mở App Store Connect',portal)}</div></li>
 <li><div><h5>Xin quyền API nếu chưa được bật</h5><p>Nếu thấy Request Access, nhờ Account Holder gửi yêu cầu. Đợi Apple chấp thuận rồi tiếp tục.</p>{link('Xem hướng dẫn quyền API của Apple','https://developer.apple.com/help/app-store-connect/get-started/app-store-connect-api')}</div></li>
 <li><div><h5>Tạo Team API key</h5><p>Account Holder hoặc Admin mở Team Keys → Generate API Key (hoặc nút +). Đặt tên “SuperCha”, chọn quyền cần dùng rồi bấm Generate.</p><p>Team key có phạm vi trên toàn bộ ứng dụng của team. Chọn vai trò phù hợp với tác vụ; không cấp Admin chỉ để thử kết nối.</p>{link('Mở Apple để tạo key',portal)}</div></li>
 <li><div><h5>Lưu Key ID, Issuer ID và tải .p8</h5><p>Sao chép Key ID của key và Issuer ID của team; tải private key .p8. Issuer ID không phải Team ID. Lưu bản key gốc ở nơi an toàn.</p><p>Private key chỉ tải được một lần. Nếu mất hoặc lộ key, thu hồi và tạo key mới.</p></div></li>
 <li><div><h5>Import vào project và kiểm tra</h5><p>Điền Bundle ID, Key ID và Issuer ID trong form phía trên, rồi import file .p8. Bấm Kiểm tra kết nối sau khi lưu.</p><button className="pipeline-primary" disabled={busy||!canImport} onClick={onImport}><PipelineIcon name="key" size={15}/>Import private key .p8</button>{!canImport&&<p>Điền Key ID và Issuer ID ở phía trên để bật nút import.</p>}</div></li>
 </ol>
 <div className="pipeline-tip"><PipelineIcon name="shield" size={18}/><span>Key được mã hóa riêng cho project trong SuperCha. File gốc vẫn còn trên máy; không gửi .p8 vào chat hoặc commit vào Git.</span></div>
 <p className="oauth-guide-note">Kiểm tra kết nối chỉ đọc thông tin app, không upload hoặc gửi xét duyệt. Thành công chưa xác nhận toàn bộ quyền phát hành. Build/ký iOS vẫn cần môi trường Apple phù hợp.</p>
 <details><summary>Nếu kết nối bị lỗi</summary><ul><li><b>Không có Team Keys:</b> kiểm tra đúng team, vai trò và quyền API.</li><li><b>401:</b> kiểm tra bộ Key ID, Issuer ID và .p8 có khớp, key chưa bị thu hồi, giờ hệ thống chính xác.</li><li><b>403:</b> kiểm tra quyền của key.</li><li><b>Không tìm thấy app:</b> kiểm tra Bundle ID và ứng dụng đã có trên App Store Connect.</li><li><b>Individual key:</b> form hiện tại yêu cầu Team API key có Issuer ID.</li></ul></details>
 {link('Tài liệu tạo API key của Apple','https://developer.apple.com/documentation/appstoreconnectapi/creating-api-keys-for-app-store-connect-api')}
 {error&&<p role="alert" className="platform-auth-error">{error}</p>}
 </div>;
}
