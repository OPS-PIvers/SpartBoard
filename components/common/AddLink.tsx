// A quiet "+ Add something" text button under a list, like "+ Also accept" or "+ Add choice".
import React from 'react';
import { Plus } from 'lucide-react';
import { TextLinkButton } from '@/components/common/TextLinkButton';

export const AddLink: React.FC<
  Omit<React.ComponentProps<typeof TextLinkButton>, 'icon'>
> = ({ children, ...rest }) => (
  <TextLinkButton icon={Plus} {...rest}>
    {children}
  </TextLinkButton>
);
