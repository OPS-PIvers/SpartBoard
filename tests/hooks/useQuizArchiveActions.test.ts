import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { getDoc } from 'firebase/firestore';
import { useQuizArchiveActions } from '@/hooks/useQuizArchiveActions';
import {
  offerToolColumnRemoval,
  offerToolColumnsRemoval,
  sessionHasToolColumn,
} from '@/utils/schoologyToolColumns';
import type {
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizMetadata,
} from '@/types';

vi.mock('@/config/firebase', () => ({ db: {}, functions: {} }));
vi.mock('firebase/firestore', async (importOriginal) => ({
  ...(await importOriginal<typeof import('firebase/firestore')>()),
  doc: vi.fn((_db: unknown, ...path: string[]) => path.join('/')),
  getDoc: vi.fn(),
}));
vi.mock('@/utils/schoologyToolColumns', () => ({
  offerToolColumnRemoval: vi.fn(() => Promise.resolve()),
  offerToolColumnsRemoval: vi.fn(() => Promise.resolve()),
  sessionHasToolColumn: vi.fn(() => Promise.resolve(false)),
}));

type Args = Parameters<typeof useQuizArchiveActions>[0];

const meta = { id: 'q1', driveFileId: 'drive-q1' } as QuizMetadata;
const assignment = (over: Partial<QuizAssignment> = {}): QuizAssignment =>
  ({
    id: 'a1',
    quizId: 'q1',
    quizTitle: 'Cells',
    code: 'ABC123',
    status: 'paused',
    periodNames: ['Hour 1'],
    teacherName: 'T',
    ...over,
  }) as QuizAssignment;

