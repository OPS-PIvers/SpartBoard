import React from 'react';
import { Pencil } from 'lucide-react';
import { IconButton } from '@/components/common/IconButton';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const EditPencil: React.FC<{
  label: string;
  onEdit: (button: HTMLElement) => void;
  anchor: TourAnchorAttrs;
  className?: string;
}> = ({ label, onEdit, anchor, className = '' }) => (
  <IconButton
    {...anchor}
    icon={<Pencil aria-hidden="true" className="h-3 w-3" />}
    label={label}
    title={label}
    variant="muted"
    size="sm"
    onClick={(e) => {
      e.stopPropagation();
      onEdit(e.currentTarget);
    }}
    className={`z-20 bg-white shadow-md ${className}`}
  />
);
