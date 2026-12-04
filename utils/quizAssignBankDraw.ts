import type {
  QuizAssignment,
  QuizAssignmentSettings,
  QuizData,
  QuizQuestion,
  QuizSessionBankSlot,
  QuizStimulus,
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

export interface QuizAssignContent {
  questions: QuizQuestion[];
  stimuli?: QuizStimulus[];
  /** Drive file the assignment grades against (the frozen copy for bank draws). */
  driveFileId: string;
  /** Set only for bank-draw quizzes. */
  resolvedDriveFileId?: string;
  bankSlots?: QuizSessionBankSlot[];
  /** A copy of a fixed quiz as assigned, so a later edit can't re-score it. */
  frozenDriveFileId?: string;
}

/** Bank slots resolve to their pools and freeze into a Drive copy, as the Quiz widget's assign does. */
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
        // Assigning still works; it grades against the live quiz.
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

/** The fields every grader reads as the answer key; points are handled apart, since a bank slot owns its own. */
const ANSWER_KEY_FIELDS = [
  'correctAnswer',
  'incorrectAnswers',
  'alternateAnswers',
  'blankAlternates',
  'allowPartialCredit',
  'orderingImages',
  'answerImages',
  'matchingTermImages',
  'imageOnlyAnswers',
] as const satisfies readonly (keyof QuizQuestion)[];

const norm = (s: string): string =>
  (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

const sortedNorm = (items: readonly string[]): string =>
  JSON.stringify(items.map(norm).sort());

/** What the student saw as choices; a key edit that changes these can't regrade old answers. */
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
    case 'FIB':
      return String(fibBlankCount(q));
    default:
      return null;
  }
}

/** Copies the key fields onto the frozen question, dropping ones the current question no longer has. */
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

/** The frozen question with the current question's points, or none when it now uses the default. */
function withPointsOf(
  frozen: QuizQuestion,
  current: QuizQuestion
): QuizQuestion {
  const { points: _old, ...rest } = frozen;
  return current.points === undefined
    ? rest
    : { ...rest, points: current.points };
}

/** Lays the library quiz's and banks' current answer keys over a bank-draw assignment's frozen copy. */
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
  // First in quiz order wins on a shared id, as resolveQuizAssignment does at assign.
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
    // Only the questions this slot could deal, so a shared id maps to the slot that dealt it.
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
    // Frozen at assign only: a reworded question is a different question, so its new key can't grade old answers.
    if (opts.sameTextOnly && norm(now.text) !== norm(q.text)) return q;
    // A fixed question's points follow the quiz; a bank question's stay with its slot.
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

/** sameTextOnly: skip key fixes on reworded questions (assignments frozen at assign, not bank draws). */
export type KeyFixOptions = { sameTextOnly?: boolean };

/** Bank draws keep their old key-fix rule; only assignments frozen at assign need the same text. */
export function keyFixOptionsFor(
  assignment:
    | Pick<QuizAssignmentSettings, 'resolvedDriveFileId' | 'frozenDriveFileId'>
    | null
    | undefined
): KeyFixOptions {
  return {
    sameTextOnly:
      !assignment?.resolvedDriveFileId && !!assignment?.frozenDriveFileId,
  };
}

const keyedWithAllBanks = new WeakSet<QuizData>();

/** True when every bank in the quiz loaded, so this key may replace the server's copy. */
export function hasEveryCurrentAnswerKey(quiz: QuizData): boolean {
  return keyedWithAllBanks.has(quiz);
}

/** Loads the library quiz and its banks and applies their keys; on failure grades with the frozen copy. */
export async function withCurrentAnswerKeys(
  frozen: QuizData,
  libraryDriveFileId: string,
  deps: {
    loadQuizData: (driveFileId: string) => Promise<QuizData>;
    loadBankContentsForQuiz: (
      quiz: Pick<QuizData, 'bankSlots'>
    ) => Promise<Map<string, BankContent>>;
  },
  opts: KeyFixOptions = {}
): Promise<QuizData> {
  try {
    const library = await deps.loadQuizData(libraryDriveFileId);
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

/** The Drive copy an assignment grades against, when it has one (bank draw or frozen at assign). */
export function assignmentFrozenFileId(
  assignment:
    | Pick<QuizAssignmentSettings, 'resolvedDriveFileId' | 'frozenDriveFileId'>
    | null
    | undefined
): string | undefined {
  return assignment?.resolvedDriveFileId ?? assignment?.frozenDriveFileId;
}

/** The frozen copy a paper import or reprint reads; bank-draw hybrids keep the library quiz. */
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

/** Loads the frozen copy for a paper import or reprint, falling back to the library quiz when it can't load; `usedLibrary` says the frozen copy was expected but missed. */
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

/** Assignments of this quiz that still grade against the live quiz, so an edit re-scores them. */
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

/** Loads the quiz an assignment grades against: its frozen copy with current keys, or the library quiz. */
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
    return deps.loadQuizData(libraryDriveFileId);
  }
  return withCurrentAnswerKeys(
    await deps.loadQuizData(frozenDriveFileId),
    libraryDriveFileId,
    deps,
    opts
  );
}
