/**
 * Single shared grader for Video Activity questions. All three call-sites
 * (student-side QuestionOverlay, post-completion summary in
 * VideoActivityStudentApp, teacher Results) MUST route correctness checks
 * through this module. Bypassing it via raw `answer === correctAnswer`
 * comparison silently drifts pre-PR2a logic and creates student/gradebook
 * discrepancies — see PR1b/PR2 alignment plan for the regression history.
 *
 * Wire format per question type:
 *   - MC  : correctAnswer = "the right option text"
 *   - FIB : correctAnswer = "canonical answer"; acceptableVariants?: string[]
 *   - MA  : correctAnswer = "opt1|opt2|opt3"  (correct selections, |-encoded)
 *   - SA  : no key; the teacher marks it (`response.grading[questionId]`)
 *
 * For MA, the student client packages selections as `selected.sort().join('|')`
 * before submission so the grader's set-compare is deterministic against any
 * checkbox order.
 */

import type {
  GradeResult,
  VideoActivityQuestion,
  VideoActivityResponse,
  WrittenAnswerGrade,
} from '@/types';
import { normalizeAnswer as quizNormalizeAnswer } from '@/hooks/useQuizSession';

/**
 * VA-specific answer normalization. Applies Quiz's whitespace + case pass
 * AND additionally strips combining diacritical marks (NFD + remove
 * `\u0300-\u036f`), so that `café` and `cafe`, `naïve` and `naive`, or
 * `résumé` and `resume` all compare as equivalent. This is a deliberate
 * VA-only forgiveness — Quiz's own grading stays strict to keep Matching
 * pair-equality behavior unchanged.
 */