describe('useQuizArchiveActions (what each Assigned row action does)', () => {
  const addToast = vi.fn();
  const updateWidget = vi.fn();
  const setEditingAssignment = vi.fn();
  const mutators = {
    pauseAssignment: vi.fn(),
    resumeAssignment: vi.fn(),
    deactivateAssignment: vi.fn(),
    reopenAssignment: vi.fn(),
    deleteAssignment: vi.fn(),
  };
  const loadAnswerKeyQuiz = vi.fn<Args['loadAnswerKeyQuiz']>();
  const render = (over: Partial<Args> = {}) =>
    renderHook(() =>
      useQuizArchiveActions({
        widgetId: 'w1',
        config: { view: 'manager', managerTab: 'active' } as QuizConfig,
        quizzes: [meta],
        kindAssignments: [],
        addToast,
        updateWidget,
        showConfirm: vi.fn(),
        loadAnswerKeyQuiz,
        setEditingAssignment,
        ...mutators,
        ...over,
      })
    ).result.current;
  const savedConfig = () =>
    (updateWidget.mock.calls[0][1] as { config: QuizConfig }).config;

  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of Object.values(mutators)) fn.mockResolvedValue(undefined);
    loadAnswerKeyQuiz.mockResolvedValue({ id: 'q1' } as QuizData);
    vi.mocked(getDoc).mockResolvedValue({ data: () => ({}) } as never);
    vi.mocked(sessionHasToolColumn).mockResolvedValue(false);
  });

  it('opens the monitor with the assignment on the board', async () => {
    expect(await render().openArchiveMonitor(assignment())).toBe(true);
    expect(updateWidget).toHaveBeenCalledWith('w1', expect.anything(), {
      pickItem: true,
    });
    expect(savedConfig()).toMatchObject({
      view: 'monitor',
      managerTab: 'active',
      selectedQuizId: 'q1',
      activeAssignmentId: 'a1',
      activeLiveSessionCode: 'ABC123',
      periodName: '',
      periodNames: ['Hour 1'],
      plcMode: false,
      plcSheetUrl: '',
    });
  });

  it.each([
    [
      'openArchiveMonitor',
      'Quiz is no longer in your library — cannot open monitor.',
    ],
    [
      'openArchiveResults',
      'Quiz is no longer in your library — cannot open results.',
    ],
  ] as const)('%s refuses a quiz that left the library', async (name, text) => {
    expect(await render({ quizzes: [] })[name](assignment())).toBe(false);
    expect(addToast).toHaveBeenCalledWith(text, 'error');
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('opens results without touching the live session code', async () => {
    expect(await render().openArchiveResults(assignment())).toBe(true);
    expect(savedConfig()).toMatchObject({ view: 'results' });
    expect(savedConfig()).not.toHaveProperty('activeLiveSessionCode');
  });

  it('opens the latest finished assignment, or says there is none', async () => {
    await render().openLatestResults(meta);
    expect(addToast).toHaveBeenCalledWith(
      'This quiz has no finished assignment yet.',
      'info'
    );
    await render({
      kindAssignments: [assignment({ status: 'inactive' })],
    }).openLatestResults(meta);
    expect(savedConfig()).toMatchObject({
      view: 'results',
      activeAssignmentId: 'a1',
    });
  });

  describe('start', () => {
    it('sends a student assignment without periods to Settings', async () => {
      const a = assignment({ periodNames: [] });
      await render().startAssignment(a);
      expect(addToast).toHaveBeenCalledWith(
        'Select at least one class period before starting. Open Settings to add periods.',
        'error'
      );
      expect(setEditingAssignment).toHaveBeenCalledWith(a);
      expect(mutators.resumeAssignment).not.toHaveBeenCalled();
    });

    it('starts a staff assignment that has no periods', async () => {
      vi.mocked(getDoc).mockResolvedValue({
        data: () => ({ audience: 'staff' }),
      } as never);
      await render().startAssignment(assignment({ periodNames: [] }));
      expect(mutators.resumeAssignment).toHaveBeenCalledWith('a1');
      expect(savedConfig()).toMatchObject({ view: 'monitor' });
    });

    it('says resumed only when the assignment was open before', async () => {
      await render().startAssignment(assignment());
      expect(addToast).not.toHaveBeenCalled();
      await render().startAssignment(assignment({ openedAt: 5 }));
      expect(addToast).toHaveBeenCalledWith('Assignment resumed.', 'success');
    });

    it('stays in the library when the resume fails', async () => {
      mutators.resumeAssignment.mockRejectedValue(new Error('offline'));
      await render().startAssignment(assignment());
      expect(addToast).toHaveBeenCalledWith('offline', 'error');
      expect(updateWidget).not.toHaveBeenCalled();
    });
  });

  it('pauses an active assignment and resumes a paused one', async () => {
    await render().pauseOrResume(assignment({ status: 'active' }));
    expect(mutators.pauseAssignment).toHaveBeenCalledWith('a1');
    expect(addToast).toHaveBeenLastCalledWith('Assignment paused.', 'success');
    await render().pauseOrResume(assignment({ status: 'paused' }));
    expect(mutators.resumeAssignment).toHaveBeenCalledWith('a1');
    expect(addToast).toHaveBeenLastCalledWith('Assignment resumed.', 'success');
  });

  it.each([
    [undefined, 'deactivate', 'Cells is closed for all classes.'],
    ['view-only', 'deactivate', 'Share ended.'],
    [
      undefined,
      'reopen',
      "Reopened and paused. Students can't submit until you start it.",
    ],
    ['view-only', 'reopen', 'Share reactivated.'],
  ] as const)('%s %s says "%s"', async (mode, name, text) => {
    await render()[name](assignment({ mode }));
    expect(addToast).toHaveBeenCalledWith(text, 'success');
  });

  it.each([
    [undefined, 'deactivate', 'Failed to deactivate'],
    ['view-only', 'deactivate', 'Failed to end share'],
    [undefined, 'reopen', 'Failed to reopen'],
    ['view-only', 'reopen', 'Failed to reactivate share'],
  ] as const)(
    '%s %s without a message says "%s"',
    async (mode, name, text) => {
      mutators.deactivateAssignment.mockRejectedValue('x');
      mutators.reopenAssignment.mockRejectedValue('x');
      await render()[name](assignment({ mode }));
      expect(addToast).toHaveBeenCalledWith(text, 'error');
    }
  );

  it('offers to remove the Schoology column after a delete', async () => {
    vi.mocked(sessionHasToolColumn).mockResolvedValue(true);
    expect(await render().deleteQuizAssignment(assignment())).toBe(true);
    expect(mutators.deleteAssignment).toHaveBeenCalledWith('a1');
    expect(offerToolColumnRemoval).toHaveBeenCalledWith(
      expect.objectContaining({ sessionId: 'a1' })
    );
  });

  it('reports a failed delete', async () => {
    mutators.deleteAssignment.mockRejectedValue(new Error('nope'));
    expect(await render().deleteQuizAssignment(assignment())).toBe(false);
    expect(addToast).toHaveBeenCalledWith('nope', 'error');
  });

  it('bulk delete counts failures and asks once about columns', async () => {
    vi.mocked(sessionHasToolColumn).mockResolvedValue(true);
    mutators.deleteAssignment.mockImplementation((id: string) =>
      id === 'a2' ? Promise.reject(new Error('x')) : Promise.resolve()
    );
    const failed = await render().deleteManyAssignments([
      assignment(),
      assignment({ id: 'a2' }),
      assignment({ id: 'a3' }),
    ]);
    expect(failed).toBe(1);
    expect(offerToolColumnsRemoval).toHaveBeenCalledTimes(1);
    expect(offerToolColumnsRemoval).toHaveBeenCalledWith(
      expect.objectContaining({ sessionIds: ['a1', 'a3'] })
    );
  });
});
