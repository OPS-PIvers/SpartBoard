import React from 'react';
import { FullPageDialog } from '@/components/common/FullPageDialog';

export const LibraryPageFrame: React.FC<{
  on: boolean;
  children: React.ReactNode;
}> = ({ on, children }) =>
  on ? (
    <FullPageDialog
      className="fixed inset-0 z-modal flex flex-col bg-white"
      aria-labelledby="editor-modal-shell-title"
    >
      {children}
    </FullPageDialog>
  ) : (
    <>{children}</>
  );
