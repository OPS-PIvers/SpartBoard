import type { Dispatch, SetStateAction } from 'react';
import type {
  QuizAssignment,
  QuizConfig,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  Rubric,
} from '@/types';
import type { AuthContextType } from '@/context/AuthContextValue';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { UseBankSourcesResult } from '@/hooks/useBankSources';
import type { UseQuestionBanksResult } from '@/hooks/useQuestionBanks';
import type { UseQuizResult } from '@/hooks/useQuiz';
import type { UseQuizAssignmentsResult } from '@/hooks/useQuizAssignments';
import {
  attachRubricToSession,
  refreshRubricPeers,
  rubricPeerRecalculations,
  type RubricPeersOptions,
  writeRubricToFrozenCopy,
} from '@/hooks/quizRubricRefresh';
import { saveRubricToBanks } from '@/hooks/bankRubricSave';
import { getRubricDoc, saveRubricDoc } from '@/hooks/useRubrics';
import {
  drawnQuestionsWithRubric,
  writableSlotBankIds,
} from '@/utils/bankRubricEdit';
import { isDistrictLinkedCopy } from '@/utils/districtLibraryOrigin';
import { logError } from '@/utils/logError';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
} from '@/utils/quizAssignBankDraw';
import {
  applyRubricEdit,
  attachRubricToQuestion,
  fitRubricToPoints,
  RUBRIC_SCORES_FAILED,
  RubricSavedError,
  updateLibraryRubrics,
} from '@/utils/rubricPoints';

interface UseQuizResultsActionsArgs {
  user: AuthContextType['user'];
  widgetId: string;
  config: QuizConfig;
  quizzes: QuizMetadata[];
  assignments: QuizAssignment[];
  addToast: DashboardContextValue['addToast'];
  updateWidget: DashboardContextValue['updateWidget'];
  loadQuizData: UseQuizResult['loadQuizData'];
  saveQuiz: UseQuizResult['saveQuiz'];
  saveDriveSnapshot: UseQuizResult['saveDriveSnapshot'];
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  banks: UseQuestionBanksResult['banks'];
  editBankQuestions: UseQuestionBanksResult['editBankQuestions'];
  updateAssignmentSettings: UseQuizAssignmentsResult['updateAssignmentSettings'];
  setLoadedQuizData: Dispatch<SetStateAction<QuizData | null>>;
}

