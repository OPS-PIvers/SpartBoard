import {
  needsQuizPassword,
  QuizPasswordRequiredError,
} from '@/utils/quizPasswords';
import { withoutAnswerVerdict } from '@/utils/quizAnswerVerdict';
import {
  warningTakeBack,
  type UnlockOpts,
  type UnlockStudentAttempt,
} from '@/utils/unlockWarning';
import {
  isPartialRubricGrade,
  publicLevel2,
  type RubricLevels,
} from '@/utils/quizPublicLevel2';
import { calcAnswerAccepted, calcAttemptKey } from '@/utils/quizCalculated';
import { useBlockReload } from '@/utils/reloadBlockers';
import { districtOf } from '@/utils/sessionDistrict';
import { fillCalcPublicQuestion } from '@/utils/quizCalcResponse';
import { isAnswerKeyboard } from '@/config/studentKeyboards';
import { alignedOrderingImages } from '@/utils/quizOrderingImages';
import {
  imagesForLabels,
  publicImageOnlyAnswers,
} from '@/utils/quizAnswerImages';
import { stripRubricExamples } from '@/utils/rubricGuide';
import { needsAttemptClock } from '@/utils/quizStudentPhase';
import {
  INPUT_SIGNALS_FLUSH_EVENT,
  type InputSignalsFlushDetail,
} from '@/utils/inputSignals';
import {
  useState,
  useEffect,
  useCallback,
  useRef,
  useMemo,
  useReducer,
  useLayoutEffect,
  MutableRefObject,
} from 'react';
import {
  doc,
  collection,
  onSnapshot,
  setDoc,
  addDoc,
  updateDoc,
  getDocs,
  getDoc,
  writeBatch,
  increment,
  arrayUnion,
  deleteField,
  runTransaction,
  serverTimestamp,
  type FieldValue,
} from 'firebase/firestore';
export { encodeResponseKeySegment } from '@/utils/quizResponseKey';
import {
  LIVE_LEADERBOARD_COLLECTION,
  LIVE_LEADERBOARD_DOC,
  readLeaderboardNames,
  withLeaderboardNames,
  type LeaderboardNames,
} from '@/utils/quizLeaderboardNames';
import {
  dropPinLoginFromOtherSession,
  markPinLoginInThisTab,
} from '@/utils/pinLoginScope';
import { teacherActionMark } from '@/utils/teacherActionMark';
import { db, auth, functions } from '@/config/firebase';
import { turnInResponses } from '@/utils/quizFinalizeOpenResponses';
import { signInAnonymously, signInWithCustomToken } from 'firebase/auth';
import { httpsCallable } from 'firebase/functions';
import { isWaitingForStart, untilStarted } from '@/utils/quizStartHold';
import { useAbsentHold } from '@/hooks/useAbsentHold';
import {
  QuizSession,
  QuizReadAloudManifest,
  QuizLiveState,
  QuizResponse,
  QuizResponseAnswer,
  QuizQuestion,
  Rubric,
  QuizPublicQuestion,
  QuestionTranslation,
  LocalizedQuestionStrings,
  QuizAttemptLedger,
  GradeResult,
  ArtifactUploadState,
  UnrespondedReason,
  TabExit,
  InputSignalCounts,
  isFreeResponseType,
  NOT_CHOSEN,
} from '@/types';
import { normalizeRecordingConfig } from '@/config/quizRecordingDefaults';
import { isTranslatableQuestionType } from '@/config/quizTranslation';
import {
  isRecordingSlotClosed,
  nextTakeIndex,
} from '@/utils/answerTakeOrdering';
import { resolvePeriodNames } from '@/utils/periodCompat';
import { normalizeQuizCode } from '@/utils/quizCode';
import { everyoneAnsweredQuestion } from '@/utils/quizAutoProgress';
import {
  buildTeacherSubmitUpdate,
  canTeacherSubmit,
  isUnopenedScanRow,
} from '@/utils/quizTeacherSubmit';
import { acceptsStudents } from '@/utils/sessionLifecycle';
import {
  checkedQuizSessionWrite,
  endQuizPatch,
  quizSessionWrite,
  type QuizSessionEvent,
  type QuizSessionWrite,
} from '@/utils/quizSessionPhase';
import {
  initialQuizTeacherSessionState,
  loadedValue,
  quizTeacherSessionReducer,
} from '@/utils/quizTeacherSessionState';
import { findQuizSessionsByCode } from '@/utils/quizJoinCodes';
import {
  createLeadingTrailingThrottle,
  RESPONSES_THROTTLE_MS,
} from '@/utils/snapshotThrottle';

import { normalizeQuizSession } from '@/utils/quizQuestionNormalize';
import { multiAnswerOptions, scoreMultiAnswer } from '@/utils/quizMultiAnswer';
import {
  keepsOptionOrder,
  permutationLike,
  rowsFromQuestion,
} from '@/utils/quizChoiceRows';
import {
  mergeQuizSessionContent,
  QUIZ_CONTENT_COLLECTION,
  QUIZ_CONTENT_DOC,
  QUIZ_READ_ALOUD_DOC,
  type QuizSessionContent,
} from '@/utils/quizSessionContent';
import {
  hasPeriodAccess,
  nextScheduledOpen,
  pickPeriodKey,
  studentPeriodKeys,
} from '@/utils/periodAccess';
import { isInvalidWordRange } from '@/utils/wordLimit';
import { getServerNow, retryWithFreshClock } from '@/utils/serverTime';
import { quizGradeRef } from '@/hooks/quizAssignments/gradeDocs';
import { deleteLiveLog, deleteLiveState } from '@/utils/quizLiveViewStore';
import {
  attemptClockRanOut,
  classPauses,
  clampQuizTimeLimitMinutes,
  timestampMillis,
} from '@/utils/quizTimeLimit';
import { withNotChosen } from '@/utils/quizSections';
import { restorePassedAnswers } from '@/utils/quizCountedChoices';
import { publicBlankFields } from '@/utils/quizBlankTypes';
import {
  sessionClassPredicate,
  targetingKey,
  targetsFromKey,
} from '@/utils/sessionClassFilter';
import { studentPreviewBlocksWrite } from '@/utils/viewAsTab';
import {
  FIB_BLANK_SEP,
  fibBlankCount,
  isMultiBlank,
  scoreFibBlanks,
} from '@/utils/quizFibBlanks';
import {
  fibExtrasParts,
  fibLenientAccepts,
  type FibExtras,
} from '@/utils/quizFibMatch';
import {
  ANONYMOUS_JOIN_BLOCKED_MESSAGE,
  isAnonymousJoinBlocked,
} from '@/utils/anonymousJoin';
import {
  isStaffAudience,
  readStaffIdentity,
  staffResponseFields,
} from '@/utils/staffAudience';
export type { QuizSessionOptions } from '@/types';
import {
  committedFromPatch,
  isAnswerLocked,
  isHistoryDocInRemovalWindow,
  isUnsafeBlankDraft,
  isUnsafeStatusDowngrade,
  isWriteAtAfter,
  quizLedgerKey,
  servedSnapshotPatch,
  settleDraftsWithin,
  shouldSnapshotHistory,
  snapshotAtToMillis,
  takeArtifacts,
  type CommitRecordingTakeInput,
  type CommittedAnswers,
} from '@/hooks/quizSession/draftHelpers';
export {
  committedFromPatch,
  HISTORY_REMOVAL_WINDOW_SKEW_MS,
  isAnswerLocked,
  isHistoryDocInRemovalWindow,
  isUnsafeBlankDraft,
  isUnsafeStatusDowngrade,
  isWriteAtAfter,
  quizLedgerKey,
  servedSnapshotPatch,
  settleDraftsWithin,
  shouldSnapshotHistory,
  snapshotAtToMillis,
  takeArtifacts,
} from '@/hooks/quizSession/draftHelpers';
export type {
  CommitRecordingTakeInput,
  CommittedAnswers,
} from '@/hooks/quizSession/draftHelpers';

import {
  AttemptLimitReachedError,
  computeQuizResponseKey,
  computeResponseKey,
  retakeKeyStrip,
  SessionEndedError,
} from '@/hooks/quizSession/responseKeys';
export {
  AttemptLimitReachedError,
  computeQuizResponseKey,
  computeResponseKey,
  getResponseDocKey,
  retakeKeyStrip,
  SessionEndedError,
} from '@/hooks/quizSession/responseKeys';
export type { ResponseDocKey } from '@/hooks/quizSession/responseKeys';

import {
  ARCHIVED_RESPONSES_COLLECTION,
  QUIZ_ATTEMPT_LEDGER_COLLECTION,
  QUIZ_LIVE_COLLECTION,
  QUIZ_LIVE_STATE_DOC,
  QUIZ_SESSIONS_COLLECTION,
  RESPONSE_HISTORY_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';
export {
  ARCHIVED_RESPONSES_COLLECTION,
  QUIZ_ATTEMPT_LEDGER_COLLECTION,
  QUIZ_LIVE_COLLECTION,
  QUIZ_LIVE_STATE_DOC,
  QUIZ_SESSIONS_COLLECTION,
  RESPONSE_HISTORY_COLLECTION,
  RESPONSES_COLLECTION,
} from '@/hooks/quizSession/collections';

const RECORDING_UNRESPONDED_REASONS = new Set<UnrespondedReason>([
  'passed',
  'expired',
  'capture-unavailable',
  'device-gated',
]);

const DRAFT_SETTLE_MS = 4000;

function randomPermutation(length: number): number[] {
  const result = Array.from({ length }, (_, i) => i);
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function permuteAligned(
  source: string[] | undefined,
  expectedLength: number,
  permutation: number[]
): string[] | undefined {
  if (!source || source.length !== expectedLength) return undefined;
  return permutation.map((i) => source[i]);
}

const hasDuplicates = (a: string[]) => new Set(a).size !== a.length;

function introducesAmbiguity(
  labels: string[] | undefined,
  english: string[]
): boolean {
  return !!labels && hasDuplicates(labels) && !hasDuplicates(english);
}

function carriesDelimiter(
  labels: string[] | undefined,
  chars: string
): boolean {
  return !!labels && labels.some((s) => [...chars].some((c) => s.includes(c)));
}

function rubricForScoredResults(rubric: Rubric): Rubric {
  return {
    id: rubric.id,
    title: rubric.title,
    createdAt: rubric.createdAt,
    updatedAt: rubric.updatedAt,
    ...(rubric.totalPoints !== undefined && {
      totalPoints: rubric.totalPoints,
    }),
    ...(rubric.scale !== undefined && { scale: rubric.scale }),
    criteria: (rubric.criteria ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      levels: (c.levels ?? []).map((l) => ({
        id: l.id,
        label: l.label,
        points: l.points,
      })),
      ...(c.guide && { guide: {} }),
    })),
  };
}

export const projectRubricForStudents = (rubric: Rubric, hidden: boolean) =>
  hidden ? rubricForScoredResults(rubric) : stripRubricExamples(rubric);

function choicePermutation(q: QuizQuestion, english: string[]): number[] {
  if (!keepsOptionOrder(q)) return randomPermutation(english.length);
  return permutationLike(
    english,
    rowsFromQuestion(q).map((r) => r.text)
  );
}

