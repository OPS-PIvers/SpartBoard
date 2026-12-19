import type { QuizBehaviorSettings, QuizSessionOptions } from '@/types';
import { clampQuizTimeLimitMinutes } from '@/utils/quizTimeLimit';
import { sessionRequiresFullscreen } from '@/utils/pageProtections';

export interface QuizRuleGates {
  timeLimitOn: boolean;
  tabAwayTimerOn: boolean;
  scoreOnSubmitOn: boolean;
  stimulusQuotesOn?: boolean;
  pageProtectionsOn?: boolean;
  schoolProfileOn?: boolean;
  previousAnswersOn?: boolean;
}

export interface QuizRuleStepContext extends Partial<QuizRuleGates> {
  hasManualGrading?: boolean;
  flashcards?: boolean;
}

export const patchQuizSessionOptions = (
  value: QuizBehaviorSettings,
  patch: Partial<QuizSessionOptions>
): QuizBehaviorSettings => ({
  ...value,
  sessionOptions: { ...value.sessionOptions, ...patch },
});

export function formatQuizAttemptsValue(
  value: QuizBehaviorSettings,
  context: QuizRuleStepContext = {}
): string {
  const o = value.sessionOptions;
  const parts: string[] = [
    value.attemptLimit === null
      ? 'Unlimited attempts'
      : `${value.attemptLimit} attempt${value.attemptLimit === 1 ? '' : 's'}`,
  ];
  if (!context.flashcards && value.attemptLimit !== 1) {
    if (value.finalScore === 'highest') parts.push('highest score');
    if (value.finalScore === 'average') parts.push('average score');
    if (context.previousAnswersOn && o.showPreviousAnswers === true)
      parts.push('previous answers');
  }
  const minutes = context.timeLimitOn
    ? clampQuizTimeLimitMinutes(o.timeLimitMinutes)
    : null;
  if (minutes != null) parts.push(`${minutes} min`);
  const shuffleQ = o.shuffleQuestions ?? false;
  const shuffleA = o.shuffleAnswerOptions ?? true;
  if (shuffleQ && shuffleA) parts.push('Shuffled');
  else if (shuffleQ)
    parts.push(context.flashcards ? 'Shuffled cards' : 'Shuffled questions');
  else if (shuffleA) parts.push('Shuffled answers');
  return parts.join(', ');
}

export function formatQuizIntegrityValue(
  value: QuizBehaviorSettings,
  context: Pick<QuizRuleGates, 'pageProtectionsOn'> = {}
): string {
  const o = value.sessionOptions;
  const on = context.pageProtectionsOn === true;
  const parts: string[] = [];
  if (o.tabWarningsEnabled ?? true) parts.push('Focus mode');
  if (on && sessionRequiresFullscreen(o)) parts.push('Fullscreen');
  if (o.blockCopyPaste ?? false)
    parts.push(on ? 'No copy, paste or print' : 'No copy and paste');
  return parts.join(', ') || 'Off';
}

export function formatQuizFeedbackValue(
  value: QuizBehaviorSettings,
  context: QuizRuleStepContext = {}
): string {
  const o = value.sessionOptions;
  const score =
    context.scoreOnSubmitOn === true &&
    !context.hasManualGrading &&
    o.showScoreOnSubmit === true;
  const rightWrong =
    (o.showResultToStudent ?? false) ||
    (score && !context.flashcards && o.showRightWrongOnSubmit === true);
  const reveal =
    (o.showResultToStudent ?? false) && (o.showCorrectAnswerToStudent ?? false);
  if (score && rightWrong && reveal)
    return 'Score, right and wrong, and the correct answers';
  if (score && rightWrong) return 'Their score and which answers were right';
  if (score) return 'Their score';
  if (!rightWrong && !reveal) return 'When published manually';
  return 'Custom';
}
