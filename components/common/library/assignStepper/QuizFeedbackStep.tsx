import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  DEFAULT_QUIZ_HAND_RAISE_MODE,
  type QuizHandRaiseMode,
} from '@/utils/quizHandRaise';
import type { QuizRuleStepProps } from './QuizAttemptsStep';
import { useQuizRuleGates } from './QuizRuleStepGates';
import { patchQuizSessionOptions } from './QuizRuleStepValues';
import { StepToggleRow } from './QuizStepRows';
import { tourFieldAttr } from '@/config/tourAnchors';
import { ResultsProtectionFieldset } from '../ResultsProtectionFieldset';
import { RESULTS_PROTECTION_DEFAULTS } from '@/types';

export interface QuizFeedbackStepProps extends QuizRuleStepProps {
  /** A question needs a teacher grade, so "Show score on submit" is unavailable. */
  hasManualGrading?: boolean;
  /** Admin raise-hand gate; the row shows only for 'teacher-choice'. */
  handRaiseMode?: QuizHandRaiseMode;
  /** Quiz assign shows raise a hand in its last step instead. */
  hideHandRaise?: boolean;
  /** Shows "Read aloud"; the host resolves the 'quiz-read-aloud' gate. */
  readAloudAvailable?: boolean;
}

/** "Results" (Quiz) or "What students see": score, right and wrong, correct answer, learning targets, raise a hand (D8). */
export const QuizFeedbackStep: React.FC<QuizFeedbackStepProps> = ({
  value,
  onChange,
  hasManualGrading = false,
  handRaiseMode = DEFAULT_QUIZ_HAND_RAISE_MODE,
  readAloudAvailable = false,
  hideHandRaise = false,
  flashcards = false,
}) => {
  const { t } = useTranslation();
  // Flashcards always scored on submit, so the row needs no Quiz flag there.
  const gates = useQuizRuleGates();
  const scoreOnSubmitOn = gates.scoreOnSubmitOn || flashcards;
  const o = value.sessionOptions;
  const patch = (next: Parameters<typeof patchQuizSessionOptions>[1]) =>
    onChange(patchQuizSessionOptions(value, next));
  const rightWrong = o.showResultToStudent ?? false;
  const scoreOn = !hasManualGrading && o.showScoreOnSubmit === true;
  // Per-answer rows show for Quiz only while an old assignment still has them on.
  const onSubmitRows = scoreOnSubmitOn && !flashcards;
  const perAnswerRows = !onSubmitRows || rightWrong;
  const perQuestionOn = scoreOn && o.showRightWrongOnSubmit === true;
  // Publish's Protection options follow the per-question row, as on Publish scores.
  const protectionRows =
    onSubmitRows &&
    gates.submitPublishOn === true &&
    perQuestionOn &&
    !hasManualGrading;

  return (
    <div className="space-y-1.5">
      {scoreOnSubmitOn && (
        <StepToggleRow
          label={t('quizScoreOnSubmit.label', 'Show score on submit')}
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'score-on-submit'
          )}
          checked={scoreOn}
          disabled={hasManualGrading}
          hint={
            hasManualGrading
              ? t(
                  'quizScoreOnSubmit.unavailable',
                  'Not available with free-response questions.'
                )
              : flashcards
                ? undefined
                : t(
                    'quizScoreOnSubmit.hint',
                    'Students see their earned score (Score / Total) after submitting their quiz.'
                  )
          }
          onChange={(showScoreOnSubmit) =>
            patch(
              showScoreOnSubmit
                ? { showScoreOnSubmit }
                : { showScoreOnSubmit, showRightWrongOnSubmit: false }
            )
          }
        />
      )}
      {onSubmitRows && (
        <StepToggleRow
          label={t(
            'quizRightWrongOnSubmit.label',
            'Show per-question result on submit'
          )}
          hint={
            hasManualGrading
              ? t(
                  'quizScoreOnSubmit.unavailable',
                  'Not available with free-response questions.'
                )
              : t(
                  'quizRightWrongOnSubmit.hint',
                  'Students see their answers marked correct or incorrect after submitting their quiz attempt. Applies after each allowed attempt.'
                )
          }
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'right-wrong-on-submit'
          )}
          checked={perQuestionOn}
          disabled={hasManualGrading}
          onChange={(showRightWrongOnSubmit) =>
            patch(
              showRightWrongOnSubmit
                ? { showRightWrongOnSubmit, showScoreOnSubmit: true }
                : { showRightWrongOnSubmit }
            )
          }
        />
      )}
      {protectionRows && (
        <div className="pb-1.5 pt-0.5">
          <ResultsProtectionFieldset
            value={o.resultsProtection ?? RESULTS_PROTECTION_DEFAULTS}
            onChange={(resultsProtection) => patch({ resultsProtection })}
          />
        </div>
      )}
      {perAnswerRows && (
        <StepToggleRow
          label="Show right or wrong after each answer"
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'show-right-wrong'
          )}
          checked={rightWrong}
          onChange={(showResultToStudent) =>
            patch(
              showResultToStudent
                ? { showResultToStudent }
                : { showResultToStudent, showCorrectAnswerToStudent: false }
            )
          }
        />
      )}
      {perAnswerRows && (
        <StepToggleRow
          label="Show the correct answer when wrong"
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'reveal-correct'
          )}
          checked={rightWrong && (o.showCorrectAnswerToStudent ?? false)}
          disabled={!rightWrong}
          onChange={(showCorrectAnswerToStudent) =>
            patch({ showCorrectAnswerToStudent })
          }
        />
      )}
      {!flashcards && (
        <StepToggleRow
          label="Group results by learning target"
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'learning-targets'
          )}
          checked={o.showLearningTargets ?? false}
          onChange={(showLearningTargets) => patch({ showLearningTargets })}
        />
      )}
      {!flashcards && (
        <StepToggleRow
          label={t('quizExplanations.label', 'Show explanations')}
          hint={t(
            'quizExplanations.hint',
            'Students see explanations with published results. A change applies the next time you publish.'
          )}
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'show-explanations'
          )}
          checked={o.showExplanations ?? false}
          onChange={(showExplanations) => patch({ showExplanations })}
        />
      )}
      {handRaiseMode === 'teacher-choice' && !hideHandRaise && (
        <HandRaiseRow value={value} onChange={onChange} />
      )}
      {readAloudAvailable && <ReadAloudRow value={value} onChange={onChange} />}
    </div>
  );
};

/** The "Allow students to raise a hand" switch. */
export const HandRaiseRow: React.FC<
  Pick<QuizRuleStepProps, 'value' | 'onChange'>
> = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <StepToggleRow
      label={t('quizHandRaise.label', 'Allow students to raise a hand')}
      anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'raise-hand')}
      checked={value.sessionOptions.handRaiseEnabled ?? false}
      onChange={(handRaiseEnabled) =>
        onChange(patchQuizSessionOptions(value, { handRaiseEnabled }))
      }
    />
  );
};

/** The whole-class "Read aloud" switch; a student's own read aloud still applies when it is off. */
export const ReadAloudRow: React.FC<
  Pick<QuizRuleStepProps, 'value' | 'onChange'>
> = ({ value, onChange }) => {
  const { t } = useTranslation();
  return (
    <StepToggleRow
      label={t('quizReadAloud.classLabel', 'Read aloud for entire class')}
      anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'read-aloud')}
      checked={value.sessionOptions.readAloudAll ?? false}
      hint={t('quizReadAloud.help', 'Signed-in students only.')}
      onChange={(readAloudAll) =>
        onChange(patchQuizSessionOptions(value, { readAloudAll }))
      }
    />
  );
};
