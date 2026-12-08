// A quiet text switch for an editor tool, like "Σ Math" or "á Accents": gray when off, brand blue when on.
import React from 'react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import { TextLinkButton } from '@/components/common/TextLinkButton';

export const ToolToggleLink: React.FC<{
  /** Omitted for one-shot inserts, which aren't toggles. */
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
