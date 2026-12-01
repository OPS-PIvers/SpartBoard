import { describe, it, expect, vi, beforeEach, type Mock } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useQuizAssign } from '@/hooks/useQuizAssign';
import { quizAssignBlocker } from '@/utils/activityCompleteness';
import { savePaperBatch } from '@/utils/paperBatchStore';
import {
  BankSlotResolutionError,
  quizHasBankSlots,
  resolveQuizAssignment,
} from '@/utils/questionBanks';
import {
  applyAssignTargetsCall,
  buildAssignTargetsCall,
} from '@/hooks/quizAssign/builders';
import { resolveQuizPlcLinkageForAssign } from '@/hooks/quizAssign/plcLinkage';
import type {
  QuizBehaviorSettings,
  QuizConfig,
  QuizData,
  QuizMetadata,
} from '@/types';
import type { AssignTargetingValue } from '@/utils/studentTargetRef';

vi.mock('@/config/firebase', () => ({
  db: { __db: true },
  functions: { __functions: true },
  auth: {},
  storage: {},
  isAuthBypass: false,
  isConfigured: true,
}));

vi.mock('@/utils/activityCompleteness', () => ({
  quizAssignBlocker: vi.fn(() => null),
}));

vi.mock('@/utils/quizBehavior', () => ({
  toAssessmentBehavior: vi.fn((b: unknown) => b),
}));

vi.mock('@/utils/questionBanks', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/questionBanks')>();
  return {
    ...actual,
    quizHasBankSlots: vi.fn(() => false),
    resolveQuizAssignment: vi.fn(),
  };
});

vi.mock('@/hooks/quizAssign/builders', () => ({
  resolveAssignTargeting: vi.fn(() => ({
    warnings: [],
    mixedTargeting: null,
    resolvedTargeting: { overridesByKey: {} },
  })),
  buildAssignSessionTargets: vi.fn(() => ({
    derived: {},
    periodGate: undefined,
    sessionPeriodAccess: undefined,
  })),
  buildAssignQuizRef: vi.fn(() => ({ ref: true })),
  buildAssignSettings: vi.fn(() => ({ settings: true })),
  buildAssignCreateOptions: vi.fn(() => ({ initialStatus: 'paused' })),
  buildAssignTargetsCall: vi.fn(() => null),
  buildAssignedWidgetConfig: vi.fn(() => ({ assigned: true })),
  saveAssignFinalScore: vi.fn(),
  applyAssignTargetsCall: vi.fn(() => Promise.resolve(null)),
}));

vi.mock('@/hooks/quizAssign/plcLinkage', () => ({
  resolveQuizPlcLinkageForAssign: vi.fn(() =>
    Promise.resolve({
      plcLinkage: undefined,
      plcPoolSyncGroupId: undefined,
      plcTemplateSyncGroupId: undefined,
      mintedSyncGroupId: undefined,
    })
  ),
}));

vi.mock('@/utils/paperWritten', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/paperWritten')>();
  return {
    ...actual,
    changedPaperBoxSetup: vi.fn(() => ({
      boxSizes: { 'q1-1': 'S' },
      boxStyles: {},
    })),
  };
});

vi.mock('@/utils/paperWrittenHybrid', () => ({
  hybridBoxImages: vi.fn(() => new Map()),
  hybridPrintJob: vi.fn(() => ({})),
  planHybridWrittenBatch: vi.fn(() => ({
    ok: true,
    batch: { id: 'batch-1', seats: { s1: {} } },
    sheets: [],
    questionIds: ['q1-1'],
  })),
}));

vi.mock('@/utils/paperSheetPrint', () => ({ printPaperSheets: vi.fn() }));

vi.mock('@/utils/paperBatchStore', () => ({
  deletePaperBatch: vi.fn(() => Promise.resolve()),
  savePaperBatch: vi.fn(() => Promise.resolve()),
  savePrintedCopyPlan: vi.fn(() => Promise.resolve()),
}));

type Args = Parameters<typeof useQuizAssign>[0];

