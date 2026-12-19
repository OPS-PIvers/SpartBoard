import type {
  FlashcardProgress,
  FlashcardPublishedVisibility,
  FlashcardScoreVisibility,
  FlashcardSession,
  QuizScoreVisibility,
} from '@/types';
import {
  resolveResultsVisibility,
  type EffectiveResultsVisibility,
} from '@/utils/quizResultsVisibility';

export const flashcardClassVisibility = (
  visibility: FlashcardPublishedVisibility | undefined
): QuizScoreVisibility => {
  switch (visibility) {
    case 'score':
      return 'score-only';
    case 'score-and-answers':
      return 'score-responses-and-answers';
    case undefined:
      return 'none';
    default:
      return visibility;
  }
};

export const resolveFlashcardResultsVisibility = (
  session: Pick<
    FlashcardSession,
    'scoreVisibility' | 'scorePublishedAt' | 'protection'
  >,
  progress: Pick<FlashcardProgress, 'resultsOverride'> | null | undefined,
  now: number = Date.now()
): EffectiveResultsVisibility =>
  resolveResultsVisibility(
    {
      scoreVisibility: flashcardClassVisibility(session.scoreVisibility),
      scorePublishedAt: session.scorePublishedAt,
      protection: session.protection,
    },
    { resultsOverride: progress?.resultsOverride },
    now
  );

const QUIZ_LEVELS: readonly string[] = [
  'score-only',
  'score-and-responses',
  'score-responses-and-answers',
];

export const isFlashcardV2Check = (
  session: Pick<FlashcardSession, 'rules' | 'scoreVisibility' | 'protection'>
): boolean =>
  session.rules !== undefined ||
  session.protection !== undefined ||
  QUIZ_LEVELS.includes(session.scoreVisibility ?? '');

export const legacyFlashcardVisibility = (
  visibility: FlashcardPublishedVisibility | undefined
): FlashcardScoreVisibility => {
  const level = flashcardClassVisibility(visibility);
  return level === 'none'
    ? 'none'
    : level === 'score-responses-and-answers'
      ? 'score-and-answers'
      : 'score';
};
