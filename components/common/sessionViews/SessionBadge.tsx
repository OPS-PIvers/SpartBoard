import React from 'react';
import type { LucideIcon } from 'lucide-react';
import { StatusBadge, type BadgeTone } from '../StatusBadge';

export type SessionTone = BadgeTone;

interface SessionBadgeProps {
  tone: SessionTone;
  label: string;
  icon?: LucideIcon;
  dot?: boolean;
  fixedWidth?: boolean;
}

export const SessionBadge: React.FC<SessionBadgeProps> = ({
  label,
  ...rest
}) => (
  <StatusBadge scaled data-testid="session-badge" {...rest}>
    {label}
  </StatusBadge>
);
