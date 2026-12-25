import React from 'react';

export const SelectionSwapRow: React.FC<{
  bar: React.ReactNode;
  children: React.ReactNode;
}> = ({ bar, children }) => (
  <div className={bar ? 'sticky top-0 z-10 grid' : 'grid'}>
    <div className={`min-w-0 [grid-area:1/1] ${bar ? 'invisible' : ''}`}>
      {children}
    </div>
    {bar && (
      <div className="-my-px flex min-w-0 flex-col justify-center bg-white [grid-area:1/1]">
        {bar}
      </div>
    )}
  </div>
);
