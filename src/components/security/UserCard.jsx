import React from 'react';
import LoginAvatar, { getRoleVisual } from './LoginAvatar';
import { getRoleLabel } from '../../security/permissions';

const toTitleCase = (str) => {
  if (!str) return '';
  return str.toLowerCase().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
};

export default function UserCard({ user, onClick }) {
  const visual = getRoleVisual(user);

  return (
    <button
      type="button"
      onClick={onClick}
      className="group relative flex flex-col items-center justify-start w-full min-w-[144px] sm:w-[176px] rounded-[24px] bg-white/95 dark:bg-slate-900/95 border border-slate-200/80 dark:border-slate-800 px-4 pt-6 pb-5 shadow-[0_4px_16px_rgba(15,23,42,0.05)] hover:shadow-[0_12px_28px_rgba(1,105,111,0.12)] hover:border-brand/35 dark:hover:border-brand/40 hover:-translate-y-1 active:translate-y-0 active:scale-[0.97] transition-all duration-200 cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-brand/30"
    >
      <div className="relative mb-4 transition-transform duration-200 group-hover:scale-[1.03]">
        <LoginAvatar user={user} showBadge />
      </div>

      <div className="text-center w-full space-y-1.5">
        <h3 className="text-[15px] sm:text-base font-extrabold text-slate-800 dark:text-white leading-snug line-clamp-2 break-words w-full">
          {toTitleCase(user.nombre)}
        </h3>
        <span className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-[0.14em] ${visual.pill}`}>
          {getRoleLabel(user)}
        </span>
      </div>
    </button>
  );
}