const meta = {
  id: 'q1',
  driveFileId: 'drive-q1',
  title: 'Quiz',
} as QuizMetadata;
const data = {
  id: 'q1',
  title: 'Quiz',
  questions: [{ id: 'q1-1' }],
} as unknown as QuizData;
const behavior = {
  sessionMode: 'student',
  sessionOptions: {},
  attemptLimit: 1,
  finalScore: 'best',
} as unknown as QuizBehaviorSettings;
const targeting = {} as AssignTargetingValue;

describe('useQuizAssign', () => {
  const addToast = vi.fn<Args['addToast']>();
  const updateWidget = vi.fn<Args['updateWidget']>();
  const loadQuiz = vi.fn<Args['loadQuiz']>();
  const loadBankContentsForQuiz = vi.fn<Args['loadBankContentsForQuiz']>();
  const saveDriveSnapshot = vi.fn<Args['saveDriveSnapshot']>();
  const freezeForAssign = vi.fn<Args['freezeForAssign']>();
  const autoTranslateTargetedLocales =
    vi.fn<Args['autoTranslateTargetedLocales']>();
  const createAssignment = vi.fn<Args['createAssignment']>();
  const setAssignSkippedByAssignmentId =
    vi.fn<Args['setAssignSkippedByAssignmentId']>();
  const saveLastAssignSettings = vi.fn<Args['saveLastAssignSettings']>();
  const writeText = vi.fn<(text: string) => Promise<void>>();

  const render = (over: Partial<Args> = {}) =>
    renderHook(() =>
      useQuizAssign({
        user: { uid: 'teacher-1' } as Args['user'],
        widgetId: 'w1',
        config: { view: 'manager' } as QuizConfig,
        rosters: [],
        addToast,
        updateWidget,
        canAccessFeature: () => false,
        joinCodeAllowed: false,
        quizAssignmentMode: 'submissions',
        kindTag: { widgetKind: 'quiz' },
        assessmentAssign: false,
        assignPeriodCtx: undefined,
        plcs: [],
        writtenOnPaperOn: false,
        printedVersionsOn: false,
        loadQuiz,
        loadBankContentsForQuiz,
        saveQuiz: vi.fn(),
        saveDriveSnapshot,
        attachSyncLinkage: vi.fn(),
        loadSyncedTranslations: vi.fn(),
        getDriveFileAsBlob: vi.fn(),
        isDistrictCopy: () => false,
        autoTranslateTargetedLocales,
        freezeForAssign,
        queuePrintedGroups: vi.fn(() => Promise.resolve()),
        createAssignment,
        setAssignmentTargetSkippedCount: vi.fn(),
        setAssignmentTargets: vi.fn(),
        setAssignSkippedByAssignmentId,
        saveLastAssignSettings,
        ...over,
      })
    ).result.current;

  const assign = (
    onAssign: ReturnType<typeof render>['onAssign'],
    preloaded?: QuizData | null
  ) =>
    onAssign(
      meta,
      behavior,
      { plcMode: false },
      ['r1'],
      null,
      targeting,
      preloaded
    );

  beforeEach(() => {
    vi.clearAllMocks();
    (quizAssignBlocker as Mock).mockReturnValue(null);
    (quizHasBankSlots as Mock).mockReturnValue(false);
    loadQuiz.mockResolvedValue(data);
    freezeForAssign.mockResolvedValue('frozen-1');
    autoTranslateTargetedLocales.mockResolvedValue(undefined);
    createAssignment.mockResolvedValue({
      id: 'asg-1',
      code: 'ABC123',
    });
    writeText.mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
  });

  it('creates the assignment, saves the widget config and confirms', async () => {
    await assign(render().onAssign);
    expect(loadQuiz).toHaveBeenCalledWith(meta);
    expect(freezeForAssign).toHaveBeenCalledWith({
      ...data,
      questions: data.questions,
    });
    expect(createAssignment).toHaveBeenCalledWith(
      { ref: true },
      { settings: true },
      { initialStatus: 'paused' }
    );
    expect(updateWidget).toHaveBeenCalledWith(
      'w1',
      { config: { assigned: true } },
      { pickItem: true }
    );
    expect(addToast).toHaveBeenCalledWith(
      'Assignment created. Press Play when you\u2019re ready to start.',
      'success'
    );
    expect(saveLastAssignSettings).not.toHaveBeenCalled();
  });

  it('uses preloaded quiz content instead of loading it again', async () => {
    await assign(render().onAssign, data);
    expect(loadQuiz).not.toHaveBeenCalled();
    expect(createAssignment).toHaveBeenCalledTimes(1);
  });

  it('saves the last-used settings for an Assessment Mode assign', async () => {
    await assign(render({ assessmentAssign: true }).onAssign);
    expect(saveLastAssignSettings).toHaveBeenCalledWith({
      sessionMode: 'student',
      sessionOptions: {},
      attemptLimit: 1,
    });
  });

  it('copies the student link for a view-only assignment', async () => {
    await assign(
      render({
        quizAssignmentMode: 'view-only' as Args['quizAssignmentMode'],
      }).onAssign
    );
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/quiz?code=ABC123`
    );
  });

  it('copies the student link when join codes are allowed', async () => {
    await assign(render({ joinCodeAllowed: true }).onAssign);
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/quiz?code=ABC123`
    );
    await vi.waitFor(() =>
      expect(addToast).toHaveBeenCalledWith(
        'Student link copied. Press Play when you\u2019re ready to start.',
        'success'
      )
    );
  });

  it('copies no link when join codes are not allowed for the teacher', async () => {
    await assign(
      render({ canAccessFeature: () => true, joinCodeAllowed: false }).onAssign
    );
    expect(writeText).not.toHaveBeenCalled();
  });

  it('rejects when the quiz cannot load', async () => {
    loadQuiz.mockResolvedValue(null);
    await expect(assign(render().onAssign)).rejects.toThrow(
      'Could not load the quiz.'
    );
    expect(createAssignment).not.toHaveBeenCalled();
  });

  it('rejects with the blocker when the quiz is unfinished', async () => {
    (quizAssignBlocker as Mock).mockReturnValue('a question has no answer');
    await expect(assign(render().onAssign)).rejects.toThrow(
      "This quiz can't be assigned yet: a question has no answer."
    );
    expect(createAssignment).not.toHaveBeenCalled();
  });

  it('rejects a bank draw outside Assessment Mode', async () => {
    (quizHasBankSlots as Mock).mockReturnValue(true);
    await expect(
      render().onAssign(
        meta,
        { ...behavior, sessionMode: 'teacher' },
        { plcMode: false },
        [],
        null,
        targeting
      )
    ).rejects.toThrow('Random bank draws need Assessment Mode.');
  });

  it('rejects with the bank problems when a draw cannot resolve', async () => {
    (quizHasBankSlots as Mock).mockReturnValue(true);
    loadBankContentsForQuiz.mockResolvedValue(new Map());
    (resolveQuizAssignment as Mock).mockImplementation(() => {
      throw new BankSlotResolutionError([
        { message: 'Bank A has too few questions.' },
      ] as ConstructorParameters<typeof BankSlotResolutionError>[0]);
    });
    await expect(assign(render().onAssign)).rejects.toThrow(
      'Bank A has too few questions.'
    );
    expect(saveDriveSnapshot).not.toHaveBeenCalled();
  });

  it('assigns a bank draw from its Drive snapshot and skips the frozen copy', async () => {
    (quizHasBankSlots as Mock).mockReturnValue(true);
    loadBankContentsForQuiz.mockResolvedValue(new Map());
    (resolveQuizAssignment as Mock).mockReturnValue({
      questions: [{ id: 'drawn' }],
      stimuli: [],
      sessionSlots: [],
    });
    saveDriveSnapshot.mockResolvedValue('snapshot-1');
    await assign(render().onAssign);
    expect(saveDriveSnapshot).toHaveBeenCalledTimes(1);
    expect(freezeForAssign).not.toHaveBeenCalled();
    expect(createAssignment).toHaveBeenCalledTimes(1);
  });

  it('rejects when the assignment fails to save', async () => {
    createAssignment.mockRejectedValue(new Error('Firestore is down'));
    await expect(assign(render().onAssign)).rejects.toThrow(
      'Firestore is down'
    );
    expect(updateWidget).not.toHaveBeenCalled();
  });

  it('toasts instead of rejecting when a step after the save fails', async () => {
    (applyAssignTargetsCall as Mock).mockRejectedValue(new Error('boom'));
    await expect(assign(render().onAssign)).resolves.toBeUndefined();
    expect(addToast).toHaveBeenCalledWith('boom', 'error');
  });

  it('records skipped students by assignment id', async () => {
    (buildAssignTargetsCall as Mock).mockReturnValue({ call: true });
    const skipped = [{ ref: { kind: 'student' }, reason: 'not-found' }];
    (applyAssignTargetsCall as Mock).mockResolvedValue({ skipped });
    await assign(render().onAssign);
    const update = setAssignSkippedByAssignmentId.mock.calls[0][0] as (
      prev: Record<string, unknown>
    ) => Record<string, unknown>;
    expect(update({ old: [] })).toEqual({ old: [], 'asg-1': skipped });
  });

  it('warns and assigns unshared when the PLC list has not loaded', async () => {
    await render().onAssign(
      meta,
      behavior,
      { plcMode: true, plcId: 'plc-1' },
      [],
      null,
      targeting
    );
    expect(addToast).toHaveBeenCalledWith(
      expect.stringContaining("PLC info wasn't ready yet"),
      'warning'
    );
    expect(resolveQuizPlcLinkageForAssign).toHaveBeenCalledWith(
      expect.objectContaining({ plc: undefined })
    );
    expect(createAssignment).toHaveBeenCalledTimes(1);
  });

  describe('written on paper box setup', () => {
    const stepper = {
      classes: [],
      writtenOnPaper: { boxSizes: { 'q1-1': 'S' }, boxStyles: {}, spares: 0 },
    } as unknown as Parameters<ReturnType<typeof render>['onAssign']>[8];
    const assignWritten = (over: Partial<Args> = {}) =>
      render({ writtenOnPaperOn: true, ...over }).onAssign(
        meta,
        behavior,
        { plcMode: false },
        ['r1'],
        null,
        targeting,
        undefined,
        undefined,
        stepper
      );

    it('saves the box setup on the quiz after the assignment exists', async () => {
      const saveQuiz = vi.fn(() => Promise.resolve({ id: 'q1' }));
      await assignWritten({
        saveQuiz: saveQuiz as unknown as Args['saveQuiz'],
      });
      expect(saveQuiz).toHaveBeenCalledTimes(1);
      expect(saveQuiz.mock.invocationCallOrder[0]).toBeGreaterThan(
        createAssignment.mock.invocationCallOrder[0]
      );
    });

    it('leaves the quiz unchanged when the sheet batch cannot be saved', async () => {
      (savePaperBatch as Mock).mockRejectedValueOnce(new Error('down'));
      const saveQuiz = vi.fn();
      await expect(
        assignWritten({ saveQuiz: saveQuiz as unknown as Args['saveQuiz'] })
      ).rejects.toThrow('Could not save the written response sheets.');
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    it('leaves the quiz unchanged when the assignment cannot be created', async () => {
      createAssignment.mockRejectedValue(new Error('Firestore is down'));
      const saveQuiz = vi.fn();
      await expect(
        assignWritten({ saveQuiz: saveQuiz as unknown as Args['saveQuiz'] })
      ).rejects.toThrow('Firestore is down');
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    it('warns instead of failing the assign when the quiz save fails', async () => {
      const saveQuiz = vi.fn(() => Promise.reject(new Error('Drive is down')));
      await expect(
        assignWritten({ saveQuiz: saveQuiz as unknown as Args['saveQuiz'] })
      ).resolves.toBeUndefined();
      expect(createAssignment).toHaveBeenCalledTimes(1);
      expect(addToast).toHaveBeenCalledWith(
        'The answer-sheet changes were not saved to the quiz. The sheets still print.',
        'warning'
      );
    });
  });
});
