import { submitResultsProtection } from '@/hooks/quizAssignments/sessionPatch';
import type {
  QuizScoreVisibility,
  QuizSessionOptions,
  ResultsProtection,
} from '@/types';

type SubmitOptions = Pick<
  QuizSessionOptions,
  'showScoreOnSubmit' | 'showRightWrongOnSubmit' | 'resultsProtection'
>;

export function submitResultsLevel(
  o: SubmitOptions | undefined
): QuizScoreVisibility {
  if (o?.showScoreOnSubmit !== true) return 'none';
  return o.showRightWrongOnSubmit === true
    ? 'score-and-responses'
    : 'score-only';
}

export function sharedSubmitResults(
  targets: readonly { sessionOptions?: SubmitOptions }[]
): { level?: QuizScoreVisibility; protection?: ResultsProtection } {
  if (targets.length === 0) return {};
  const levels = targets.map((t) => submitResultsLevel(t.sessionOptions));
  const level = levels.every((l) => l === levels[0]) ? levels[0] : undefined;
  const protections = targets.map(
    (t) => submitResultsProtection(t.sessionOptions ?? {}) ?? undefined
  );
  const same = protections.every(
    (p) => JSON.stringify(p) === JSON.stringify(protections[0])
  );
  return {
    level: level === 'none' ? undefined : level,
    protection: same ? protections[0] : undefined,
  };
}
