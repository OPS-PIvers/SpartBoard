import { useCallback, useRef, useState } from 'react';
import type { QuizAssignment, QuizData, QuizMetadata } from '@/types';
import type { DashboardContextValue } from '@/context/DashboardContextValue';
import type { BankSource, UseBankSourcesResult } from '@/hooks/useBankSources';
import type { UseQuizResult } from '@/hooks/useQuiz';
import { logError } from '@/utils/logError';
import { driveSnapshotRevision } from '@/utils/driveSnapshotRevision';
import {
  BankSlotResolutionError,
  quizHasBankSlots,
  sampleQuizDraw,
} from '@/utils/questionBanks';
import {
  assignmentFrozenFileId,
  hasEveryCurrentAnswerKey,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
  withAssignedPoints,
  withCurrentAnswerKeys,
  type KeyFixAssignment,
} from '@/utils/quizAssignBankDraw';

interface UseQuizLoaderArgs {
  quizzes: QuizMetadata[];
  loadQuizData: UseQuizResult['loadQuizData'];
  saveDriveSnapshot: UseQuizResult['saveDriveSnapshot'];
  loadBankContent: UseBankSourcesResult['loadBankContent'];
  loadBankContentsForQuiz: UseBankSourcesResult['loadBankContentsForQuiz'];
  setView: (view: 'preview') => void;
  addToast: DashboardContextValue['addToast'];
}

