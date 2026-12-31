import { act, render } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rubric } from '@/types';
import { RubricLibraryError } from '@/utils/rubricPoints';
import type { WritingGraderProps } from './WritingGrader';
import { WritingResults } from './WritingResults';

const h = vi.hoisted(() => ({
  showConfirm: vi.fn(),
  fetchDrafts: vi.fn(),
  saveRubric: vi.fn(),
  saveLibrary: vi.fn(),
  rememberReplaced: vi.fn(),
  addToast: vi.fn(),
  record: { current: undefined as object | undefined },
  grader: { current: null as WritingGraderProps | null },
}));

const rubric: Rubric = {
  id: 'r1',
  title: 'Essay',
  createdAt: 1,
  updatedAt: 1,
  totalPoints: 10,
  criteria: [
    {
      id: 'c1',
      name: 'Ideas',
      levels: [
        { id: 'l1', label: 'Low', points: 1 },
        { id: 'l2', label: 'High', points: 10 },
      ],
    },
  ],
};
const typedDraft = (pointsAwarded: number) => [
  { id: '1', number: 1, feedback: { pointsAwarded }, grade: { maxPoints: 10 } },
];

vi.mock('@/utils/logError', () => ({ logError: vi.fn() }));
vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: { uid: 't1' },
    orgId: null,
    canAccessFeature: () => true,
    ensureGoogleScope: vi.fn(),
    isExternalUser: false,
  }),
}));
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({ addToast: h.addToast }),
}));
vi.mock('@/context/useDialog', () => ({
  useDialog: () => ({ showConfirm: h.showConfirm }),
}));
vi.mock('@/hooks/useAssignmentPseudonyms', () => ({
  useAssignmentPseudonymsMulti: () => ({
    loading: false,
    byStudentUid: new Map(),
    classIdByStudentUid: new Map(),
  }),
}));
vi.mock('./WritingGrader', () => ({
  WritingGrader: (p: WritingGraderProps) => {
    h.grader.current = p;
    return null;
  },
}));
vi.mock('@/hooks/writingRubricLibrary', () => ({
  saveWritingRubricToLibrary: h.saveLibrary,
  rememberReplacedWritingRubric: h.rememberReplaced,
}));
vi.mock('@/hooks/useWritingResults', async (original) => ({
  ...(await original<object>()),
  fetchWritingDrafts: h.fetchDrafts,
  saveWritingSessionRubric: h.saveRubric,
  useWritingAllDrafts: () => ({
    loading: false,
    byStudent: new Map([['u1', typedDraft(8)]]),
  }),
  useWritingRecord: () => h.record.current,
  useWritingResults: () => ({
    loading: false,
    error: false,
    session: {
      id: 's1',
      title: 'Essay',
      teacherUid: 't1',
      itemId: 'w1',
      status: 'active',
      classIds: ['c1', 'c2'],
      periodNames: ['Period 1', 'Period 2'],
      grading: { mode: 'rubric', rubricId: 'r1', rubricSnapshot: rubric },
    },
    responses: ['c1', 'c2', 'c2'].map((classId, i) => ({
      studentUid: `u${i + 1}`,
      classId,
      status: 'turned-in',
      draftCount: 1,
      latestDraftId: '1',
    })),
  }),
}));

const open = () =>
  render(
    <WritingResults
      sessionId="s1"
      onBack={vi.fn()}
      initialClass="c1"
      gradeStudentUid="u1"
    />
  );

beforeEach(() => {
  h.showConfirm.mockReset().mockResolvedValue(true);
  h.saveRubric.mockReset().mockResolvedValue({ scoresFailed: 0 });
  h.saveLibrary.mockReset().mockResolvedValue({ kept: false });
  h.addToast.mockReset();
  h.rememberReplaced.mockReset();
  h.fetchDrafts.mockReset().mockResolvedValue(
    new Map<string, object[]>([
      ['u1', typedDraft(8)],
      ['u2', typedDraft(6)],
      ['u3', [{ id: '1', number: 1 }]],
    ])
  );
  h.record.current = { id: 's1' };
  h.grader.current = null;
});

