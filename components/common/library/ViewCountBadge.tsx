import React from 'react';
import { Eye } from 'lucide-react';

interface ViewCountBadgeProps {
  count: number | null;
}

export const ViewCountBadge: React.FC<ViewCountBadgeProps> = ({ count }) => {
  if (count === null) {
    return (
      <span
        aria-hidden="true"
        className="inline-flex items-center font-medium text-slate-300 select-none"
        style={{
          visibility: 'hidden',
          gap: 'min(4px, 1cqmin)',
          fontSize: 'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        <Eye
          aria-hidden="true"
          className="shrink-0"
          style={{ width: 'min(12px, 3cqmin)', height: 'min(12px, 3cqmin)' }}
        />
        <span>0 views</span>
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center font-medium text-slate-500"
      style={{
        gap: 'min(4px, 1cqmin)',
        fontSize: 'calc(min(12px, 4.5cqmin) * var(--widget-text-scale, 1))',
      }}
      title={count === 1 ? 'Link opened 1 time' : `Link opened ${count} times`}
    >
      <Eye
        className="shrink-0"
        style={{ width: 'min(12px, 3cqmin)', height: 'min(12px, 3cqmin)' }}
      />
      <span>
        {count} {count === 1 ? 'view' : 'views'}
      </span>
    </span>
  );
};
