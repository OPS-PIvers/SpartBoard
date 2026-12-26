import React from 'react';
import { AssignedRowLink, type AssignedLink } from './assigned/AssignedRowLink';

interface LibraryRowSubtitleProps {
  countLabel: string;
  status: React.ReactNode;
  lastAssignedAt?: number;
  lastAssignedLabel?: string;
  assignedLink?: AssignedLink;
}

export const LibraryRowSubtitle: React.FC<LibraryRowSubtitleProps> = ({
  countLabel,
  status,
  lastAssignedAt = 0,
  lastAssignedLabel = 'Last assigned',
  assignedLink,
}) => (
  <span className="flex items-center gap-2">
    <span
      className="bg-brand-blue-lighter text-brand-blue-primary font-bold rounded-sm uppercase"
      style={{
        paddingInline: 'min(6px, 1.5cqmin)',
        fontSize: 'calc(min(10px, 3.5cqmin) * var(--widget-text-scale, 1))',
      }}
    >
      {countLabel}
    </span>
    <span>{status}</span>
    {assignedLink && <AssignedRowLink link={assignedLink} />}
    {!assignedLink && lastAssignedAt > 0 && (
      <span className="hidden [@container(min-width:600px)]:inline">
        · {lastAssignedLabel} {new Date(lastAssignedAt).toLocaleDateString()}
      </span>
    )}
  </span>
);
