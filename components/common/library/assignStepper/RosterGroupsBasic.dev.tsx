/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import { DEV_STUDENT_NAMES } from '@/components/common/library/assignStepper/devPeople.dev';
import React from 'react';
import type { ClassRoster } from '@/types';
import { RosterEditorModal } from '@/components/classes/RosterEditorModal';

const ROSTER: ClassRoster = {
  id: 'r1',
  name: 'Sample - Mock Period 1 (TEST)',
  driveFileId: null,
  studentCount: DEV_STUDENT_NAMES.length,
  createdAt: 0,
  students: DEV_STUDENT_NAMES.map(([f, l], i) => ({
    id: `s${i}`,
    firstName: f,
    lastName: l,
    pin: `${100 + i}`,
  })),
  groups: [
    { id: 'g1', name: 'Modified Assessments', studentIds: ['s1', 's2', 's5'] },
    { id: 'g2', name: 'Group A', studentIds: ['s9'] },
    {
      id: 'g3',
      name: 'Reading intervention with Ms. Halvorson-Kowalczyk',
      studentIds: ['s0', 's3', 's7', 's12', 's13', 's16', 's19', 's21', 's22'],
    },
  ],
  defaultOverridesByStudentId: {
    s1: { readAloud: true, speechToText: true, language: 'es' },
    s2: {
      readAloud: true,
      speechToText: true,
      language: 'es',
      timeMultiplier: 1.5,
    },
    s5: { readAloud: true, speechToText: true, language: 'es' },
    s3: { answerChoices: 2, modifiedQuestions: true },
  },
};

const Preview: React.FC = () => (
  <RosterEditorModal
    isOpen
    roster={ROSTER}
    onClose={() => undefined}
    onSave={() => undefined}
    readAloudAvailable
    speechToTextAvailable
  />
);

const preview = { title: 'Class groups and accommodations', render: Preview };
export default preview;
