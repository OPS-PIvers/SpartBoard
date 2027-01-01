import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { WritingResponse } from '@/types';
import { buildWritingRows } from '@/utils/writingGrading';
import type { WritingDocExport } from '@/hooks/useWritingDocExport';
import { WritingResultsView } from './WritingResultsView';

const response = {
  studentUid: 'u1',
  classId: 'c1',
  html: '',
  status: 'turned-in',
  saveCount: 1,
  tabId: 't',
  logChunk: 0,
  startedAt: 1,
  draftCount: 1,
  latestDraftId: '1',
  updatedAt: 1,
  resultsOverride: {
    mode: 'shown',
    visibility: 'score-only',
    publishedAt: 1,
    expiresAt: null,
    grade: {
      draftId: '1',
      draftNumber: 1,
      pointsAwarded: 18,
      maxPoints: 20,
      gradedAt: 1,
    },
  },
} as unknown as WritingResponse;

describe('WritingResultsView', () => {
  it('scores work whose results are shown but not returned yet', () => {
    render(
      <WritingResultsView
        title="Essay"
        rows={buildWritingRows(
          [response],
          new Map([['u1', { givenName: 'Ava', familyName: 'Adams' }]])
        )}
        maxPoints={20}
        loading={false}
        error={false}
        onBack={vi.fn()}
        onGrade={vi.fn()}
      />
    );
    expect(screen.getByText('Class average').parentElement).toHaveTextContent(
      '90%'
    );
    fireEvent.click(screen.getByRole('button', { name: /^students/i }));
    expect(screen.getByText('18/20 pts')).toBeInTheDocument();
  });
});

describe('WritingResultsView Docs export', () => {
  const docs = {
    exporting: false,
    link: null,
    failed: [],
    error: null,
    locked: false,
    lockedTitle: undefined,
    available: true,
    run: vi.fn(() => Promise.resolve()),
    retry: vi.fn(() => Promise.resolve()),
  };
  const rows = buildWritingRows(
    [response],
    new Map([
      ['u1', { givenName: 'Ava', familyName: 'Adams' }],
      ['u2', { givenName: 'Liam', familyName: 'Chen' }],
    ])
  );
  const student = { studentUid: 'u1', name: 'Adams, Ava', draftId: '1' };
  const view = (over: Partial<WritingDocExport>) => (
    <WritingResultsView
      title="Essay"
      rows={rows}
      maxPoints={20}
      loading={false}
      error={false}
      onBack={vi.fn()}
      onGrade={vi.fn()}
      docs={{ ...docs, ...over }}
    />
  );

  it('exports the class and one student', () => {
    render(view({}));
    fireEvent.click(screen.getByRole('button', { name: 'Export to Docs' }));
    expect(docs.run).toHaveBeenLastCalledWith([student]);
    fireEvent.click(screen.getByRole('button', { name: /^students/i }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Options for Adams, Ava' })
    );
    fireEvent.click(screen.getByRole('menuitem', { name: 'Export to Docs' }));
    expect(docs.run).toHaveBeenCalledTimes(2);
    expect(
      screen.queryByRole('button', { name: 'Options for Chen, Liam' })
    ).not.toBeInTheDocument();
  });

  it('names who did not export and offers a retry', () => {
    render(view({ failed: [student] }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Not exported: Adams, Ava'
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(docs.retry).toHaveBeenCalled();
  });
});
