import React, { useRef } from 'react';
import { useDialogFocus } from '@/components/common/useDialogFocus';

type FullPageDialogProps = Omit<
  React.ComponentPropsWithoutRef<'div'>,
  'role' | 'aria-modal'
>;

export const FullPageDialog: React.FC<FullPageDialogProps> = ({
  children,
  ...rest
}) => {
  const rootRef = useRef<HTMLDivElement>(null);
  useDialogFocus({ open: true, rootRef });
  return (
    <div ref={rootRef} role="dialog" aria-modal="true" {...rest}>
      {children}
    </div>
  );
};
