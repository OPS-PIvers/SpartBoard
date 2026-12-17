// DEV-only: the Quiz assign stepper with a class password and student passwords on /assign-stepper-dev.
/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React, { useState } from 'react';
import type { ClassRoster, QuizBehaviorSettings } from '@/types';
import { QuizAssignStepper } from '@/components/widgets/QuizWidget/components/QuizAssignStepper';
import { getQuizAssignPrefill } from '@/utils/quizBehavior';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import { combineDateAndTime, getLocalIsoDate } from '@/utils/localDate';
import type { AssignPeriodAccessContext } from '../AssignPeriodAccessSection';
import { defaultWhenValue, type AssignWhenValue } from './assignWhenValue';
import {
  newPasswordGroup,
  type AssignPasswordsValue,
} from '@/utils/quizPasswords';
import type { AssignClassesValue } from './assignClassesValue';

const person = (id: string, first: string, last: string) => ({
  id,
  firstName: first,
  lastName: last,
  pin: id,
  classLinkSourcedId: `SID-${id}`,
});

const ROSTERS: ClassRoster[] = [
  {
    id: 'r3',
    name: 'AP US HISTORY A (3)',
    driveFileId: null,
    studentCount: 6,
    createdAt: 0,
    bellPeriod: { buildingId: 'hs', periodId: '3' },
    students: [
      person('a', 'Caelan', 'Manchester'),
      person('b', 'William', 'Johnson'),
      person('c', 'David', 'Bremer'),
      person('d', 'Clara', 'Rothbauer'),
      person('e', 'Solomon', 'Lyngstad'),
      person('f', 'Scarlett', 'Kelly'),
    ],
    groups: [{ id: 'g3', name: 'Reassess', studentIds: ['c', 'd'] }],
  },
  {
    id: 'r4',
    name: 'AP US HISTORY A (4)',
    driveFileId: null,
    studentCount: 4,
    createdAt: 0,
    bellPeriod: { buildingId: 'hs', periodId: '4' },
    students: [
      person('g', 'Ayaan', 'Hassan'),
      person('h', 'Kai', 'Johnson'),
      person('i', 'Linh', 'Bui'),
      person('j', 'Owen', 'Carlson'),
    ],
  },
];

const BELLS: Record<string, [string, string]> = {
  '3': ['22:10', '23:00'],
  '4': ['23:05', '23:55'],
};

const PERIOD_ACCESS: AssignPeriodAccessContext = {
  bellOptions: [],
  bellWindow: (roster, date) => {
    const bell = roster.bellPeriod && BELLS[roster.bellPeriod.periodId];
    if (!bell) return null;
    const day = getLocalIsoDate(date);
    const openAt = combineDateAndTime(day, bell[0]);
    const closeAt = combineDateAndTime(day, bell[1]);
    return openAt != null && closeAt != null ? { openAt, closeAt } : null;
  },
  onTagRoster: () => undefined,
};

const ref = (id: string) => ({
  kind: 'classlink' as const,
  sourcedId: `SID-${id}`,
});

const startingClasses = (): AssignClassesValue => ({
  classIds: ['r3', 'r4'],
  studentsByClass: {},
});

const startingPasswords = (): AssignPasswordsValue =>
  new URLSearchParams(window.location.search).get('empty') === '1'
    ? { everyone: '', groups: [] }
    : {
        everyone: 'Room 214',
        groups: [
          newPasswordGroup(
            [
              `classlink:${ref('c').sourcedId}`,
              `classlink:${ref('i').sourcedId}`,
            ],
            'Makeup 2'
          ),
          newPasswordGroup([`classlink:${ref('e').sourcedId}`], 'Testing room'),
        ],
      };

const Preview: React.FC = () => {
  const [classes, setClasses] = useState(startingClasses);
  const [when, setWhen] = useState<AssignWhenValue>(() => ({
    ...defaultWhenValue({
      activity: 'quiz',
      bellAvailable: true,
      manualAvailable: true,
    }),
    mode: 'scheduled',
  }));
  const [behavior, setBehavior] = useState<QuizBehaviorSettings>(() =>
    getQuizAssignPrefill(null)
  );
  const [targeting, setTargeting] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  const [passwords, setPasswords] = useState(startingPasswords);

  return (
    <div className="mx-auto max-w-[560px]">
      <QuizAssignStepper
        title="Unit 1 and 2 DBQ"
        rosters={ROSTERS}
        classes={classes}
        onClassesChange={setClasses}
        when={when}
        onWhenChange={setWhen}
        behavior={behavior}
        onBehaviorChange={setBehavior}
        periodAccess={PERIOD_ACCESS}
        modifications={{
          targeting,
          onTargetingChange: setTargeting,
          quizContext: { questions: [], rubrics: [] },
        }}
        passwords={{
          value: passwords,
          onChange: setPasswords,
          layout:
            new URLSearchParams(window.location.search).get('layout') ===
            'dialog'
              ? 'dialog'
              : 'rows',
        }}
        hasManualGrading={false}
        handRaiseMode="teacher-choice"
        submitLabel="Assign"
        onClose={() => undefined}
        onSubmit={() => undefined}
      />
    </div>
  );
};

const preview = { title: 'Quiz assign passwords', render: Preview };
export default preview;
