import React from 'react';
import { describe, it, expect, vi, beforeEach, beforeAll } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { I18nextProvider, initReactI18next } from 'react-i18next';
import i18n from 'i18next';
import { usePlcQuizActions } from '@/hooks/usePlcQuizActions';
import type { PlcQuizActionTarget } from '@/hooks/usePlcQuizActions';
import { pullSyncedQuizContent } from '@/hooks/useSyncedQuizGroups';
import { buildPlcLinkage } from '@/utils/plcLinkage';
import type { ClassRoster, Plc, QuizMetadata } from '@/types';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';

const stepperPlan: {
  rosters: { id: string; name: string; students: never[] }[];
  dueAt: null;
  mixed: { targeting?: AssignTargetingValue };
} = {
  rosters: [{ id: 'r1', name: 'Math 1', students: [] }],
  dueAt: null,
  mixed: { targeting: undefined },
};
const stepperBehavior = {
  sessionMode: 'student',
  sessionOptions: { shuffleQuestions: true },
  attemptLimit: 2,
  finalScore: 'highest',
};
const mockPickupTranslations = vi.fn(
  (args: { meta: { translations?: unknown } }) =>
    Promise.resolve(args.meta.translations)
);
vi.mock('@/hooks/useAssignAutoTranslate', () => ({
  useAssignAutoTranslate: () => ({
    pickupTranslations: mockPickupTranslations,
  }),
}));
vi.mock('@/components/plc/PlcQuizPickupStepper', () => ({
  PlcQuizPickupStepper: ({
    title,
    onAssign,
    onClose,
  }: {
    title: string;
    onAssign: (plan: unknown, behavior: unknown) => Promise<void>;
    onClose: () => void;
  }) => (
    <div data-testid="pickup-stepper">
      {title}
      <button
        onClick={() =>
          void onAssign(stepperPlan, stepperBehavior).then(
            onClose,
            () => undefined
          )
        }
      >
        StepperAssign
      </button>
    </div>
  ),
}));
const applyPlcStepperStudentPicks = vi.fn();
vi.mock('@/components/plc/plcQuizStepperAssign', async (importActual) => ({
  ...(await importActual<
    typeof import('@/components/plc/plcQuizStepperAssign')
  >()),
  applyPlcStepperStudentPicks: (...args: unknown[]) =>
    applyPlcStepperStudentPicks(...args) as Promise<void>,
}));
const saveAttemptPolicy = vi.fn();
vi.mock('@/hooks/gradebook/useGradebookColumnWrites', () => ({
  saveAttemptPolicy: (...args: unknown[]) => {
    saveAttemptPolicy(...args);
    return Promise.resolve();
  },
}));
vi.mock('@/hooks/useSetAssignmentTargets', () => ({
  useSetAssignmentTargets: () => ({ setAssignmentTargets: vi.fn() }),
}));

vi.mock('@/context/useAuth', () => ({
  useAuth: () => ({
    user: {
      uid: 'teacher-1',
      email: 't@example.com',
      displayName: 'Teacher One',
    },
    canAccessFeature: () => true,
    canAccessQuizMediaResponse: () => false,
    ensureGoogleScope: vi.fn().mockResolvedValue('sheets-token'),
    getAssignmentMode: () => 'submissions',
  }),
}));

vi.mock('@/utils/plcLinkage', () => ({
  buildPlcLinkage: vi.fn().mockReturnValue(undefined),
}));

vi.mock('@/components/widgets/QuizWidget/components/QuizEditorModal', () => ({
  QuizEditorModal: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div data-testid="quiz-editor-modal" /> : null,
}));

vi.mock('@/hooks/usePlcAutoPullSync', () => ({
  usePlcAutoPullSync: () => ({ conflicts: [], resolveConflict: vi.fn() }),
}));

const addToast = vi.fn();
let mockRosters: ClassRoster[] = [];
vi.mock('@/context/useDashboard', () => ({
  useDashboard: () => ({
    addToast,
    rosters: mockRosters,
  }),
}));

const mirrorPlcQuizHeader = vi.fn().mockResolvedValue(undefined);
const writePlcQuizEntry = vi.fn().mockResolvedValue(undefined);
let mockPlcQuizzes: Array<{ id: string; syncGroupId: string }> = [];
vi.mock('@/hooks/usePlcQuizzes', () => ({
  usePlcQuizzes: () => ({
    quizzes: mockPlcQuizzes,
    mirrorPlcQuizHeader,
  }),
  writePlcQuizEntry: (...args: unknown[]): Promise<void> =>
    writePlcQuizEntry(...args) as Promise<void>,
}));

