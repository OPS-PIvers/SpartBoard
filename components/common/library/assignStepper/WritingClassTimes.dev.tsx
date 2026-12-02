// DEV-only: the Writing assign stepper with classes and no bell periods, for "Different time for each class" on /assign-stepper-dev.
/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React from 'react';
import type { ClassRoster, WritingAssignmentDefinition } from '@/types';
import { WritingAssignStepper } from '@/components/widgets/Writing/components/WritingAssignStepper';

const NAMES = [
  '(S1) Johnson, B ENGLISH 9(5) (18391)',
  '(S1) Johnson, B ENGLISH 9(6) (18358)',
  '(S1) Johnson, B ENGLISH 9(2) (18342)',
  '(S1) Johnson, B ENGLISH 9 ADVANCED(3) (18377)',
];

const ROSTERS: ClassRoster[] = NAMES.map((name, i) => ({
  id: `w${i + 1}`,
  name,
  driveFileId: null,
  studentCount: 24,
  createdAt: 0,
  classlinkClassId: `CL-w${i + 1}`,
  students: [],
}));

const ITEM: WritingAssignmentDefinition = {
  id: 'essay',
  title: 'Argument essay: Is homework worth it?',
  prompt: 'Take a side and support it.',
  grading: { mode: 'ungraded' },
  createdAt: 0,
  updatedAt: 0,
};

const Preview: React.FC = () => (
  <div className="mx-auto max-w-[560px]">
    <WritingAssignStepper
      isOpen
      item={ITEM}
      rosters={ROSTERS}
      onClose={() => undefined}
      onAssign={() => Promise.resolve(true)}
    />
  </div>
);

const preview = { title: 'Writing assign class times', render: Preview };
export default preview;
