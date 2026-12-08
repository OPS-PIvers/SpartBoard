// DEV-only: the Quiz assign stepper on Scheduled with Opens Now, for "Closes: When ended" on /assign-stepper-dev (?closes=ended).
/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React, { useState } from 'react';
import type { ClassRoster, QuizBehaviorSettings } from '@/types';
import { QuizAssignStepper } from '@/components/widgets/QuizWidget/components/QuizAssignStepper';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { withRememberedWhen } from '@/hooks/useLastAssignWhen';
import { defaultWhenValue, type AssignWhenValue } from './assignWhenValue';
import type { AssignClassesValue } from './assignClassesValue';

const ROSTERS: ClassRoster[] = [
  {
    id: 'r1',
    name: 'Sample - Mock Period 1 (TEST)',
    driveFileId: null,
    studentCount: 24,
    createdAt: 0,
    students: [],
  },
];

const Preview: React.FC = () => {
  const [classes, setClasses] = useState<AssignClassesValue>({
    classIds: ['r1'],
    studentsByClass: {},
  });
  const [when, setWhen] = useState<AssignWhenValue>(() =>
    withRememberedWhen(
      defaultWhenValue({
        activity: 'quiz',
        bellAvailable: false,
        manualAvailable: true,
      }),
      {
        mode: 'scheduled',
        allowLate: false,
        manualLate: false,
        opens: 'now',
        closes:
          new URLSearchParams(window.location.search).get('closes') === 'ended'
            ? 'ended'
            : 'date',
        due: 'ended',
        dueTime: '23:59',
      },
      new Date(),
      false,
      true
    )
  );
  const [behavior, setBehavior] = useState<QuizBehaviorSettings>(() =>
    getQuizAssignPrefill(null)
  );

  return (
    <div className="mx-auto max-w-[560px]">
      <QuizAssignStepper
        title="OMS MCA Practice"
        rosters={ROSTERS}
        classes={classes}
        onClassesChange={setClasses}
        when={when}
        onWhenChange={setWhen}
        behavior={behavior}
        onBehaviorChange={setBehavior}
        hasManualGrading={false}
        handRaiseMode="teacher-choice"
        submitLabel="Assign"
        onClose={() => undefined}
        onSubmit={() => undefined}
      />
    </div>
  );
};

const preview = { title: 'Quiz assign closes when ended', render: Preview };
export default preview;
