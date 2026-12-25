import React from 'react';
import { initials } from './avatarInitials';
import { tourAttr } from '@/config/tourAnchors';

export interface HomeAvatarPerson {
  id: string;
  name: string;
  online: boolean;
  title: string;
}

export const HomeAvatarStack: React.FC<{
  people: HomeAvatarPerson[];
  overflow: number;
  onClick: () => void;
  ariaLabel: string;
  expanded?: boolean;
}> = ({ people, overflow, onClick, ariaLabel, expanded }) => (
  <button
    {...tourAttr('plc-home.members-avatars')}
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    aria-expanded={expanded}
    className="flex items-center -space-x-2 rounded-full p-1 transition-colors hover:bg-slate-100 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary/40"
  >
    {people.map((p) => (
      <span
        key={p.id}
        title={p.title}
        className={`flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-600 ring-2 ${
          p.online ? 'ring-emerald-500' : 'ring-white'
        }`}
      >
        <span aria-hidden="true">{initials(p.name)}</span>
      </span>
    ))}
    {overflow > 0 && (
      <span
        aria-hidden="true"
        className="flex h-8 w-8 items-center justify-center rounded-full bg-slate-200 text-xs font-bold text-slate-600 ring-2 ring-white"
      >
        +{overflow}
      </span>
    )}
  </button>
);
