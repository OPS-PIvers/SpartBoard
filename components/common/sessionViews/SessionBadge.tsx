import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '../StatusBadge';

export type SessionTone = BadgeTone;

interface SessionBadgeProps {
  tone: SessionTone;
  label: string;
  icon?: LucideIcon;
  /** Render a leading status dot (success dots pulse). */
  dot?: boolean;
  /** Reserve a fixed min-width so badges align in a column. */
  fixedWidth?: boolean;
}

/** StatusBadge sized from the widget container, as the library shells use it. */
export const SessionBadge: React.FC<SessionBadgeProps> = ({
  label,
  ...rest
}) => (
  <StatusBadge scaled data-testid="session-badge" {...rest}>
    {label}
  </StatusBadge>
);
