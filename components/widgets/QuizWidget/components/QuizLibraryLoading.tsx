import React from 'react';
import { LibraryListLoading } from '@/components/common/library/LibraryListLoading';
import { Spinner } from '@/components/common/Spinner';

export const QuizLibraryLoading: React.FC = () => (
  <LibraryListLoading>
    <div
      className="flex flex-col items-center justify-center h-full text-brand-blue-primary"
      style={{
        gap: 'min(12px, 3cqmin)',
        padding: 'min(40px, 10cqmin) 0',
      }}
    >
      <Spinner
        size="ml"
        style={{
          width: 'min(32px, 8cqmin)',
          height: 'min(32px, 8cqmin)',
        }}
      />
      <span
        className="font-medium"
        style={{
          fontSize: 'calc(min(14px, 5.5cqmin) * var(--widget-text-scale, 1))',
        }}
      >
        Loading quizzes…
      </span>
    </div>
  </LibraryListLoading>
);
