import React, { useRef } from 'react';
import { useInertBehind } from '@/hooks/useInertBehind';
import type { CoverScope } from '@/utils/pageCovers';

export const PageCover: React.FC<{
  within: CoverScope;
  className: string;
  children: React.ReactNode;
}> = ({ within, className, children }) => {
  const rootRef = useRef<HTMLDivElement>(null);
  useInertBehind(rootRef, within);
  return (
    <div ref={rootRef} role="status" className={className}>
      {children}
    </div>
  );
};
