import React from 'react';
import { PageSkeleton } from '@/components/common/PageSkeleton';
import { useLibraryPageChrome } from './LibraryPageChromeContext';

export const LibraryListLoading: React.FC<{
  padded?: boolean;
  label?: string;
  children: React.ReactElement;
}> = ({ padded = false, label, children }) =>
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
