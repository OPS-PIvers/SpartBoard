import React from 'react';

export const LibraryPageFrame: React.FC<{
  on: boolean;
  children: React.ReactNode;
}> = ({ on, children }) =>
  on ? (
    <div
      className="fixed inset-0 z-modal flex flex-col bg-white"
      role="dialog"
      aria-modal="true"
    >
      {children}
    </div>
  ) : (
    <>{children}</>
  );
