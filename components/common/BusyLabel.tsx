import React from 'react';
import { Spinner } from './Spinner';

interface BusyLabelProps {
  busy: boolean;
  spinner?: React.ReactNode;
  children?: React.ReactNode;
}

export const BusyLabel: React.FC<BusyLabelProps> = ({
  busy,
  spinner = <Spinner size="sm" />,
  children,
}) =>
  busy ? (
    <span className="relative inline-flex items-center justify-center gap-[inherit]">
      <span className="inline-flex items-center justify-center gap-[inherit] opacity-0">
        {children}
      </span>
      <span className="absolute inset-0 flex items-center justify-center">
        {spinner}
      </span>
    </span>
  ) : (
    <>{children}</>
  );
