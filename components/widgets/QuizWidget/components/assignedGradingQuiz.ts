import { useEffect, useMemo, useState } from 'react';
import type {
  QuestionBankData,
  QuizAssignment,
  QuizData,
  QuizMetadata,
  QuizQuestion,
  QuizSessionSection,
} from '@/types';
import {
  readSyncedPoints,
  replacedPoints,
} from '@/functions/src/shared/syncedPoints';
import { loadBankContentsOnce } from '@/hooks/useBankSources';
import { driveSnapshotRevision } from '@/utils/driveSnapshotRevision';
import { logError } from '@/utils/logError';
import { quizHasBankSlots, type BankContent } from '@/utils/questionBanks';
import {
  assignmentFrozenFileId,
  keyFixOptionsFor,
  loadAssignmentAnswerKeyQuiz,
  withAssignedPoints,
} from '@/utils/quizAssignBankDraw';
import { notScoredSectionsOf, sessionSectionsFor } from '@/utils/quizSections';

export interface AssignedQuizLoaders {
  loadQuizFile: (quiz: QuizMetadata) => Promise<QuizData>;
  loadBanks?: (
    quiz: Pick<QuizData, 'bankSlots'>
  ) => Promise<Map<string, BankContent>>;
}

export function useAssignedQuizLoaders(
  userId: string | undefined,
  loadQuizData: (driveFileId: string) => Promise<QuizData>,
  loadBankData: (driveFileId: string) => Promise<QuestionBankData>
): AssignedQuizLoaders {
  return useMemo(
    () => ({
      loadQuizFile: (quiz) => loadQuizData(quiz.driveFileId),
      ...(userId
        ? {
            loadBanks: (quiz) =>
              loadBankContentsOnce(quiz, userId, loadBankData),
          }
        : {}),
    }),
    [userId, loadQuizData, loadBankData]
  );
}

export interface GradingQuiz {
  questions: QuizQuestion[];
  unscored: QuizSessionSection[];
  hasSections: boolean;
}

export interface GradingSource {
  key: string;
  cacheKey: string;
  meta: QuizMetadata;
  assignment: QuizAssignment;
}

function syncedPointsKey(a: QuizAssignment): string {
  const changed = Object.entries(readSyncedPoints(a.syncedPoints))
    .map(([id, p]) => ({ id, to: p.to, from: replacedPoints(p).sort() }))
    .filter(({ from }) => from.length > 0)
    .sort((x, y) => (x.id < y.id ? -1 : 1));
  return changed.length > 0 ? JSON.stringify(changed) : '';
}

export const gradingKeyOf = (a: QuizAssignment): string =>
  `${a.quizId}:${assignmentFrozenFileId(a) ?? ''}:${syncedPointsKey(a)}`;

export function gradingSourceOf(
  assignment: QuizAssignment,
  meta: QuizMetadata
): GradingSource {
  const key = gradingKeyOf(assignment);
  const revision = driveSnapshotRevision(
    assignmentFrozenFileId(assignment) ?? ''
  );
  return {
    key,
    cacheKey: `${key}:${meta.updatedAt ?? 0}:${revision}`,
    meta,
    assignment,
  };
}

interface LoadedGradingQuiz {
  quiz: GradingQuiz;
  reusable: boolean;
}

const fileLoads = new Map<string, Promise<QuizData>>();
const gradingLoads = new Map<string, Promise<LoadedGradingQuiz | null>>();

function loadFileOnce(
  meta: QuizMetadata,
  driveFileId: string,
  loaders: AssignedQuizLoaders
): Promise<QuizData> {
  const key = [
    meta.id,
    driveFileId,
    meta.updatedAt ?? 0,
    driveSnapshotRevision(driveFileId),
  ].join(':');
  const started = fileLoads.get(key);
  if (started) return started;
  const load = loaders.loadQuizFile({ ...meta, driveFileId });
  fileLoads.set(key, load);
  load.catch(() => fileLoads.delete(key));
  return load;
}

async function loadGradingQuiz(
  { meta, assignment }: GradingSource,
  loaders: AssignedQuizLoaders
): Promise<LoadedGradingQuiz> {
  const frozenId = assignmentFrozenFileId(assignment);
  const loadFile = (id: string) => loadFileOnce(meta, id, loaders);
  let readGivenCopy = true;
  const given = await loadAssignmentAnswerKeyQuiz(
    meta.driveFileId,
    frozenId,
    {
      loadQuizData: loadFile,
      loadBankContentsForQuiz: (quiz) =>
        loaders.loadBanks && quizHasBankSlots(quiz)
          ? loaders.loadBanks(quiz)
          : Promise.resolve(new Map<string, BankContent>()),
    },
    keyFixOptionsFor(assignment)
  ).catch(async (err: unknown) => {
    if (!frozenId || frozenId === meta.driveFileId) throw err;
    logError('assignedGradingQuiz.givenCopy', err, {
      assignmentId: assignment.id,
    });
    readGivenCopy = false;
    return withAssignedPoints(
      await loadFile(meta.driveFileId),
      assignment.syncedPoints
    );
  });
  const library = await loadFile(meta.driveFileId).catch(() => null);
  const own = sessionSectionsFor(given);
  const sections =
    own.length > 0 || !library ? own : sessionSectionsFor(library);
  return {
    quiz: {
      questions: given.questions,
      unscored: notScoredSectionsOf(sections),
      hasSections: sections.length > 0,
    },
    reusable: readGivenCopy && !!library && !quizHasBankSlots(library),
  };
}

export function useGradingQuizzes(
  sources: readonly GradingSource[],
  loaders: AssignedQuizLoaders | undefined
) {
  const [byKey, setByKey] = useState<Record<string, GradingQuiz | null>>({});
  const [kept] = useState(
    () => new Map<string, Promise<LoadedGradingQuiz | null>>()
  );
  const key = sources.map((s) => s.cacheKey).join('|');
  useEffect(() => {
    if (!loaders || !key) return undefined;
    let cancelled = false;
    for (const source of sources) {
      const { cacheKey } = source;
      let pending = kept.get(cacheKey) ?? gradingLoads.get(cacheKey);
      if (!pending) {
        pending = loadGradingQuiz(source, loaders)
          .catch(() => null)
          .then((loaded) => {
            if (!loaded) kept.delete(cacheKey);
            if (!loaded?.reusable) gradingLoads.delete(cacheKey);
            return loaded;
          });
        gradingLoads.set(cacheKey, pending);
      }
      kept.set(cacheKey, pending);
      void pending.then((loaded) => {
        if (!cancelled)
          setByKey((prev) => ({
            ...prev,
            [source.key]: loaded?.quiz ?? null,
          }));
      });
    }
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, loaders]);
  return byKey;
}
