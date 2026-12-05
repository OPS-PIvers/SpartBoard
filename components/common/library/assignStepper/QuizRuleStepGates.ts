import { useContext } from 'react';
import type { GlobalFeature } from '@/types';
import { AuthContext } from '@/context/AuthContextValue';
import { QUIZ_TIME_LIMIT_FEATURE } from '@/utils/quizTimeLimit';
import {
  PAGE_PROTECTIONS_FEATURE,
  SCHOOL_PROFILE_FEATURE,
} from '@/utils/pageProtections';
import type { QuizRuleGates } from './QuizRuleStepValues';

/** Reads the Quiz rule flags via context so a provider-less host hides the rows instead of throwing. */
export const useQuizRuleGates = (): QuizRuleGates => {
  const auth = useContext(AuthContext);
  const can = (id: GlobalFeature) => auth?.canAccessFeature?.(id) === true;
  return {
    timeLimitOn: can(QUIZ_TIME_LIMIT_FEATURE),
    tabAwayTimerOn: can('tab-away-timer'),
    scoreOnSubmitOn: can('quiz-score-on-submit'),
    submitPublishOn: can('submit-results-publish'),
    stimulusQuotesOn: can('quiz-stimulus-quotes'),
    pageProtectionsOn: can(PAGE_PROTECTIONS_FEATURE),
    schoolProfileOn: can(SCHOOL_PROFILE_FEATURE),
    previousAnswersOn: can('previous-attempt-answers'),
  };
};
