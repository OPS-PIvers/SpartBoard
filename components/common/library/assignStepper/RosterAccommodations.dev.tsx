/* eslint-disable react-refresh/only-export-components -- default export is a harness preview record */
import React from 'react';
import type { ClassRoster } from '@/types';
import { RosterEditorModal } from '@/components/classes/RosterEditorModal';
import { pinPerson } from '@/components/common/library/assignStepper/devPeople.dev';

const ROSTER: ClassRoster = {
  id: 'r1',
  name: 'Sample - Mock Period 1 (TEST)',
  driveFileId: null,
  studentCount: 6,
  createdAt: 0,
  students: [
    pinPerson('a', 'Hamza', 'Abdi'),
    pinPerson('b', 'Margaret', 'Anderson-Whitfield'),
    pinPerson('c', 'Linh', 'Bui'),
    pinPerson('d', 'Owen', 'Carlson'),
    pinPerson('e', 'Sofia', 'Diaz'),
    pinPerson('f', 'J', 'Erickson'),
  ],
  groups: [
    { id: 'mods', name: 'Modified Assessments', studentIds: ['b', 'c', 'f'] },
  ],
  defaultOverridesByStudentId: {
    b: { readAloud: true, speechToText: true, language: 'es' },
    c: {
      readAloud: true,
      speechToText: true,
      language: 'es',
      timeMultiplier: 1.5,
    },
    f: { readAloud: true, speechToText: true, language: 'es' },
    d: { answerChoices: 2, modifiedQuestions: true },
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

const preview = { title: 'Class accommodations by group', render: Preview };
export default preview;
