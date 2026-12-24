import type {
  GradeResult,
  VideoActivityQuestion,
  VideoActivityResponse,
  WrittenAnswerGrade,
} from '@/types';
import { normalizeAnswer as quizNormalizeAnswer } from '@/hooks/useQuizSession';

export function normalizeVideoActivityAnswer(s: string): string {
  return quizNormalizeAnswer(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const normalizeAnswer = normalizeVideoActivityAnswer;

export function gradeVideoActivityAnswer(
  question: VideoActivityQuestion,
  studentAnswer: string,
  manualGrade?: WrittenAnswerGrade
): GradeResult {
  const max = question.points ?? 1;
  const type = question.type ?? 'MC';
  const correct = question.correctAnswer ?? '';
  const attempted = (studentAnswer ?? '').trim().length > 0;
  const state: GradeResult['state'] = attempted ? 'scored' : 'not-attempted';

  if (type === 'SA') {
    if (!manualGrade || manualGrade.excused) {
      return {
        isCorrect: false,
        pointsEarned: 0,
        pointsMax: max,
        state: attempted || manualGrade ? 'awaiting-grade' : 'not-attempted',
      };
    }
    const raw = Number(manualGrade.pointsAwarded);
    const pointsEarned = Math.min(
      max,
      Math.max(0, Number.isFinite(raw) ? raw : 0)
    );
    return {
      isCorrect: max > 0 && pointsEarned >= max,
      pointsEarned,
      pointsMax: max,
      state: 'scored',
    };
  }

  if (type === 'MC') {
    const correctNorm = normalizeAnswer(correct);
    if (correctNorm.length === 0) {
      return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
    }
    const isCorrect = correctNorm === normalizeAnswer(studentAnswer);
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state,
    };
  }

  if (type === 'FIB') {
    const accepted = [correct, ...(question.acceptableVariants ?? [])];
    const acceptedNorm = accepted
      .map(normalizeAnswer)
      .filter((s) => s.length > 0);
    if (acceptedNorm.length === 0) {
      return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
    }
    const givenNorm = normalizeAnswer(studentAnswer);
    const isCorrect = acceptedNorm.some((a) => a === givenNorm);
    return {
      isCorrect,
      pointsEarned: isCorrect ? max : 0,
      pointsMax: max,
      state,
    };
  }

  if (type === 'MA') {
    const correctSet = new Set(
      correct
        .split('|')
        .map(normalizeAnswer)
        .filter((s) => s.length > 0)
    );
    const givenSet = new Set(
      studentAnswer
        .split('|')
        .map(normalizeAnswer)
        .filter((s) => s.length > 0)
    );
    let intersection = 0;
    for (const s of givenSet) {
      if (correctSet.has(s)) intersection++;
    }
    const wrongSelections = givenSet.size - intersection;
    const isCorrect =
      correctSet.size > 0 &&
      intersection === correctSet.size &&
      wrongSelections === 0;

    if (!question.allowPartialCredit) {
      return {
        isCorrect,
        pointsEarned: isCorrect ? max : 0,
        pointsMax: max,
        state,
      };
    }
    if (correctSet.size === 0) {
      return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
    }
    const raw = (intersection - wrongSelections) / correctSet.size;
    const pointsEarned = Math.max(0, Math.min(1, raw)) * max;
    return { isCorrect, pointsEarned, pointsMax: max, state };
  }

  return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
}

export function firstVaAnswers<T extends { questionId: string }>(
  answers: T[]
): Map<string, T> {
  const first = new Map<string, T>();
  for (const a of answers)
    if (!first.has(a.questionId)) first.set(a.questionId, a);
  return first;
}

export function liveScoredResponse<
  T extends Pick<VideoActivityResponse, 'answers' | 'checkedAnswers'>,
>(r: T): T {
  const checked = r.checkedAnswers;
  if (!checked || typeof checked !== 'object') return r;
  const first = firstVaAnswers(r.answers ?? []);
  return {
    ...r,
    answers: (r.answers ?? []).filter(
      (a) =>
        first.get(a.questionId) === a &&
        checked[a.questionId]?.answer === a.answer
    ),
  };
}

export function computeVideoActivityScoreParts(
  questions: VideoActivityQuestion[],
  answers: { questionId: string; answer: string }[],
  grading?: Record<string, WrittenAnswerGrade>
): { earned: number; max: number; awaitingMax: number } {
  const seen = new Set<string>();
  let earned = 0;
  let max = 0;
  let awaitingMax = 0;
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    const a = answers.find((x) => x.questionId === q.id);
    if (!a) {
      max += q.points ?? 1;
      continue;
    }
    const grade = gradeVideoActivityAnswer(q, a.answer, grading?.[q.id]);
    if (grade.state === 'awaiting-grade') {
      awaitingMax += q.points ?? 1;
      continue;
    }
    max += q.points ?? 1;
    earned += grade.pointsEarned;
  }
  return { earned, max, awaitingMax };
}