describe('WritingResults rubric edit', () => {
  it('counts graded students in every class, not only the one shown', async () => {
    open();
    await act(() =>
      h.grader.current?.onSaveRubric?.({ ...rubric, totalPoints: 20 })
    );
    expect(h.fetchDrafts).toHaveBeenCalledWith('s1', ['u1', 'u2', 'u3']);
    expect(h.showConfirm.mock.calls[0][0]).toContain('2 students');
    expect(h.saveRubric).toHaveBeenCalledTimes(1);
  });

  it('saves nothing when the other classes cannot be counted', async () => {
    h.fetchDrafts.mockRejectedValue(new Error('offline'));
    open();
    await expect(
      h.grader.current?.onSaveRubric?.({ ...rubric, totalPoints: 20 })
    ).rejects.toThrow('The rubric could not be saved.');
    expect(h.saveRubric).not.toHaveBeenCalled();
    expect(h.saveLibrary).not.toHaveBeenCalled();
  });

  const edited = { ...rubric, title: 'Essay v2' };

  it('saves the edit to the library after the assignment', async () => {
    open();
    await act(() => h.grader.current?.onSaveRubric?.(edited));
    expect(h.saveLibrary).toHaveBeenCalledWith({
      uid: 't1',
      sessionId: 's1',
      itemId: 'w1',
      rubricId: 'r1',
      before: rubric,
      edited,
    });
    expect(h.saveRubric.mock.invocationCallOrder[0]).toBeLessThan(
      h.saveLibrary.mock.invocationCallOrder[0]
    );
    expect(h.addToast).toHaveBeenCalledWith('Rubric saved.', 'success');
  });

  it('remembers the replaced rubric when the assignment did not save', async () => {
    h.saveRubric.mockRejectedValue(new Error('offline'));
    open();
    await expect(h.grader.current?.onSaveRubric?.(edited)).rejects.toThrow(
      'offline'
    );
    expect(h.saveLibrary).not.toHaveBeenCalled();
    expect(h.rememberReplaced).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 's1', before: rubric })
    );
  });

  it('says so when newer library edits were kept', async () => {
    h.saveLibrary.mockResolvedValue({ kept: true });
    open();
    await act(() => h.grader.current?.onSaveRubric?.(edited));
    expect(h.addToast).toHaveBeenCalledWith(
      'Rubric saved to this assignment. The different version in your library was kept.',
      'success'
    );
  });

  it('still updates the library when some scores did not update', async () => {
    h.saveRubric.mockResolvedValue({ scoresFailed: 1 });
    open();
    await expect(h.grader.current?.onSaveRubric?.(edited)).rejects.toThrow(
      'Rubric saved, but some scores did not update.'
    );
    expect(h.saveLibrary).toHaveBeenCalledTimes(1);
    expect(h.addToast).not.toHaveBeenCalled();
  });

  it('reports the scores and the library when both fail', async () => {
    h.saveRubric.mockResolvedValue({ scoresFailed: 1 });
    h.saveLibrary.mockRejectedValue(new RubricLibraryError('library'));
    open();
    await expect(h.grader.current?.onSaveRubric?.(edited)).rejects.toThrow(
      'Rubric saved to this assignment. Some scores and your library did not update. Try again.'
    );
  });

  it('reports the library alone when every score updated', async () => {
    h.saveLibrary.mockRejectedValue(new RubricLibraryError('library'));
    open();
    await expect(h.grader.current?.onSaveRubric?.(edited)).rejects.toThrow(
      'library'
    );
    expect(h.addToast).not.toHaveBeenCalled();
  });

  it('offers Edit once the sample responses have loaded', () => {
    h.record.current = undefined;
    const { rerender } = open();
    expect(h.grader.current?.onSaveRubric).toBeUndefined();
    h.record.current = { id: 's1' };
    rerender(
      <WritingResults sessionId="s1" onBack={vi.fn()} gradeStudentUid="u1" />
    );
    expect(h.grader.current?.onSaveRubric).toBeDefined();
  });
});
