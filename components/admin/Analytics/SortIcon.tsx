import React from 'react';
import { ArrowDown, ArrowDownUp, ArrowUp } from 'lucide-react';

export const SortIcon: React.FC<{ active: boolean; dir: 'asc' | 'desc' }> = ({
  active,
  dir,
}) => {
  if (!active) return <ArrowDownUp className="w-3.5 h-3.5 text-slate-400" />;
  return dir === 'asc' ? (
    <ArrowUp className="w-3.5 h-3.5 text-slate-700" />
  ) : (
    <ArrowDown className="w-3.5 h-3.5 text-slate-700" />
  );
};
