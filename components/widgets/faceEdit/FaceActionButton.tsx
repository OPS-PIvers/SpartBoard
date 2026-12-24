import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/common/Button';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const FaceActionButton: React.FC<{
  label: string;
  anchor: TourAnchorAttrs;
  onOpen: (button: HTMLElement) => void;
  primary?: boolean;
  icon?: React.ReactElement;
}> = ({
  label,
  anchor,
  onOpen,
  primary = false,
  icon = <Plus aria-hidden="true" className="h-4 w-4" />,
}) => (
  <Button
    type="button"
    variant={primary ? 'primary' : 'outline'}
    size="sm"
    textCase="sentence"
    {...anchor}
    icon={icon}
    className="touch-target-expand shrink-0"
    onClick={(e) => {
      e.stopPropagation();
      onOpen(e.currentTarget);
    }}
  >
    {label}
  </Button>
);
