import React from 'react';
import { AttemptLimitRow } from '../AssignmentSettingsToggleGroup';
import { BlockCopyPasteRow, FocusModeRows } from './QuizIntegrityStep';
import { useQuizRuleGates } from './QuizRuleStepGates';
import { StepToggleRow } from './QuizStepRows';
import {
  VIDEO_ANSWER_ROWS_READY,
  patchVideoBehaviorOptions,
  patchVideoPlayer,
  videoRewindAllowed,
  type VideoAssignRules,
} from './VideoRuleStepValues';
import { tourFieldAttr } from '@/config/tourAnchors';

export interface VideoRuleStepProps {
  value: VideoAssignRules;
  onChange: (next: VideoAssignRules) => void;
  answerRows?: boolean;
}

export const VideoAttemptsStep: React.FC<VideoRuleStepProps> = ({
  value,
  onChange,
  answerRows = VIDEO_ANSWER_ROWS_READY,
}) => (
  <div className="space-y-1.5">
    <div className="flex min-h-8 flex-col justify-center">
      <AttemptLimitRow
        label="Attempts allowed"
        value={value.behavior.attemptLimit}
        onChange={(attemptLimit) =>
          onChange({ ...value, behavior: { ...value.behavior, attemptLimit } })
        }
      />
    </div>
    {answerRows && (
      <StepToggleRow
        label="Shuffle answer options"
        anchor={tourFieldAttr(
          'assign-rule.toggle',
          'assign',
          'shuffle-answers'
        )}
        checked={value.behavior.sessionOptions.shuffleAnswerOptions ?? true}
        onChange={(shuffleAnswerOptions) =>
          onChange(patchVideoBehaviorOptions(value, { shuffleAnswerOptions }))
        }
      />
    )}
  </div>
);

export const VideoPlaybackStep: React.FC<VideoRuleStepProps> = ({
  value,
  onChange,
  answerRows = VIDEO_ANSWER_ROWS_READY,
}) => {
  const p = value.player;
  const rewindAllowed = videoRewindAllowed(value, answerRows);
  const patch = (next: Parameters<typeof patchVideoPlayer>[1]) =>
    onChange(patchVideoPlayer(value, next));
  return (
    <div className="space-y-1.5">
      <StepToggleRow
        label="Allow skipping ahead"
        anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'allow-skipping')}
        checked={p.allowSkipping}
        onChange={(allowSkipping) => patch({ allowSkipping })}
      />
      <StepToggleRow
        label="Rewind on a wrong answer"
        anchor={tourFieldAttr(
          'assign-rule.toggle',
          'assign',
          'rewind-on-wrong'
        )}
        checked={rewindAllowed && p.requireCorrectAnswer}
        disabled={!rewindAllowed}
        onChange={(requireCorrectAnswer) => patch({ requireCorrectAnswer })}
      />
      <StepToggleRow
        label="Autoplay after a question"
        anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'autoplay')}
        checked={p.autoPlay}
        onChange={(autoPlay) => patch({ autoPlay })}
      />
    </div>
  );
};

export const VideoIntegrityStep: React.FC<VideoRuleStepProps> = ({
  value,
  onChange,
}) => {
  const { pageProtectionsOn } = useQuizRuleGates();
  const patch = (next: Parameters<typeof patchVideoBehaviorOptions>[1]) =>
    onChange(patchVideoBehaviorOptions(value, next));
  return (
    <div className="space-y-1.5">
      <FocusModeRows options={value.behavior.sessionOptions} patch={patch} />
      {pageProtectionsOn && (
        <BlockCopyPasteRow
          options={value.behavior.sessionOptions}
          patch={patch}
        />
      )}
    </div>
  );
};

export const VideoFeedbackStep: React.FC<VideoRuleStepProps> = ({
  value,
  onChange,
  answerRows = VIDEO_ANSWER_ROWS_READY,
}) => {
  if (!answerRows) return null;
  const o = value.behavior.sessionOptions;
  const rightWrong = o.showResultToStudent ?? true;
  const patch = (next: Parameters<typeof patchVideoBehaviorOptions>[1]) =>
    onChange(patchVideoBehaviorOptions(value, next));
  return (
    <div className="space-y-1.5">
      <StepToggleRow
        label="Show right or wrong after each answer"
        anchor={tourFieldAttr(
          'assign-rule.toggle',
          'assign',
          'show-right-wrong'
        )}
        checked={rightWrong}
        onChange={(showResultToStudent) => patch({ showResultToStudent })}
      />
      <StepToggleRow
        label="Show the correct answer when wrong"
        anchor={tourFieldAttr('assign-rule.toggle', 'assign', 'reveal-correct')}
        checked={rightWrong && (o.showCorrectAnswerToStudent ?? true)}
        disabled={!rightWrong}
        onChange={(showCorrectAnswerToStudent) =>
          patch({ showCorrectAnswerToStudent })
        }
      />
    </div>
  );
};