export const useQuizLoader = ({
  quizzes,
  loadQuizData,
  saveDriveSnapshot,
  loadBankContent,
  loadBankContentsForQuiz,
  setView,
  addToast,
}: UseQuizLoaderArgs) => {
  const [loadedQuizData, setLoadedQuizData] = useState<QuizData | null>(null);
  const [loadedQuizFileId, setLoadedQuizFileId] = useState<string | null>(null);
  const [loadingQuizData, setLoadingQuizData] = useState(false);
  const [dataError, setDataError] = useState<string | null>(null);
  const keptFrozenCopy = useRef<{ stamp: string; data: QuizData } | null>(null);

  const previewBankSource = async (source: BankSource) => {
    setLoadingQuizData(true);
    try {
      const content = await loadBankContent(source);
      setLoadedQuizFileId(null);
      setLoadedQuizData({
        id: content.id,
        title: content.title || source.title,
        questions: content.questions,
        ...(content.stimuli ? { stimuli: content.stimuli } : {}),
        createdAt: 0,
        updatedAt: 0,
      });
      setView('preview');
    } catch (err) {
      addToast(
        err instanceof Error ? err.message : 'Could not open that bank.',
        'error'
      );
    } finally {
      setLoadingQuizData(false);
    }
  };

  const loadQuiz = useCallback(
    async (
      meta: QuizMetadata,
      refine?: (data: QuizData) => Promise<QuizData>,
      quiet = false
    ): Promise<QuizData | null> => {
      setLoadingQuizData(true);
      if (!quiet) setDataError(null);
      try {
        const loaded = await loadQuizData(meta.driveFileId);
        const data = refine ? await refine(loaded) : loaded;
        setLoadedQuizData(data);
        setLoadedQuizFileId(meta.driveFileId);
        return data;
      } catch (err) {
        if (quiet) throw err;
        const msg = err instanceof Error ? err.message : 'Failed to load quiz';
        setDataError(msg);
        addToast(msg, 'error');
        return null;
      } finally {
        setLoadingQuizData(false);
      }
    },
    [loadQuizData, addToast, setLoadedQuizData]
  );

  const withSampleBankDraw = useCallback(
    async (data: QuizData): Promise<QuizData> => {
      if (!quizHasBankSlots(data)) return data;
      try {
        return sampleQuizDraw(data, await loadBankContentsForQuiz(data));
      } catch (err) {
        if (err instanceof BankSlotResolutionError) {
          for (const problem of err.problems)
            addToast(problem.message, 'error');
        } else {
          logError('QuizWidget.preview.sampleBankDraw', err, {
            quizId: data.id,
          });
          addToast('Could not load the question banks for this quiz.', 'error');
        }
        return data;
      }
    },
    [loadBankContentsForQuiz, addToast]
  );

  const freezeForAssign = useCallback(
    async (data: QuizData): Promise<string | undefined> => {
      if (quizHasBankSlots(data)) return undefined;
      try {
        return await saveDriveSnapshot(data);
      } catch (err) {
        logError('QuizWidget.assignment.freezeQuiz', err, { quizId: data.id });
        return undefined;
      }
    },
    [saveDriveSnapshot]
  );

  const rereadKeptCopy = useCallback(
    async (
      kept: { stamp: string; data: QuizData },
      frozenId: string,
      libraryDriveFileId: string,
      assignment: Parameters<typeof keyFixOptionsFor>[0]
    ): Promise<void> => {
      const revision = driveSnapshotRevision(frozenId);
      try {
        const fresh = await loadAssignmentAnswerKeyQuiz(
          libraryDriveFileId,
          frozenId,
          { loadQuizData, loadBankContentsForQuiz },
          keyFixOptionsFor(assignment)
        );
        if (
          keptFrozenCopy.current !== kept ||
          driveSnapshotRevision(frozenId) !== revision ||
          !hasEveryCurrentAnswerKey(fresh) ||
          JSON.stringify(fresh) === JSON.stringify(kept.data)
        )
          return;
        keptFrozenCopy.current = { stamp: kept.stamp, data: fresh };
        setLoadedQuizData((shown) => (shown === kept.data ? fresh : shown));
      } catch (err) {
        logError('QuizWidget.frozenCopy.reread', err, { frozenId });
      }
    },
    [loadQuizData, loadBankContentsForQuiz]
  );

  const loadAnswerKeyQuiz = useCallback(
    (
      meta: QuizMetadata,
      assignment: KeyFixAssignment | undefined,
      quiet = false
    ): Promise<QuizData | null> => {
      const frozenId = assignmentFrozenFileId(assignment);
      if (!frozenId || frozenId === meta.driveFileId) {
        const { syncedPoints } = keyFixOptionsFor(assignment);
        return loadQuiz(
          meta,
          syncedPoints
            ? (data) => Promise.resolve(withAssignedPoints(data, syncedPoints))
            : undefined,
          quiet
        );
      }
      const stamp = assignment?.resolvedDriveFileId
        ? null
        : JSON.stringify([
            frozenId,
            driveSnapshotRevision(frozenId),
            meta.driveFileId,
            meta.updatedAt,
            keyFixOptionsFor(assignment).syncedPoints?.at,
          ]);
      const kept = keptFrozenCopy.current;
      if (kept && kept.stamp === stamp) {
        if (!quiet) setDataError(null);
        setLoadedQuizData(kept.data);
        setLoadedQuizFileId(frozenId);
        void rereadKeptCopy(kept, frozenId, meta.driveFileId, assignment);
        return Promise.resolve(kept.data);
      }
      return loadQuiz(
        { ...meta, driveFileId: frozenId },
        (frozen) =>
          withCurrentAnswerKeys(
            frozen,
            meta.driveFileId,
            { loadQuizData, loadBankContentsForQuiz },
            keyFixOptionsFor(assignment)
          ),
        quiet
      ).then((data) => {
        if (data && stamp && hasEveryCurrentAnswerKey(data))
          keptFrozenCopy.current = { stamp, data };
        return data;
      });
    },
    [loadQuiz, rereadKeptCopy, loadQuizData, loadBankContentsForQuiz]
  );

  const loadAnswerKeyQuizQuietly = useCallback(
    async (
      meta: QuizMetadata,
      assignment: KeyFixAssignment
    ): Promise<QuizData | null> => {
      try {
        return await loadAssignmentAnswerKeyQuiz(
          meta.driveFileId,
          assignmentFrozenFileId(assignment),
          { loadQuizData, loadBankContentsForQuiz },
          keyFixOptionsFor(assignment)
        );
      } catch (err) {
        addToast(
          err instanceof Error ? err.message : 'Failed to load quiz',
          'error'
        );
        return null;
      }
    },
    [loadQuizData, loadBankContentsForQuiz, addToast]
  );

  const loadQuizQuietly = useCallback(
    async (meta: QuizMetadata): Promise<QuizData | null> => {
      try {
        return await loadQuizData(meta.driveFileId);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load quiz';
        addToast(msg, 'error');
        return null;
      }
    },
    [loadQuizData, addToast]
  );

  const loadKeyQuizFor = useCallback(
    (assignment: QuizAssignment): Promise<QuizData | null> => {
      const meta = quizzes.find((q) => q.id === assignment.quizId);
      if (!meta) return Promise.resolve(null);
      return loadAssignmentAnswerKeyQuiz(
        meta.driveFileId,
        assignmentFrozenFileId(assignment),
        { loadQuizData, loadBankContentsForQuiz },
        keyFixOptionsFor(assignment)
      );
    },
    [quizzes, loadQuizData, loadBankContentsForQuiz]
  );

  return {
    loadedQuizData,
    setLoadedQuizData,
    loadedQuizFileId,
    setLoadedQuizFileId,
    loadingQuizData,
    dataError,
    previewBankSource,
    loadQuiz,
    withSampleBankDraw,
    freezeForAssign,
    loadAnswerKeyQuiz,
    loadAnswerKeyQuizQuietly,
    loadQuizQuietly,
    loadKeyQuizFor,
  };
};
