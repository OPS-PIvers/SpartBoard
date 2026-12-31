import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GRADEBOOK_SETTINGS,
  type FinalScore,
  type GradeIndexRow,
} from '@/functions/src/shared/gradebookCore';
import { GradebookCellPopover } from './GradebookCellPopover';

const setPublish = vi.hoisted(() => vi.fn(() => Promise.resolve('b1')));
vi.mock('@/hooks/gradebook/useGradebookMarkWrites', () => ({
  emptyCellsBelow: () => [],
  useGradebookMarkWrites: () => ({ setPublish }),
}));
vi.mock('@/hooks/gradebook/useMarkHistory', () => ({
  useMarkHistory: () => ({ entries: [], loading: false }),
}));

const NOW = 1_000_000_000;
const row: GradeIndexRow & { unopened: true } = {
  unopened: true,
  kind: 'quiz',
  sessionId: 'q1',
  studentUid: 'u1',
  ownerUid: 't',
  editorUids: [],
  rosterIds: ['r1'],
  classIds: ['c1'],
  title: 'Unit quiz',
  rawPct: null,
  points: null,
  max: 10,
  state: 'not-attempted',
  submittedAt: null,
  dueAt: NOW - 1,
  openAt: null,
  closeAt: null,
  createdAt: 0,
  attempts: [],
  targetEvidence: [],
  published: false,
  assigned: true,
  updatedAt: 1,
};
const final: FinalScore = {
  status: 'missing',
  points: 0,
  max: 10,
  pct: 0,
  counts: true,
  source: 'raw',
  flags: [],
  rawPoints: null,
} as unknown as FinalScore;

describe('GradebookCellPopover', () => {
  it('publishes a score for a student who never opened the work', () => {
    const cell = {
      student: { uid: 'u1', name: 'Ruiz, Ana', firstName: 'Ana' },
      row,
      mark: null,
      final,
    };
    const column = {
      sessionId: 'q1',
      kind: 'quiz' as const,
      title: 'Unit quiz',
      dueAt: NOW - 1,
      closeAt: null,
      config: null,
    };
    render(
      <GradebookCellPopover
        anchor={document.body}
        ctx={{ rosterId: 'r1', settings: DEFAULT_GRADEBOOK_SETTINGS, now: NOW }}
        column={column}
        cell={cell}
        columnCells={[cell]}
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText('Not published')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Publish for Ana' }));
    expect(setPublish).toHaveBeenCalledWith(column, cell, 'published');
  });
});
