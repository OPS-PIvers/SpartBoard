import React from 'react';
import type { RosterGroupSymbol } from '@/types';
import { groupIcon } from './groupIcons';

const LEGACY = { icon: 'square', color: '#94a3b8' };

export const GroupSymbol: React.FC<{
  symbol?: RosterGroupSymbol;
  className?: string;
}> = ({ symbol, className = 'w-7 h-7' }) => {
  const s = symbol ?? LEGACY;
  const { Icon } = groupIcon(s.icon);
  return (
    <Icon
      className={`${className} shrink-0`}
      style={{ color: s.color }}
      strokeWidth={2.25}
      aria-hidden="true"
    />
  );
};
