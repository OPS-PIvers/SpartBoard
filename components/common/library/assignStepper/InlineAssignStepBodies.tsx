import React, { useContext } from 'react';
import { useTranslation } from 'react-i18next';
import type { ClassRoster, QuizBehaviorSettings } from '@/types';
import { useQuizHandRaiseMode } from '@/hooks/useQuizHandRaiseMode';
import { StepToggleRow } from './QuizStepRows';
import { AssignWhenStep } from './AssignWhenStep';
import type { AssignWhenValue } from './assignWhenValue';
import { getAssignStepTitle } from './assignSteps';
import { useQuizRuleGates } from './QuizRuleStepGates';
import { quizRuleStepDefs } from './quizRuleStepDefs';
import { videoRuleStepDefs } from './videoRuleStepDefs';
import type { VideoAssignRules } from './VideoRuleStepValues';
import { tourAttr } from '@/config/tourAnchors';
import { AuthContext } from '@/context/AuthContextValue';

export interface InlineAssignStepBodiesProps {
  activity: 'quiz' | 'video';
  when: AssignWhenValue;
  onWhenChange: (next: AssignWhenValue) => void;
  rosters: ClassRoster[];
  behavior?: QuizBehaviorSettings;
  onBehaviorChange?: (next: QuizBehaviorSettings) => void;
  videoRules?: VideoAssignRules | null;
  onVideoRulesChange?: (next: VideoAssignRules) => void;
  disabled?: boolean;
  windowOn?: boolean;
  onWindowOnChange?: (on: boolean) => void;
}

const Section: React.FC<{ title: string; children: React.ReactNode }> = ({
  title,
  children,
}) => (
  <section aria-label={title} className="space-y-2 py-4 first:pt-0 last:pb-0">
    <h3 className="text-sm font-bold text-slate-800">{title}</h3>
    {children}
  </section>
);

export const InlineAssignStepBodies: React.FC<InlineAssignStepBodiesProps> = ({
  activity,
  when,
  onWhenChange,
  rosters,
  behavior,
  onBehaviorChange,
  videoRules,
  onVideoRulesChange,
  disabled = false,
  windowOn = true,
  onWindowOnChange,
}) => {
  const { t } = useTranslation();
  const gates = useQuizRuleGates();
  const handRaiseMode = useQuizHandRaiseMode();
  const auth = useContext(AuthContext);
  const ruleSteps =
    activity === 'quiz' && behavior && onBehaviorChange
      ? quizRuleStepDefs({
          value: behavior,
          onChange: onBehaviorChange,
          gates,
          handRaiseMode,
          readAloudAvailable:
            auth?.canAccessFeature('quiz-read-aloud') === true,
        })
      : activity === 'video' && videoRules && onVideoRulesChange
        ? videoRuleStepDefs({
            value: videoRules,
            onChange: onVideoRulesChange,
            pageProtectionsOn: gates.pageProtectionsOn,
          })
        : [];
  const scheduleLabel = t('assignTargeting.scheduleLabel', 'Schedule');
  return (
    <fieldset
      disabled={disabled}
      data-testid="inline-assign-step-bodies"
      className="min-w-0 divide-y divide-slate-200"
    >
      <Section title={getAssignStepTitle('when', activity, { kind: 'work' })}>
        {onWindowOnChange && (
          <StepToggleRow
            label={scheduleLabel}
            checked={windowOn}
            onChange={onWindowOnChange}
            anchor={tourAttr('assign-when.window')}
          />
        )}
        {windowOn && (
          <AssignWhenStep
            value={when}
            onChange={onWhenChange}
            variant="when"
            rosters={rosters}
          />
        )}
      </Section>
      {ruleSteps.map((step) => (
        <Section key={step.id} title={step.title}>
          {step.body}
        </Section>
      ))}
    </fieldset>
  );
};

export const InlineVideoRuleBodies: React.FC<{
  value: VideoAssignRules;
  onChange: (next: VideoAssignRules) => void;
  disabled?: boolean;
}> = ({ value, onChange, disabled = false }) => (
  <fieldset
    disabled={disabled}
    data-testid="inline-video-rule-bodies"
    className="min-w-0 divide-y divide-slate-200"
  >
    {videoRuleStepDefs({ value, onChange }).map((step) => (
      <Section key={step.id} title={step.title}>
        {step.body}
      </Section>
    ))}
  </fieldset>
);
