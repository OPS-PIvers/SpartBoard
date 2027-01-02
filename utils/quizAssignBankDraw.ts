import {
  categoriesOf,
  parseCategorizeAnswer,
} from '@/functions/src/shared/quizCategorize';
import {
  syncedPointsOf,
  withSyncedPoints,
  type SyncedPoints,
} from '@/functions/src/shared/syncedPoints';
import type {
  QuizAssignment,
  QuizAssignmentSettings,
  QuizData,
  QuizQuestion,
  QuizSessionBankSlot,
  QuizStimulus,
  Rubric,
} from '@/types';
import type { BankContent } from '@/utils/questionBanks';
import {
  bankSlotKey,
  eligibleBankQuestions,
  quizHasBankSlots,
  quizOrder,
  randomBankSlots,
  randomSlotPool,
  resolveQuizAssignment,
} from '@/utils/questionBanks';
import { fibBlankCount } from '@/utils/quizFibBlanks';
import { logError } from '@/utils/logError';
import { multiAnswerCorrectOptions } from '@/utils/quizMultiAnswer';

export function assignSnapshotOf(quiz: QuizData, now: number): QuizData {
  return {
    ...quiz,
    id: crypto.randomUUID(),
    title: `${quiz.title} (assigned ${new Date(now).toLocaleDateString()})`,
    createdAt: now,
    updatedAt: now,
  };
}

export interface QuizAssignContent {
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  driveFileId: string;
  resolvedDriveFileId?: string;
  bankSlots?: QuizSessionBankSlot[];
  frozenDriveFileId?: string;
}

export async function resolveQuizAssignContent(
  data: QuizData,
  driveFileId: string,
  deps: {
    loadBankContentsForQuiz: (
      quiz: Pick<QuizData, 'bankSlots'>
    ) => Promise<Map<string, BankContent>>;
    saveDriveSnapshot: (quiz: QuizData) => Promise<string>;
  },
  { freeze = false }: { freeze?: boolean } = {}
): Promise<QuizAssignContent> {
  if (!quizHasBankSlots(data)) {
    let frozenDriveFileId: string | undefined;
    if (freeze) {
      try {
        frozenDriveFileId = await deps.saveDriveSnapshot(data);
      } catch (err) {
        logError('resolveQuizAssignContent.freeze', err, { quizId: data.id });
      }
    }
    return {
      questions: Array.isArray(data.questions) ? data.questions : [],
      ...(data.stimuli ? { stimuli: data.stimuli } : {}),
      driveFileId,
      ...(frozenDriveFileId ? { frozenDriveFileId } : {}),
    };
  }
  const resolved = resolveQuizAssignment(
    data,
    await deps.loadBankContentsForQuiz(data)
  );
  const resolvedDriveFileId = await deps.saveDriveSnapshot({
    ...data,
    questions: resolved.questions,
    stimuli: resolved.stimuli,
    bankSlots: undefined,
    order: undefined,
  });
  return {
    questions: resolved.questions,
    stimuli: resolved.stimuli,
    driveFileId: resolvedDriveFileId,
    resolvedDriveFileId,
    bankSlots: resolved.sessionSlots,
  };
}

export const ANSWER_KEY_FIELDS = [
  'correctAnswer',
  'incorrectAnswers',
  'alternateAnswers',
  'blankAlternates',
  'allowPartialCredit',
  'orderingCredit',
  'teacherScored',
  'orderingImages',
  'answerImages',
  'matchingTermImages',
  'imageOnlyAnswers',
] as const satisfies readonly (keyof QuizQuestion)[];

