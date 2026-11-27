import React from 'react';
import Popover from './Popover.jsx';
import { IconCheck } from './Icons.jsx';
import { T, isEn } from '../lib/i18n.jsx';

/** Name shown for an account: its label, else the email it is signed in with. */
export function accountName(acc) {
  if (!acc) return '';
  if (acc.label) return acc.label;
  if (acc.email) return acc.email;
  return acc.id === 'default' ? (isEn() ? 'Main account' : 'Tài khoản chính') : (isEn() ? 'Account' : 'Tài khoản');
}

const IconUser = ({ size = 14 }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;

/**
 * Composer: which account of the selected CLI the next message uses. Shown only when the CLI
 * has more than one account. Each chat remembers its account, so chats on different accounts
 * can run at the same time.
 */
export default function AccountMenu({ accounts, account, onChange, onManage }) {
  if (!accounts || accounts.length < 2) return null;
  const cur = accounts.find((a) => a.id === account) ?? accounts[0];
  return <Popover title={isEn() ? 'Account' : 'Tài khoản'} className="menu-pop" trigger={<span className="acct-trigger"><IconUser size={13} />{accountName(cur)}</span>}>
    {(close) => <>
      <div className="pop-title"><T vi="Chạy bằng tài khoản" en="Run with account" /></div>
      {accounts.map((a) => <button key={a.id} className="pop-item" onClick={() => { onChange(a.id); close(); }}>
        <span className="pi">
          <span>{accountName(a)}</span>
          <span className="pi-desc">{[a.label && a.email, a.detail, a.signedIn === false && (isEn() ? 'Signed out' : 'Chưa đăng nhập')].filter(Boolean).join(' · ') || (a.id === 'default' ? (isEn() ? 'The CLI’s usual sign-in' : 'Đăng nhập sẵn có của CLI') : '')}</span>
        </span>
        {a.id === cur.id && <IconCheck size={15} />}
      </button>)}
      <div className="pop-sep" />
      <button className="pop-item" onClick={() => { close(); onManage(); }}><span className="pi"><span><T vi="Quản lý tài khoản…" en="Manage accounts…" /></span></span></button>
    </>}
  </Popover>;
}
