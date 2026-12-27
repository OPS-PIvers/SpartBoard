/* eslint-disable react-refresh/only-export-components -- the harness reads a default { title, render } export */
import React, { useState } from 'react';
import type { QuizBehaviorSettings } from '@/types';
import { DEFAULT_QUIZ_BEHAVIOR } from '@/utils/quizBehavior';
import { QuizAttemptsStep } from './QuizAttemptsStep';
import { QuizIntegrityStep } from './QuizIntegrityStep';
import { QuizFeedbackStep } from './QuizFeedbackStep';
import { useQuizRuleGates } from './QuizRuleStepGates';
import {
  formatQuizAttemptsValue,
  formatQuizFeedbackValue,
  formatQuizIntegrityValue,
} from './QuizRuleStepValues';
import { Frame } from '@/components/common/library/assignStepper/RuleStepsFrame.dev';

const Preview: React.FC = () => {
  const [value, setValue] = useState<QuizBehaviorSettings>(() => ({
    ...structuredClone(DEFAULT_QUIZ_BEHAVIOR),
    sessionOptions: {
      ...structuredClone(DEFAULT_QUIZ_BEHAVIOR.sessionOptions),
      tabAwayAutoSubmit: true,
      tabAwayLimitSeconds: 30,
      showScoreOnSubmit: true,
    },
  }));
  const gates = useQuizRuleGates();
  const [open, setOpen] = useState(3);
  return (
    <div className="mx-auto max-w-xl space-y-1.5">
      <Frame
        n={3}
        open={open === 3}
        onOpen={() => setOpen(3)}
        title="Attempts and order"
        value={formatQuizAttemptsValue(value, gates)}
      >
        <QuizAttemptsStep value={value} onChange={setValue} />
      </Frame>
      <Frame
        n={4}
        open={open === 4}
        onOpen={() => setOpen(4)}
        title="Quiz integrity"
        value={formatQuizIntegrityValue(value, gates)}
      >
        <QuizIntegrityStep value={value} onChange={setValue} />
      </Frame>
      <Frame
        n={5}
        open={open === 5}
        onOpen={() => setOpen(5)}
        title="What students see"
        value={formatQuizFeedbackValue(value, gates)}
      >
        <QuizFeedbackStep
          value={value}
          onChange={setValue}
          handRaiseMode="teacher-choice"
        />
      </Frame>
    </div>
  );
};

export default {
  title: 'Quiz rule steps',
  render: () => <Preview />,
};
