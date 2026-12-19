import React from 'react';
import { UserCheck } from 'lucide-react';
import type { SubLaunchedSessionFields } from '@/types';
import { launchedBySubLabel } from '@/utils/launchedBySub';

interface LaunchedBySubTagProps {
  launchedBy: SubLaunchedSessionFields['launchedBy'];
  at?: number | null;
  onDark?: boolean;
}

export const LaunchedBySubTag: React.FC<LaunchedBySubTagProps> = ({
  launchedBy,
  at,
  onDark = false,
}) => {
  const label = launchedBySubLabel(launchedBy, at);
  if (!label) return null;
  return (
    <span
      data-testid="launched-by-sub"
      className={`inline-flex min-w-0 items-center font-medium ${
        onDark ? 'text-slate-300' : 'text-slate-600'
      }`}
      style={{
        gap: 'min(4px, 1cqmin)',
        fontSize: 'calc(min(11px, 3.2cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      <UserCheck
        aria-hidden="true"
        className="shrink-0"
        style={{ width: 'min(12px, 3.6cqmin)', height: 'min(12px, 3.6cqmin)' }}
      />
      <span className="truncate">{label}</span>
    </span>
  );
};
