import React from 'react';
import { Button } from '@/components/common/Button';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

export const CardCtl: React.FC<{
  label?: string;
  disabled?: boolean;
  anchor?: TourAnchorAttrs;
  onClick: () => void;
  children: React.ReactNode;
}> = ({ label, disabled, anchor, onClick, children }) => (
  <Button
    {...anchor}
    type="button"
    aria-label={label}
    disabled={disabled}
    onClick={onClick}
    variant="outline"
    textCase="sentence"
    size="xs"
  >
    {children}
  </Button>
);
