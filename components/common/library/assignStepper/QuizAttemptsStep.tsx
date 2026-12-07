import React from 'react';
import { useTranslation } from 'react-i18next';
import type { QuizBehaviorSettings } from '@/types';
import {
  DEFAULT_QUIZ_TIME_LIMIT_MINUTES,
  QUIZ_TIME_LIMIT_MAX_MINUTES,
  QUIZ_TIME_LIMIT_MIN_MINUTES,
  clampQuizTimeLimitMinutes,
} from '@/utils/quizTimeLimit';
import { AttemptLimitRow } from '../AssignmentSettingsToggleGroup';
import { useQuizRuleGates } from './QuizRuleStepGates';
import { patchQuizSessionOptions } from './QuizRuleStepValues';
import { StepNumberField, StepToggleRow, StepSegmented } from './QuizStepRows';
import { tourFieldAttr } from '@/config/tourAnchors';

export interface QuizRuleStepProps {
  value: QuizBehaviorSettings;
  onChange: (next: QuizBehaviorSettings) => void;
  /** Flashcards Check: cards for questions, and no rows that need a quiz (final score, passages, targets). */
  flashcards?: boolean;
}

const FINAL_SCORE_OPTIONS: {
  value: NonNullable<QuizBehaviorSettings['finalScore']>;
  label: string;
}[] = [
  { value: 'latest', label: 'Latest' },
  { value: 'highest', label: 'Highest' },
  { value: 'average', label: 'Average' },
];

/** "Attempts and order": attempts, time limit, shuffle questions, shuffle answer options (D8). */
export const QuizAttemptsStep: React.FC<QuizRuleStepProps> = ({
  value,
  onChange,
  flashcards = false,
}) => {
  const { t } = useTranslation();
  const { timeLimitOn, previousAnswersOn } = useQuizRuleGates();
  const o = value.sessionOptions;
  const minutes = clampQuizTimeLimitMinutes(o.timeLimitMinutes);
  const timeLabel = t('quizTimeLimit.label', 'Time limit');
  const previousRows =
    previousAnswersOn === true &&
    !flashcards &&
    value.sessionMode === 'student' &&
    value.attemptLimit !== 1;
  const previousOn = o.showPreviousAnswers === true;

  return (
    <div className="space-y-1.5">
      <div className="flex min-h-8 flex-col justify-center">
        <AttemptLimitRow
          label="Attempts allowed"
          value={value.attemptLimit}
          onChange={(attemptLimit) => onChange({ ...value, attemptLimit })}
        />
      </div>
      {!flashcards && value.attemptLimit !== 1 && (
        <div className="flex min-h-8 items-center justify-between gap-3">
          <span className="text-sm font-bold text-brand-blue-dark">
            Final score
          </span>
          <StepSegmented
            label="Final score"
            options={FINAL_SCORE_OPTIONS}
            value={value.finalScore ?? 'latest'}
            onSelect={(finalScore) => onChange({ ...value, finalScore })}
            anchor={(finalScore) =>
              tourFieldAttr('assign-rule.final-score', 'assign', finalScore)
            }
          />
        </div>
      )}
      {previousRows && (
        <StepToggleRow
          label={t(
            'quizPreviousAnswers.label',
            'Show responses from previous attempts'
          )}
          hint={t(
            'quizPreviousAnswers.hint',
            'Students can show their response from the last attempt on each question.'
          )}
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'previous-answers'
          )}
          checked={previousOn}
          onChange={(showPreviousAnswers) =>
            onChange(
              patchQuizSessionOptions(
                value,
                showPreviousAnswers
                  ? { showPreviousAnswers }
                  : {
                      showPreviousAnswers,
                      showPreviousVerdicts: false,
                      allowPreviousAnswerCopy: false,
                    }
              )
            )
          }
        />
      )}
      {previousRows && previousOn && (
        <StepToggleRow
          label={t(
            'quizPreviousAnswers.marksLabel',
            'Include correct or incorrect marks'
          )}
          hint={t(
            'quizPreviousAnswers.marksHint',
            'Students can see if their response to this question was right or wrong when viewing previous attempts. Typed answers show a score once graded.'
          )}
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'previous-answer-marks'
          )}
          sub
          checked={o.showPreviousVerdicts === true}
          onChange={(showPreviousVerdicts) =>
            onChange(patchQuizSessionOptions(value, { showPreviousVerdicts }))
          }
        />
      )}
      {previousRows && previousOn && (
        <StepToggleRow
          label={t(
            'quizPreviousAnswers.copyLabel',
            'Let students copy their previous responses'
          )}
          hint={t(
            'quizPreviousAnswers.copyHint',
            'Students can copy their last response even when copy and paste is blocked.'
          )}
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'previous-answer-copy'
          )}
          sub
          checked={o.allowPreviousAnswerCopy === true}
          onChange={(allowPreviousAnswerCopy) =>
            onChange(
              patchQuizSessionOptions(value, { allowPreviousAnswerCopy })
            )
          }
        />
      )}
      {timeLimitOn && (
        <StepToggleRow
          label={timeLabel}
          anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'time-limit')}
          checked={minutes != null}
          onChange={(on) =>
            onChange(
              patchQuizSessionOptions(value, {
                timeLimitMinutes: on ? DEFAULT_QUIZ_TIME_LIMIT_MINUTES : null,
              })
            )
          }
          field={
            minutes != null && (
              <StepNumberField
                value={minutes}
                min={QUIZ_TIME_LIMIT_MIN_MINUTES}
                max={QUIZ_TIME_LIMIT_MAX_MINUTES}
                ariaLabel={t('quizTimeLimit.minutes', 'Minutes')}
                anchor={tourFieldAttr(
                  'assign-rule.number',
                  'assign',
                  'time-limit'
                )}
                unit={t('quizTimeLimit.unit', 'min')}
                onCommit={(timeLimitMinutes) =>
                  onChange(patchQuizSessionOptions(value, { timeLimitMinutes }))
                }
              />
            )
          }
        />
      )}
      <StepToggleRow
        label={flashcards ? 'Shuffle cards' : 'Shuffle questions'}
        anchor={tourFieldAttr(
          'assign-rule.toggle',
          'assign',
          'shuffle-questions'
        )}
        checked={o.shuffleQuestions ?? false}
        onChange={(shuffleQuestions) =>
          onChange(patchQuizSessionOptions(value, { shuffleQuestions }))
        }
      />
      {!flashcards && (
        <StepToggleRow
          label="Shuffle answer options"
          anchor={tourFieldAttr(
            'assign-rule.toggle',
            'assign',
            'shuffle-answers'
          )}
          checked={o.shuffleAnswerOptions ?? true}
          onChange={(shuffleAnswerOptions) =>
            onChange(patchQuizSessionOptions(value, { shuffleAnswerOptions }))
          }
        />
      )}
    </div>
  );
};
