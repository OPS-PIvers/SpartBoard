import type {
  QuizBehaviorSettings,
  QuizMetadata,
  QuizSessionMode,
} from '@/types';

const deepFreeze = <T>(o: T): T => {
  for (const v of Object.values(o as Record<string, unknown>)) {
    if (v && typeof v === 'object') deepFreeze(v);
  }
  return Object.freeze(o);
};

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

export const QUIZ_STUDENT_MODE_LABEL = 'Assessment Mode';

export function getQuizBehavior(
  meta: Pick<QuizMetadata, 'behavior'>
): QuizBehaviorSettings {
  return meta.behavior ?? DEFAULT_QUIZ_BEHAVIOR;
}

export function getAssignBehaviorSeed(
  meta: Pick<QuizMetadata, 'behavior'>
): QuizBehaviorSettings {
  return { ...structuredClone(getQuizBehavior(meta)), sessionMode: 'student' };
}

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

export function getQuizAssignPrefill(
  lastUsed: QuizBehaviorSettings | null
): QuizBehaviorSettings {
  const prefill = toAssessmentBehavior(
    structuredClone(lastUsed ?? DEFAULT_QUIZ_BEHAVIOR)
  );
  prefill.sessionOptions = {
    ...prefill.sessionOptions,
    handRaiseEnabled: false,
    readAloudAll: false,
  };
  return prefill;
}

export function formatSessionMode(mode: QuizSessionMode): string {
  if (mode === 'teacher') return 'Teacher-paced';
  if (mode === 'auto') return 'Auto-progress';
  if (mode === 'game') return 'Self-paced game';
  return QUIZ_STUDENT_MODE_LABEL;
}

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
