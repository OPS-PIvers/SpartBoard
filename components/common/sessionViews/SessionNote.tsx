import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface SessionNoteProps {
  label: string;
  icon?: LucideIcon;
}

export const SessionNote: React.FC<SessionNoteProps> = ({
  label,
  icon: Icon,
}) => (
  <span
    data-testid="session-note"
    className="inline-flex shrink-0 items-center font-sans font-semibold tabular-nums text-brand-gray-primary"
    style={{
      gap: 'min(2px, 0.5cqmin)',
      fontSize: 'calc(min(11px, 3.8cqmin) * var(--widget-text-scale, 1))',
    }}
  >
    {Icon && (
      <Icon
        aria-hidden
        style={{ width: 'min(12px, 4cqmin)', height: 'min(12px, 4cqmin)' }}
      />
    )}
    {label}
  </span>
);
