// A colleague's item on a shared board whose board copy is still loading or isn't there yet.

import React from 'react';
import { Hourglass } from 'lucide-react';
import { useDashboardCanvasSelector } from '@/context/dashboardCanvasStore';
import { ScaledEmptyState } from '@/components/common/ScaledEmptyState';
import { Spinner } from '@/components/common/Spinner';

export const SharedBoardItemUnavailable: React.FC<{
  /** The item's name in the notice, such as "quiz" or "Video Activity". */
  label: string;
  loading: boolean;
  title: string | null | undefined;
  ownerUid: string | null | undefined;
}> = ({ label, loading, title, ownerUid }) => {
  const ownerName = useDashboardCanvasSelector((s) =>
    ownerUid && s.activeDashboard?.linkedShareHostUid === ownerUid
      ? (s.activeDashboard.linkedShareHostName ?? null)
      : null
  );
  if (loading) {
    return (
      <div
        className="flex flex-col items-center justify-center h-full text-slate-400"
        style={{ gap: 'min(12px, 3cqmin)' }}
      >
        <Spinner
          size="ml"
          style={{ width: 'min(32px, 8cqmin)', height: 'min(32px, 8cqmin)' }}
        />
        <span
          style={{
            fontSize: 'calc(min(13px, 4.5cqmin) * var(--widget-text-scale, 1))',
          }}
        >
          {`Loading ${label}…`}
        </span>
      </div>
    );
  }
  return (
    <ScaledEmptyState
      icon={Hourglass}
      title={`${title ? `"${title}"` : `This ${label}`} isn't available on this board yet`}
      subtitle={`It should appear here after ${ownerName ?? 'the teacher who owns it'} next opens this board.`}
      iconClassName="text-brand-blue-primary"
      titleClassName="text-brand-blue-primary"
      subtitleClassName="text-slate-600"
    />
  );
};
