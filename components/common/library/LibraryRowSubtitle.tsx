import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

interface LibraryRowSubtitleProps {
  /** The count chip, e.g. "10 Qs" or "17 cards". */
  countLabel: string;
  /** Usually "Updated <date>"; a status line can stand in for it. */
  status: React.ReactNode;
  /** Epoch ms of the newest assignment; 0 or absent hides it. */
  lastAssignedAt?: number;
  lastAssignedLabel?: string;
  /** ADR 0018 L4: one plain link to the newest assignment's page, in the Assigned tab's words. */
  assignedLink?: {
    label: string;
    onClick: () => void;
    anchor?: TourAnchorAttrs;
  };
}

/** Library row subtitle: count chip · updated · last assigned (wide rows only). */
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
    {assignedLink && (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          assignedLink.onClick();
        }}
        {...assignedLink.anchor}
        className="min-w-0 truncate font-semibold text-brand-blue-primary underline underline-offset-2 hover:text-brand-blue-dark"
      >
        {assignedLink.label}
      </button>
    )}
    {!assignedLink && lastAssignedAt > 0 && (
      <span className="hidden [@container(min-width:600px)]:inline">
        · {lastAssignedLabel} {new Date(lastAssignedAt).toLocaleDateString()}
      </span>
    )}
  </span>
);
