// The three Quiz rule steps as stepper defs, shared by every Quiz assign surface (D8).
import type { QuizBehaviorSettings } from '@/types';
import type { QuizHandRaiseMode } from '@/utils/quizHandRaise';
import type { AssignStepDef } from './assignSteps';
import { getAssignStepTitle } from './assignSteps';
import { QuizAttemptsStep } from './QuizAttemptsStep';
import { QuizIntegrityStep } from './QuizIntegrityStep';
import { QuizFeedbackStep } from './QuizFeedbackStep';
import type { QuizRuleGates } from './QuizRuleStepValues';
import {
  formatQuizAttemptsValue,
  formatQuizFeedbackValue,
  formatQuizIntegrityValue,
} from './QuizRuleStepValues';

export function quizRuleStepDefs({
  value,
  onChange,
  gates,
  hasManualGrading = false,
  handRaiseMode,
  hideHandRaise = false,
  readAloudAvailable = false,
  flashcards = false,
}: {
  value: QuizBehaviorSettings;
  onChange: (next: QuizBehaviorSettings) => void;
  gates: QuizRuleGates;
  hasManualGrading?: boolean;
  handRaiseMode?: QuizHandRaiseMode;
  hideHandRaise?: boolean;
  /** Shows the whole-class "Read aloud" switch in the results step. */
  readAloudAvailable?: boolean;
  /** Flashcards Check: the same steps without quiz-only rows (see QuizRuleStepProps). */
  flashcards?: boolean;
}): AssignStepDef[] {
  const title = (id: 'attempts' | 'integrity' | 'feedback') =>
    getAssignStepTitle(id, flashcards ? 'flashcards' : 'quiz', {
      kind: 'work',
    });
  const ctx = { ...gates, flashcards };
  return [
    {
      id: 'attempts',
      title: title('attempts'),
      value: formatQuizAttemptsValue(value, ctx),
      body: (
        <QuizAttemptsStep
          value={value}
          onChange={onChange}
          flashcards={flashcards}
        />
      ),
    },
    {
      id: 'integrity',
      title: title('integrity'),
      value: formatQuizIntegrityValue(value, gates),
      body: (
        <QuizIntegrityStep
          value={value}
          onChange={onChange}
          flashcards={flashcards}
        />
      ),
    },
    {
      id: 'feedback',
      title: title('feedback'),
      value: formatQuizFeedbackValue(value, {
        ...ctx,
        scoreOnSubmitOn: gates.scoreOnSubmitOn || flashcards,
        hasManualGrading,
      }),
      body: (
        <QuizFeedbackStep
          value={value}
          onChange={onChange}
          hasManualGrading={hasManualGrading}
          handRaiseMode={handRaiseMode}
          hideHandRaise={hideHandRaise}
          readAloudAvailable={readAloudAvailable && !flashcards}
          flashcards={flashcards}
        />
      ),
    },
  ];
}
