import React, { useRef } from 'react';
import { useDialogFocus } from '@/components/common/useDialogFocus';
import { useInertBehind } from '@/hooks/useInertBehind';

type FullPageDialogProps = Omit<
  React.ComponentPropsWithoutRef<'div'>,
  'role' | 'aria-modal'
> & { blocksPage?: boolean };

export const FullPageDialog: React.FC<FullPageDialogProps> = ({
  children,
  blocksPage = false,
  ...rest
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  useInertBehind(rootRef, blocksPage ? 'page' : 'nothing');
  useDialogFocus({ open: true, rootRef });
  return (
    <div ref={rootRef} role="dialog" aria-modal="true" {...rest}>
      {children}
    </div>
  );
};
