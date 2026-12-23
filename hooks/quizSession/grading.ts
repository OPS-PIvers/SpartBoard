import {
  isPartialRubricGrade,
  type RubricLevels,
} from '@/utils/quizPublicLevel2';
import { calcAnswerAccepted } from '@/utils/quizCalculated';
import {
  QuizResponse,
  QuizResponseAnswer,
  QuizQuestion,
  GradeResult,
  isFreeResponseType,
  NOT_CHOSEN,
} from '@/types';
import { scoreMultiAnswer } from '@/utils/quizMultiAnswer';
import { scoreCategorize } from '@/utils/quizCategorize';
import { positionMatches } from '@/utils/quizPartGroups';
import {
  FIB_BLANK_SEP,
  isMultiBlank,
  scoreFibBlanks,
} from '@/utils/quizFibBlanks';
import {
  fibExtrasParts,
  fibLenientAccepts,
  type FibExtras,
} from '@/utils/quizFibMatch';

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
      question?.teacherScored === true ||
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
  if (question.partGateClosed === true && !isFreeResponseType(question.type)) {
    const own = gradeAnswer(
      { ...question, partGateClosed: undefined },
      studentAnswer,
      manualGrade,
      acceptedAnswers,
      paperTranscript
    );
    return { ...own, isCorrect: false, pointsEarned: 0 };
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
  if (question.type === 'Categorize') {
    const score = scoreCategorize(
      question.correctAnswer,
      studentAnswer,
      normalizeAnswer
    );
    return {
      isCorrect: score.exact,
      pointsEarned: partial ? score.fraction * max : score.exact ? max : 0,
      pointsMax: max,
      state,
    };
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
    const lis =
      question.orderingCredit === 'position'
        ? positionMatches(correctItems, givenItems, normalizeAnswer)
        : longestOrderedSubsequenceLength(correctItems, givenItems);
    const pointsEarned =
      correctItems.length === 0 ? 0 : (lis / correctItems.length) * max;
    const partialIsCorrect = lis === correctItems.length;
    return { isCorrect: partialIsCorrect, pointsEarned, pointsMax: max, state };
  }
  return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
}