const norm = (s: string): string =>
  (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const sortedNorm = (items: readonly string[]): string =>
  JSON.stringify(items.map(norm).sort());

function presentedChoices(q: QuizQuestion): string | null {
  const wrong = q.incorrectAnswers ?? [];
  switch (q.type) {
    case 'MC':
      return sortedNorm([q.correctAnswer ?? '', ...wrong]);
    case 'MA':
      return sortedNorm([
        ...multiAnswerCorrectOptions(q.correctAnswer),
        ...wrong,
      ]);
    case 'Ordering':
      return sortedNorm((q.correctAnswer ?? '').split('|'));
    case 'Matching': {
      const pairs = (q.correctAnswer ?? '').split('|').map((p) => {
        const sep = p.indexOf(':');
        return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
      });
      return JSON.stringify([
        sortedNorm(pairs.map(([left]) => left)),
        sortedNorm([
          ...pairs.map(([, right]) => right),
          ...(q.matchingDistractors ?? []),
        ]),
      ]);
    }
    case 'Categorize':
      return JSON.stringify([
        categoriesOf(q).map(norm),
        sortedNorm(
          parseCategorizeAnswer(q.correctAnswer ?? '').map((p) => p.card)
        ),
      ]);
    case 'FIB':
      return String(fibBlankCount(q));
    default:
      return null;
  }
}

function withKeyFrom(
  frozen: QuizQuestion,
  current: QuizQuestion
): QuizQuestion {
  const out: QuizQuestion = { ...frozen };
  for (const field of ANSWER_KEY_FIELDS) {
    if (current[field] === undefined) delete out[field];
    else Object.assign(out, { [field]: current[field] });
  }
  return out;
}

function withPointsOf(
  frozen: QuizQuestion,
  current: QuizQuestion
): QuizQuestion {
  const { points: _old, ...rest } = frozen;
  return current.points === undefined
    ? rest
    : { ...rest, points: current.points };
}

export function applyCurrentAnswerKeys(
  frozen: QuizData,
  library: Pick<QuizData, 'questions' | 'bankSlots' | 'order'>,
  banks: ReadonlyMap<string, Pick<BankContent, 'questions' | 'targets'>>,
  opts: KeyFixOptions = {}
): QuizData {
  const current = new Map<string, QuizQuestion>();
  const fixedIds = new Set<string>();
  let allBanksLoaded = true;
  const questionsById = new Map(
    (library.questions ?? []).map((q) => [q.id, q])
  );
  const slotsById = new Map(randomBankSlots(library).map((s) => [s.id, s]));
  for (const entry of quizOrder({
    ...library,
    questions: library.questions ?? [],
  })) {
    if (entry.kind === 'question') {
      const q = questionsById.get(entry.id);
      if (q && !current.has(q.id)) {
        current.set(q.id, q);
        fixedIds.add(q.id);
      }
      continue;
    }
    const slot = slotsById.get(entry.id);
    if (!slot) continue;
    const bank = banks.get(bankSlotKey(slot));
    if (!bank) {
      allBanksLoaded = false;
      continue;
    }
    for (const q of eligibleBankQuestions(
      bank,
      slot.targetFilter,
      randomSlotPool(slot),
      slot.dokFilter
    ))
      if (!current.has(q.id)) current.set(q.id, q);
  }
  let changed = false;
  const questions = (frozen.questions ?? []).map((q) => {
    const now = current.get(q.id);
    if (!now || now.type !== q.type) return q;
    if (opts.sameTextOnly && norm(now.text) !== norm(q.text)) return q;
    const withPoints =
      fixedIds.has(q.id) && now.points !== q.points ? withPointsOf(q, now) : q;
    const shape = presentedChoices(q);
    if (shape === null || shape !== presentedChoices(now)) {
      if (withPoints !== q) changed = true;
      return withPoints;
    }
    changed = true;
    return withKeyFrom(withPoints, now);
  });
  const out = changed ? { ...frozen, questions } : frozen;
  if (allBanksLoaded) keyedWithAllBanks.add(out);
  return out;
}

export type KeyFixOptions = {
  sameTextOnly?: boolean;
  syncedPoints?: SyncedPoints;
};

function withRubricTotals(q: QuizQuestion): QuizQuestion {
  const total = q.points ?? 1;
  if (!Number.isInteger(total) || total < 1) return q;
  const fit = (rubric: Rubric): Rubric => ({ ...rubric, totalPoints: total });
  const level2 = q.modifiedLevel2?.rubricSnapshot;
  return {
    ...q,
    ...(q.rubricSnapshot ? { rubricSnapshot: fit(q.rubricSnapshot) } : {}),
    ...(q.modifiedRubricSnapshot
      ? { modifiedRubricSnapshot: fit(q.modifiedRubricSnapshot) }
      : {}),
    ...(level2
      ? { modifiedLevel2: { ...q.modifiedLevel2, rubricSnapshot: fit(level2) } }
      : {}),
  };
}

export function withAssignedPoints(
  quiz: QuizData,
  synced: SyncedPoints | undefined,
  savedAt: number | undefined = quiz.updatedAt
): QuizData {
  const shown = quiz.questions ?? [];
  const questions = withSyncedPoints(shown, savedAt, synced);
  return questions.every((q, i) => q === shown[i])
    ? quiz
    : {
        ...quiz,
        questions: questions.map((q, i) =>
          q === shown[i] ? q : withRubricTotals(q)
        ),
      };
}

export type KeyFixAssignment = Pick<
  QuizAssignment,
  'resolvedDriveFileId' | 'frozenDriveFileId' | 'syncedPoints' | 'sync'
>;

export function keyFixOptionsFor(
  assignment: KeyFixAssignment | null | undefined
): KeyFixOptions {
  const syncedPoints = syncedPointsOf(assignment);
  return {
    sameTextOnly:
      !assignment?.resolvedDriveFileId && !!assignment?.frozenDriveFileId,
    ...(syncedPoints ? { syncedPoints } : {}),
  };
}

const keyedWithAllBanks = new WeakSet<QuizData>();

export function hasEveryCurrentAnswerKey(quiz: QuizData): boolean {
  return keyedWithAllBanks.has(quiz);
}

export async function withCurrentAnswerKeys(
  given: QuizData,
  libraryDriveFileId: string,
  deps: {
    loadQuizData: (driveFileId: string) => Promise<QuizData>;
    loadBankContentsForQuiz: (
      quiz: Pick<QuizData, 'bankSlots'>
    ) => Promise<Map<string, BankContent>>;
  },
  opts: KeyFixOptions = {}
): Promise<QuizData> {
  const frozen = withAssignedPoints(given, opts.syncedPoints, 0);
  try {
    const library = withAssignedPoints(
      await deps.loadQuizData(libraryDriveFileId),
      opts.syncedPoints
    );
    return applyCurrentAnswerKeys(
      frozen,
      library,
      await deps.loadBankContentsForQuiz(library),
      opts
    );
  } catch (err) {
    logError('quizAssignBankDraw.withCurrentAnswerKeys', err, {
      libraryDriveFileId,
    });
    return frozen;
  }
}

export function assignmentFrozenFileId(
  assignment:
    | Pick<QuizAssignmentSettings, 'resolvedDriveFileId' | 'frozenDriveFileId'>
    | null
    | undefined
): string | undefined {
  return assignment?.resolvedDriveFileId ?? assignment?.frozenDriveFileId;
}

export function paperFrozenFileId(
  assignment:
    | Pick<QuizAssignmentSettings, 'resolvedDriveFileId' | 'frozenDriveFileId'>
    | null
    | undefined
): string | undefined {
  return assignment?.resolvedDriveFileId
    ? undefined
    : assignment?.frozenDriveFileId;
}

export async function loadPaperQuizWithFallback(
  frozenDriveFileId: string | undefined,
  loadFrozen: () => Promise<QuizData | null>,
  loadLive: () => Promise<QuizData | null>
): Promise<{ quiz: QuizData | null; usedLibrary: boolean }> {
  if (!frozenDriveFileId) return { quiz: await loadLive(), usedLibrary: false };
  try {
    const frozen = await loadFrozen();
    if (frozen) return { quiz: frozen, usedLibrary: false };
  } catch (err) {
    logError('quizAssignBankDraw.loadPaperQuizWithFallback', err, {
      frozenDriveFileId,
    });
  }
  return { quiz: await loadLive(), usedLibrary: true };
}

export function unfrozenAssignmentCount(
  quizId: string,
  assignments: readonly Pick<
    QuizAssignment,
    'quizId' | 'resolvedDriveFileId' | 'frozenDriveFileId' | 'sync'
  >[]
): number {
  return assignments.filter(
    (a) => a.quizId === quizId && !a.sync && !assignmentFrozenFileId(a)
  ).length;
}

export async function loadAssignmentAnswerKeyQuiz(
  libraryDriveFileId: string,
  frozenDriveFileId: string | undefined,
  deps: {
    loadQuizData: (driveFileId: string) => Promise<QuizData>;
    loadBankContentsForQuiz: (
      quiz: Pick<QuizData, 'bankSlots'>
    ) => Promise<Map<string, BankContent>>;
  },
  opts: KeyFixOptions = {}
): Promise<QuizData> {
  if (!frozenDriveFileId || frozenDriveFileId === libraryDriveFileId) {
    return withAssignedPoints(
      await deps.loadQuizData(libraryDriveFileId),
      opts.syncedPoints
    );
  }
  return withCurrentAnswerKeys(
    await deps.loadQuizData(frozenDriveFileId),
    libraryDriveFileId,
    deps,
    opts
  );
}
