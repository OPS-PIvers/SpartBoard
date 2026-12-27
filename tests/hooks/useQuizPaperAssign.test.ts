import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { useQuizPaperAssign } from '@/hooks/useQuizPaperAssign';
import { SyncedQuizVersionConflictError } from '@/hooks/useQuiz';
import {
  listPaperBatchesForQuiz,
  subscribePaperBatchIndex,
} from '@/utils/paperBatchStore';
import type {
  PaperBatch,
  QuizAssignment,
  QuizData,
  QuizMetadata,
} from '@/types';

vi.mock('@/hooks/useQuiz', () => ({
  SyncedQuizVersionConflictError: class extends Error {},
}));
vi.mock('@/utils/paperBatchStore', () => ({
  listPaperBatchesForQuiz: vi.fn(),
  subscribePaperBatchIndex: vi.fn(() => () => undefined),
}));

type Args = Parameters<typeof useQuizPaperAssign>[0];

const quiz = { id: 'q1', title: 'Cells', questions: [] } as unknown as QuizData;
const meta = {
  id: 'q1',
  title: 'Cells',
  driveFileId: 'library-1',
} as QuizMetadata;
const assignment = (over: Partial<QuizAssignment> = {}): QuizAssignment =>
  ({ id: 'a1', quizId: 'q1', status: 'paused', ...over }) as QuizAssignment;
const batches = (...ids: string[]) => ids.map((id) => ({ id }) as PaperBatch);

describe('useQuizPaperAssign (assign on paper and scan answers in)', () => {
  const addToast = vi.fn();
  const saveQuiz = vi.fn();
  const createAssignment = vi.fn();
  const deactivateAssignment = vi.fn();
  const render = (over: Partial<Args> = {}) =>
    renderHook(() =>
      useQuizPaperAssign({
        user: { uid: 't1' } as Args['user'],
        paperUid: 't1',
        plcs: [],
        syncedGroups: new Map(),
        assignments: [],
        kindTag: { widgetKind: 'quiz' },
        addToast,
        loadQuiz: () => Promise.resolve(quiz),
        loadBankContentsForQuiz: vi.fn(),
        isDistrictCopy: () => false,
        freezeForAssign: () => Promise.resolve('frozen-1'),
        saveQuiz,
        saveDriveSnapshot: vi.fn(),
        createAssignment,
        deactivateAssignment,
        paperAssignmentMeta: () => meta,
        loadPaperQuizUsed: () => Promise.resolve({ quiz, usedLibrary: false }),
        warnLibraryFallback: vi.fn(),
        ...over,
      })
    ).result;

  beforeEach(() => {
    vi.clearAllMocks();
    createAssignment.mockResolvedValue({ id: 'new-1', code: 'X' });
    deactivateAssignment.mockResolvedValue(undefined);
    saveQuiz.mockResolvedValue(meta);
    vi.mocked(listPaperBatchesForQuiz).mockResolvedValue([]);
  });

  it('creates a paused one-attempt assignment tied to the printed stack', async () => {
    const result = render();
    await act(() => result.current.openPrint(meta));
    expect(result.current.paperPrintQuiz).toBe(quiz);
    await act(() =>
      result.current.createFromPrint({
        batchId: 'b1',
        rosterIds: ['r1'],
        periodNames: ['Hour 1'],
      } as Parameters<typeof result.current.createFromPrint>[0])
    );
    expect(createAssignment).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'q1', driveFileId: 'library-1' }),
      expect.objectContaining({
        attemptLimit: 1,
        periodName: 'Hour 1',
        periodNames: ['Hour 1'],
        frozenDriveFileId: 'frozen-1',
      }),
      {
        widgetKind: 'quiz',
        initialStatus: 'paused',
        paperBatchId: 'b1',
        rosterIds: ['r1'],
      }
    );
    act(() => result.current.closePrint());
    expect(result.current.paperPrintQuiz).toBeNull();
  });

  it('opens on the classes it was given, and on none the next time', async () => {
    const result = render();
    const classes = { classIds: ['c1'], studentsByClass: {} };
    await act(() => result.current.openPrint(meta, classes));
    expect(result.current.printAssign.initialClasses).toEqual(classes);
    act(() => result.current.closePrint());
    await act(() => result.current.openPrint(meta));
    expect(result.current.printAssign.initialClasses?.classIds).toEqual([]);
  });

  it('closes a paper assignment once its scans are in, never another', async () => {
    const result = render({
      assignments: [assignment(), assignment({ id: 'paper', paper: true })],
    });
    result.current.onImported('a1');
    expect(deactivateAssignment).not.toHaveBeenCalled();
    result.current.onImported('paper');
    expect(deactivateAssignment).toHaveBeenCalledWith('paper');
    await act(async () => {
      const id = await result.current.createFromLooseStack(
        { meta, quiz },
        'b9'
      );
      result.current.onImported(id);
    });
    expect(deactivateAssignment).toHaveBeenCalledWith('new-1');
  });

  it('offers an assignment only its own stack', async () => {
    vi.mocked(listPaperBatchesForQuiz).mockResolvedValue(
      batches('mine', 'theirs', 'loose')
    );
    const mine = assignment({ paperBatchId: 'mine' });
    const other = assignment({ id: 'a2', paperBatchId: 'theirs' });
    const plain = assignment({ id: 'a3' });
    const result = render({ assignments: [mine, other, plain] });
    await act(() => result.current.openImport(mine));
    expect(result.current.paperImport?.batches).toEqual(batches('mine'));
    await act(() => result.current.openImport(plain));
    expect(result.current.paperImport?.batches).toEqual(batches('loose'));
    await act(() => result.current.openLooseStackImport(meta));
    expect(result.current.paperImport).toMatchObject({
      batches: batches('loose'),
      assignment: null,
    });
  });

  it('marks quizzes that have a stack with no assignment', () => {
    vi.mocked(subscribePaperBatchIndex).mockImplementation((_uid, onNext) => {
      onNext([
        { id: 'mine', quizId: 'q1' },
        { id: 'loose', quizId: 'q2' },
      ] as Parameters<typeof onNext>[0]);
      return () => undefined;
    });
    const assignments = [assignment({ paperBatchId: 'mine' })];
    expect([...render({ assignments }).current.looseStackQuizIds]).toEqual([
      'q2',
    ]);
    vi.mocked(subscribePaperBatchIndex).mockClear();
    render({ paperUid: undefined });
    expect(subscribePaperBatchIndex).not.toHaveBeenCalled();
  });

  describe('the answer-sheet setup', () => {
    const setup = { stimuli: [], boxSizes: {}, boxStyles: {} } as Parameters<
      ReturnType<typeof useQuizPaperAssign>['savePrintSetup']
    >[0];
    const save = async (over: Partial<Args> = {}) => {
      const result = render(over);
      await act(() => result.current.openPrint(meta));
      let next: QuizData | undefined;
      await act(async () => {
        next = await result.current.savePrintSetup(setup);
      });
      return next;
    };

    it('is saved to the quiz', async () => {
      expect(await save()).toMatchObject({ id: 'q1' });
      expect(saveQuiz).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'q1' }),
        'library-1'
      );
    });

    it('is never written to a district quiz', async () => {
      expect(await save({ isDistrictCopy: () => true })).toMatchObject({
        id: 'q1',
      });
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    it('still prints when a teammate saved first', async () => {
      saveQuiz.mockRejectedValue(
        new (SyncedQuizVersionConflictError as unknown as new () => Error)()
      );
      expect(await save()).toMatchObject({ id: 'q1' });
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('The sheets still print.'),
        'warning'
      );
    });
  });
});
