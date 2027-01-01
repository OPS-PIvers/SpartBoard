import React from 'react';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { WidgetSkeleton } from '@/components/common/PageSkeleton';

export const QuizLibraryLoading: React.FC = () => (
  <LibraryListLoading>
    <div style={{ height: 'min(240px, 60cqmin)' }}>
      <WidgetSkeleton label="Loading quizzes…" />
    </div>
  </LibraryListLoading>
);