const saveQuiz = vi.fn().mockResolvedValue({
  id: 'quiz-personal-1',
  driveFileId: 'drive-1',
  title: 'Photosynthesis Quiz',
});
const deleteQuiz = vi.fn().mockResolvedValue(undefined);
const attachSyncLinkage = vi.fn().mockResolvedValue(undefined);
const detachSyncLinkage = vi.fn().mockResolvedValue(undefined);
const loadQuizData = vi.fn().mockResolvedValue({
  id: 'quiz-personal-1',
  title: 'Photosynthesis Quiz',
  questions: [],
});
const pullSyncedQuiz = vi.fn().mockResolvedValue(undefined);
let mockPersonalQuizzes: QuizMetadata[] = [];
let mockIsDriveConnected = true;
const loadSyncedTranslations = vi
  .fn()
  .mockResolvedValue({ translations: {}, complete: true });
const loadBankContentsForQuiz = vi.fn().mockResolvedValue(new Map());
const saveDriveSnapshot = vi.fn().mockResolvedValue('snapshot-file');
vi.mock('@/hooks/useBankSources', () => ({
  useBankSources: () => ({ loadBankContentsForQuiz }),
  pinPlcBankSlots: (slots: unknown[]) => Promise.resolve(slots),
}));

vi.mock('@/hooks/useQuiz', () => ({
  SyncedQuizVersionConflictError: class extends Error {},
  useQuiz: () => ({
    quizzes: mockPersonalQuizzes,
    saveQuiz,
    deleteQuiz,
    attachSyncLinkage,
    detachSyncLinkage,
    loadQuizData,
    loadSyncedTranslations,
    pullSyncedQuiz,
    saveDriveSnapshot,
    isDriveConnected: mockIsDriveConnected,
  }),
}));

let createAssignmentResolver:
  ((value: { id: string; code: string }) => void) | null = null;
const createAssignment = vi.fn(
  () =>
    new Promise<{ id: string; code: string }>((resolve) => {
      createAssignmentResolver = resolve;
    })
);
vi.mock('@/hooks/useQuizAssignments', () => ({
  useQuizAssignments: () => ({
    assignments: [],
    createAssignment,
    setAssignmentTargetSkippedCount: vi.fn(),
  }),
}));

const callJoinPlcQuizSyncGroup = vi
  .fn<
    (
      plcId: string,
      sourceId: string
    ) => Promise<{
      groupId: string;
      version: number;
      alreadyJoined?: boolean;
    }>
  >()
  .mockResolvedValue({ groupId: 'sync-quiz', version: 1 });
const callLeaveSyncedQuizGroup = vi.fn().mockResolvedValue(undefined);
const createSyncedQuizGroup = vi.fn().mockResolvedValue(undefined);
vi.mock('@/hooks/useSyncedQuizGroups', () => ({
  pullSyncedQuizContent: vi.fn().mockResolvedValue({
    title: 'Photosynthesis Quiz',
    questions: [],
    version: 1,
  }),
  callJoinPlcQuizSyncGroup: (plcId: string, sourceId: string) =>
    callJoinPlcQuizSyncGroup(plcId, sourceId),
  callLeaveSyncedQuizGroup: (groupId: string): Promise<void> =>
    callLeaveSyncedQuizGroup(groupId) as Promise<void>,
  createSyncedQuizGroup: (...args: unknown[]): Promise<void> =>
    createSyncedQuizGroup(...args) as Promise<void>,
  useSyncedQuizGroupsByIds: () => ({ groups: new Map(), loading: false }),
  syncedTranslationsInput: (load: {
    translations: Record<string, unknown>;
    complete: boolean;
  }) => (load.complete ? { translations: load.translations } : {}),
}));

const plc = {
  id: 'plc-1',
  name: 'Test PLC',
  leadUid: 'teacher-1',
  memberUids: ['teacher-1'],
} as unknown as Plc;

const target: PlcQuizActionTarget = {
  plcQuizId: 'plcquiz-1',
  syncGroupId: 'sync-quiz',
  title: 'Photosynthesis Quiz',
  sharedByName: 'Mrs. Smith',
};

