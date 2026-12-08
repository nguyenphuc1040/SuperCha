import React from 'react';
export function PipelineIcon({name,size=20,...props}){
 const paths={sparkle:<><path d="m12 3 2.6 6.4L21 12l-6.4 2.6L12 21l-2.6-6.4L3 12l6.4-2.6Z"/><path d="m20 2 .6 1.4L22 4l-1.4.6L20 6l-.6-1.4L18 4l1.4-.6Z"/></>,grid:<><rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/></>,shield:<><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m8 12 3 3 5-6"/></>,history:<><path d="M3 11a9 9 0 1 1 2 7M3 4v7h7"/><path d="M12 7v5l3 2"/></>,link:<><path d="m10 13 4-4M8 16l-1 1a4 4 0 0 1-6-6l4-4a4 4 0 0 1 6 0M16 8l1-1a4 4 0 0 1 6 6l-4 4a4 4 0 0 1-6 0" transform="translate(1 0) scale(.92)"/></>,rocket:<><path d="M14 5c4-3 7-2 7-2s1 3-2 7l-7 7-5-5Z"/><path d="m7 12-4 1 1-5 6-1m2 10-1 4 5-1 1-6M6 16l-3 5 5-3"/><circle cx="16" cy="8" r="1.5"/></>,folder:<path d="M3 7V5h6l2 2h10v13H3Z"/>,play:<path d="m9 5 11 7-11 7Z"/>,check:<path d="m5 12 4 4L19 6"/>,key:<><circle cx="8" cy="9" r="5"/><path d="m12 13 8 8m-3-3 3-3m-6 0 3-3"/></>};
 return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name]||paths.grid}</svg>;
}
export const SERVICES=[
 {id:'google-play',name:'Google Play',description:'Bản build Android & phát hành',color:'#56c89b'},
 {id:'admob',name:'AdMob',description:'Doanh thu & hiệu quả quảng cáo',color:'#efab66'},
 {id:'firebase',name:'Firebase',description:'Hosting & triển khai ứng dụng',color:'#f6c75c'},
 {id:'app-store',name:'App Store Connect',description:'TestFlight & phát hành iOS',color:'#75a9ff'},
];
export function ServiceIcon({service,size=26}){
 return <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">{service==='google-play'?<><path d="M6 4 20 16 6 28Z" fill="#5bd2aa"/><path d="m6 4 18 10-4 2Z" fill="#75baff"/><path d="m20 16 4 2L6 28Z" fill="#f5848d"/><path d="m20 16 4-2 3.5 2-3.5 2Z" fill="#f5ce67"/></>:service==='admob'?<><path d="M9 24V10a6 6 0 0 1 11-3l7 12" stroke="#ee786d" strokeWidth="7" strokeLinecap="round"/><circle cx="9" cy="24" r="4" fill="#77aaff"/><circle cx="27" cy="20" r="3.5" fill="#f5c85b"/></>:service==='firebase'?<><path d="m6 24 4-21 6 12 4-8 6 19-10 5Z" fill="#f6c34e"/><path d="m6 24 10-9 4-8 6 19-10 5Z" fill="#f09b3f"/><path d="m6 24 10 7 10-5-10-11Z" fill="#ffcf60"/></>:<><path d="m12 6 13 22M20 6 7 28M5 22h22" stroke="#88b9ff" strokeWidth="3.6" strokeLinecap="round"/></>}</svg>;
}
export function RunStatus({status,approved}){const labels={prepared:'Sẵn sàng duyệt',preparing:'Đang chuẩn bị',publishing:'Đang phát hành',submitted:'Đã gửi',failed:'Thất bại',cancelled:'Đã dừng',interrupted:'Bị gián đoạn'};return <span className={'pipeline-status status-'+(approved?'approved':status)}><i/>{approved?'Đã duyệt':labels[status]||status}</span>;}