export function computeVideoActivityScorePct(
  questions: VideoActivityQuestion[],
  answers: { questionId: string; answer: string }[],
  grading?: Record<string, WrittenAnswerGrade>
): number {
  if (questions.length === 0) return 0;
  const { earned, max } = computeVideoActivityScoreParts(
    questions,
    answers,
    grading
  );
  if (max === 0) return 0;
  return Math.round((earned / max) * 100);
}

export function hasNoMarkedVideoActivityScore(
  questions: VideoActivityQuestion[],
  answers: { questionId: string; answer: string }[],
  grading?: Record<string, WrittenAnswerGrade>
): boolean {
  const { max, awaitingMax } = computeVideoActivityScoreParts(
    questions,
    answers,
    grading
  );
  return max === 0 && awaitingMax > 0;
}

export function isVideoActivityResponseAwaitingGrade(
  questions: readonly VideoActivityQuestion[],
  response: Pick<VideoActivityResponse, 'answers' | 'grading'>
): boolean {
  return firstVideoAnswerToMark(questions, response) !== undefined;
}

export function firstVideoAnswerToMark(
  questions: readonly VideoActivityQuestion[],
  response: Pick<VideoActivityResponse, 'answers' | 'grading'>
): string | undefined {
  return questions.find((q) => {
    if (q.type !== 'SA') return false;
    const a = (response.answers ?? []).find((x) => x.questionId === q.id);
    return (
      gradeVideoActivityAnswer(
        q,
        a?.answer ?? '',
        currentShortAnswerGrading(response)?.[q.id]
      ).state === 'awaiting-grade'
    );
  })?.id;
}

export function countVideoActivityAnswersToMark(
  questions: VideoActivityQuestion[],
  responses: Pick<VideoActivityResponse, 'answers' | 'grading'>[]
): number {
  let n = 0;
  for (const r of responses) {
    for (const q of questions) {
      if (q.type !== 'SA') continue;
      const a = (r.answers ?? []).find((x) => x.questionId === q.id);
      if (
        gradeVideoActivityAnswer(q, a?.answer ?? '', r.grading?.[q.id])
          .state === 'awaiting-grade'
      )
        n++;
    }
  }
  return n;
}

export function videoActivityMaxPoints(
  questions: VideoActivityQuestion[]
): number {
  const seen = new Set<string>();
  let total = 0;
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    total += q.points ?? 1;
  }
  return total || 100;
}

export function dedupeQuestionsById(
  questions: VideoActivityQuestion[]
): VideoActivityQuestion[] {
  const seen = new Set<string>();
  const out: VideoActivityQuestion[] = [];
  for (const q of questions) {
    if (seen.has(q.id)) continue;
    seen.add(q.id);
    out.push(q);
  }
  return out;
}

export function canScoreVideoActivityResponse(
  questions: VideoActivityQuestion[],
  answers: { questionId: string; answer: string }[]
): boolean {
  if (questions.length === 0) return false;
  if (answers.length === 0) return true;
  const ids = new Set(questions.map((q) => q.id));
  return answers.some((a) => ids.has(a.questionId));
}

export function buildVideoActivityGradeEntries(
  responses: VideoActivityResponse[],
  questions: VideoActivityQuestion[],
  maxPoints: number,
  live = false
): { pseudonymUid: string; pointsEarned: number }[] {
  return (live ? responses.map(liveScoredResponse) : responses)
    .filter(
      (r) =>
        r.completedAt !== null &&
        !!r.studentUid &&
        canScoreVideoActivityResponse(questions, r.answers) &&
        !isVideoActivityResponseAwaitingGrade(questions, r)
    )
    .map((r) => {
      const pct = computeVideoActivityScorePct(
        questions,
        r.answers,
        currentShortAnswerGrading(r)
      );
      const safePct = Number.isFinite(pct) ? pct : 0;
      const pointsEarned = Math.max(
        0,
        Math.min(maxPoints, Math.round((safePct / 100) * maxPoints))
      );
      return { pseudonymUid: r.studentUid, pointsEarned };
    });
}

export function currentShortAnswerGrading(
  response: Pick<VideoActivityResponse, 'answers' | 'grading'>
): VideoActivityResponse['grading'] {
  const grading = response.grading;
  if (!grading) return grading;
  const answers = Array.isArray(response.answers) ? response.answers : [];
  const kept = Object.fromEntries(
    Object.entries(grading).filter(
      ([questionId, grade]) =>
        grade.answeredAt === undefined ||
        answers.some(
          (a) =>
            a.questionId === questionId && a.answeredAt === grade.answeredAt
        )
    )
  );
  return Object.keys(kept).length > 0 ? kept : undefined;
}