export function toPublicQuestion(
  q: QuizQuestion,
  translations?: Record<string, QuestionTranslation>
): QuizPublicQuestion {
  const entries = isTranslatableQuestionType(q.type)
    ? Object.entries(translations ?? {})
    : [];
  const localized: Record<string, LocalizedQuestionStrings> = {};
  for (const [loc, tr] of entries) localized[loc] = { text: tr.text };
  const base: QuizPublicQuestion = {
    id: q.id,
    type: q.type,
    text: q.text,
    timeLimit: q.timeLimit,
  };
  if (q.targets?.length) base.targets = q.targets.map((t) => ({ ...t }));
  if (q.modifiedText?.trim()) base.modifiedText = q.modifiedText.trim();
  if (q.promptAudio?.driveFileId) base.promptAudio = { ...q.promptAudio };
  if (
    (q.type === 'FIB' || isFreeResponseType(q.type)) &&
    isAnswerKeyboard(q.answerKeyboard)
  )
    base.answerKeyboard = q.answerKeyboard;
  if (q.type === 'FIB' && q.calc?.variables.length) {
    base.calcVariables = q.calc.variables.map((v) => ({ ...v }));
    base.calcSeed = q.calc.seed;
  }
  if (keepsOptionOrder(q)) base.keepOptionOrder = true;
  if (q.type === 'MC') {
    const english = [q.correctAnswer, ...q.incorrectAnswers.filter(Boolean)];
    const permutation = choicePermutation(q, english);
    base.choices = permutation.map((i) => english[i]);
    const images = imagesForLabels(base.choices, q.answerImages);
    if (images) base.choiceImages = images;
    for (const [loc, tr] of entries) {
      const choices = permuteAligned(tr.choices, english.length, permutation);
      if (choices && !introducesAmbiguity(choices, english))
        localized[loc].choices = choices;
    }
  } else if (q.type === 'MA') {
    const english = multiAnswerOptions(q);
    const permutation = choicePermutation(q, english);
    base.choices = permutation.map((i) => english[i]);
    const images = imagesForLabels(base.choices, q.answerImages);
    if (images) base.choiceImages = images;
    for (const [loc, tr] of entries) {
      const choices = permuteAligned(tr.choices, english.length, permutation);
      if (
        choices &&
        !carriesDelimiter(choices, '|') &&
        !introducesAmbiguity(choices, english)
      )
        localized[loc].choices = choices;
    }
  } else if (q.type === 'Matching') {
    const pairs = q.correctAnswer.split('|').map((p) => {
      const sep = p.indexOf(':');
      if (sep < 0) return { left: p, right: '' };
      return { left: p.slice(0, sep), right: p.slice(sep + 1) };
    });
    const distractors = (q.matchingDistractors ?? []).filter(Boolean);
    base.matchingLeft = pairs.map((p) => p.left);
    const englishRight = [...pairs.map((p) => p.right), ...distractors];
    const permutation = randomPermutation(englishRight.length);
    base.matchingRight = permutation.map((i) => englishRight[i]);
    const leftImages = imagesForLabels(base.matchingLeft, q.matchingTermImages);
    if (leftImages) base.matchingLeftImages = leftImages;
    const rightImages = imagesForLabels(base.matchingRight, q.answerImages);
    if (rightImages) base.matchingRightImages = rightImages;
    for (const [loc, tr] of entries) {
      const englishLeft = pairs.map((p) => p.left);
      const left = permuteAligned(
        tr.matchingLeft,
        pairs.length,
        pairs.map((_, i) => i)
      );
      const mergedLabels = tr.matchingRight
        ? [...tr.matchingRight, ...(tr.matchingDistractors ?? [])]
        : undefined;
      const right = permuteAligned(
        mergedLabels,
        englishRight.length,
        permutation
      );
      const unsafeMatching =
        carriesDelimiter(left, ':|') ||
        carriesDelimiter(right, ':|') ||
        introducesAmbiguity(left, englishLeft) ||
        introducesAmbiguity(right, englishRight);
      if (!unsafeMatching) {
        if (left) localized[loc].matchingLeft = left;
        if (right) localized[loc].matchingRight = right;
      }
    }
    // Do NOT copy `distractors` onto the public payload. The shuffled
    // `matchingRight` already mixes them in; exposing the explicit list lets
    // a student pop devtools and read off exactly which entries are wrong.
  } else if (q.type === 'Ordering') {
    const english = q.correctAnswer.split('|');
    const permutation = randomPermutation(english.length);
    base.orderingItems = permutation.map((i) => english[i]);
    const images = alignedOrderingImages(q.orderingImages, english.length);
    if (images) base.orderingImages = permutation.map((i) => images[i]);
    for (const [loc, tr] of entries) {
      const items = permuteAligned(
        tr.orderingItems,
        english.length,
        permutation
      );
      if (
        items &&
        !carriesDelimiter(items, '|') &&
        !introducesAmbiguity(items, english)
      )
        localized[loc].orderingItems = items;
    }
  } else if (isFreeResponseType(q.type)) {
    if (q.placeholder) base.placeholder = q.placeholder;
    if (q.minWords && q.minWords > 0) base.minWords = q.minWords;
    if (q.maxWords && q.maxWords > 0) base.maxWords = q.maxWords;
    if (
      q.enforceWordLimit &&
      (base.minWords || base.maxWords) &&
      !isInvalidWordRange(base.minWords, base.maxWords)
    ) {
      base.enforceWordLimit = true;
    }
    if (q.noSpellCheck === true) base.noSpellCheck = true;
    if (q.points && q.points > 0) base.points = q.points;
    const hideRubric = q.rubricVisibleToStudents !== true;
    if (q.rubricSnapshot) {
      base.rubricSnapshot = projectRubricForStudents(
        q.rubricSnapshot,
        hideRubric
      );
      if (hideRubric) base.rubricHidden = true;
      if (q.modifiedRubricSnapshot)
        base.modifiedRubricSnapshot = projectRubricForStudents(
          q.modifiedRubricSnapshot,
          hideRubric
        );
    }
    for (const [loc, tr] of entries) {
      if (base.placeholder && tr.placeholder)
        localized[loc].placeholder = tr.placeholder;
      if (base.rubricSnapshot && tr.rubricSnapshot)
        localized[loc].rubricSnapshot = projectRubricForStudents(
          tr.rubricSnapshot,
          hideRubric
        );
    }
  }
  if (isMultiBlank(q)) base.blankCount = fibBlankCount(q);
  if (q.type === 'FIB') Object.assign(base, publicBlankFields(q));
  const imageOnly = publicImageOnlyAnswers(q.imageOnlyAnswers, [
    { labels: base.choices ?? [], images: base.choiceImages },
    { labels: base.matchingLeft ?? [], images: base.matchingLeftImages },
    { labels: base.matchingRight ?? [], images: base.matchingRightImages },
    { labels: base.orderingItems ?? [], images: base.orderingImages },
  ]);
  if (imageOnly) base.imageOnlyAnswers = imageOnly;
  if (q.stimulusIds && q.stimulusIds.length > 0) {
    base.stimulusIds = [...q.stimulusIds];
  }
  if (q.modifiedStimulusIds?.length)
    base.modifiedStimulusIds = [...q.modifiedStimulusIds];
  if (q.modifiedPromptAudio?.driveFileId)
    base.modifiedPromptAudio = { ...q.modifiedPromptAudio };
  const level2 = publicLevel2(q, projectRubricForStudents);
  if (level2) base.modifiedLevel2 = level2;
  const recording = isFreeResponseType(q.type)
    ? normalizeRecordingConfig(q.recording)
    : undefined;
  if (recording) base.recording = recording;
  if (entries.length > 0) base.localized = localized;
  return base;
}

export const normalizeAnswer = (s: string) =>
  s.trim().toLowerCase().replace(/\s+/g, ' ').replace(/ё/g, 'е');

function longestOrderedSubsequenceLength(
  correct: string[],
  given: string[]
): number {
  const correctNorm = correct.map(normalizeAnswer);
  const used = new Array<boolean>(correct.length).fill(false);
  const seq: number[] = [];
  for (const g of given) {
    const target = normalizeAnswer(g);
    let chosen = -1;
    for (let i = 0; i < correctNorm.length; i++) {
      if (!used[i] && correctNorm[i] === target) {
        chosen = i;
        break;
      }
    }
    if (chosen >= 0) {
      used[chosen] = true;
      seq.push(chosen);
    }
  }
  const tails: number[] = [];
  for (const x of seq) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (tails[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    tails[lo] = x;
  }
  return tails.length;
}

export function hasSubmittedContent(studentAnswer: string): boolean {
  const input = studentAnswer ?? '';
  const out: string[] = [];
  const open: number[] = [];
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === '<') {
      open.push(out.length);
      out.push(ch);
    } else if (ch === '>' && open.length > 0) {
      out.length = open.pop() as number;
    } else {
      out.push(ch);
    }
  }
  const stripped = out.join('');
  return (
    stripped
      .replace(/&nbsp;/gi, ' ')
      .split(FIB_BLANK_SEP)
      .join('')
      .trim().length > 0
  );
}

export function isWrittenAnswerAwaitingGrade(
  question: RubricLevels | undefined,
  studentAnswer: string,
  grade: import('@/types').WrittenAnswerGrade | undefined,
  paperTranscript?: import('@/types').PaperTranscriptState
): boolean {
  if (!grade)
    return (
      paperTranscript === 'pending' ||
      paperTranscript === 'image' ||
      hasSubmittedContent(studentAnswer)
    );
  return question ? isPartialRubricGrade(question, grade) : false;
}

type PaperSlotResponse = Pick<
  QuizResponse,
  'answers' | 'grading' | typeof NOT_CHOSEN | 'servedQuestionIds'
>;

export function isPaperWrittenSlotAwaiting(
  response: PaperSlotResponse,
  questionId: string,
  paperWrittenQuestionIds: readonly string[] | undefined
): boolean {
  if (!paperWrittenQuestionIds?.includes(questionId)) return false;
  if (response[NOT_CHOSEN]?.includes(questionId)) return false;
  const served = response.servedQuestionIds;
  if (served && served.length > 0 && !served.includes(questionId)) return false;
  if (response.grading?.[questionId]) return false;
  return !(response.answers ?? []).some(
    (a) =>
      a?.questionId === questionId &&
      (a.paperTranscript !== undefined || hasSubmittedContent(a.answer))
  );
}

export function hasPaperWrittenAwaiting(
  response: PaperSlotResponse,
  questionIds: readonly string[],
  paperWrittenQuestionIds: readonly string[] | undefined
): boolean {
  if (!paperWrittenQuestionIds?.length) return false;
  return questionIds.some((id) =>
    isPaperWrittenSlotAwaiting(response, id, paperWrittenQuestionIds)
  );
}

export function paperAnswerFor(
  response: { answers?: readonly QuizResponseAnswer[] } | undefined,
  questionId: string
): QuizResponseAnswer | undefined {
  return response?.answers?.find((a) => a.questionId === questionId);
}

export function gradeAnswer(
  question: QuizQuestion,
  studentAnswer: string,
  manualGrade?: import('@/types').WrittenAnswerGrade,
  acceptedAnswers?: FibExtras,
  paperTranscript?: import('@/types').PaperTranscriptState
): GradeResult {
  const max = question.points ?? 1;
  if (manualGrade?.override === true && !isFreeResponseType(question.type)) {
    const auto = gradeAnswer(
      question,
      studentAnswer,
      undefined,
      acceptedAnswers,
      paperTranscript
    );
    const awarded = Math.min(max, Math.max(0, manualGrade.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: 'scored',
      autoPointsEarned: auto.pointsEarned,
    };
  }
  const partial = question.allowPartialCredit === true;
  const attempted = hasSubmittedContent(studentAnswer);

  if (isFreeResponseType(question.type)) {
    const awaiting = isWrittenAnswerAwaitingGrade(
      question,
      studentAnswer,
      manualGrade,
      paperTranscript
    );
    if (!manualGrade) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state: awaiting ? 'awaiting-grade' : 'not-attempted',
      };
    }
    const awarded = Math.min(max, Math.max(0, manualGrade.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: awaiting ? 'awaiting-grade' : 'scored',
    };
  }

  if (
    question.type === 'FIB' &&
    (paperTranscript === 'pending' || paperTranscript === 'image')
  ) {
    if (!manualGrade) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state: 'awaiting-grade',
      };
    }
    const awarded = Math.min(max, Math.max(0, manualGrade.pointsAwarded));
    return {
      isCorrect: awarded === max && max > 0,
      pointsEarned: awarded,
      pointsMax: max,
      state: 'scored',
    };
  }

  const state: GradeResult['state'] = attempted ? 'scored' : 'not-attempted';
  if (question.type === 'FIB' && question.calc) {
    const isCorrect =
      attempted &&
      !!question.calcValues &&
      calcAnswerAccepted(question.calc, question.calcValues, studentAnswer);
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state,
    };
  }
  const correct = normalizeAnswer(question.correctAnswer);
  const given = normalizeAnswer(studentAnswer);

  if (isMultiBlank(question)) {
    const { correct: right, total } = scoreFibBlanks(
      question,
      studentAnswer,
      normalizeAnswer,
      acceptedAnswers
    );
    const exact = right === total;
    return {
      isCorrect: exact,
      pointsEarned: partial ? (right / total) * max : exact ? max : 0,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'MC' || question.type === 'FIB') {
    const extras = fibExtrasParts(acceptedAnswers);
    const isCorrect =
      correct === given ||
      (question.type === 'FIB' &&
        given !== '' &&
        (extras.lenientLocale
          ? fibLenientAccepts(
              studentAnswer,
              [question.correctAnswer, ...(question.alternateAnswers ?? [])],
              extras,
              normalizeAnswer
            )
          : [
              ...(question.alternateAnswers ?? []),
              ...extras.answers,
              ...extras.exact,
            ].some((a) => normalizeAnswer(a) === given)));
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'MA') {
    const score = scoreMultiAnswer(
      question.correctAnswer,
      question.incorrectAnswers,
      studentAnswer,
      normalizeAnswer,
      question.extraPickScoring === true
    );
    if (!partial) {
      return {
        isCorrect: score.exact,
        pointsEarned: score.exact ? max : 0,
        pointsMax: max,
        state,
      };
    }
    return {
      isCorrect: score.exact,
      pointsEarned: score.fraction * max,
      pointsMax: max,
      state,
    };
  }
  if (question.type === 'Matching') {
    const correctPairs = correct.split('|').map(normalizeAnswer);
    const givenPairs = given.split('|').map(normalizeAnswer);
    const splitPair = (p: string): [string, string] => {
      const sep = p.indexOf(':');
      return sep < 0 ? [p, ''] : [p.slice(0, sep), p.slice(sep + 1)];
    };
    const correctMap = new Map<string, string>();
    for (const p of correctPairs) {
      const [left, right] = splitPair(p);
      correctMap.set(left, right);
    }
    const seenLefts = new Set<string>();
    let matched = 0;
    for (const p of givenPairs) {
      const [left, right] = splitPair(p);
      if (seenLefts.has(left)) continue;
      seenLefts.add(left);
      if (correctMap.has(left) && correctMap.get(left) === right) {
        matched++;
      }
    }
    const total = correctMap.size;
    const strictCorrect = matched === total && seenLefts.size === total;
    if (!partial) {
      return {
        isCorrect: strictCorrect,
        pointsEarned: strictCorrect ? max : 0,
        pointsMax: max,
        state,
      };
    }
    const pointsEarned = total === 0 ? 0 : (matched / total) * max;
    const isCorrect = matched === total;
    return { isCorrect, pointsEarned, pointsMax: max, state };
  }
  if (question.type === 'Ordering') {
    const isCorrect = correct === given;
    if (!partial) {
      return {
        isCorrect,
        pointsEarned: isCorrect ? max : 0,
        pointsMax: max,
        state,
      };
    }
    const correctItems = question.correctAnswer.split('|');
    const givenItems = studentAnswer.split('|');
    const lis = longestOrderedSubsequenceLength(correctItems, givenItems);
    const pointsEarned =
      correctItems.length === 0 ? 0 : (lis / correctItems.length) * max;
    const partialIsCorrect = lis === correctItems.length;
    return { isCorrect: partialIsCorrect, pointsEarned, pointsMax: max, state };
  }
  return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
}
import {
  findExistingResponseDoc,
  claimScannedResponse,
  getErrorCode,
  logQuizJoinFirestoreError,
  NOT_IN_CLASS_MESSAGE,
  seatRef,
  sharesClass,
} from '@/hooks/quizSession/joinHelpers';
import { wellFormedQuizResponse } from '@/utils/quizResponseShape';

