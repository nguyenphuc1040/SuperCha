import React from 'react';

const S = ({ children, size = 18, ...p }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" {...p}>{children}</svg>
);

export const IconEdit = (p) => <S {...p}><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></S>;
export const IconPlus = (p) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const IconFolder = (p) => <S {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" /></S>;
export const IconFolderOpen = (p) => <S {...p}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h7a2 2 0 0 1 2 2v1" /><path d="M3 7v10a2 2 0 0 0 2 2h12.5a2 2 0 0 0 1.9-1.4L21.5 12a1 1 0 0 0-1-1.3H8.2a2 2 0 0 0-1.9 1.4L4 19" /></S>;
export const IconChevron = (p) => <S {...p}><path d="m9 6 6 6-6 6" /></S>;
export const IconChevronDown = (p) => <S {...p}><path d="m6 9 6 6 6-6" /></S>;
export const IconTrash = (p) => <S {...p}><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" /></S>;
export const IconDots = (p) => <S {...p}><circle cx="5" cy="12" r="1" /><circle cx="12" cy="12" r="1" /><circle cx="19" cy="12" r="1" /></S>;
export const IconArrowUp = (p) => <S {...p} strokeWidth="2.2"><path d="M12 19V5M5 12l7-7 7 7" /></S>;
export const IconStop = (p) => <svg width={p.size ?? 14} height={p.size ?? 14} viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="5" width="14" height="14" rx="2.5" /></svg>;
export const IconCheck = (p) => <S {...p}><path d="m5 12 5 5L20 7" /></S>;
export const IconRefresh = (p) => <S {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /></S>;
export const IconCopy = (p) => <S {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></S>;
export const IconTool = (p) => <S {...p}><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18v3h3l6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4Z" /></S>;
export const IconUsers = (p) => <S {...p}><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6" /></S>;
export const IconShield = (p) => <S {...p}><path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6Z" /></S>;
export const IconGauge = (p) => <S {...p}><path d="M12 14 16 9" /><path d="M3.5 18a9 9 0 1 1 17 0" /></S>;
export const IconSidebar = (p) => <S {...p}><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M9 4v16" /></S>;
export const IconSearch = (p) => <S {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const IconExternal = (p) => <S {...p}><path d="M14 4h6v6M20 4l-9 9M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" /></S>;
export const IconSparkle = (p) => <S {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></S>;

export const IconSettings = (p) => <S {...p}><circle cx="12" cy="12" r="3" /><path d="m9 3-.7 2.1-2 .9-2.1-.4-2 3.5 1.4 1.7v2.4L2.2 15l2 3.5 2.1-.4 2 .9L9 21h4l.7-2.1 2-.9 2.1.4 2-3.5-1.4-1.7v-2.4L19.8 9l-2-3.5-2.1.4-2-.9L13 3Z" /></S>;
