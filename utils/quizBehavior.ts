/**
 * Default + reader for the behavior settings that travel with a quiz.
 * Mirrors `utils/videoActivityBehavior.ts` for the Quiz widget.
 *
 * Also exports `formatSessionMode` and `formatBehaviorSummary` so both the
 * standalone QuizManager assign modal (Task 9) and the PLC assign modals
 * (Task 10) can render the same read-only behavior summary without
 * duplicating the formatting logic.
 */

import type {
  QuizBehaviorSettings,
  QuizMetadata,
  QuizSessionMode,
} from '@/types';

/** Recursively freeze so the shared default can't be mutated in place. */
const deepFreeze = <T>(o: T): T => {
  for (const v of Object.values(o as Record<string, unknown>)) {
    if (v && typeof v === 'object') deepFreeze(v);
  }
  return Object.freeze(o);
};

// Frozen because `getQuizBehavior` hands this same reference back when a quiz
// has no behavior; freezing turns any accidental in-place mutation into a
// loud error instead of silently corrupting every other quiz's default.
export const DEFAULT_QUIZ_BEHAVIOR: QuizBehaviorSettings = deepFreeze({
  sessionMode: 'student',
  sessionOptions: {
    tabWarningsEnabled: true,
    blockCopyPaste: false,
    showResultToStudent: false,
    showCorrectAnswerToStudent: false,
    showCorrectOnBoard: false,
    showLearningTargets: false,
    shuffleQuestions: false,
    shuffleAnswerOptions: true,
    speedBonusEnabled: false,
    streakBonusEnabled: false,
    showPodiumBetweenQuestions: false,
    soundEffectsEnabled: false,
  },
  attemptLimit: 1,
});

/** Quiz's name for the self-paced (`student`) session mode. */
export const QUIZ_STUDENT_MODE_LABEL = 'Assessment Mode';

export function getQuizBehavior(
  meta: Pick<QuizMetadata, 'behavior'>
): QuizBehaviorSettings {
  return meta.behavior ?? DEFAULT_QUIZ_BEHAVIOR;
}

/** Assign always opens in Assessment Mode, whatever pacing the quiz was saved with. */
export function getAssignBehaviorSeed(
  meta: Pick<QuizMetadata, 'behavior'>
): QuizBehaviorSettings {
  return { ...structuredClone(getQuizBehavior(meta)), sessionMode: 'student' };
}

/** Plan D8/D9: a Quiz-kind assignment is self-paced with no gamification or board reveal. */
export function toAssessmentBehavior(
  behavior: QuizBehaviorSettings
): QuizBehaviorSettings {
  return {
    ...behavior,
    sessionMode: 'student',
    sessionOptions: {
      ...behavior.sessionOptions,
      showCorrectOnBoard: false,
      speedBonusEnabled: false,
      streakBonusEnabled: false,
      showPodiumBetweenQuestions: false,
      soundEffectsEnabled: false,
    },
  };
}

/** Plan D11: assign opens from the teacher's last-used settings, not the quiz's. */
export function getQuizAssignPrefill(
  lastUsed: QuizBehaviorSettings | null
): QuizBehaviorSettings {
  const prefill = toAssessmentBehavior(
    structuredClone(lastUsed ?? DEFAULT_QUIZ_BEHAVIOR)
  );
  // Raise a hand and whole-class read aloud start off on every assign; they are not carried over.
  prefill.sessionOptions = {
    ...prefill.sessionOptions,
    handRaiseEnabled: false,
    readAloudAll: false,
  };
  return prefill;
}

/** Human-readable label for a quiz session mode. */
export function formatSessionMode(mode: QuizSessionMode): string {
  if (mode === 'teacher') return 'Teacher-paced';
  if (mode === 'auto') return 'Auto-progress';
  if (mode === 'game') return 'Self-paced game';
  return QUIZ_STUDENT_MODE_LABEL;
}

/**
 * Build a compact read-only behavior summary string from a quiz's behavior
 * settings.
 *
 * Example: "Teacher-paced · 1 attempt · shuffles answers"
 */
export function formatBehaviorSummary(
  behavior: QuizBehaviorSettings,
  { omitMode = false }: { omitMode?: boolean } = {}
): string {
  const parts: string[] = omitMode
    ? []
    : [formatSessionMode(behavior.sessionMode)];
  if (behavior.attemptLimit === null) {
    parts.push('unlimited attempts');
  } else if (behavior.attemptLimit === 1) {
    parts.push('1 attempt');
  } else {
    parts.push(`${behavior.attemptLimit} attempts`);
  }
  if (behavior.sessionOptions.shuffleAnswerOptions)
    parts.push('shuffles answers');
  if (behavior.sessionOptions.shuffleQuestions)
    parts.push('shuffles questions');
  if (behavior.sessionOptions.showResultToStudent) parts.push('shows results');
  if (behavior.sessionOptions.speedBonusEnabled) parts.push('speed bonus');
  const summary = parts.join(' · ');
  return omitMode
    ? summary.charAt(0).toUpperCase() + summary.slice(1)
    : summary;
}
