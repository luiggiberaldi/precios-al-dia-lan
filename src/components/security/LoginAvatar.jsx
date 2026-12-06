import React from 'react';
import { Crown, ShieldCheck, Package, ShoppingBag } from 'lucide-react';
import { normalizeRole, ROLES } from '../../security/permissions';

/**
 * Fuente única de verdad visual para los 4 roles del sistema.
 * Usada en Login LAN/Nube (NubeMemberCard), Login local (UserCard) y modal de PIN (LoginPinModal).
 */
export const ROLE_VISUALS = Object.freeze({
  [ROLES.DUENO]: Object.freeze({
    bg: 'from-[#01696f] to-[#01494d]',
    text: 'text-white',
    ring: 'ring-[3px] ring-brand/25 shadow-lg shadow-brand/25',
    depth: 'bg-brand/20',
    pill: 'text-brand bg-brand-light/85 dark:bg-brand/20 border-brand/25',
    badgeBg: 'bg-gradient-to-br from-amber-300 to-amber-500 border-amber-100/80 shadow-[0_4px_14px_rgba(245,158,11,0.45)]',
    badgeIconCls: 'text-amber-950 fill-amber-100',
    Icon: Crown,
  }),
  [ROLES.ENCARGADO]: Object.freeze({
    bg: 'from-indigo-600 to-indigo-800',
    text: 'text-white',
    ring: 'ring-[3px] ring-indigo-500/25 shadow-lg shadow-indigo-500/25',
    depth: 'bg-indigo-500/20',
    pill: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200/80 dark:border-indigo-800/60',
    badgeBg: 'bg-white dark:bg-slate-800 border-indigo-200 dark:border-indigo-700 shadow-md',
    badgeIconCls: 'text-indigo-600 dark:text-indigo-400',
    Icon: ShieldCheck,
  }),
  [ROLES.INVENTARIO]: Object.freeze({
    bg: 'from-amber-500 to-orange-600',
    text: 'text-white',
    ring: 'ring-[3px] ring-amber-500/25 shadow-lg shadow-amber-500/25',
    depth: 'bg-amber-500/20',
    pill: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800/60',
    badgeBg: 'bg-white dark:bg-slate-800 border-amber-200 dark:border-amber-700 shadow-md',
    badgeIconCls: 'text-amber-600 dark:text-amber-400',
    Icon: Package,
  }),
  [ROLES.CAJERO]: Object.freeze({
    bg: 'from-slate-600 to-slate-800',
    text: 'text-white',
    ring: 'ring-[3px] ring-slate-400/25 shadow-lg shadow-slate-500/20',
    depth: 'bg-slate-400/25',
    pill: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700',
    badgeBg: 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 shadow-md',
    badgeIconCls: 'text-slate-600 dark:text-slate-300',
    Icon: ShoppingBag,
  }),
});

export function getRoleVisual(userOrRole) {
  const role = normalizeRole(userOrRole) || ROLES.CAJERO;
  return ROLE_VISUALS[role] || ROLE_VISUALS[ROLES.CAJERO];
}

export function getAvatarInitials(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'US';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export default function LoginAvatar({ user, size = 'lg', showBadge = false }) {
  const initials = getAvatarInitials(user?.nombre);
  const visual = getRoleVisual(user);
  const BadgeIcon = visual.Icon;
  const sizeClasses = size === 'lg' ? 'w-28 h-28 text-3xl tracking-tight' : 'w-10 h-10 text-sm';

  return (
    <div className="relative inline-flex">
      <div
        className={`${sizeClasses} rounded-2xl bg-gradient-to-br ${visual.bg} ${visual.ring} flex items-center justify-center font-black ${visual.text} select-none`}
      >
        {initials}
      </div>
      {showBadge && size === 'lg' && BadgeIcon && (
        <div
          className={`absolute -top-2.5 -left-2.5 z-30 p-1.5 rounded-full border ${visual.badgeBg}`}
          aria-hidden="true"
        >
          <BadgeIcon size={17} className={visual.badgeIconCls} strokeWidth={2.4} />
        </div>
      )}
    </div>
  );
}
