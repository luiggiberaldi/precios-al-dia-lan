import React from 'react';
import LoginAvatar, { getRoleVisual } from './LoginAvatar';
import { CardBody, CardContainer, CardItem } from '../ui/3d-card';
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
      className="cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-brand/30 rounded-3xl px-2 py-1 active:scale-95 transition-transform duration-200 min-w-[136px] sm:min-w-[152px]"
    >
      <CardContainer className="inter-var py-0">
        <CardBody className="relative group/card w-auto h-auto rounded-xl p-0 border-transparent bg-transparent">
          <CardItem translateZ="85" rotateX={8} rotateZ={-3} className="w-full flex justify-center">
            <div className="relative">
              <div className="absolute inset-0 bg-black/20 rounded-3xl translate-y-4 translate-x-2 blur-xl" />
              <div className={`absolute inset-0 rounded-2xl translate-y-2 translate-x-1 ${visual.depth}`} />
              <div className="relative z-10">
                <LoginAvatar user={user} showBadge />
              </div>
            </div>
          </CardItem>

          <CardItem translateZ="55" className="text-center w-full mt-6 space-y-1.5">
            <h3 className="text-base sm:text-lg font-extrabold text-slate-800 dark:text-white drop-shadow-sm leading-snug line-clamp-2 break-words max-w-[10.5rem] mx-auto">
              {toTitleCase(user.nombre)}
            </h3>
            <span className={`inline-block px-2.5 py-0.5 rounded-full border text-[10px] font-black uppercase tracking-[0.14em] ${visual.pill}`}>
              {getRoleLabel(user)}
            </span>
          </CardItem>
        </CardBody>
      </CardContainer>
    </button>
  );
}
