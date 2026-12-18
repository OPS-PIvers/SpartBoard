import type { VideoActivitySession } from '@/types';

export interface VideoActivityAnswerRules {
  shuffleForEachStudent: boolean;
  showResult: boolean;
  revealAnswer: boolean;
  requireCorrectAnswer: boolean;
}

export function videoActivityAnswerRules(
  session: Pick<VideoActivitySession, 'settings' | 'sessionOptions'> | null
): VideoActivityAnswerRules {
  const requireCorrect = session?.settings?.requireCorrectAnswer ?? true;
  const o = session?.sessionOptions;
  if (o?.answerRulesSet !== true)
    return {
      shuffleForEachStudent: false,
      showResult: true,
      revealAnswer: true,
      requireCorrectAnswer: requireCorrect,
    };
  const showResult = o.showResultToStudent !== false;
  return {
    shuffleForEachStudent: o.shuffleAnswerOptions !== false,
    showResult,
    revealAnswer: showResult && o.showCorrectAnswerToStudent !== false,
    requireCorrectAnswer:
      requireCorrect && showResult && o.showCorrectAnswerToStudent !== false,
  };
}
