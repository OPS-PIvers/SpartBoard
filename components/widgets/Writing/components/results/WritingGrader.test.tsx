import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: vi.fn() }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: vi.fn(() => Promise.resolve(true)) }),
}));
vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/components/common/WritingRecord', () => ({
  WritingRecord: () => null,
  WritingRecordView: () => null,
}));

import type { WritingFeedback, WritingResponse } from '@/types';
import type {
  SaveWritingFeedbackInput,
  WritingDraftWithId,
} from '@/hooks/useWritingResults';
import type { WritingResultRow } from '@/utils/writingGrading';
import { WritingGrader } from './WritingGrader';

const feedback: WritingFeedback = {
  pointsAwarded: 6,
  overallComment: 'Add evidence',
  gradedBy: 't1',
  gradedAt: 1,
};
const draft = (
  number: number,
  extra: Partial<WritingDraftWithId> = {}
): WritingDraftWithId =>
  ({
    id: String(number),
    number,
    html: `<p>Draft ${number} words</p>`,
    turnedInAt: number * 100,
    turnedInBy: 'student',
    logMark: { chunk: 0, length: 0 },
    ...extra,
  }) as WritingDraftWithId;
const row: WritingResultRow = {
  studentUid: 'u1',
  name: 'Lee, Ana',
  sortKey: 'lee ana',
  state: 'turned-in',
  response: {
    status: 'turned-in',
    turnedInAt: 200,
  } as unknown as WritingResponse,
};

type Save = (input: SaveWritingFeedbackInput) => Promise<{ counts: boolean }>;
const onSave = vi.fn<Save>();
const onClose = vi.fn();
const grader = (drafts: WritingDraftWithId[]) => (
  <WritingGrader
    session={
      {
        id: 's1',
        title: 'Essay',
        prompt: 'Write.',
        grading: { mode: 'points', points: 10 },
        studentCanViewRecord: false,
      } as unknown as React.ComponentProps<typeof WritingGrader>['session']
    }
    rows={[row]}
    initialUid="u1"
    draftsByStudent={new Map([['u1', drafts]])}
    teacherUid="t1"
    onSaveFeedback={onSave}
    onReturn={() => Promise.resolve()}
    onClose={onClose}
  />
);
const score = () => document.getElementById('grade-points') as HTMLInputElement;
const comment = () =>
  document.getElementById('grade-comment') as HTMLTextAreaElement;
const settle = () =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(20_000);
  });

beforeEach(() => {
  vi.useFakeTimers();
  onSave.mockReset().mockResolvedValue({ counts: true });
  onClose.mockReset();
});
afterEach(() => vi.useRealTimers());

describe('WritingGrader when a new draft arrives', () => {
  it('opens draft 2 blank and saves nothing on Close', async () => {
    const { rerender } = render(grader([draft(1, { feedback })]));
    expect(score().value).toBe('6');
    rerender(grader([draft(1, { feedback }), draft(2)]));
    expect(score().value).toBe('');
    expect(comment().value).toBe('');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(onSave).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('keeps edits on the draft they were typed on', async () => {
    const { rerender } = render(grader([draft(1, { feedback })]));
    fireEvent.change(comment(), { target: { value: 'Add two quotes' } });
    rerender(grader([draft(1, { feedback }), draft(2)]));
    expect(comment().value).toBe('Add two quotes');
    expect(screen.getByText('Draft 1 of 2')).toBeInTheDocument();
    await settle();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0]).toMatchObject({
      draftId: '1',
      turnedInAt: 100,
      feedback: { overallComment: 'Add two quotes' },
    });
  });

  it('retries a failed save on the draft it was for', async () => {
    onSave.mockRejectedValueOnce(new Error('offline'));
    const { rerender } = render(grader([draft(1)]));
    fireEvent.change(score(), { target: { value: '5' } });
    fireEvent.keyDown(score(), { key: 'Enter' });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(onSave).toHaveBeenCalledTimes(1);
    rerender(grader([draft(1), draft(2)]));
    await settle();
    expect(onSave.mock.calls.map(([i]) => i.draftId)).toEqual(['1', '1']);
  });
});

