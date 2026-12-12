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
    ring: 'ring-1 ring-inset ring-white/15 shadow-md shadow-brand/20',
    depth: 'bg-brand/15',
    pill: 'text-brand bg-brand-light/90 dark:bg-brand/20 border-brand/25',
    badgeBg: 'bg-gradient-to-br from-amber-300 to-amber-500 ring-[3px] ring-white dark:ring-slate-900 shadow-sm',
    badgeIconCls: 'text-amber-950 fill-amber-100',
    Icon: Crown,
  }),
  [ROLES.ENCARGADO]: Object.freeze({
    bg: 'from-indigo-600 to-indigo-800',
    text: 'text-white',
    ring: 'ring-1 ring-inset ring-white/15 shadow-md shadow-indigo-500/20',
    depth: 'bg-indigo-500/15',
    pill: 'text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border-indigo-200/80 dark:border-indigo-800/60',
    badgeBg: 'bg-white dark:bg-slate-800 border border-indigo-200/90 dark:border-indigo-700 ring-[3px] ring-white dark:ring-slate-900 shadow-sm',
    badgeIconCls: 'text-indigo-600 dark:text-indigo-400',
    Icon: ShieldCheck,
  }),
  [ROLES.INVENTARIO]: Object.freeze({
    bg: 'from-amber-500 to-orange-600',
    text: 'text-white',
    ring: 'ring-1 ring-inset ring-white/15 shadow-md shadow-amber-500/20',
    depth: 'bg-amber-500/15',
    pill: 'text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800/60',
    badgeBg: 'bg-white dark:bg-slate-800 border border-amber-200/90 dark:border-amber-700 ring-[3px] ring-white dark:ring-slate-900 shadow-sm',
    badgeIconCls: 'text-amber-600 dark:text-amber-400',
    Icon: Package,
  }),
  [ROLES.CAJERO]: Object.freeze({
    bg: 'from-slate-600 to-slate-800',
    text: 'text-white',
    ring: 'ring-1 ring-inset ring-white/15 shadow-md shadow-slate-500/15',
    depth: 'bg-slate-400/20',
    pill: 'text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700',
    badgeBg: 'bg-white dark:bg-slate-800 border border-slate-200/90 dark:border-slate-700 ring-[3px] ring-white dark:ring-slate-900 shadow-sm',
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
  const sizeClasses = size === 'lg'
    ? 'w-24 h-24 sm:w-[104px] sm:h-[104px] text-2xl sm:text-3xl tracking-tight rounded-2xl'
    : 'w-10 h-10 text-sm rounded-xl';

  return (
    <div className="relative inline-flex">
      <div
        className={`${sizeClasses} bg-gradient-to-br ${visual.bg} ${visual.ring} flex items-center justify-center font-black ${visual.text} select-none`}
      >
        {initials}
      </div>
      {showBadge && size === 'lg' && BadgeIcon && (
        <div
          className={`absolute -top-2 -left-2 z-30 w-7 h-7 flex items-center justify-center rounded-full ${visual.badgeBg}`}
          aria-hidden="true"
        >
          <BadgeIcon size={15} className={visual.badgeIconCls} strokeWidth={2.5} />
        </div>
      )}
    </div>
  );
}
