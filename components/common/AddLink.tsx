// A quiet "+ Add something" text button under a list, like "+ Also accept" or "+ Add choice".
import React from 'react';
import { Plus } from 'lucide-react';
import type { TourAnchorAttrs } from '@/config/tourAnchors';
import {
  TextLinkButton,
  type TextLinkSize,
  type TextLinkTone,
} from '@/components/common/TextLinkButton';

export const AddLink: React.FC<{
  onClick: () => void;
  anchor: TourAnchorAttrs;
  children: React.ReactNode;
  disabled?: boolean;
  tone?: TextLinkTone;
  size?: TextLinkSize;
  className?: string;
}> = ({ children, ...rest }) => (
  <TextLinkButton icon={Plus} {...rest}>
    {children}
  </TextLinkButton>
);