export const useQuizResultsActions = ({
  user,
  widgetId,
  config,
  quizzes,
  assignments,
  addToast,
  updateWidget,
  loadQuizData,
  saveQuiz,
  saveDriveSnapshot,
  loadBankContentsForQuiz,
  banks,
  editBankQuestions,
  updateAssignmentSettings,
  setLoadedQuizData,
}: UseQuizResultsActionsArgs) => {
  const activeAssignment = config.activeAssignmentId
    ? assignments.find((a) => a.id === config.activeAssignmentId)
    : undefined;

  const libraryMetaOf = (loadedQuizData: QuizData) =>
    quizzes.find((m) => m.id === config.selectedQuizId) ??
    quizzes.find((m) => m.id === loadedQuizData.id);

  const peersOptions = (
    meta: QuizMetadata,
    teacherUid: string,
    rubric: Rubric,
    before: Rubric,
    load: UseQuizResult['loadQuizData'] = loadQuizData
  ): RubricPeersOptions => ({
    quizId: meta.id,
    libraryDriveFileId: meta.driveFileId,
    activeAssignmentId: config.activeAssignmentId,
    teacherUid,
    rubric,
    before,
    frozenCopies: { load, save: saveDriveSnapshot },
    loadGradingQuiz: async (a) => {
      const quiz = await loadAssignmentAnswerKeyQuiz(
        meta.driveFileId,
        assignmentFrozenFileId(a),
        { loadQuizData: load, loadBankContentsForQuiz },
        keyFixOptionsFor(a)
      );
      return a.syncedPoints
        ? {
            ...quiz,
            questions: applyRubricEdit(quiz.questions, rubric).questions,
          }
        : quiz;
    },
  });

  const rubricPeerKeys = async (
    loadedQuizData: QuizData,
    rubric: Rubric
  ): Promise<string[]> => {
    const meta = libraryMetaOf(loadedQuizData);
    if (!meta || !user) return [];
    const loaded = new Map<string, Promise<QuizData>>();
    const loadOnce = (fileId: string): Promise<QuizData> => {
      const file = loaded.get(fileId) ?? loadQuizData(fileId);
      loaded.set(fileId, file);
      return file;
    };
    const stored = await loadOnce(meta.driveFileId).catch((err: unknown) => {
      throw new Error('The rubric could not be saved.', { cause: err });
    });
    const before =
      applyRubricEdit(stored.questions, rubric).before ??
      applyRubricEdit(loadedQuizData.questions, rubric).before;
    if (!before) return [];
    return rubricPeerRecalculations(
      assignments,
      peersOptions(meta, user.uid, rubric, before, loadOnce)
    );
  };

  const saveRubric = async (loadedQuizData: QuizData, rubric: Rubric) => {
    const meta = libraryMetaOf(loadedQuizData);
    if (!meta || !user) throw new Error('This quiz is not in your library.');
    const stored = await loadQuizData(meta.driveFileId);
    const inQuiz = applyRubricEdit(stored.questions, rubric);
    const shownNow = applyRubricEdit(loadedQuizData.questions, rubric);
    const requiredTotal = inQuiz.requiredTotal ?? shownNow.requiredTotal;
    if (requiredTotal !== undefined)
      throw new Error(
        `Both versions of this rubric must total ${requiredTotal} points.`
      );
    const before = inQuiz.before ?? shownNow.before;
    const frozenCopies = {
      load: loadQuizData,
      save: saveDriveSnapshot,
    };
    const activeFrozenId = assignmentFrozenFileId(activeAssignment);
    if (before && activeFrozenId && activeFrozenId !== meta.driveFileId)
      await writeRubricToFrozenCopy(activeFrozenId, rubric, frozenCopies);
    if (inQuiz.changed) {
      await saveQuiz(
        {
          ...stored,
          questions: inQuiz.questions,
          updatedAt: Date.now(),
        },
        meta.driveFileId
      );
    }
    void saveRubricToBanks({
      uid: user.uid,
      source: {
        quizId: meta.id,
        assignmentId: config.activeAssignmentId ?? undefined,
      },
      bankIds: writableSlotBankIds(stored, banks, user.uid),
      drawn: drawnQuestionsWithRubric(loadedQuizData, stored, rubric),
      rubric,
      editBankQuestions,
    }).catch((err: unknown) => {
      logError('useQuizResultsActions.saveRubricToBanks', err, {
        quizId: meta.id,
      });
      addToast('Could not save to bank.', 'error');
    });
    const libraryIds = new Set([...inQuiz.libraryIds, ...shownNow.libraryIds]);
    setLoadedQuizData((prev) =>
      prev
        ? {
            ...prev,
            questions: applyRubricEdit(prev.questions, rubric).questions,
          }
        : prev
    );
    const peersOk = before
      ? await refreshRubricPeers(
          assignments,
          peersOptions(meta, user.uid, rubric, before)
        )
      : true;
    const { kept: libraryKept } = await updateLibraryRubrics(
      [...libraryIds],
      rubric,
      before,
      {
        get: (id) => getRubricDoc(user.uid, id),
        save: (next) => saveRubricDoc(user.uid, next),
      },
      {
        source: `quiz/${meta.id}`,
        failed: 'Saved to this quiz, but your library rubric did not update.',
      }
    );
    if (!peersOk) throw new RubricSavedError(RUBRIC_SCORES_FAILED);
    addToast(
      libraryKept
        ? 'Rubric saved to this quiz. Your library copy has newer edits, so it was left as is.'
        : 'Rubric saved.',
      'success'
    );
  };

  const attachRubric = async (
    sessionId: string,
    loadedQuizData: QuizData,
    questionId: string,
    picked: Rubric
  ) => {
    const meta = libraryMetaOf(loadedQuizData);
    if (!meta) throw new Error('This quiz is not in your library.');
    const question = loadedQuizData.questions.find((q) => q.id === questionId);
    if (!question) throw new Error("Couldn't attach this rubric. Try again.");
    const rubric = fitRubricToPoints(picked, question.points ?? 1);
    if (!rubric) throw new Error('A rubric needs a whole number of points.');
    const attach = <Q extends QuizQuestion>(qs: Q[]) =>
      attachRubricToQuestion(
        qs,
        questionId,
        (q) => ({
          ...q,
          rubricId: rubric.id,
          rubricSnapshot: rubric,
        }),
        rubric.id
      );
    if (config.activeAssignmentId && !activeAssignment)
      throw new Error("Couldn't attach this rubric. Try again.");
    const frozenId = assignmentFrozenFileId(activeAssignment);
    const gradingFileId =
      frozenId && frozenId !== meta.driveFileId ? frozenId : undefined;
    if (!gradingFileId && (isDistrictLinkedCopy(meta) || meta.sync))
      throw new Error('A rubric cannot be attached to this assignment.');
    await attachRubricToSession({
      sessionId,
      questionId,
      rubric,
    });
    const fileId = gradingFileId ?? meta.driveFileId;
    const stored = await loadQuizData(fileId);
    const edit = attach(stored.questions);
    if (edit.changed) {
      if (gradingFileId) {
        const saved = await saveDriveSnapshot(
          { ...stored, questions: edit.questions },
          gradingFileId
        );
        if (saved !== gradingFileId)
          throw new Error('Failed to upload quiz content to Drive');
      } else {
        await saveQuiz(
          {
            ...stored,
            questions: edit.questions,
            updatedAt: Date.now(),
          },
          meta.driveFileId
        );
      }
    }
    setLoadedQuizData((prev) =>
      prev ? { ...prev, questions: attach(prev.questions).questions } : prev
    );
    addToast('Rubric attached.', 'success');
  };

  const onPlcSheetUrlReplaced = async (newUrl: string) => {
    updateWidget(widgetId, {
      config: { ...config, plcSheetUrl: newUrl },
    });
    if (config.activeAssignmentId && activeAssignment?.plc) {
      try {
        await updateAssignmentSettings(config.activeAssignmentId, {
          plc: { ...activeAssignment.plc, sheetUrl: newUrl },
        });
      } catch (err) {
        console.error(
          '[QuizWidget] Failed to persist regenerated PLC URL on assignment:',
          err
        );
      }
    }
  };

  return { saveRubric, rubricPeerKeys, attachRubric, onPlcSheetUrlReplaced };
};
