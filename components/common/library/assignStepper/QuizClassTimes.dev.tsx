// DEV-only: the Quiz assign stepper with classes and no bell periods, for "Different time for each class" on /assign-stepper-dev (?classes=4).
/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React, { useState } from 'react';
import type { ClassRoster, QuizBehaviorSettings } from '@/types';
import { QuizAssignStepper } from '@/components/widgets/QuizWidget/components/QuizAssignStepper';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import { defaultWhenValue, type AssignWhenValue } from './assignWhenValue';
import type { AssignClassesValue } from './assignClassesValue';

const NAMES = [
  '(S1) Johnson, B EARTH SCIENCE(5) (18391)',
  '(S1) Johnson, B EARTH SCIENCE(6) (18358)',
  '(S1) Johnson, B EARTH SCIENCE(2) (18342)',
  '(S1) Johnson, B EARTH SCIENCE(3) (18377)',
  '(S1) Johnson, B EARTH SCIENCE ADVANCED(7) (18401)',
  '(S1) Johnson, B EARTH SCIENCE(8) (18415)',
];

const ROSTERS: ClassRoster[] = NAMES.map((name, i) => ({
  id: `r${i + 1}`,
  name,
  driveFileId: null,
  studentCount: 24,
  createdAt: 0,
  students: [],
}));

const startingClasses = (): AssignClassesValue => {
  const n = Number(new URLSearchParams(window.location.search).get('classes'));
  const count = n >= 1 && n <= ROSTERS.length ? n : 2;
  return {
    classIds: ROSTERS.slice(0, count).map((r) => r.id),
    studentsByClass: {},
  };
};

const Preview: React.FC = () => {
  const [classes, setClasses] = useState(startingClasses);
  const [when, setWhen] = useState<AssignWhenValue>(() => ({
    ...defaultWhenValue({
      activity: 'quiz',
      bellAvailable: false,
      manualAvailable: true,
    }),
    mode: 'scheduled',
  }));
  const [behavior, setBehavior] = useState<QuizBehaviorSettings>(() =>
    getQuizAssignPrefill(null)
  );

  return (
    <div className="mx-auto max-w-[560px]">
      <QuizAssignStepper
        title="Unit 6: Weathering, Erosion, Deposition, and Mass Movement"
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

const preview = { title: 'Quiz assign class times', render: Preview };
export default preview;
