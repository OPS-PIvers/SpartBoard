import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export interface AssignedLink {
  label: string;
  onClick: () => void;
  anchor?: TourAnchorAttrs;
}

export const AssignedRowLink: React.FC<{ link: AssignedLink }> = ({ link }) => (
  <button
    type="button"
    onClick={(e) => {
      e.stopPropagation();
      link.onClick();
    }}
    {...link.anchor}
    className="min-w-0 truncate font-semibold text-brand-blue-primary underline underline-offset-2 hover:text-brand-blue-dark"
  >
    {link.label}
  </button>
);
