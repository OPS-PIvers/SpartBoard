import type { AccessLevel } from '@/types';

export const getAccessLevelColor = (level: AccessLevel): string => {
  switch (level) {
    case 'admin':
      return 'bg-purple-100 text-purple-700 border-purple-300';
    case 'beta':
      return 'bg-blue-100 text-blue-700 border-blue-300';
    case 'public':
      return 'bg-green-100 text-green-700 border-green-300';
  }
};