describe('WritingGrader rubric table Edit', () => {
  const rubric = {
    id: 'r1',
    title: 'Essay rubric',
    createdAt: 1,
    updatedAt: 1,
    criteria: [
      {
        id: 'c1',
        name: 'Ideas',
        levels: [
          { id: 'l1', label: 'Beginning', points: 1 },
          { id: 'l2', label: 'Strong', points: 3 },
        ],
      },
    ],
  };
  const rubricGrader = (onSaveRubric?: () => Promise<void>) => (
    <WritingGrader
      session={
        {
          id: 's1',
          title: 'Essay',
          prompt: 'Write.',
          grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: rubric },
          studentCanViewRecord: false,
        } as unknown as React.ComponentProps<typeof WritingGrader>['session']
      }
      rows={[row]}
      initialUid="u1"
      draftsByStudent={new Map([['u1', [draft(1)]]])}
      teacherUid="t1"
      onSaveFeedback={onSave}
      onSaveRubric={onSaveRubric}
      onReturn={() => Promise.resolve()}
      onClose={onClose}
    />
  );

  it('offers Edit in the full rubric only when a save is passed', async () => {
    const { unmount } = render(rubricGrader());
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /View rubric/ }));
    expect(screen.queryByRole('button', { name: /^Edit$/ })).toBeNull();
    unmount();
    render(rubricGrader(() => Promise.resolve()));
    await settle();
    fireEvent.click(screen.getByRole('button', { name: /View rubric/ }));
    expect(screen.getByRole('button', { name: /^Edit$/ })).toBeTruthy();
  });

  const rescored = (
    total: number | undefined,
    given: WritingFeedback,
    onSaveRubric?: () => Promise<void>,
    other?: WritingFeedback
  ) => (
    <WritingGrader
      session={
        {
          id: 's1',
          title: 'Essay',
          prompt: 'Write.',
          grading: {
            mode: 'rubric',
            rubricId: 'r1',
            rubricSnapshot: { ...rubric, totalPoints: total },
          },
          studentCanViewRecord: false,
        } as unknown as React.ComponentProps<typeof WritingGrader>['session']
      }
      rows={other ? [row, { ...row, studentUid: 'u2', name: 'Yu, Bo' }] : [row]}
      initialUid="u1"
      draftsByStudent={
        new Map([
          ['u1', [draft(1, { feedback: given })]],
          ...(other ? [['u2', [draft(1, { feedback: other })]] as const] : []),
        ])
      }
      teacherUid="t1"
      onSaveFeedback={onSave}
      onSaveRubric={onSaveRubric}
      onReturn={() => Promise.resolve()}
      onClose={onClose}
    />
  );
  const picked = [{ criterionId: 'c1', levelId: 'l2', points: 3 }];

  it.each([
    ['typed', 8, 16, undefined],
    ['picked from levels', 10, 20, picked],
  ])(
    'shows the recalculated score for the open student and never saves the old one (%s)',
    async (_name, before, after, rubricScores) => {
      const given = (pointsAwarded: number) => ({
        ...feedback,
        pointsAwarded,
        ...(rubricScores ? { rubricScores } : {}),
      });
      const { rerender } = render(rescored(10, given(before)));
      await settle();
      expect(score().value).toBe(String(before));
      rerender(rescored(20, given(before)));
      rerender(rescored(20, given(after)));
      await settle();
      expect(score().value).toBe(String(after));
      fireEvent.click(screen.getByRole('button', { name: 'Close' }));
      await settle();
      expect(onSave).not.toHaveBeenCalled();
    }
  );

  it('keeps a comment being typed when the score is recalculated', async () => {
    const given = { ...feedback, pointsAwarded: 8 };
    const { rerender } = render(rescored(10, given));
    await settle();
    fireEvent.change(comment(), { target: { value: 'Add two quotes' } });
    rerender(rescored(20, { ...given, pointsAwarded: 16 }));
    await settle();
    expect(comment().value).toBe('Add two quotes');
    expect(score().value).toBe('16');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await settle();
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onSave.mock.calls[0][0].feedback).toMatchObject({
      pointsAwarded: 16,
      overallComment: 'Add two quotes',
    });
  });

  it('saves a typed score before the rubric, then shows it recalculated', async () => {
    const given = (pointsAwarded: number) => ({ ...feedback, pointsAwarded });
    const order: string[] = [];
    onSave.mockImplementation((input) => {
      order.push(`score ${input.feedback.pointsAwarded}`);
      return Promise.resolve({ counts: true });
    });
    const saveRubric = () => {
      order.push('rubric');
      return Promise.resolve();
    };
    const { rerender } = render(rescored(10, given(6), saveRubric));
    await settle();
    fireEvent.change(score(), { target: { value: '8' } });
    fireEvent.click(screen.getByRole('button', { name: /View rubric/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Edit$/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Save$/ }));
    await settle();
    expect(order).toEqual(['score 8', 'rubric']);
    rerender(rescored(20, given(16), saveRubric));
    await settle();
    expect(score().value).toBe('16');
  });

  it('saves the earlier number again when it is retyped after a recalculation', async () => {
    const given = (pointsAwarded: number) => ({ ...feedback, pointsAwarded });
    const go = async (name: string) => {
      fireEvent.click(screen.getByText(name));
      await settle();
    };
    const type8 = () => fireEvent.change(score(), { target: { value: '8' } });
    const { rerender } = render(rescored(10, given(6), undefined, given(1)));
    await settle();
    type8();
    await go('Yu, Bo');
    expect(onSave).toHaveBeenCalledTimes(1);
    rerender(rescored(20, given(16), undefined, given(2)));
    await go('Lee, Ana');
    expect(score().value).toBe('16');
    type8();
    await go('Yu, Bo');
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});
