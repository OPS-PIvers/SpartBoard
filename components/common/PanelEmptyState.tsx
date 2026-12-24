import React from 'react';
import {
  ScaledEmptyState,
  type ScaledEmptyStateProps,
} from '@/components/common/ScaledEmptyState';

export const PanelEmptyState: React.FC<ScaledEmptyStateProps> = (props) => (
  <ScaledEmptyState
    titleClassName="text-slate-700"
    subtitleClassName="text-slate-500"
    {...props}
  />
);
