import React from 'react';
import type { WritingConfig } from '@/types';
import {
  WritingManager,
  type WritingLibrarySources,
} from '@/components/widgets/Writing/components/WritingManager';
import { useLibraryPageHost } from './useLibraryPageHost';

export const WritingSection: React.FC<{ sources?: WritingLibrarySources }> = ({
  sources,
}) => {
  const host = useLibraryPageHost<WritingConfig, WritingLibrarySources>(
    {},
    sources
  );
  return (
    <div className="flex min-h-0 flex-1 flex-col [container-type:size]">
      <WritingManager libraryPage={host} />
    </div>
  );
};
