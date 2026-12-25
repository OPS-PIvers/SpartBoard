import React from 'react';

export const SelectionSwapRow: React.FC<{
  bar: React.ReactNode;
  children: React.ReactNode;
}> = ({ bar, children }) => (
  <div className={bar ? 'sticky top-0 z-10' : 'relative'}>
    <div className={bar ? 'invisible' : undefined}>{children}</div>
    {bar && (
      <div className="absolute inset-x-0 top-0 flex min-h-full flex-col justify-center bg-white">
        {bar}
      </div>
    )}
  </div>
);
