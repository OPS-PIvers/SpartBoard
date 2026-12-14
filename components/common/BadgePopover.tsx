import React from 'react';
import { Popover } from './Popover';
import type { TourAnchorAttrs } from '@/config/tourAnchors';

interface BadgePopoverProps {
  triggerLabel: string;
  dialogLabel: string;
  /** The panel, or a function given a close callback for panels whose buttons open something else. */
  panel: React.ReactNode | ((close: () => void) => React.ReactNode);
  /** The badge; becomes the button that opens the panel. */
  children: React.ReactNode;
  /** Extra classes for the trigger button, such as a larger tap area. */
  triggerClassName?: string;
  /** Stacking order of the panel. */
  panelZIndex?: number;
  /** Tour anchor for the trigger, where a tour walks to it. */
  triggerAttrs?: TourAnchorAttrs;
  /** Panel width in px. */
  panelWidth?: number;
  /** No inner padding, for panels with their own header and footer bands. */
  flush?: boolean;
  /** Lets the badge shrink and wrap, such as a name in a table cell. */
  shrink?: boolean;
}

/** A roster badge that opens a Popover; new code uses Popover directly. */
export const BadgePopover: React.FC<BadgePopoverProps> = ({
  triggerLabel,
  dialogLabel,
  panel,
  children,
  triggerClassName = '',
  panelZIndex,
  triggerAttrs,
  panelWidth,
  flush = false,
  shrink = false,
}) => (
  <Popover
    label={dialogLabel}
    triggerLabel={triggerLabel}
    trigger={children}
    triggerAnchor={triggerAttrs}
    triggerClassName={`inline-flex rounded-full focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-brand-blue-primary${triggerClassName ? ` ${triggerClassName}` : ''}`}
    zIndex={panelZIndex}
    width={panelWidth}
    padding={flush ? 'none' : 'md'}
    shrink={shrink}
  >
    {panel}
  </Popover>
);