export function normalizeVideoActivityAnswer(s: string): string {
  return quizNormalizeAnswer(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const normalizeAnswer = normalizeVideoActivityAnswer;

/**
 * Grade a single Video Activity answer.
 *
 * Returns full-credit (`isCorrect: true`, `pointsEarned = pointsMax`) when
 * the answer matches exactly. For MA with `allowPartialCredit` set, may
 * return a fractional `pointsEarned` even when `isCorrect` is `false`.
 *
 * Defensive against missing/legacy fields:
 *   - missing `type`     → treated as 'MC'
 *   - missing `points`   → 1
 *   - missing `correctAnswer` → empty string (always wrong unless given
 *     is also empty, which is a no-op)
 */
export function gradeVideoActivityAnswer(
  question: VideoActivityQuestion,
  studentAnswer: string,
  /** SA only: the teacher's mark from `response.grading[question.id]`. */
  manualGrade?: WrittenAnswerGrade
): GradeResult {
  const max = question.points ?? 1;
  const type = question.type ?? 'MC';
  const correct = question.correctAnswer ?? '';
  const attempted = (studentAnswer ?? '').trim().length > 0;
  // Only SA is teacher-marked; for every other type a blank is a genuine non-attempt.
  const state: GradeResult['state'] = attempted ? 'scored' : 'not-attempted';

  if (type === 'SA') {
    // Excused counts as awaiting, as in Quiz, so it never reaches a gradebook.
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
    // Misconfigured-question guard: an MC with no `correctAnswer` set is a
    // stub (un-authored or AI-generated placeholder). Without this guard,
    // a student who submits an empty string would grade as correct because
    // `normalize('') === normalize('')`. Fail closed instead.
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
    // Same misconfigured-question guard as MC: an FIB with no canonical
    // answer + no variants would otherwise mark a blank submission correct.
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
    // Partial credit: reward correct picks, penalize wrong picks. Floor at 0
    // so a student who picked nothing right but every wrong option doesn't
    // go negative. Cap at max for the all-correct case.
    const raw = (intersection - wrongSelections) / correctSet.size;
    const pointsEarned = Math.max(0, Math.min(1, raw)) * max;
    return { isCorrect, pointsEarned, pointsMax: max, state };
  }

  // Unknown type — fail closed.
  return { isCorrect: false, pointsEarned: 0, pointsMax: max, state };
}

/** First entry per question by list position; the rules keep that prefix fixed, unlike client answeredAt/takeIndex. */
export function firstVaAnswers<T extends { questionId: string }>(
  answers: T[]
): Map<string, T> {
  const first = new Map<string, T>();
  for (const a of answers)
    if (!first.has(a.questionId)) first.set(a.questionId, a);
  return first;
}

/** A live run's response scored only on answers the check callable recorded (when it recorded any). */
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

/** Earned and possible points; an unmarked short answer leaves both until it is marked. */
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

/**
 * Convenience: compute a student's percentage score across all questions.
 * Uses points-aware totals so a 5-point MA question counts more than a
 * 1-point MC. Returns 0 when there are no questions. Unmarked short answers are left out.
 *
 * `answers` may contain duplicates per question (e.g. arrayUnion races);
 * we credit only the first answer per question id to avoid inflation.
 */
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

/** True when every scoreable point is an unmarked short answer, so there is no score yet. */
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

/** True when any answered short-answer question still owes the teacher a mark. */
export function isVideoActivityResponseAwaitingGrade(
  questions: VideoActivityQuestion[],
  response: Pick<VideoActivityResponse, 'answers' | 'grading'>
): boolean {
  return questions.some((q) => {
    if (q.type !== 'SA') return false;
    const a = (response.answers ?? []).find((x) => x.questionId === q.id);
    return (
      gradeVideoActivityAnswer(
        q,
        a?.answer ?? '',
        currentShortAnswerGrading(response)?.[q.id]
      ).state === 'awaiting-grade'
    );
  });
}

/** Number of answered short-answer slots still to mark across responses. */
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

/**
 * The gradebook denominator for a video activity: the sum of per-question points
 * (each question defaults to 1 point), or 100 when the activity has no scorable
 * points to sum. The VA mirror of `quizMaxPoints`.
 *
 * This single value is frozen into the Schoology line item's `scoreMaximum` when
 * a VA is ATTACHED (the deep-link picker) and is also the denominator the later
 * grade PUSH (VA Results) scales onto, so attach and push MUST compute it
 * identically — otherwise a VA attached as N points could be pushed against a
 * different denominator and post the wrong fraction. Sharing one helper makes
 * that drift impossible (it previously lived as an inline `reduce(...) || 100`
 * copied across the picker and the Results view).
 *
 * Deduplicates by question id — Drive-sync or arrayUnion races can write the
 * same question id twice. Without the guard the denominator is inflated
 * (e.g. 4 instead of 2) while `computeVideoActivityScorePct` (which already
 * deduplicates via a Set<string>) stays correct, producing a fraction > 1 that
 * rounds to a wrong LMS grade. Mirrors the dedup fence in
 * `computeVideoActivityScorePct` so the numerator and denominator stay on the
 * same counting basis.
 */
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

/**
 * Drop duplicate question ids, keeping the first occurrence. Mirrors
 * `dedupeQuestionsById` in `utils/quizMaxPoints.ts`. The same Drive-sync/
 * arrayUnion race documented above can hand a raw `questions` array to
 * session-creation code, not just point-summing code — callers building the
 * student-facing session (which derives both a question count and a
 * question list from the same array) must dedupe once up front so the two
 * can never drift out of sync with each other.
 */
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

/**
 * Whether a Video Activity response can be meaningfully scored against the
 * given question set — the VA mirror of `quizScoreboard.canScoreResponse`.
 *
 * Guards the same "false 0" failure mode. `computeVideoActivityScorePct`
 * grades each answer against `questions[].correctAnswer`, so when the question
 * set is the wrong one (or absent) it silently yields 0: every `answers.find`
 * misses a loaded question and contributes nothing. That 0 then renders as a
 * real "0%", which reads as a student who failed rather than a scoring
 * artifact. Two cases produce it:
 *
 *   1. **Question set not loaded** — `questions` is empty. The teacher Results
 *      view scores against `session.questions`; before that hydrates from
 *      Firestore (or if it arrives empty) EVERY completed response scores 0,
 *      so the monitor shows a "0%" class average as if everyone failed.
 *   2. **Question-id drift** — a completed response's answers reference no
 *      question in the loaded set (e.g. a PLC-synced activity whose question
 *      IDs were regenerated after the student submitted). Grading skips all of
 *      them and the response scores 0 despite real answers.
 *
 * Callers should render a pending / "—" indicator (not a score) when this
 * returns false, exclude these responses from the class average / aggregate,
 * and keep them out of any Google Classroom gradebook push rather than seating
 * them at a phantom 0.
 *
 * A response with zero answers is treated as scoreable: its 0 is a genuine
 * "didn't answer", not a missing-key artifact, so the caller can still show 0.
 */
export function canScoreVideoActivityResponse(
  questions: VideoActivityQuestion[],
  answers: { questionId: string; answer: string }[]
): boolean {
  // Case 1: the question set hasn't loaded — nothing can be graded yet.
  if (questions.length === 0) return false;
  // A genuine empty submission is scoreable (a real 0, not a missing key).
  if (answers.length === 0) return true;
  // Case 2: at least one answer must map to a loaded question. Partial drift
  // (some ids match, some don't) is still gradable — the matched answers score
  // and the unmatched ones are skipped, same as computeVideoActivityScorePct.
  const ids = new Set(questions.map((q) => q.id));
  return answers.some((a) => ids.has(a.questionId));
}

/**
 * Build the PII-free `{ pseudonymUid, pointsEarned }` grade entries for an LMS
 * push from a video activity's responses — the VA mirror of
 * `buildQuizClassroomGradeEntries`, shared by the Classroom and Schoology pushes
 * (both push the same payload, only the denominator differs). Previously inlined
 * (twice) in the VA Results view; centralized so the "Publish = Push" chaining
 * and the manual buttons can't drift.
 *
 * One entry per COMPLETED response with a resolvable pseudonym that
 * `canScoreVideoActivityResponse` accepts — unscoreable responses (key not
 * loaded / id drift) are EXCLUDED rather than seated at a phantom 0 in a real
 * gradebook, as are responses with an unmarked short answer. The displayed 0–100 percentage is scaled onto `maxPoints`, then
 * rounded and clamped to [0, maxPoints]; a non-finite percentage becomes 0.
 */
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

/** The response's marks minus any left over from an earlier attempt's answer. */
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