export interface UseQuizSessionTeacherResult {
  session: QuizSession | null;
  responses: QuizResponse[];
  responsesLoaded: boolean;
  loading: boolean;
  advanceQuestion: () => Promise<void>;
  endQuizSession: () => Promise<void>;
  removeStudent: (responseKey: string) => Promise<void>;
  unlockStudentAttempt: UnlockStudentAttempt;
  reopenStudentAttempt: (responseKey: string) => Promise<void>;
  submitForStudent: (responseKey: string) => Promise<void>;
  unlockResultsForStudent: (responseKey: string) => Promise<void>;
  clearHandForStudent: (responseKey: string) => Promise<void>;
  allowAnyBrowserForStudent: (responseKey: string) => Promise<void>;
  revealAnswer: (questionId: string, correctAnswer: string) => Promise<void>;
  hideAnswer: (questionId: string) => Promise<void>;
}

export const useQuizSessionTeacher = (
  sessionId: string | undefined | null
): UseQuizSessionTeacherResult => {
  const [state, dispatch] = useReducer(
    quizTeacherSessionReducer,
    sessionId,
    initialQuizTeacherSessionState
  );
  const advancingRef = useRef(false);
  const [autoRetry, setAutoRetry] = useState(0);

  if (sessionId !== state.sessionId) {
    dispatch({ type: 'select', sessionId });
  }
  const rawSession = loadedValue(state.session);
  const content = loadedValue(state.content);
  const contentLoaded = state.content.kind === 'loaded';
  const rawResponses = state.responses;
  const loading = state.session.kind === 'loading';

  const inContent = rawSession?.questionsInContent === true;
  useEffect(() => {
    if (!sessionId || !inContent) return;
    return onSnapshot(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_CONTENT_DOC
      ),
      (snap) => {
        dispatch({
          type: 'contentSnapshot',
          content: snap.exists() ? (snap.data() as QuizSessionContent) : null,
        });
      },
      (err) => {
        console.error('[useQuizSessionTeacher] content listener error:', err);
        dispatch({ type: 'contentError' });
      }
    );
  }, [sessionId, inContent]);
  const session = useMemo(
    () => mergeQuizSessionContent(rawSession, content),
    [rawSession, content]
  );
  useBlockReload(
    session !== null &&
      session.sessionMode !== 'student' &&
      session.status !== 'ended',
    'live-quiz'
  );
  const sessionSections = session?.sections;
  const chosenResponses = useMemo(
    () => withNotChosen(rawResponses, sessionSections),
    [rawResponses, sessionSections]
  );
  const classTargets = targetingKey(rawSession);
  const keepClass = useMemo(
    () => sessionClassPredicate(targetsFromKey(classTargets)),
    [classTargets]
  );
  const responses = useMemo(() => {
    const kept = chosenResponses.filter(keepClass);
    return kept.length === chosenResponses.length ? chosenResponses : kept;
  }, [chosenResponses, keepClass]);

  useEffect(() => {
    if (!sessionId) return;
    const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
    return onSnapshot(
      sessionRef,
      (snap) => {
        dispatch({
          type: 'sessionSnapshot',
          session: normalizeQuizSession(
            snap.exists() ? (snap.data() as QuizSession) : null
          ),
        });
      },
      (err) => {
        const code = (err as { code?: string }).code;
        const path = `${QUIZ_SESSIONS_COLLECTION}/${sessionId}`;
        console.error(
          `[useQuizSessionTeacher] session listener error at ${path} (code=${code ?? 'unknown'}):`,
          err
        );
        dispatch({ type: 'sessionError' });
      }
    );
  }, [sessionId]);

  useEffect(() => {
    if (!sessionId) return;
    const responsesRef = collection(
      db,
      QUIZ_SESSIONS_COLLECTION,
      sessionId,
      RESPONSES_COLLECTION
    );

    const throttle = createLeadingTrailingThrottle<QuizResponse[]>(
      (list) => dispatch({ type: 'responses', responses: list }),
      RESPONSES_THROTTLE_MS
    );

    const unsubscribe = onSnapshot(
      responsesRef,
      (snap) => {
        const list = snap.docs.map((d) => {
          return {
            ...wellFormedQuizResponse(d.data() as QuizResponse),
            _responseKey: d.id,
          };
        });
        throttle.push(list);
      },
      (err) => {
        const code = (err as { code?: string }).code;
        const path = `${QUIZ_SESSIONS_COLLECTION}/${sessionId}/${RESPONSES_COLLECTION}`;
        console.error(
          `[useQuizSessionTeacher] responses listener error at ${path} (code=${code ?? 'unknown'}):`,
          err
        );
      }
    );

    return () => {
      throttle.flush();
      unsubscribe();
    };
  }, [sessionId]);

  const finalizeAllResponses = useCallback(async () => {
    if (!sessionId) return;
    const responsesRef = collection(
      db,
      QUIZ_SESSIONS_COLLECTION,
      sessionId,
      RESPONSES_COLLECTION
    );
    const snap = await getDocs(responsesRef);
    const questionIds = (session?.publicQuestions ?? []).map((q) => q.id);
    const completenessModel = session?.completenessModel;
    const now = Date.now();
    await turnInResponses(
      snap.docs.filter((d) => {
        const r = d.data() as QuizResponse;
        return canTeacherSubmit(r) && !isUnopenedScanRow(r);
      }),
      { questionIds, completenessModel },
      now
    );
  }, [sessionId, session?.publicQuestions, session?.completenessModel]);

  const removeStudent = useCallback(
    async (responseKey: string) => {
      if (!sessionId) return;
      const writerUid = auth.currentUser?.uid;
      if (!writerUid) {
        throw new Error(
          'You must be signed in to remove a student. Try refreshing the page.'
        );
      }
      let target = responses.find(
        (r) => (r._responseKey ?? r.studentUid) === responseKey
      );
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      if (!target) {
        try {
          const fallbackSnap = await getDoc(responseRef);
          if (fallbackSnap?.exists?.()) {
            target = {
              ...(fallbackSnap.data() as QuizResponse),
              _responseKey: fallbackSnap.id,
            };
          }
          // If the doc legitimately doesn't exist (already removed),
          // fall through to a no-op delete — preserves the pre-fix
          // delete-only semantics for this case.
        } catch (err) {
          console.error(
            '[useQuizSession] removeStudent fallback getDoc failed; aborting to preserve archive contract',
            err
          );
          throw err;
        }
      }

      const ledgerRef =
        target && sessionId
          ? doc(
              db,
              QUIZ_ATTEMPT_LEDGER_COLLECTION,
              quizLedgerKey(sessionId, target.studentUid)
            )
          : null;

      const removalTime = Date.now();
      const windowJoinedAt =
        typeof target?.joinedAt === 'number' && Number.isFinite(target.joinedAt)
          ? target.joinedAt
          : null;
      const scopeToWindow =
        responseKey.startsWith('pin-') && windowJoinedAt !== null;
      const allHistoryDocs = (
        await getDocs(
          collection(
            db,
            QUIZ_SESSIONS_COLLECTION,
            sessionId,
            RESPONSES_COLLECTION,
            responseKey,
            RESPONSE_HISTORY_COLLECTION
          )
        )
      ).docs;
      const historyDocs = scopeToWindow
        ? allHistoryDocs.filter((d) =>
            isHistoryDocInRemovalWindow(
              snapshotAtToMillis(
                typeof d.data === 'function'
                  ? (d.data() as { snapshotAt?: unknown }).snapshotAt
                  : undefined
              ),
              windowJoinedAt,
              removalTime
            )
          )
        : allHistoryDocs;
      const HISTORY_DELETE_CHUNK = 450;
      for (let i = 0; i < historyDocs.length; i += HISTORY_DELETE_CHUNK) {
        const historyBatch = writeBatch(db);
        for (const d of historyDocs.slice(i, i + HISTORY_DELETE_CHUNK)) {
          historyBatch.delete(d.ref);
        }
        await historyBatch.commit();
      }

      const ledgerSnap =
        ledgerRef && !responseKey.startsWith('pin-')
          ? await getDoc(ledgerRef)
          : null;

      const batch = writeBatch(db);
      if (target) {
        const archivedAt = Date.now();
        const archiveRef = doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          ARCHIVED_RESPONSES_COLLECTION,
          `${responseKey}__${archivedAt}`
        );
        const {
          _responseKey: _,
          liveView: _liveView,
          ...archivePayload
        } = target;
        batch.set(archiveRef, {
          ...archivePayload,
          archivedAt,
          archivedBy: writerUid,
          archiveReason: 'teacher-removed',
          originalResponseKey: responseKey,
        });
      }
      batch.delete(responseRef);
      if (ledgerRef && ledgerSnap?.exists()) batch.delete(ledgerRef);
      await batch.commit();
      const logOwner = rawSession?.teacherUid;
      if (logOwner === writerUid) {
        await deleteLiveLog(logOwner, sessionId, responseKey).catch(
          (err: unknown) =>
            console.error('[removeStudent] live log cleanup failed:', err)
        );
        if (target?.liveView) {
          await deleteLiveState(sessionId, responseKey).catch(() => undefined);
        }
      }
    },
    [sessionId, responses, rawSession?.teacherUid]
  );

  const unlockOrReopen = useCallback(
    async (responseKey: string, reopen: boolean, back?: boolean) => {
      if (!sessionId) {
        throw new Error('No active session — cannot unlock.');
      }
      const target = responses.find(
        (r) => (r._responseKey ?? r.studentUid) === responseKey
      );
      if (!target) {
        throw new Error(
          'Student response not found — they may have already been removed or rejoined.'
        );
      }
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      const ledgerRef = sessionId
        ? doc(
            db,
            QUIZ_ATTEMPT_LEDGER_COLLECTION,
            quizLedgerKey(sessionId, target.studentUid)
          )
        : null;
      const clockRanOut = attemptClockRanOut(
        target.timeUp,
        timestampMillis(target.attemptStartedAt),
        rawSession?.timeLimitMinutes,
        Date.now(),
        classPauses(
          {
            pauseSpans: rawSession?.pauseSpans,
            pausedAt: rawSession?.pausedAt,
            periodAccess: rawSession?.periodAccess,
            studentAccess: rawSession?.studentAccess,
            studentAccessFrom: rawSession?.studentAccessFrom,
          },
          target.classId,
          { uid: target.studentUid, now: getServerNow() }
        ).pauseSpans
      );
      const currentAttempts = target.completedAttempts ?? 0;
      const refundedAttempts = Math.max(0, currentAttempts - 1);
      const restoredAnswers = restorePassedAnswers(target);
      const baseAnswers = restoredAnswers ?? target.answers ?? [];
      const answersPatch =
        restoredAnswers ||
        baseAnswers.some(
          (a) => a.isCorrect !== undefined || a.earnedPoints !== undefined
        )
          ? { answers: baseAnswers.map(withoutAnswerVerdict) }
          : {};

      const ledgerSnap = ledgerRef ? await getDoc(ledgerRef) : null;

      const batch = writeBatch(db);
      batch.update(responseRef, {
        status: 'in-progress',
        submittedAt: null,
        score: null,
        completedAttempts: refundedAttempts,
        scoredOnSubmitAttempt: deleteField(),
        countedChoices: deleteField(),
        ...answersPatch,
        revealedAnswers: deleteField(),
        revealedRubricExamples: deleteField(),
        revealedExplanations: deleteField(),
        revealedRubrics: deleteField(),
        'resultsOverride.revealedAnswers': deleteField(),
        'resultsOverride.revealedRubricExamples': deleteField(),
        'resultsOverride.revealedExplanations': deleteField(),
        'resultsOverride.revealedRubrics': deleteField(),
        unlocked: true,
        unlockedAt: Date.now(),
        ...warningTakeBack(target, back),
        unlockKind: reopen ? 'reopen' : deleteField(),
        supportAction: teacherActionMark(reopen ? 'reopen' : 'unlock'),
        ...(clockRanOut
          ? { timeUp: deleteField(), attemptStartedAt: serverTimestamp() }
          : {}),
        lastWriteAt: serverTimestamp(),
      });
      batch.delete(quizGradeRef(sessionId, responseKey));
      if (ledgerRef && ledgerSnap?.exists()) {
        const ledgerCurrent =
          (ledgerSnap.data() as QuizAttemptLedger | undefined)
            ?.completedAttempts ?? 0;
        batch.update(ledgerRef, {
          completedAttempts: Math.max(0, ledgerCurrent - 1),
        });
      }
      await batch.commit();
    },
    [
      sessionId,
      responses,
      rawSession?.timeLimitMinutes,
      rawSession?.pauseSpans,
      rawSession?.pausedAt,
      rawSession?.periodAccess,
      rawSession?.studentAccess,
      rawSession?.studentAccessFrom,
    ]
  );
  const unlockStudentAttempt = useCallback(
    (responseKey: string, opts?: UnlockOpts) =>
      unlockOrReopen(responseKey, false, opts?.takeBackWarning),
    [unlockOrReopen]
  );
  const reopenStudentAttempt = useCallback(
    (responseKey: string) => unlockOrReopen(responseKey, true),
    [unlockOrReopen]
  );

  const submitForStudent = useCallback(
    async (responseKey: string) => {
      if (!sessionId) {
        throw new Error('No active session — cannot submit.');
      }
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      const questionIds = (session?.publicQuestions ?? []).map((q) => q.id);
      const completenessModel = session?.completenessModel;
      await runTransaction(db, async (tx) => {
        const snap = await tx.get(responseRef);
        if (!snap.exists()) {
          throw new Error(
            'Student response not found — they may have already been removed or rejoined.'
          );
        }
        const update = buildTeacherSubmitUpdate(
          snap.data() as QuizResponse,
          { questionIds, completenessModel },
          Date.now()
        );
        if (update)
          tx.update(responseRef, {
            ...update,
            supportAction: teacherActionMark('end'),
          });
      });
    },
    [sessionId, session?.publicQuestions, session?.completenessModel]
  );

  const unlockResultsForStudent = useCallback(
    async (responseKey: string) => {
      if (!sessionId) {
        throw new Error('No active session — cannot unlock results.');
      }
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      const snap = await getDoc(responseRef);
      if (!snap.exists()) {
        throw new Error(
          'Student response not found — they may have already been removed or rejoined.'
        );
      }
      const data = snap.data() as Partial<QuizResponse> | undefined;
      const prev = data?.resultsTabWarnings ?? 0;
      await updateDoc(responseRef, {
        resultsTabWarnings: Math.max(0, prev - 1),
        resultsLockedOut: false,
        resultsLockedOutAt: deleteField(),
      });
    },
    [sessionId]
  );

  const clearHandForStudent = useCallback(
    async (responseKey: string) => {
      if (!sessionId) {
        throw new Error('No active session — cannot clear hand.');
      }
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      await updateDoc(responseRef, { handRaisedAt: null });
    },
    [sessionId]
  );

  const allowAnyBrowserForStudent = useCallback(
    async (responseKey: string) => {
      if (!sessionId) {
        throw new Error('No active session — cannot allow any browser.');
      }
      await updateDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey
        ),
        { allowAnyBrowser: true, profileBlocked: null }
      );
    },
    [sessionId]
  );

  const revealAnswer = useCallback(
    async (questionId: string, correctAnswer: string) => {
      if (!sessionId || session?.status === 'ended') return;
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
      await updateDoc(sessionRef, {
        [`revealedAnswers.${questionId}`]: correctAnswer,
      });
    },
    [sessionId, session?.status]
  );

  const hideAnswer = useCallback(
    async (questionId: string) => {
      if (!sessionId) return;
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
      await updateDoc(sessionRef, {
        [`revealedAnswers.${questionId}`]: deleteField(),
      });
    },
    [sessionId]
  );

  const checkedSessionWrite = useCallback(
    async (
      seen: QuizSession,
      event: QuizSessionEvent
    ): Promise<QuizSessionWrite | null> => {
      if (!sessionId) return null;
      const sessionRef = doc(db, QUIZ_SESSIONS_COLLECTION, sessionId);
      return runTransaction(db, async (tx) => {
        const snap = await tx.get(sessionRef);
        const stored = snap.exists() ? (snap.data() as QuizSession) : undefined;
        const write = checkedQuizSessionWrite(seen, stored, event, Date.now());
        if (write) tx.update(sessionRef, write.patch);
        return write;
      });
    },
    [sessionId]
  );

  const advanceQuestion = useCallback(async () => {
    if (!sessionId || !session) return;
    if (!quizSessionWrite(session, { type: 'advance' }, Date.now())) return;
    const write = await checkedSessionWrite(session, { type: 'advance' });
    if (write?.finalize) await finalizeAllResponses();
  }, [sessionId, session, checkedSessionWrite, finalizeAllResponses]);

  const endQuizSession = useCallback(async () => {
    if (!sessionId) return;
    await updateDoc(
      doc(db, QUIZ_SESSIONS_COLLECTION, sessionId),
      endQuizPatch(Date.now())
    );
    await finalizeAllResponses();
  }, [sessionId, finalizeAllResponses]);

  useEffect(() => {
    if (!sessionId || !session) return;
    const write = quizSessionWrite(
      session,
      { type: 'everyoneAnswered' },
      Date.now()
    );
    const currentQId =
      session.publicQuestions[session.currentQuestionIndex]?.id;
    if (!write || !currentQId) return;
    if (!everyoneAnsweredQuestion(responses, currentQId)) return;
    let retry: ReturnType<typeof setTimeout> | undefined;
    checkedSessionWrite(session, { type: 'everyoneAnswered' }).catch((err) => {
      console.error('[AutoProgress] update failed:', err);
      retry = setTimeout(() => setAutoRetry((n) => n + 1), 2000);
    });
    return () => clearTimeout(retry);
  }, [responses, session, sessionId, checkedSessionWrite, autoRetry]);

  useEffect(() => {
    if (!sessionId || !session?.autoProgressAt) return;

    const timer = setInterval(() => {
      if (Date.now() >= (session.autoProgressAt ?? 0)) {
        if (advancingRef.current) return;
        advancingRef.current = true;
        advanceQuestion()
          .then(() => clearInterval(timer))
          .catch((err) => console.error('[AutoProgress] advance failed:', err))
          .finally(() => {
            advancingRef.current = false;
          });
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [session?.autoProgressAt, sessionId, advanceQuestion]);

  return {
    session,
    responses,
    responsesLoaded: state.responsesLoaded,
    loading: loading || (inContent && !contentLoaded),
    advanceQuestion,
    endQuizSession,
    removeStudent,
    unlockStudentAttempt,
    reopenStudentAttempt,
    submitForStudent,
    unlockResultsForStudent,
    clearHandForStudent,
    allowAnyBrowserForStudent,
    revealAnswer,
    hideAnswer,
  };
};

export interface UseQuizSessionStudentResult {
  session: QuizSession | null;
  myResponse: QuizResponse | null;
  loading: boolean;
  error: string | null;
  waitingForStart: boolean;
  markedAbsent: { title: string } | null;
  sessionIdRef: MutableRefObject<string | null>;
  lookupSession: (
    code: string,
    teacherUid?: string
  ) => Promise<{
    periodNames: string[];
    classIds: string[];
    sessionId: string;
    anonymousJoinBlocked: boolean;
    staffAudience: boolean;
  } | null>;
  joinQuizSession: (
    code: string,
    pin?: string,
    classPeriod?: string,
    teacherUid?: string
  ) => Promise<string>;
  subscribeForReview: (code: string, teacherUid?: string) => Promise<void>;
  previewResponse: (sessionId: string, responseKey: string) => void;
  submitAnswer: (
    questionId: string,
    answer: string,
    speedBonus?: number,
    opts?: {
      isDraft?: boolean;
      timedOutUnderMinimum?: boolean;
      timedOut?: boolean;
      locale?: string;
      liveRevisit?: boolean;
      dictated?: boolean;
    }
  ) => Promise<void>;
  commitRecordingTake: (
    input: CommitRecordingTakeInput
  ) => Promise<number | null>;
  setArtifactUploadState: (
    questionId: string,
    artifactId: string,
    uploadState: ArtifactUploadState
  ) => Promise<boolean>;
  markUnresponded: (
    questionId: string,
    reason: UnrespondedReason
  ) => Promise<void>;
  acknowledgeRecordingNotice: (at: number) => Promise<void>;
  completeQuiz: (opts?: { timeUp?: boolean }) => Promise<void>;
  reportTabSwitch: () => Promise<number>;
  saveTabExits: (exits: TabExit[]) => Promise<void>;
  reportLivePosition: (state: QuizLiveState) => Promise<void>;
  saveInputSignals: (
    attempt: number,
    counts: Record<string, InputSignalCounts>
  ) => Promise<void>;
  setHandRaised: (raised: boolean) => Promise<void>;
  setProfileBlocked: (blocked: boolean) => Promise<void>;
  startAttemptClock: () => Promise<void>;
  submitPart: (part: number, held: boolean) => Promise<void>;
  resumePart: () => Promise<void>;
  recordStimulusPlay: (playKey: string) => Promise<void>;
  reportStimulusError: (stimulusId: string) => Promise<void>;
  setServedQuestionIds: (ids: string[] | null) => void;
  drawBankQuestions: () => Promise<string[]>;
  warningCount: number;
  periodKeys: string[];
  contentPending: boolean;
}

export const useQuizSessionStudent = (): UseQuizSessionStudentResult => {
  const [session, setSession] = useState<QuizSession | null>(null);
  const [myResponse, setMyResponse] = useState<QuizResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [waitingForStart, setWaitingForStart] = useState(false);
  const stopStartWaitRef = useRef<(() => void) | null>(null);
  useEffect(() => () => stopStartWaitRef.current?.(), []);
  const { markedAbsent, waitWhileAbsent } = useAbsentHold(
    QUIZ_SESSIONS_COLLECTION
  );
  const sessionIdRef = useRef<string | null>(null);
  const responseKeyRef = useRef<string | null>(null);
  const quizIdRef = useRef<string | null>(null);
  const teacherUidRef = useRef<string | null>(null);
  const sessionDistrictRef = useRef<{ orgId?: string }>({});
  const isAnonymousRef = useRef<boolean | null>(null);
  const myResponseRef = useRef<QuizResponse | null>(null);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  myResponseRef.current = myResponse;
  const committedAnswersRef = useRef<CommittedAnswers | null>(null);
  const inFlightDraftsRef = useRef<Set<Promise<unknown>>>(new Set());
  const inFlightTxRef = useRef<Set<Promise<unknown>>>(new Set());
  const runAnswersTx = useCallback(
    <T>(
      commit: { written: CommittedAnswers | null },
      run: () => Promise<T>
    ): Promise<T> => {
      const op = (async () => {
        await settleDraftsWithin(inFlightDraftsRef.current, DRAFT_SETTLE_MS);
        const result = await run();
        const written = commit.written;
        if (
          written &&
          !isWriteAtAfter(
            myResponseRef.current?.lastWriteAt,
            written.baseWriteAt
          )
        ) {
          committedAnswersRef.current = written;
        }
        return result;
      })();
      inFlightTxRef.current.add(op);
      return op.finally(() => inFlightTxRef.current.delete(op));
    },
    []
  );

  const mediaResponseEnabledRef = useRef(false);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  mediaResponseEnabledRef.current = session?.mediaResponseEnabled === true;
  const paperWrittenIdsRef = useRef<readonly string[]>([]);
  // eslint-disable-next-line react-hooks/refs -- latest-value ref, read only in handlers/effects
  paperWrittenIdsRef.current = session?.paperWrittenQuestionIds ?? [];
  const isPaperAnswered = useCallback(
    (existing: QuizResponse, questionId: string) =>
      !!existing.answers?.some(
        (a) => a.questionId === questionId && a.paperScanId
      ) ||
      (!!existing.paperWrittenBatchId &&
        paperWrittenIdsRef.current.includes(questionId)),
    []
  );

  const lastHistorySnapshotAtRef = useRef<Map<string, number>>(new Map());

  const servedQuestionIdsRef = useRef<string[] | null | undefined>(undefined);
  const dictatedSentRef = useRef<Set<string>>(new Set());
  const setServedQuestionIds = useCallback((ids: string[] | null) => {
    servedQuestionIdsRef.current = ids && ids.length > 0 ? ids : null;
  }, []);

  const drawBankQuestions = useCallback(async (): Promise<string[]> => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) throw new Error('Not joined');
    if (studentPreviewBlocksWrite()) throw new Error('View-only');
    const res = await httpsCallable<
      { sessionId: string; responseKey: string },
      { servedQuestionIds: string[] }
    >(
      functions,
      'drawQuizBankQuestionsV1'
    )({ sessionId, responseKey });
    const ids = res.data.servedQuestionIds;
    if (ids.length > 0) servedQuestionIdsRef.current = ids;
    return ids;
  }, []);

  const [warningCount, setWarningCount] = useState(0);
  const warningCountRef = useRef(0);

  useEffect(() => {
    if (myResponse?.tabSwitchWarnings !== undefined) {
      const serverCount = myResponse.tabSwitchWarnings ?? 0;
      const next = Math.max(warningCountRef.current, serverCount);
      warningCountRef.current = next;
      setWarningCount(next);
    }
  }, [myResponse?.tabSwitchWarnings]);

  const [sessionIdState, setSessionIdState] = useState<string | null>(null);
  const [periodKeys, setPeriodKeys] = useState<string[]>([]);

  useEffect(() => {
    if (!sessionIdState) return;
    return onSnapshot(
      doc(db, QUIZ_SESSIONS_COLLECTION, sessionIdState),
      (snap) => {
        setSession(
          normalizeQuizSession(
            snap.exists() ? (snap.data() as QuizSession) : null
          )
        );
        setError(null);
      },
      (err) => {
        const code = (err as { code?: string }).code;
        const path = `${QUIZ_SESSIONS_COLLECTION}/${sessionIdState}`;
        console.error(
          `[useQuizSessionStudent] session listener error at ${path} (code=${code ?? 'unknown'}):`,
          err
        );
        setError(
          code === 'permission-denied'
            ? "You don't have access to this quiz session."
            : 'Lost connection to the quiz. Please refresh.'
        );
      }
    );
  }, [sessionIdState]);

  const [responseKeyState, setResponseKeyState] = useState<string | null>(null);

  useEffect(() => {
    if (!sessionIdState || !responseKeyState) return;
    committedAnswersRef.current = null;
    return onSnapshot(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionIdState,
        RESPONSES_COLLECTION,
        responseKeyState
      ),
      (snap) => {
        const committed = committedAnswersRef.current;
        if (
          committed &&
          snap.metadata?.hasPendingWrites !== true &&
          (!snap.exists() ||
            isWriteAtAfter(snap.data()?.lastWriteAt, committed.baseWriteAt))
        ) {
          committedAnswersRef.current = null;
        }
        setMyResponse(
          snap.exists()
            ? { ...(snap.data() as QuizResponse), _responseKey: snap.id }
            : null
        );
        setError(null);
      },
      (err) => {
        const code = (err as { code?: string }).code;
        const path = `${QUIZ_SESSIONS_COLLECTION}/${sessionIdState}/${RESPONSES_COLLECTION}/${responseKeyState}`;
        console.error(
          `[useQuizSessionStudent] response listener error at ${path} (code=${code ?? 'unknown'}):`,
          err
        );
        if (code === 'permission-denied') setMyResponse(null);
        setError(
          code === 'permission-denied'
            ? 'Lost permission to read your answers. Ask your teacher.'
            : 'Lost connection to the quiz. Please refresh.'
        );
      }
    );
  }, [sessionIdState, responseKeyState]);

  const [content, setContent] = useState<QuizSessionContent | null>(null);
  const [contentRetry, setContentRetry] = useState(0);
  const inContent = session?.questionsInContent === true;
  const gateSignature = inContent
    ? JSON.stringify([
        periodKeys.map((k) => session?.periodAccess?.[k] ?? null),
        auth.currentUser
          ? (session?.studentAccess?.[auth.currentUser.uid] ?? null)
          : null,
        auth.currentUser
          ? (session?.studentAccessFrom?.[auth.currentUser.uid] ?? null)
          : null,
      ])
    : '';
  useEffect(() => {
    if (!inContent || !session) return;
    const now = getServerNow();
    const nextOpen = nextScheduledOpen(
      session,
      periodKeys,
      now,
      auth.currentUser?.uid
    );
    if (nextOpen == null) return;
    const id = setTimeout(
      () => setContentRetry((n) => n + 1),
      Math.max(0, nextOpen - now) + 1000
    );
    return () => clearTimeout(id);
  }, [inContent, session, periodKeys]);
  useEffect(() => {
    if (!inContent || !sessionIdState || !responseKeyState) return;
    return onSnapshot(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionIdState,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_CONTENT_DOC
      ),
      (snap) => {
        if (snap.exists()) setContent(snap.data() as QuizSessionContent);
      },
      (err) => {
        if ((err as { code?: string }).code !== 'permission-denied') {
          console.error('[useQuizSessionStudent] content listener error:', err);
        }
      }
    );
    // gateSignature and contentRetry re-run a denied read.
  }, [
    inContent,
    sessionIdState,
    responseKeyState,
    gateSignature,
    contentRetry,
  ]);
  const [readAloudPaths, setReadAloudPaths] =
    useState<Partial<QuizReadAloudManifest> | null>(null);
  const hasReadAloud = inContent && !!session?.readAloud;
  useEffect(() => {
    if (!hasReadAloud || !sessionIdState || !responseKeyState) return;
    return onSnapshot(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionIdState,
        QUIZ_CONTENT_COLLECTION,
        QUIZ_READ_ALOUD_DOC
      ),
      (snap) => setReadAloudPaths(snap.exists() ? snap.data() : null),
      (err) => {
        if ((err as { code?: string }).code !== 'permission-denied') {
          console.error(
            '[useQuizSessionStudent] read-aloud listener error:',
            err
          );
        }
      }
    );
  }, [
    hasReadAloud,
    sessionIdState,
    responseKeyState,
    gateSignature,
    contentRetry,
  ]);
  const [boardNames, setBoardNames] = useState<{
    sessionId: string;
    names: LeaderboardNames;
  } | null>(null);
  const hasLiveBoard = !!session?.liveLeaderboard;
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!hasLiveBoard || !sessionIdState || !responseKeyState || !uid) return;
    let cancelled = false;
    let unsubscribe: (() => void) | null = null;
    const seated = studentPreviewBlocksWrite()
      ? Promise.resolve()
      : setDoc(seatRef(sessionIdState, uid), {
          responseKey: responseKeyState,
        }).catch((err: unknown) => {
          console.warn('[useQuizSessionStudent] seat write failed:', err);
        });
    void seated.then(() => {
      if (cancelled) return;
      unsubscribe = onSnapshot(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionIdState,
          LIVE_LEADERBOARD_COLLECTION,
          LIVE_LEADERBOARD_DOC
        ),
        (snap) =>
          setBoardNames({
            sessionId: sessionIdState,
            names: readLeaderboardNames(snap.data()),
          }),
        (err) => {
          if ((err as { code?: string }).code !== 'permission-denied') {
            console.error(
              '[useQuizSessionStudent] leaderboard names error:',
              err
            );
          }
        }
      );
    });
    return () => {
      cancelled = true;
      unsubscribe?.();
    };
  }, [hasLiveBoard, sessionIdState, responseKeyState]);
  const names =
    boardNames && boardNames.sessionId === sessionIdState
      ? boardNames.names
      : null;
  const myCalcKey = myResponse?._responseKey
    ? calcAttemptKey(myResponse._responseKey, myResponse)
    : undefined;
  const mergedSession = useMemo(() => {
    const content_ = mergeQuizSessionContent(session, content, readAloudPaths);
    const merged =
      content_ &&
      myCalcKey &&
      content_.publicQuestions?.some((q) => q.calcVariables?.length)
        ? {
            ...content_,
            publicQuestions: content_.publicQuestions.map((q) =>
              fillCalcPublicQuestion(q, myCalcKey)
            ),
          }
        : content_;
    return merged?.liveLeaderboard && names
      ? {
          ...merged,
          liveLeaderboard: withLeaderboardNames(merged.liveLeaderboard, names),
        }
      : merged;
  }, [session, content, readAloudPaths, names, myCalcKey]);

  const lookupSession = useCallback(
    async (
      code: string,
      teacherUid?: string
    ): Promise<{
      periodNames: string[];
      classIds: string[];
      sessionId: string;
      anonymousJoinBlocked: boolean;
      staffAudience: boolean;
    } | null> => {
      try {
        const normCode = normalizeQuizCode(code);
        if (!normCode) return null;
        setError(null);
        const matches = await findQuizSessionsByCode(normCode, teacherUid);
        if (matches.length === 0) return null;
        const joinable = matches.filter((m) => acceptsStudents('quiz', m.data));
        if (joinable.length === 0) return null;
        joinable.sort(
          (a, b) => (b.data.startedAt ?? 0) - (a.data.startedAt ?? 0)
        );
        const sessionData = joinable[0].data;
        const sessionId = joinable[0].id;
        return {
          periodNames: resolvePeriodNames(sessionData),
          classIds: Array.isArray(sessionData.classIds)
            ? sessionData.classIds
            : [],
          sessionId,
          anonymousJoinBlocked: isAnonymousJoinBlocked(sessionData),
          staffAudience: isStaffAudience(sessionData),
        };
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not look up quiz. Please check the code and try again.';
        setError(msg);
        throw err;
      }
    },
    []
  );

  const claimRejoinRef = useRef(false);
  const joinAgainRef = useRef<
    | ((
        code: string,
        pin?: string,
        classPeriod?: string,
        teacherUid?: string
      ) => Promise<string>)
    | null
  >(null);
  const joinQuizSession = useCallback(
    async (
      code: string,
      pin?: string,
      classPeriod?: string,
      teacherUid?: string
    ): Promise<string> => {
      if (studentPreviewBlocksWrite()) throw new Error('View-only');
      setLoading(true);
      setError(null);
      lastHistorySnapshotAtRef.current.clear();
      committedAnswersRef.current = null;
      try {
        const normCode = normalizeQuizCode(code);
        if (!normCode) throw new Error('Invalid code');

        if (!auth.currentUser) {
          await signInAnonymously(auth);
        }
        let currentUser = auth.currentUser;
        if (!currentUser)
          throw new Error('Anonymous auth failed — no current user.');
        let studentUid = currentUser.uid;
        let isAnonymous = currentUser.isAnonymous;

        const sanitizedPin = (pin ?? '').trim().substring(0, 10);
        if (isAnonymous && !sanitizedPin) {
          throw new Error('PIN is required');
        }

        const matches = await findQuizSessionsByCode(
          normCode,
          teacherUid
        ).catch((err: unknown) =>
          logQuizJoinFirestoreError('lookup-sessions', err, {
            codeNorm: normCode,
            studentUid,
            isAnonymous,
          })
        );
        if (matches.length === 0)
          throw new Error('No active quiz found with that code.');

        const joinable = matches.filter((m) => acceptsStudents('quiz', m.data));
        if (joinable.length === 0) {
          throw new SessionEndedError();
        }
        joinable.sort(
          (a, b) => (b.data.startedAt ?? 0) - (a.data.startedAt ?? 0)
        );
        const sessionDoc = joinable[0];
        const sessionData = sessionDoc.data;

        if (!isAnonymous) {
          const user = await dropPinLoginFromOtherSession(auth, sessionDoc.id);
          if (user && user !== currentUser) {
            currentUser = user;
            studentUid = user.uid;
            isAnonymous = user.isAnonymous;
            if (isAnonymous && !sanitizedPin)
              throw new Error('PIN is required');
          }
        }

        if (isAnonymous && isAnonymousJoinBlocked(sessionData)) {
          throw new Error(ANONYMOUS_JOIN_BLOCKED_MESSAGE);
        }

        const sessionHasRosters =
          Array.isArray(sessionData.rosterIds) &&
          sessionData.rosterIds.length > 0;
        let pinProven = false;
        if (
          isAnonymous &&
          sanitizedPin &&
          sessionHasRosters &&
          !claimRejoinRef.current
        ) {
          try {
            const callable = httpsCallable<
              {
                kind: 'quiz';
                code: string;
                sessionId: string;
                pin: string;
                period?: string;
              },
              { matched: boolean; customToken?: string; reason?: string }
            >(functions, 'pinLoginV1');
            const callBridge = () =>
              callable({
                kind: 'quiz',
                code: normCode,
                sessionId: sessionDoc.id,
                pin: sanitizedPin,
                period: classPeriod,
              });
            let res;
            try {
              res = await callBridge();
            } catch (err) {
              const code = getErrorCode(err);
              const transient =
                code === 'unavailable' ||
                code === 'deadline-exceeded' ||
                code === 'internal' ||
                code === 'aborted';
              if (!transient) throw err;
              console.warn(
                '[useQuizSession] pinLoginV1 bridge transient failure — retrying:',
                { code }
              );
              await new Promise((r) => setTimeout(r, 300));
              res = await callBridge();
            }
            if (res.data.matched && res.data.customToken) {
              await signInWithCustomToken(auth, res.data.customToken);
              if (auth.currentUser) markPinLoginInThisTab(auth.currentUser.uid);
              pinProven = true;
              const refreshed = auth.currentUser;
              if (refreshed) {
                currentUser = refreshed;
                studentUid = refreshed.uid;
                isAnonymous = refreshed.isAnonymous;
              }
            } else {
              console.warn('[useQuizSession] pinLoginV1 bridge no-match:', {
                reason: res.data.reason ?? 'unknown',
                hasRoster: sessionHasRosters,
                classPeriod,
              });
            }
          } catch (err) {
            const code = getErrorCode(err);
            const expected = code === 'not-found' || code === 'unavailable';
            if (expected) {
              console.warn('[useQuizSession] pinLoginV1 bridge fell through:', {
                code,
                err,
              });
            } else {
              console.error(
                '[useQuizSession] pinLoginV1 bridge unexpected failure — falling back to anonymous PIN flow:',
                err
              );
            }
          }
        }

        if (!isAnonymous) {
          const claims = (
            await Promise.resolve()
              .then(() => currentUser?.getIdTokenResult())
              .catch(() => null)
          )?.claims;
          if (
            claims?.studentRole === true &&
            !sharesClass(sessionData.classIds, claims.classIds)
          ) {
            throw new Error(NOT_IN_CLASS_MESSAGE);
          }
        }

        const deterministicKey = computeQuizResponseKey(
          studentUid,
          isAnonymous,
          sanitizedPin,
          classPeriod
        );
        const { key: responseKey, snap: existingSnap } =
          await findExistingResponseDoc(
            sessionDoc.id,
            studentUid,
            isAnonymous,
            deterministicKey,
            computeResponseKey(
              studentUid,
              isAnonymous,
              sanitizedPin,
              classPeriod
            )
          );

        if (
          !existingSnap?.exists() &&
          (await waitWhileAbsent(
            sessionData,
            sessionDoc.id,
            studentUid,
            sessionData.quizTitle ?? ''
          )) &&
          joinAgainRef.current
        )
          return await joinAgainRef.current(code, pin, classPeriod, teacherUid);

        sessionIdRef.current = sessionDoc.id;
        responseKeyRef.current = responseKey;
        quizIdRef.current = sessionData.quizId ?? null;
        teacherUidRef.current = sessionData.teacherUid ?? null;
        sessionDistrictRef.current = districtOf(sessionData);
        isAnonymousRef.current = isAnonymous;
        warningCountRef.current = 0;
        setWarningCount(0);

        const responseRef = doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionDoc.id,
          RESPONSES_COLLECTION,
          responseKey
        );

        let ledgerCompleted = 0;
        if (!isAnonymous) {
          const ledgerRef = doc(
            db,
            QUIZ_ATTEMPT_LEDGER_COLLECTION,
            quizLedgerKey(sessionDoc.id, studentUid)
          );
          const ledgerSnap = await getDoc(ledgerRef).catch((err: unknown) => {
            if (getErrorCode(err) === 'permission-denied') {
              console.warn(
                '[useQuizSession] permission-denied reading ledger; treating as 0',
                { quizId: sessionData.quizId, studentUid, err }
              );
              return null;
            }
            throw err;
          });
          if (ledgerSnap?.exists()) {
            const ledger = ledgerSnap.data() as QuizAttemptLedger;
            ledgerCompleted = ledger.completedAttempts ?? 0;
          }
        }

        const limit = sessionData.attemptLimit ?? null;
        const hasTimeLimit =
          sessionData.sessionMode === 'student' &&
          clampQuizTimeLimitMinutes(sessionData.timeLimitMinutes) != null;
        if (existingSnap?.exists()) {
          const existing = existingSnap.data() as QuizResponse;
          if (existing.status === 'completed' && existing.unlocked) {
            await updateDoc(responseRef, {
              status: 'in-progress',
              submittedAt: null,
              score: null,
              lastWriteAt: serverTimestamp(),
              ...(classPeriod && existing.classPeriod !== classPeriod
                ? { classPeriod }
                : {}),
            }).catch((err: unknown) =>
              logQuizJoinFirestoreError('update-resume-unlocked', err, {
                sessionId: sessionDoc.id,
                responseKey,
                studentUid,
                existingStudentUid: existing.studentUid,
                isAnonymous,
                hasPin: !!sanitizedPin,
                hasClassPeriod: !!classPeriod,
              })
            );
          } else if (existing.status === 'completed') {
            const completed = Math.max(
              (existing.completedAttempts ?? 0) +
                (existing.discardedAttempts ?? 0),
              ledgerCompleted,
              1
            );
            if (limit !== null && completed >= limit) {
              throw new AttemptLimitReachedError();
            }
            if (
              Array.isArray(sessionData.bankSlots) &&
              sessionData.bankSlots.length > 0
            ) {
              servedQuestionIdsRef.current = undefined;
            }
            await updateDoc(responseRef, {
              status: 'joined',
              answers: [],
              score: null,
              submittedAt: null,
              preSyncVersion: 0,
              ...(hasTimeLimit ? { attemptStartedAt: serverTimestamp() } : {}),
              ...(existing.timeUp ? { timeUp: deleteField() } : {}),
              ...(existing.partsDone != null
                ? { partsDone: deleteField() }
                : {}),
              ...(existing.partHeld != null ? { partHeld: deleteField() } : {}),
              ...retakeKeyStrip(existing),
              ...(Array.isArray(sessionData.bankSlots) &&
              sessionData.bankSlots.length > 0
                ? { servedQuestionIds: deleteField() }
                : {}),
              lastWriteAt: serverTimestamp(),
              ...(classPeriod && existing.classPeriod !== classPeriod
                ? { classPeriod }
                : {}),
            }).catch((err: unknown) =>
              logQuizJoinFirestoreError('update-reset-completed', err, {
                sessionId: sessionDoc.id,
                responseKey,
                studentUid,
                existingStudentUid: existing.studentUid,
                isAnonymous,
                hasPin: !!sanitizedPin,
                hasClassPeriod: !!classPeriod,
              })
            );
            dictatedSentRef.current.clear();
            if ((existing.dictated ?? []).length > 0) {
              void updateDoc(responseRef, { dictated: [] }).catch(
                (err: unknown) =>
                  console.error(
                    '[useQuizSession] dictated marker reset failed:',
                    err
                  )
              );
            }
          } else if (
            (classPeriod && existing.classPeriod !== classPeriod) ||
            needsAttemptClock(sessionData, existing)
          ) {
            await updateDoc(responseRef, {
              ...(classPeriod && existing.classPeriod !== classPeriod
                ? { classPeriod, lastWriteAt: serverTimestamp() }
                : {}),
              ...(needsAttemptClock(sessionData, existing)
                ? { attemptStartedAt: serverTimestamp() }
                : {}),
            }).catch((err: unknown) =>
              logQuizJoinFirestoreError('update-backfill-period', err, {
                sessionId: sessionDoc.id,
                responseKey,
                studentUid,
                existingStudentUid: existing.studentUid,
                isAnonymous,
              })
            );
          }
        } else if (limit !== null && ledgerCompleted >= limit) {
          throw new AttemptLimitReachedError();
        }

        if (needsQuizPassword(sessionData, studentUid)) {
          throw new QuizPasswordRequiredError(sessionDoc.id);
        }

        let periodKey: string | null = null;
        if (hasPeriodAccess(sessionData)) {
          if (isAnonymous && sessionData.accessMode === 'assessment') {
            throw new Error(
              'This quiz needs your school sign-in. Ask your teacher to help you join.'
            );
          }
          const existingClassId = existingSnap?.exists()
            ? (existingSnap.data() as QuizResponse).classId
            : undefined;
          let keys: string[] = [];
          if (existingClassId && existingClassId in sessionData.periodAccess) {
            keys = [existingClassId];
          } else {
            let claims: string[] = [];
            if (!isAnonymous) {
              const tokenResult = await currentUser
                .getIdTokenResult()
                .catch(() => null);
              const raw = tokenResult?.claims?.classIds;
              if (Array.isArray(raw)) {
                claims = raw.filter((c): c is string => typeof c === 'string');
              }
            }
            keys = studentPeriodKeys(sessionData, claims, classPeriod);
          }
          periodKey = pickPeriodKey(sessionData, keys, getServerNow());
          if (!periodKey) {
            throw new Error(
              "You're not in a class this quiz was assigned to. Ask your teacher."
            );
          }
          setPeriodKeys(keys);
        } else {
          setPeriodKeys([]);
        }
        setContent(null);

        let resolvedClassId: string | undefined;
        let resolvedPeriodName: string | undefined;
        if (periodKey) {
          resolvedClassId = periodKey;
          resolvedPeriodName = sessionData.periodAccess?.[periodKey]?.label;
        } else if (!isAnonymous && !classPeriod) {
          try {
            const tokenResult = await currentUser.getIdTokenResult();
            const claimClassIds = tokenResult.claims?.classIds;
            if (Array.isArray(claimClassIds)) {
              const studentClaimSet = new Set(
                claimClassIds.filter(
                  (c): c is string => typeof c === 'string' && c.length > 0
                )
              );
              const sessionClassIds = Array.isArray(sessionData.classIds)
                ? sessionData.classIds.filter(
                    (c): c is string => typeof c === 'string' && c.length > 0
                  )
                : [];
              const matches = sessionClassIds.filter((c) =>
                studentClaimSet.has(c)
              );
              const rosterMatches = matches.filter(
                (c) => !c.startsWith('schoology:')
              );
              const preferred =
                rosterMatches.length === 1 ? rosterMatches : matches;
              if (preferred.length === 1) {
                resolvedClassId = preferred[0];
                const periodFromSession =
                  sessionData.classPeriodByClassId?.[resolvedClassId];
                if (
                  typeof periodFromSession === 'string' &&
                  periodFromSession.length > 0
                ) {
                  resolvedPeriodName = periodFromSession;
                }
              }
            }
          } catch (claimErr) {
            console.warn(
              '[useQuizSession] Failed to read SSO classIds claim:',
              claimErr
            );
          }
        }

        if (!existingSnap?.exists()) {
          const finalClassPeriod = classPeriod ?? resolvedPeriodName;
          const staffIdentity = isStaffAudience(sessionData)
            ? await readStaffIdentity(currentUser)
            : null;
          const newResponse: Omit<
            QuizResponse,
            'lastWriteAt' | 'attemptStartedAt'
          > & {
            lastWriteAt: FieldValue;
            attemptStartedAt?: FieldValue;
          } = {
            studentUid,
            joinedAt: getServerNow(),
            lastWriteAt: serverTimestamp(),
            status: 'joined',
            answers: [],
            score: null,
            submittedAt: null,
            completedAttempts: 0,
            preSyncVersion: 0,
            ...(hasTimeLimit ? { attemptStartedAt: serverTimestamp() } : {}),
            ...(sanitizedPin && (isAnonymous || pinProven)
              ? { pin: sanitizedPin }
              : {}),
            ...(finalClassPeriod ? { classPeriod: finalClassPeriod } : {}),
            ...(resolvedClassId ? { classId: resolvedClassId } : {}),
            ...staffResponseFields(staffIdentity),
          };
          const create = () => {
            const row = { ...newResponse, joinedAt: getServerNow() };
            return periodKey
              ? writeBatch(db)
                  .set(responseRef, row)
                  .set(seatRef(sessionDoc.id, studentUid), { responseKey })
                  .commit()
              : setDoc(responseRef, row);
          };
          const canClaim =
            isAnonymous &&
            !claimRejoinRef.current &&
            responseKey.startsWith('pin-') &&
            (sessionData.paperWrittenQuestionIds?.length ?? 0) > 0;
          let claimed = false;
          let held = false;
          await retryWithFreshClock(studentUid, create).catch(
            async (err: unknown) => {
              if (
                !isAnonymous &&
                getErrorCode(err) === 'permission-denied' &&
                (await isWaitingForStart(sessionDoc.id))
              ) {
                held = true;
                return;
              }
              if (
                canClaim &&
                getErrorCode(err) === 'permission-denied' &&
                (await claimScannedResponse(
                  sessionDoc.id,
                  sanitizedPin,
                  classPeriod,
                  periodKey
                ))
              ) {
                claimed = true;
                return;
              }
              logQuizJoinFirestoreError('create-response', err, {
                sessionId: sessionDoc.id,
                responseKey,
                studentUid,
                isAnonymous,
                hasPin: !!sanitizedPin,
                hasClassPeriod: !!finalClassPeriod,
                hasResolvedClassId: !!resolvedClassId,
                sessionClassIds: Array.isArray(sessionData.classIds)
                  ? sessionData.classIds
                  : undefined,
                sessionClassId: sessionData.classId,
                sessionTeacherUid: sessionData.teacherUid,
                sessionStatus: sessionData.status,
              });
            }
          );
          if (held) {
            const wait = untilStarted(
              studentUid,
              sessionDoc.id,
              Array.isArray(sessionData.classIds) ? sessionData.classIds : []
            );
            stopStartWaitRef.current = wait.stop;
            setWaitingForStart(true);
            try {
              await wait.done;
              await retryWithFreshClock(studentUid, create);
            } finally {
              stopStartWaitRef.current = null;
              setWaitingForStart(false);
            }
          }
          if (claimed && joinAgainRef.current) {
            claimRejoinRef.current = true;
            try {
              return await joinAgainRef.current(
                code,
                pin,
                classPeriod,
                teacherUid
              );
            } finally {
              claimRejoinRef.current = false;
            }
          }
        } else if (resolvedPeriodName) {
          const existing = existingSnap.data() as QuizResponse;
          if (existing.classPeriod !== resolvedPeriodName) {
            await updateDoc(responseRef, {
              classPeriod: resolvedPeriodName,
              lastWriteAt: serverTimestamp(),
            }).catch((err: unknown) =>
              logQuizJoinFirestoreError('update-backfill-class-period', err, {
                sessionId: sessionDoc.id,
                responseKey,
                studentUid,
                existingClassId: existing.classId,
                existingClassPeriod: existing.classPeriod,
                resolvedClassId,
                resolvedPeriodName,
                isAnonymous,
              })
            );
          }
        }

        if (periodKey && existingSnap?.exists()) {
          await setDoc(seatRef(sessionDoc.id, studentUid), {
            responseKey,
          }).catch((err: unknown) =>
            logQuizJoinFirestoreError('seat', err, {
              sessionId: sessionDoc.id,
              responseKey,
              studentUid,
              isAnonymous,
            })
          );
        }

        setSessionIdState(sessionDoc.id);
        setResponseKeyState(responseKey);
        if (periodKey) setContentRetry((n) => n + 1);
        setSession(normalizeQuizSession(sessionData));
        return sessionDoc.id;
      } catch (err) {
        if (err instanceof QuizPasswordRequiredError) throw err;
        let msg: string;
        if (
          getErrorCode(err) === 'permission-denied' &&
          auth.currentUser?.isAnonymous
        ) {
          msg =
            "It looks like you're already in this quiz on another tab or device. Close any other tabs you have this quiz open in and try again. If you're still stuck, ask your teacher to release your attempt.";
        } else if (getErrorCode(err) === 'permission-denied') {
          msg =
            "You can't join this quiz right now. Ask your teacher for help.";
        } else if (err instanceof Error) {
          msg = err.message;
        } else {
          msg = 'Failed to join quiz';
        }
        setError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    [waitWhileAbsent]
  );
  useLayoutEffect(() => {
    joinAgainRef.current = joinQuizSession;
  }, [joinQuizSession]);

  const submitAnswer = useCallback(
    async (
      questionId: string,
      answer: string,
      speedBonus?: number,
      opts?: {
        isDraft?: boolean;
        timedOutUnderMinimum?: boolean;
        timedOut?: boolean;
        locale?: string;
        liveRevisit?: boolean;
        dictated?: boolean;
      }
    ) => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      const isDraft = opts?.isDraft === true;

      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );

      const dictatedKey = `${sessionId}/${responseKey}/${questionId}`;
      if (
        opts?.dictated === true &&
        !dictatedSentRef.current.has(dictatedKey) &&
        myResponseRef.current != null &&
        !isAnswerLocked(myResponseRef.current) &&
        !(myResponseRef.current.dictated ?? []).includes(questionId)
      ) {
        dictatedSentRef.current.add(dictatedKey);
        void updateDoc(responseRef, {
          dictated: arrayUnion(questionId),
        }).catch((err: unknown) => {
          dictatedSentRef.current.delete(dictatedKey);
          console.error('[useQuizSession] dictated marker write failed:', err);
        });
      }

      type WriteResult =
        | {
            skip: true;
            snapshot: { priorEntry: QuizResponseAnswer; now: number } | null;
          }
        | {
            skip: false;
            snapshot: { priorEntry: QuizResponseAnswer; now: number } | null;
            patch: Record<string, unknown>;
          };
      const computeWrite = (existing: QuizResponse): WriteResult => {
        if (isAnswerLocked(existing)) return { skip: true, snapshot: null };
        const existingAnswers = existing.answers ?? [];

        const priorEntry = existingAnswers.find(
          (a) => a.questionId === questionId
        );
        if (isPaperAnswered(existing, questionId)) {
          return { skip: true, snapshot: null };
        }
        if (priorEntry?.timedOut === true) {
          return { skip: true, snapshot: null };
        }

        if (isUnsafeBlankDraft(answer, isDraft, priorEntry)) {
          return { skip: true, snapshot: null };
        }

        const now = Date.now();
        const lastAt = lastHistorySnapshotAtRef.current.get(questionId) ?? 0;
        const snapshot =
          priorEntry &&
          shouldSnapshotHistory(priorEntry, answer, isDraft, lastAt, now)
            ? { priorEntry, now }
            : null;

        const keepSubmitted = isUnsafeStatusDowngrade(isDraft, priorEntry);
        const blankPrior = priorEntry?.answer === '' && answer !== '';
        if (
          keepSubmitted &&
          !(blankPrior && opts?.liveRevisit !== true) &&
          (opts?.liveRevisit !== true || priorEntry?.answer === answer)
        ) {
          return { skip: true, snapshot };
        }

        const newAnswer: QuizResponseAnswer = {
          ...priorEntry,
          questionId,
          answer,
          answeredAt: Date.now(),
          status:
            isDraft && !(keepSubmitted && opts?.liveRevisit === true)
              ? 'draft'
              : 'submitted',
        };
        delete newAnswer.speedBonus;
        delete newAnswer.isCorrect;
        delete newAnswer.earnedPoints;
        delete newAnswer.possiblePoints;
        delete newAnswer.rightPicks;
        if (answer.trim() !== '') delete newAnswer.unresponded;
        delete newAnswer.timedOutUnderMinimum;
        if (opts?.timedOutUnderMinimum) newAnswer.timedOutUnderMinimum = true;
        if (opts?.timedOut) newAnswer.timedOut = true;
        delete newAnswer.locale;
        if (opts?.locale) newAnswer.locale = opts.locale;
        if (speedBonus != null && speedBonus > 0) {
          newAnswer.speedBonus = Math.min(50, Math.max(0, speedBonus));
        }

        const updated = [
          ...existingAnswers.filter((a) => a.questionId !== questionId),
          newAnswer,
        ];

        const statusPatch = isDraft
          ? existing.status === 'joined'
            ? { status: 'in-progress' as const }
            : {}
          : {
              status:
                existing.status === 'completed'
                  ? ('completed' as const)
                  : ('in-progress' as const),
            };

        return {
          skip: false,
          snapshot,
          patch: {
            ...statusPatch,
            answers: updated,
            lastWriteAt: serverTimestamp(),
            ...servedSnapshotPatch(
              servedQuestionIdsRef.current,
              existing.servedQuestionIds
            ),
          },
        };
      };

      let historySnapshot: {
        priorEntry: QuizResponseAnswer;
        now: number;
      } | null;

      if (isDraft) {
        const draft = (async () => {
          if (inFlightTxRef.current.size > 0) {
            await settleDraftsWithin(inFlightTxRef.current, DRAFT_SETTLE_MS);
          }
          const cached = myResponseRef.current;
          const committed = committedAnswersRef.current;
          if (!cached) return null;
          const existing = committed
            ? {
                ...cached,
                answers: committed.answers,
                status: committed.status,
              }
            : cached;
          const result = computeWrite(existing);
          if (result.skip) return result.snapshot;
          const before = committed
            ? { answers: committed.answers, status: committed.status }
            : null;
          if (committed) {
            committed.answers = result.patch.answers as QuizResponseAnswer[];
            if (typeof result.patch.status === 'string') {
              committed.status = result.patch.status as QuizResponse['status'];
            }
          }
          try {
            await updateDoc(responseRef, result.patch);
          } catch (err) {
            if (
              committed &&
              before &&
              committed.answers === result.patch.answers
            )
              Object.assign(committed, before);
            throw err;
          }
          return result.snapshot;
        })();
        inFlightDraftsRef.current.add(draft);
        try {
          historySnapshot = await draft;
        } finally {
          inFlightDraftsRef.current.delete(draft);
        }
      } else {
        const commit: { written: CommittedAnswers | null } = { written: null };
        historySnapshot = await runAnswersTx(commit, () =>
          runTransaction<{
            priorEntry: QuizResponseAnswer;
            now: number;
          } | null>(db, async (tx) => {
            commit.written = null;
            const snap = await tx.get(responseRef);
            if (!snap.exists()) {
              console.error(
                '[useQuizSession] submitAnswer: response doc missing on write',
                { sessionId, responseKey }
              );
              return null;
            }
            const fresh = snap.data() as QuizResponse;
            const result = computeWrite(fresh);
            if (!result.skip) {
              tx.update(responseRef, result.patch);
              commit.written = committedFromPatch(fresh, result.patch);
            }
            return result.snapshot;
          })
        );
      }

      if (historySnapshot) {
        const { priorEntry, now } = historySnapshot;
        lastHistorySnapshotAtRef.current.set(questionId, now);
        void addDoc(
          collection(
            db,
            QUIZ_SESSIONS_COLLECTION,
            sessionId,
            RESPONSES_COLLECTION,
            responseKey,
            RESPONSE_HISTORY_COLLECTION
          ),
          {
            questionId: priorEntry.questionId,
            answer: priorEntry.answer,
            answeredAt: priorEntry.answeredAt ?? now,
            status: priorEntry.status === 'draft' ? 'draft' : 'submitted',
            snapshotAt: serverTimestamp(),
          }
        ).catch((err: unknown) => {
          console.error('[useQuizSession] history snapshot write failed:', err);
        });
      }
    },
    [runAnswersTx, isPaperAnswered]
  );

  const commitRecordingTake = useCallback(
    async (input: CommitRecordingTakeInput): Promise<number | null> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return null;
      if (!mediaResponseEnabledRef.current) return null;

      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );

      let writtenTakeIndex: number | null = null;
      const commit: { written: CommittedAnswers | null } = { written: null };
      await runAnswersTx(commit, () =>
        runTransaction(db, async (tx) => {
          commit.written = null;
          writtenTakeIndex = null;
          const snap = await tx.get(responseRef);
          if (!snap.exists()) return;
          const existing = snap.data() as QuizResponse;
          if (isAnswerLocked(existing)) return;
          if (isPaperAnswered(existing, input.questionId)) return;
          const existingAnswers = existing.answers ?? [];
          if (isRecordingSlotClosed(existingAnswers, input.questionId)) return;
          const takeIndex = nextTakeIndex(existingAnswers, input.questionId);

          const newAnswer: QuizResponseAnswer = {
            questionId: input.questionId,
            answer: '',
            answeredAt: Date.now(),
            status: 'submitted',
            takeIndex,
            artifacts: takeArtifacts(input),
          };
          if (input.noticeAckedAt)
            newAnswer.noticeAckedAt = input.noticeAckedAt;
          if (input.locale) newAnswer.locale = input.locale;
          if (input.micState) newAnswer.micState = input.micState;

          const updated = [...existingAnswers, newAnswer];
          const nextStatus =
            existing.status === 'completed' ? 'completed' : 'in-progress';

          tx.update(responseRef, {
            status: nextStatus,
            answers: updated,
            lastWriteAt: serverTimestamp(),
            ...servedSnapshotPatch(
              servedQuestionIdsRef.current,
              existing.servedQuestionIds
            ),
          });
          commit.written = committedFromPatch(existing, {
            status: nextStatus,
            answers: updated,
          });
          writtenTakeIndex = takeIndex;
        })
      );
      return writtenTakeIndex;
    },
    [runAnswersTx, isPaperAnswered]
  );

  const acknowledgeRecordingNotice = useCallback(async (at: number) => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) return;
    if (myResponseRef.current?.recordingNoticeAckedAt) return;
    await updateDoc(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      ),
      { recordingNoticeAckedAt: at, lastWriteAt: serverTimestamp() }
    );
  }, []);

  const setArtifactUploadState = useCallback(
    async (
      questionId: string,
      artifactId: string,
      uploadState: ArtifactUploadState
    ): Promise<boolean> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return false;
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      const commit: { written: CommittedAnswers | null } = { written: null };
      let locked = false;
      await runAnswersTx(commit, () =>
        runTransaction(db, async (tx) => {
          commit.written = null;
          locked = false;
          const snap = await tx.get(responseRef);
          if (!snap.exists()) return;
          const existing = snap.data() as QuizResponse;
          if (isAnswerLocked(existing)) {
            locked = true;
            return;
          }
          const existingAnswers = existing.answers ?? [];
          let changed = false;
          const updated = existingAnswers.map((a) => {
            if (a.questionId !== questionId || !a.artifacts?.length) return a;
            const artifacts = a.artifacts.map((art) => {
              if (art.id !== artifactId || art.uploadState === uploadState)
                return art;
              changed = true;
              return { ...art, uploadState };
            });
            return changed ? { ...a, artifacts } : a;
          });
          if (!changed) return;
          tx.update(responseRef, {
            answers: updated,
            lastWriteAt: serverTimestamp(),
          });
          commit.written = committedFromPatch(existing, { answers: updated });
        })
      );
      return locked;
    },
    [runAnswersTx]
  );

  const markUnresponded = useCallback(
    async (questionId: string, reason: UnrespondedReason) => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      if (
        RECORDING_UNRESPONDED_REASONS.has(reason) &&
        !mediaResponseEnabledRef.current
      )
        return;

      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      const commit: { written: CommittedAnswers | null } = { written: null };
      await runAnswersTx(commit, () =>
        runTransaction(db, async (tx) => {
          commit.written = null;
          const snap = await tx.get(responseRef);
          if (!snap.exists()) return;
          const existing = snap.data() as QuizResponse;
          if (isAnswerLocked(existing)) return;
          if (isPaperAnswered(existing, questionId)) return;
          const existingAnswers = existing.answers ?? [];
          if (
            existingAnswers.some(
              (a) => a.questionId === questionId && !a.unresponded
            )
          )
            return;

          const entry: QuizResponseAnswer = {
            questionId,
            answer: '',
            answeredAt: Date.now(),
            status: reason === 'passed' ? 'draft' : 'submitted',
            unresponded: reason,
          };
          const updated = [
            ...existingAnswers.filter((a) => a.questionId !== questionId),
            entry,
          ];
          const nextStatus =
            existing.status === 'completed' ? 'completed' : 'in-progress';
          tx.update(responseRef, {
            status: nextStatus,
            answers: updated,
            lastWriteAt: serverTimestamp(),
            ...servedSnapshotPatch(
              servedQuestionIdsRef.current,
              existing.servedQuestionIds
            ),
          });
          commit.written = committedFromPatch(existing, {
            status: nextStatus,
            answers: updated,
          });
        })
      );
    },
    [runAnswersTx, isPaperAnswered]
  );

  const completeQuiz = useCallback(async (opts?: { timeUp?: boolean }) => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    const quizId = quizIdRef.current;
    const teacherUid = teacherUidRef.current;
    const district = sessionDistrictRef.current;
    if (!sessionId || !responseKey) return;
    const signalSaves: Promise<void>[] = [];
    document.dispatchEvent(
      new CustomEvent<InputSignalsFlushDetail>(INPUT_SIGNALS_FLUSH_EVENT, {
        detail: { saves: signalSaves },
      })
    );
    await settleDraftsWithin(signalSaves, DRAFT_SETTLE_MS);
    await settleDraftsWithin(inFlightDraftsRef.current, DRAFT_SETTLE_MS);
    await settleDraftsWithin(inFlightTxRef.current, DRAFT_SETTLE_MS);

    const responseRef = doc(
      db,
      QUIZ_SESSIONS_COLLECTION,
      sessionId,
      RESPONSES_COLLECTION,
      responseKey
    );

    const studentUid = auth.currentUser?.uid ?? null;
    const isAnonymous = isAnonymousRef.current ?? true;
    const writeLedger =
      !isAnonymous &&
      typeof studentUid === 'string' &&
      studentUid.length > 0 &&
      typeof sessionId === 'string' &&
      sessionId.length > 0 &&
      typeof quizId === 'string' &&
      quizId.length > 0 &&
      typeof teacherUid === 'string' &&
      teacherUid.length > 0;
    const ledgerRef = writeLedger
      ? doc(
          db,
          QUIZ_ATTEMPT_LEDGER_COLLECTION,
          quizLedgerKey(sessionId, studentUid)
        )
      : null;

    await retryWithFreshClock(studentUid, () =>
      runTransaction(db, async (tx) => {
        const snap = await tx.get(responseRef);
        if (!snap.exists()) return;
        const existing = snap.data() as QuizResponse;
        if (existing.status === 'completed') {
          return;
        }

        const ledgerSnap = ledgerRef ? await tx.get(ledgerRef) : null;

        const submittedAt = getServerNow();
        const responseUpdates: Record<string, unknown> = {
          status: 'completed',
          submittedAt,
          completedAttempts: increment(1),
        };
        if (existing.unlocked) {
          responseUpdates.unlocked = false;
        }
        if (opts?.timeUp) responseUpdates.timeUp = true;
        tx.update(responseRef, responseUpdates);

        if (ledgerRef && ledgerSnap) {
          if (ledgerSnap.exists()) {
            tx.update(ledgerRef, {
              completedAttempts: increment(1),
              lastAttemptAt: submittedAt,
              lastSessionId: sessionId,
            });
          } else {
            const newLedger: QuizAttemptLedger = {
              quizId: quizId as string,
              studentUid: studentUid as string,
              teacherUid: teacherUid as string,
              completedAttempts: 1,
              lastAttemptAt: submittedAt,
              lastSessionId: sessionId,
              ...district,
            };
            tx.set(ledgerRef, newLedger);
          }
        }
      })
    );
  }, []);

  const setHandRaised = useCallback(async (raised: boolean): Promise<void> => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) return;
    const responseRef = doc(
      db,
      QUIZ_SESSIONS_COLLECTION,
      sessionId,
      RESPONSES_COLLECTION,
      responseKey
    );
    await updateDoc(responseRef, {
      handRaisedAt: raised ? serverTimestamp() : null,
    });
  }, []);

  const setProfileBlocked = useCallback(
    async (blocked: boolean): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      await updateDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey
        ),
        { profileBlocked: blocked ? true : null }
      );
    },
    []
  );

  const startAttemptClock = useCallback(async (): Promise<void> => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) return;
    await updateDoc(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      ),
      { attemptStartedAt: serverTimestamp() }
    );
  }, []);

  const writePartState = useCallback(
    async (patch: Record<string, unknown>): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      await updateDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey
        ),
        { ...patch, lastWriteAt: serverTimestamp() }
      );
    },
    []
  );
  const submitPart = useCallback(
    (part: number, held: boolean) =>
      writePartState({ partsDone: part, partHeld: held ? true : null }),
    [writePartState]
  );
  const resumePart = useCallback(
    () => writePartState({ partHeld: null }),
    [writePartState]
  );

  const recordStimulusPlay = useCallback(
    async (playKey: string): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      try {
        await updateDoc(responseRef, {
          [`stimulusPlays.${playKey}`]: increment(1),
        });
      } catch (err) {
        console.warn('[recordStimulusPlay] update failed:', err);
      }
    },
    []
  );

  const reportStimulusError = useCallback(
    async (stimulusId: string): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      const responseRef = doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      );
      try {
        await updateDoc(responseRef, {
          [`stimulusErrors.${stimulusId}`]: increment(1),
        });
      } catch (err) {
        console.warn('[reportStimulusError] update failed:', err);
      }
    },
    []
  );

  const reportTabSwitch = useCallback(async (): Promise<number> => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) return 0;

    const responseRef = doc(
      db,
      QUIZ_SESSIONS_COLLECTION,
      sessionId,
      RESPONSES_COLLECTION,
      responseKey
    );

    const baseCount = Math.max(
      warningCountRef.current,
      myResponseRef.current?.tabSwitchWarnings ?? 0
    );

    try {
      await updateDoc(responseRef, {
        tabSwitchWarnings: increment(1),
      });
    } catch (err) {
      console.error('[reportTabSwitch] update failed', {
        sessionId,
        responseKey,
        authUid: auth.currentUser?.uid,
        isAnonymous: auth.currentUser?.isAnonymous,
        baseCount,
        hasPinField: myResponseRef.current?.pin !== undefined,
        hasTabSwitchField:
          myResponseRef.current?.tabSwitchWarnings !== undefined,
      });
      throw err;
    }

    const newCount = baseCount + 1;
    warningCountRef.current = newCount;
    setWarningCount(newCount);
    return newCount;
  }, []);

  const saveTabExits = useCallback(async (exits: TabExit[]): Promise<void> => {
    const sessionId = sessionIdRef.current;
    const responseKey = responseKeyRef.current;
    if (!sessionId || !responseKey) return;
    await updateDoc(
      doc(
        db,
        QUIZ_SESSIONS_COLLECTION,
        sessionId,
        RESPONSES_COLLECTION,
        responseKey
      ),
      { tabExits: exits }
    );
  }, []);

  const saveInputSignals = useCallback(
    async (
      attempt: number,
      counts: Record<string, InputSignalCounts>
    ): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey) return;
      await updateDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey
        ),
        { [`inputSignals.${attempt}`]: counts }
      );
    },
    []
  );

  const reportLivePosition = useCallback(
    async (state: QuizLiveState): Promise<void> => {
      const sessionId = sessionIdRef.current;
      const responseKey = responseKeyRef.current;
      if (!sessionId || !responseKey || studentPreviewBlocksWrite()) return;
      await setDoc(
        doc(
          db,
          QUIZ_SESSIONS_COLLECTION,
          sessionId,
          RESPONSES_COLLECTION,
          responseKey,
          QUIZ_LIVE_COLLECTION,
          QUIZ_LIVE_STATE_DOC
        ),
        state
      );
    },
    []
  );

  const subscribeForReview = useCallback(
    async (code: string, teacherUid?: string): Promise<void> => {
      setLoading(true);
      setError(null);
      try {
        const normCode = normalizeQuizCode(code);
        if (!normCode) throw new Error('Invalid code');

        const currentUser = auth.currentUser;
        if (!currentUser) {
          throw new Error('Not signed in.');
        }
        if (currentUser.isAnonymous) {
          throw new Error(
            'Sign in to review this quiz — anonymous review is not supported.'
          );
        }
        const studentUid = currentUser.uid;

        const matches = await findQuizSessionsByCode(normCode, teacherUid);
        if (matches.length === 0) {
          throw new Error('No quiz found with that code.');
        }
        const docs = matches.slice().sort((a, b) => {
          const ad = a.data;
          const bd = b.data;
          const aPublished = (ad.scoreVisibility ?? 'none') !== 'none' ? 1 : 0;
          const bPublished = (bd.scoreVisibility ?? 'none') !== 'none' ? 1 : 0;
          if (aPublished !== bPublished) return bPublished - aPublished;
          const at = ad.endedAt ?? ad.startedAt ?? 0;
          const bt = bd.endedAt ?? bd.startedAt ?? 0;
          return bt - at;
        });
        const sessionDoc = docs[0];
        const responseSnap = await getDoc(
          doc(
            db,
            QUIZ_SESSIONS_COLLECTION,
            sessionDoc.id,
            RESPONSES_COLLECTION,
            studentUid
          )
        );
        if (!responseSnap.exists()) {
          throw new Error(
            'No submission found for this quiz — you may not have completed it.'
          );
        }
        sessionIdRef.current = sessionDoc.id;
        responseKeyRef.current = studentUid;
        setSessionIdState(sessionDoc.id);
        setResponseKeyState(studentUid);
      } catch (err) {
        const msg =
          err instanceof Error
            ? err.message
            : 'Could not load this quiz for review.';
        setError(msg);
        throw err;
      } finally {
        setLoading(false);
      }
    },
    []
  );

  const previewResponse = useCallback(
    (sessionId: string, responseKey: string) => {
      setSessionIdState(sessionId);
      setResponseKeyState(responseKey);
    },
    []
  );

  const joinedClassId = myResponse?.classId;
  const livePeriodKeys = useMemo(
    () =>
      periodKeys.length === 0 &&
      typeof joinedClassId === 'string' &&
      session?.periodAccess?.[joinedClassId]
        ? [joinedClassId]
        : periodKeys,
    [periodKeys, joinedClassId, session?.periodAccess]
  );

  return {
    session: mergedSession,
    myResponse,
    loading,
    error,
    waitingForStart,
    markedAbsent,
    sessionIdRef,
    lookupSession,
    joinQuizSession,
    subscribeForReview,
    previewResponse,
    submitAnswer,
    commitRecordingTake,
    setArtifactUploadState,
    markUnresponded,
    acknowledgeRecordingNotice,
    completeQuiz,
    reportTabSwitch,
    saveTabExits,
    saveInputSignals,
    reportLivePosition,
    setHandRaised,
    setProfileBlocked,
    startAttemptClock,
    submitPart,
    resumePart,
    recordStimulusPlay,
    reportStimulusError,
    setServedQuestionIds,
    drawBankQuestions,
    warningCount,
    periodKeys: livePeriodKeys,
    contentPending: inContent && !content,
  };
};
