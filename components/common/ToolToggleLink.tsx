import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { TextLinkButton } from '@/components/common/TextLinkButton';

export const ToolToggleLink: React.FC<{
  on?: boolean;
  onClick: () => void;
  anchor: TourAnchorAttrs;
  title?: string;
  children: React.ReactNode;
}> = ({ on, onClick, anchor, title, children }) => (
  <TextLinkButton
    aria-pressed={on}
    onClick={onClick}
    anchor={anchor}
    title={title}
    tone={on ? 'active' : 'muted'}
  >
    {children}
  </TextLinkButton>
);
