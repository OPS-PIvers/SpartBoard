import React from 'react';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { useLibraryPageChrome } from './LibraryPageChromeContext';

export const LibraryListLoading: React.FC<{
  label?: string;
  padded?: boolean;
  children: React.ReactElement;
}> = ({ label, padded = false, children }) =>
  useLibraryPageChrome()?.framed ? (
    <PageSkeleton
      layout="list"
      toolbar={padded}
      padded={padded}
      label={label}
    />
  ) : (
    children
  );
