import React from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type { AssignmentSummary } from '@/hooks/useStudentAssignments';
import type { StudentGradeRow } from '@/utils/gradebook/studentGrades';
import type { DoneItem } from '@/utils/studentLanding';
import { DoneRow } from './LandingRows';

const showAlert = vi.fn().mockResolvedValue(undefined);
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showAlert }),
}));

const NOW = new Date(2026, 9, 2, 15, 40).getTime();
const DAY = 24 * 60 * 60 * 1000;

const assignment: AssignmentSummary = {
  compositeId: 'quiz:q1',
  kind: 'quiz',
  sessionId: 'q1',
  title: 'Ch. 1-2 reading quiz',
  openHref: '/quiz?code=ABC123',
  channel: 'ended',
  classIds: ['c1'],
  gradingState: 'graded',
  workKind: 'work',
  dueAt: NOW - 8 * DAY,
};

const grade: StudentGradeRow = {
  sessionId: 'q1',
  kind: 'quiz',
  title: 'Ch. 1-2 reading quiz',
  dueAt: NOW - 8 * DAY,
  status: 'scored',
  points: 18,
  max: 20,
  pct: 90,
  flags: [{ id: 'late', name: 'Late', key: 'L', color: 'amber' }],
  comment: 'Strong evidence in #4.',
  updatedAt: NOW,
};

const item = (over: Partial<DoneItem>): DoneItem => ({
  key: 'quiz:q1',
  kind: 'quiz',
  sessionId: 'q1',
  title: 'Ch. 1-2 reading quiz',
  row: { assignment, state: 'turned-in' },
  missing: false,
  when: NOW - 8 * DAY,
  ...over,
});

const renderRow = (props: Partial<React.ComponentProps<typeof DoneRow>>) => {
  const onOpenGradeOnly = vi.fn();
  render(
    <DoneRow
      item={item({})}
      check={undefined}
      nowMs={NOW}
      teachers="Ms. Ortiz"
      onLockedClick={vi.fn()}
      onOpenGradeOnly={onOpenGradeOnly}
      {...props}
    />
  );
  return { onOpenGradeOnly };
};

describe('DoneRow', () => {
  it('opens the student own work in the player', () => {
    renderRow({});
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/quiz?code=ABC123'
    );
  });

  it('shows score, Late, New and the teacher comment on the Gradebook tab', () => {
    renderRow({ item: item({ grade }), gradebook: true, isNew: true });
    expect(screen.getByText('18/20')).toBeInTheDocument();
    expect(screen.getByText('Late')).toBeInTheDocument();
    expect(screen.getByText('New')).toBeInTheDocument();
    expect(screen.getByText('Strong evidence in #4.')).toBeInTheDocument();
  });

  it('names a flashcard check the same with and without its assignment', () => {
    const check = item({
      kind: 'flashcards',
      row: {
        assignment: {
          ...assignment,
          kind: 'flashcards',
          flashcardKind: 'check',
        },
        state: 'turned-in',
      },
    });
    renderRow({ item: check, gradebook: true });
    renderRow({ item: { ...check, row: undefined }, gradebook: true });
    expect(screen.getAllByText(/^Flashcards · Check/)).toHaveLength(2);
  });

  it('says Awaiting grade when nothing is published', () => {
    renderRow({ gradebook: true });
    expect(screen.getByText('Awaiting grade')).toBeInTheDocument();
  });

  it('says Not submitted on an expired row, never Missing', () => {
    renderRow({
      item: item({ missing: true, row: { assignment, state: 'missing' } }),
    });
    expect(screen.getByText('Not submitted')).toBeInTheDocument();
    expect(screen.queryByText('Missing')).not.toBeInTheDocument();
  });

  it('says Not submitted on an expired Gradebook row', () => {
    renderRow({
      item: item({ missing: true, row: { assignment, state: 'missing' } }),
      gradebook: true,
    });
    expect(screen.getByText('Not submitted')).toBeInTheDocument();
    expect(screen.queryByText('Missing')).not.toBeInTheDocument();
  });

  it('shows a score given for work never submitted out of its total', () => {
    renderRow({
      item: item({
        missing: true,
        row: { assignment, state: 'missing' },
        grade: { ...grade, points: 15, max: 25, flags: [], comment: null },
      }),
      gradebook: true,
    });
    expect(screen.getByText('Not submitted')).toBeInTheDocument();
    expect(screen.getByText('15/25')).toBeInTheDocument();
  });

  it('explains an expired row instead of opening it', () => {
    renderRow({
      item: item({ missing: true, row: { assignment, state: 'missing' } }),
    });
    fireEvent.click(screen.getByRole('button'));
    expect(showAlert).toHaveBeenCalledWith(
      expect.stringContaining(
        'before you submitted it. Talk to Ms. Ortiz if you need it reopened.'
      ),
      expect.objectContaining({ title: 'Ch. 1-2 reading quiz' })
    );
  });

  it('opens a graded session that left the list through the resolver', () => {
    const gradeOnly = item({ row: undefined, grade });
    const { onOpenGradeOnly } = renderRow({ item: gradeOnly, gradebook: true });
    fireEvent.click(screen.getByRole('button'));
    expect(onOpenGradeOnly).toHaveBeenCalledWith(gradeOnly);
  });

  it('says Turned in for finished work that is never graded', () => {
    const va = {
      ...assignment,
      kind: 'video-activity' as const,
      gradingState: 'not-graded' as const,
    };
    renderRow({
      item: item({
        kind: 'video-activity',
        row: { assignment: va, state: 'turned-in' },
      }),
    });
    expect(screen.getByText('Submitted')).toBeInTheDocument();
  });

  it('keeps Not graded yet for a quiz without shared results', () => {
    renderRow({
      item: item({
        row: {
          assignment: { ...assignment, gradingState: 'not-graded' },
          state: 'turned-in',
        },
      }),
    });
    expect(screen.getByText('Not graded yet')).toBeInTheDocument();
  });
});
