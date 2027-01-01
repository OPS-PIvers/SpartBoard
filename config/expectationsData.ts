import { ExpectationsConfig } from '@/types';
import { VOICE_LEVELS } from '@/functions/src/shared/connectionRoles';

export const VOLUME_OPTIONS = [
  {
    id: 0,
    label: VOICE_LEVELS[0],
    sub: 'Independent',
    color: 'text-blue-600',
    bg: 'bg-blue-50',
    icon: 'VolumeX',
  },
  {
    id: 1,
    label: VOICE_LEVELS[1],
    sub: 'Partner Talk',
    color: 'text-green-600',
    bg: 'bg-green-50',
    icon: 'MessageCircle',
  },
  {
    id: 2,
    label: VOICE_LEVELS[2],
    sub: 'Table Talk',
    color: 'text-yellow-600',
    bg: 'bg-yellow-50',
    icon: 'Users',
  },
  {
    id: 3,
    label: VOICE_LEVELS[3],
    sub: 'Speaking',
    color: 'text-orange-600',
    bg: 'bg-orange-50',
    icon: 'Mic',
  },
  {
    id: 4,
    label: VOICE_LEVELS[4],
    sub: 'Recess',
    color: 'text-red-600',
    bg: 'bg-red-50',
    icon: 'Megaphone',
  },
];

export const GROUP_OPTIONS: {
  id: ExpectationsConfig['workMode'];
  label: string;
  icon: string;
  color: string;
  bg: string;
}[] = [
  {
    id: 'individual',
    label: 'Alone',
    icon: 'User',
    color: 'text-indigo-600',
    bg: 'bg-indigo-50',
  },
  {
    id: 'partner',
    label: 'Partner',
    icon: 'Users',
    color: 'text-blue-600',
    bg: 'bg-blue-50',
  },
  {
    id: 'group',
    label: 'Group',
    icon: 'UsersRound',
    color: 'text-purple-600',
    bg: 'bg-purple-50',
  },
];

export const INTERACTION_OPTIONS: {
  id: ExpectationsConfig['interactionMode'];
  label: string;
  icon: string;
  color: string;
  bg: string;
}[] = [
  {
    id: 'respectful',
    label: 'Respectful',
    icon: 'Heart',
    color: 'text-rose-600',
    bg: 'bg-rose-50',
  },
  {
    id: 'listening',
    label: 'Listening',
    icon: 'Ear',
    color: 'text-amber-600',
    bg: 'bg-amber-50',
  },
  {
    id: 'productive',
    label: 'Productive',
    icon: 'CheckCircle2',
    color: 'text-emerald-600',
    bg: 'bg-emerald-50',
  },
  {
    id: 'discussion',
    label: 'Discussion',
    icon: 'MessagesSquare',
    color: 'text-sky-600',
    bg: 'bg-sky-50',
  },
];