const Harness: React.FC = () => {
  const api = usePlcQuizActions(plc);
  return (
    <>
      <button onClick={() => api.importQuiz(target)}>Import</button>
      <button onClick={() => api.assignQuiz(target)}>Assign</button>
      <button onClick={() => api.editQuiz(target)}>Edit</button>
      <button onClick={() => api.openSharePicker()}>OpenShare</button>
      <div data-testid="busy">{String(api.busy)}</div>
      {api.modals}
    </>
  );
};

beforeAll(() => {
  void i18n.use(initReactI18next).init({
    lng: 'en',
    fallbackLng: 'en',
    resources: { en: { translation: {} } },
    interpolation: { escapeValue: false },
  });
});

const renderSubject = () =>
  render(
    <I18nextProvider i18n={i18n}>
      <Harness />
    </I18nextProvider>
  );

const pickSync = async () =>
  fireEvent.click(await screen.findByRole('button', { name: /Synced/i }));
const pickCopy = async () =>
  fireEvent.click(await screen.findByRole('button', { name: /Make a copy/i }));

describe('usePlcQuizActions', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    createAssignmentResolver = null;
    mockPlcQuizzes = [{ id: 'plcquiz-1', syncGroupId: 'sync-quiz' }];
    mockPersonalQuizzes = [];
    mockRosters = [
      { id: 'r1', name: 'Math 1', students: [] } as unknown as ClassRoster,
      { id: 'r2', name: 'Math 2', students: [] } as unknown as ClassRoster,
    ];
    mockIsDriveConnected = true;
    addToast.mockReset();
    mirrorPlcQuizHeader.mockResolvedValue(undefined);
    writePlcQuizEntry.mockResolvedValue(undefined);
    saveQuiz.mockResolvedValue({
      id: 'quiz-personal-1',
      driveFileId: 'drive-1',
      title: 'Photosynthesis Quiz',
    });
    deleteQuiz.mockResolvedValue(undefined);
    attachSyncLinkage.mockResolvedValue(undefined);
    detachSyncLinkage.mockResolvedValue(undefined);
    loadQuizData.mockResolvedValue({
      id: 'quiz-personal-1',
      title: 'Photosynthesis Quiz',
      questions: [],
    });
    pullSyncedQuiz.mockResolvedValue(undefined);
    createAssignment.mockImplementation(
      () =>
        new Promise<{ id: string; code: string }>((resolve) => {
          createAssignmentResolver = resolve;
        })
    );
    callJoinPlcQuizSyncGroup.mockResolvedValue({
      groupId: 'sync-quiz',
      version: 1,
    });
    callLeaveSyncedQuizGroup.mockResolvedValue(undefined);
    createSyncedQuizGroup.mockResolvedValue(undefined);
    loadSyncedTranslations.mockResolvedValue({
      translations: {},
      complete: true,
    });
    vi.mocked(pullSyncedQuizContent).mockResolvedValue({
      title: 'Photosynthesis Quiz',
      questions: [],
      version: 1,
    });
    vi.mocked(buildPlcLinkage).mockReturnValue(undefined);
  });

  describe('importQuiz', () => {
    it('sync mode saves the quiz, joins the sync group, and links it', async () => {
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickSync();

      await waitFor(() => expect(saveQuiz).toHaveBeenCalledTimes(1));
      expect(callJoinPlcQuizSyncGroup).toHaveBeenCalledWith(
        'plc-1',
        'plcquiz-1'
      );
      await waitFor(() =>
        expect(attachSyncLinkage).toHaveBeenCalledWith('quiz-personal-1', {
          groupId: 'sync-quiz',
          lastSyncedVersion: 1,
        })
      );
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('synced'),
        'success'
      );
    });

    it('copy mode saves the quiz without joining a sync group', async () => {
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickCopy();

      await waitFor(() => expect(saveQuiz).toHaveBeenCalledTimes(1));
      expect(callJoinPlcQuizSyncGroup).not.toHaveBeenCalled();
      expect(attachSyncLinkage).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('copied'),
        'success'
      );
    });

    it('short-circuits with an info toast when already synced (sync mode)', async () => {
      mockPersonalQuizzes = [
        {
          id: 'quiz-personal-1',
          title: 'Photosynthesis Quiz',
          sync: { groupId: 'sync-quiz', lastSyncedVersion: 1 },
        } as unknown as QuizMetadata,
      ];
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickSync();

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith(
          expect.stringContaining('already synced'),
          'info'
        )
      );
      expect(saveQuiz).not.toHaveBeenCalled();
    });

    it('rolls back the sync-group join and the saved quiz when linking fails', async () => {
      attachSyncLinkage.mockRejectedValueOnce(new Error('link failed'));
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickSync();

      await waitFor(() =>
        expect(callLeaveSyncedQuizGroup).toHaveBeenCalledWith('sync-quiz')
      );
      expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1');
      expect(addToast).toHaveBeenCalledWith('link failed', 'error');
    });

    it('keeps an existing sync-group membership when linking fails', async () => {
      callJoinPlcQuizSyncGroup.mockResolvedValueOnce({
        groupId: 'sync-quiz',
        version: 1,
        alreadyJoined: true,
      });
      attachSyncLinkage.mockRejectedValueOnce(new Error('link failed'));
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickSync();

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith('link failed', 'error')
      );
      expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1');
      expect(callLeaveSyncedQuizGroup).not.toHaveBeenCalled();
    });

    it('blocks a second import while one is in flight', async () => {
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickCopy();
      expect(screen.getByTestId('busy').textContent).toBe('true');

      fireEvent.click(screen.getByText('Import'));
      await waitFor(() => expect(saveQuiz).toHaveBeenCalledTimes(1));
    });

    it('shows an error toast and does not save when Drive is disconnected', async () => {
      mockIsDriveConnected = false;
      renderSubject();
      fireEvent.click(screen.getByText('Import'));
      await pickCopy();

      expect(saveQuiz).not.toHaveBeenCalled();
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('Connect Google Drive'),
        'error'
      );
    });
  });

  describe('assignQuiz', () => {
    const assignVia = async (pick: () => Promise<unknown>) => {
      renderSubject();
      fireEvent.click(screen.getByText('Assign'));
      await pick();
      fireEvent.click(await screen.findByText('StepperAssign'));
    };

    it('opens the assign stepper and saves nothing until it is submitted', async () => {
      renderSubject();
      fireEvent.click(screen.getByText('Assign'));
      await pickCopy();

      expect(await screen.findByTestId('pickup-stepper')).toHaveTextContent(
        'Photosynthesis Quiz'
      );
      expect(saveQuiz).not.toHaveBeenCalled();
      expect(createAssignment).not.toHaveBeenCalled();
    });

    it('creates the assignment with the stepper classes and rules', async () => {
      mockRosters = [
        {
          id: 'r1',
          name: 'Math 1',
          classlinkClassId: 'cl-1',
          students: [],
        } as unknown as ClassRoster,
      ];
      await assignVia(pickCopy);

      await waitFor(() => expect(createAssignment).toHaveBeenCalledTimes(1));
      const [quizArg, settings, opts] = createAssignment.mock
        .calls[0] as unknown as [
        { id: string },
        Record<string, unknown>,
        Record<string, unknown>,
      ];
      expect(quizArg.id).toBe('quiz-personal-1');
      expect(settings).toMatchObject({
        sessionMode: 'student',
        sessionOptions: { shuffleQuestions: true },
        attemptLimit: 2,
        periodNames: ['Math 1'],
      });
      expect(opts).toMatchObject({
        initialStatus: 'paused',
        skipPlcTemplateWrite: true,
        rosterIds: ['r1'],
        mode: 'submissions',
      });
      createAssignmentResolver?.({ id: 'asg-1', code: 'XYZ' });
      await waitFor(() =>
        expect(screen.queryByTestId('pickup-stepper')).not.toBeInTheDocument()
      );
      expect(saveAttemptPolicy).toHaveBeenCalledWith(
        'teacher-1',
        'asg-1',
        'quiz',
        'highest'
      );
    });

    it('hands the group translations, the class languages and the quiz language to the pickup translation', async () => {
      const ready = { es: { driveFileId: 'es-1' } };
      const groupTranslations = { es: { locale: 'es' } };
      mockPickupTranslations.mockResolvedValueOnce(ready);
      vi.mocked(pullSyncedQuizContent).mockResolvedValueOnce({
        title: 'Photosynthesis Quiz',
        questions: [],
        version: 1,
        language: 'en',
        translations: groupTranslations,
      } as unknown as Awaited<ReturnType<typeof pullSyncedQuizContent>>);
      const overridesByKey = { 'pin:s1': { language: 'es' } };
      stepperPlan.mixed.targeting = {
        ...EMPTY_ASSIGN_TARGETING_VALUE,
        overridesByKey,
      };
      try {
        await assignVia(pickCopy);
        await waitFor(() => expect(createAssignment).toHaveBeenCalled());
      } finally {
        stepperPlan.mixed.targeting = undefined;
      }
      expect(mockPickupTranslations).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            title: 'Photosynthesis Quiz',
            language: 'en',
          }),
          groupTranslations,
          mode: 'copy',
          overridesByKey,
        })
      );
      const options = (createAssignment.mock.calls[0] as unknown[])[2];
      expect(options).toMatchObject({ translationIndex: ready });
    });

    it('links the assignment to the PLC via buildPlcLinkage, never with a sheetUrl', async () => {
      const linkage = {
        id: 'plc-1',
        name: 'Test PLC',
        memberEmails: ['t@example.com'],
      };
      vi.mocked(buildPlcLinkage).mockReturnValueOnce(linkage);
      await assignVia(pickCopy);

      await waitFor(() => expect(createAssignment).toHaveBeenCalledTimes(1));
      expect(buildPlcLinkage).toHaveBeenCalledWith(plc);
      const [, settings] = createAssignment.mock.calls[0] as unknown as [
        unknown,
        Record<string, unknown>,
      ];
      expect(settings.plc).toEqual(linkage);
      expect(settings.plc).not.toHaveProperty('sheetUrl');
    });

    it('keeps the bank slots on the library copy and assigns the drawn pool', async () => {
      const bankQ = (id: string) => ({
        id,
        type: 'MC',
        text: id,
        timeLimit: 0,
        correctAnswer: 'a',
        incorrectAnswers: ['b'],
      });
      const bankSlots = [
        {
          id: 'slot-1',
          bankId: 'bank-1',
          syncGroupId: 'synced-bank-1',
          bankTitle: 'Vocab bank',
          mode: 'random' as const,
          count: 2,
        },
      ];
      vi.mocked(pullSyncedQuizContent).mockResolvedValueOnce({
        title: 'Photosynthesis Quiz',
        questions: [],
        bankSlots,
        version: 1,
      });
      loadBankContentsForQuiz.mockResolvedValueOnce(
        new Map([
          [
            'synced-bank-1',
            {
              id: 'bank-1',
              title: 'Vocab bank',
              questions: [bankQ('b1'), bankQ('b2'), bankQ('b3')],
            },
          ],
        ])
      );
      saveDriveSnapshot.mockResolvedValueOnce('snapshot-file');
      await assignVia(pickCopy);

      await waitFor(() => expect(createAssignment).toHaveBeenCalledTimes(1));
      expect(saveQuiz.mock.calls[0][0]).toMatchObject({ bankSlots });
      const [quizArg, settings, opts] = createAssignment.mock
        .calls[0] as unknown as [
        { driveFileId: string; questions: { id: string }[] },
        Record<string, unknown>,
        Record<string, unknown>,
      ];
      expect(quizArg.questions.map((q) => q.id)).toEqual(['b1', 'b2', 'b3']);
      expect(quizArg.driveFileId).toBe('snapshot-file');
      expect(settings.resolvedDriveFileId).toBe('snapshot-file');
      expect(opts.bankSlots).toHaveLength(1);
    });

    it('rolls back the saved quiz and sync-group join when createAssignment throws, keeping the stepper open', async () => {
      createAssignment.mockImplementationOnce(() =>
        Promise.reject(new Error('assignment create failed'))
      );
      await assignVia(pickSync);

      await waitFor(() =>
        expect(callLeaveSyncedQuizGroup).toHaveBeenCalledWith('sync-quiz')
      );
      expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1');
      expect(addToast).toHaveBeenCalledWith(
        'assignment create failed',
        'error'
      );
      expect(screen.getByTestId('pickup-stepper')).toBeInTheDocument();
    });

    it('keeps an existing sync-group membership when createAssignment throws', async () => {
      callJoinPlcQuizSyncGroup.mockResolvedValueOnce({
        groupId: 'sync-quiz',
        version: 1,
        alreadyJoined: true,
      });
      createAssignment.mockImplementationOnce(() =>
        Promise.reject(new Error('create failed'))
      );
      await assignVia(pickSync);

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith('create failed', 'error')
      );
      expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1');
      expect(callLeaveSyncedQuizGroup).not.toHaveBeenCalled();
    });

    it('blocks a second assign while one is in flight', async () => {
      await assignVia(pickCopy);
      await waitFor(() => expect(createAssignment).toHaveBeenCalledTimes(1));

      fireEvent.click(screen.getByText('StepperAssign'));
      expect(createAssignment).toHaveBeenCalledTimes(1);
    });

    it('shows an error toast and opens no stepper when Drive is disconnected', async () => {
      mockIsDriveConnected = false;
      renderSubject();
      fireEvent.click(screen.getByText('Assign'));
      await pickCopy();

      expect(addToast).toHaveBeenCalledWith(expect.any(String), 'error');
      expect(screen.queryByTestId('pickup-stepper')).not.toBeInTheDocument();
    });
  });

  describe('editQuiz', () => {
    it('opens the editor directly when the quiz is already in the personal library', async () => {
      mockPersonalQuizzes = [
        {
          id: 'quiz-personal-1',
          title: 'Photosynthesis Quiz',
          driveFileId: 'drive-1',
          sync: { groupId: 'sync-quiz', lastSyncedVersion: 1 },
        } as unknown as QuizMetadata,
      ];
      renderSubject();
      fireEvent.click(screen.getByText('Edit'));

      await waitFor(() => expect(loadQuizData).toHaveBeenCalledWith('drive-1'));
      expect(saveQuiz).not.toHaveBeenCalled();
      expect(
        await screen.findByTestId('quiz-editor-modal')
      ).toBeInTheDocument();
    });

    it('auto-imports (save + join + link) before opening the editor when not yet in the library', async () => {
      renderSubject();
      fireEvent.click(screen.getByText('Edit'));

      await waitFor(() => expect(saveQuiz).toHaveBeenCalledTimes(1));
      expect(callJoinPlcQuizSyncGroup).toHaveBeenCalledWith(
        'plc-1',
        'plcquiz-1'
      );
      await waitFor(() =>
        expect(attachSyncLinkage).toHaveBeenCalledWith('quiz-personal-1', {
          groupId: 'sync-quiz',
          lastSyncedVersion: 1,
        })
      );
      expect(
        await screen.findByTestId('quiz-editor-modal')
      ).toBeInTheDocument();
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('opening editor'),
        'info'
      );
    });

    it('rolls back the auto-import when the sync-group join fails', async () => {
      callJoinPlcQuizSyncGroup.mockRejectedValueOnce(new Error('join failed'));
      renderSubject();
      fireEvent.click(screen.getByText('Edit'));

      await waitFor(() =>
        expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1')
      );
      expect(addToast).toHaveBeenCalledWith('join failed', 'error');
      expect(screen.queryByTestId('quiz-editor-modal')).not.toBeInTheDocument();
    });

    it.each([
      { alreadyJoined: false, leaves: 1 },
      { alreadyJoined: true, leaves: 0 },
    ])(
      'leaves the group after a failed link only when this edit joined it (alreadyJoined $alreadyJoined)',
      async ({ alreadyJoined, leaves }) => {
        callJoinPlcQuizSyncGroup.mockResolvedValueOnce({
          groupId: 'sync-quiz',
          version: 1,
          alreadyJoined,
        });
        attachSyncLinkage.mockRejectedValueOnce(new Error('link failed'));
        renderSubject();
        fireEvent.click(screen.getByText('Edit'));

        await waitFor(() =>
          expect(addToast).toHaveBeenCalledWith('link failed', 'error')
        );
        expect(deleteQuiz).toHaveBeenCalledWith('quiz-personal-1', 'drive-1');
        expect(callLeaveSyncedQuizGroup).toHaveBeenCalledTimes(leaves);
      }
    );
  });

  describe('openSharePicker', () => {
    const personal = {
      id: 'personal-1',
      title: 'My Quiz',
      questionCount: 3,
      updatedAt: 5000,
    } as unknown as QuizMetadata;

    it("seeds the group doc with the owner's translation sidecars", async () => {
      mockPersonalQuizzes = [personal];
      loadSyncedTranslations.mockResolvedValueOnce({
        translations: { es: { locale: 'es' } },
        complete: true,
      });
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(createSyncedQuizGroup).toHaveBeenCalledWith(
          expect.objectContaining({
            translations: { es: { locale: 'es' } },
          })
        )
      );
      expect(loadSyncedTranslations).toHaveBeenCalledWith(personal, {
        title: 'Photosynthesis Quiz',
        questions: [],
        stimuli: undefined,
        behavior: undefined,
      });
    });

    it('creates a sync group, links it, and writes the PLC quiz entry for an unsynced quiz', async () => {
      mockPersonalQuizzes = [personal];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(createSyncedQuizGroup).toHaveBeenCalledTimes(1)
      );
      expect(createSyncedQuizGroup).toHaveBeenCalledWith(
        expect.objectContaining({ uid: 'teacher-1', plcId: 'plc-1' })
      );
      await waitFor(() =>
        expect(attachSyncLinkage).toHaveBeenCalledWith(
          'personal-1',
          expect.objectContaining({ lastSyncedVersion: 1 })
        )
      );
      await waitFor(() =>
        expect(writePlcQuizEntry).toHaveBeenCalledWith(
          'plc-1',
          'teacher-1',
          expect.objectContaining({
            quizId: 'personal-1',
            title: 'Photosynthesis Quiz',
          })
        )
      );
      expect(addToast).toHaveBeenCalledWith(
        expect.stringContaining('shared with this PLC'),
        'success'
      );
    });

    it('reuses the existing sync group and skips creating a new one for an already-synced-elsewhere quiz', async () => {
      mockPersonalQuizzes = [
        {
          ...personal,
          sync: { groupId: 'sync-other', lastSyncedVersion: 2 },
        },
      ];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(writePlcQuizEntry).toHaveBeenCalledWith(
          'plc-1',
          'teacher-1',
          expect.objectContaining({ syncGroupId: 'sync-other' })
        )
      );
      expect(createSyncedQuizGroup).not.toHaveBeenCalled();
    });

    it('short-circuits with an info toast when the quiz is already shared with this PLC', async () => {
      mockPlcQuizzes = [{ id: 'plcquiz-1', syncGroupId: 'sync-already' }];
      mockPersonalQuizzes = [
        {
          ...personal,
          sync: { groupId: 'sync-already', lastSyncedVersion: 1 },
        },
      ];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));

      expect(await screen.findByText(/Already shared/i)).toBeInTheDocument();
    });

    it('unlinks the quiz and leaves the new sync group when the PLC entry write fails', async () => {
      writePlcQuizEntry.mockRejectedValueOnce(new Error('entry write failed'));
      mockPersonalQuizzes = [personal];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith('entry write failed', 'error')
      );
      expect(createSyncedQuizGroup).toHaveBeenCalledTimes(1);
      const [, { groupId }] = attachSyncLinkage.mock.calls[0] as [
        string,
        { groupId: string },
      ];
      expect(detachSyncLinkage).toHaveBeenCalledWith(personal.id, groupId);
      expect(callLeaveSyncedQuizGroup).toHaveBeenCalledWith(groupId);
      expect(detachSyncLinkage.mock.invocationCallOrder[0]).toBeLessThan(
        callLeaveSyncedQuizGroup.mock.invocationCallOrder[0]
      );
    });

    it('does not unlink a quiz that was already synced when the PLC entry write fails', async () => {
      writePlcQuizEntry.mockRejectedValueOnce(new Error('entry write failed'));
      mockPersonalQuizzes = [
        { ...personal, sync: { groupId: 'sync-other', lastSyncedVersion: 3 } },
      ];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(addToast).toHaveBeenCalledWith('entry write failed', 'error')
      );
      expect(detachSyncLinkage).not.toHaveBeenCalled();
      expect(callLeaveSyncedQuizGroup).not.toHaveBeenCalled();
    });

    it('rolls back (leaves) the newly-created sync group when attachSyncLinkage fails', async () => {
      attachSyncLinkage.mockRejectedValueOnce(new Error('linkage failed'));
      mockPersonalQuizzes = [personal];
      renderSubject();
      fireEvent.click(screen.getByText('OpenShare'));
      fireEvent.click(await screen.findByRole('button', { name: /^Share$/ }));

      await waitFor(() =>
        expect(callLeaveSyncedQuizGroup).toHaveBeenCalledTimes(1)
      );
      expect(addToast).toHaveBeenCalledWith('linkage failed', 'error');
      expect(writePlcQuizEntry).not.toHaveBeenCalled();
    });
  });
});
