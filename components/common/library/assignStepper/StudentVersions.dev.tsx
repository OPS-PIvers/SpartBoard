import React, { useState } from 'react';
import type { ClassRoster } from '@/types';
import {
  EMPTY_ASSIGN_TARGETING_VALUE,
  type AssignTargetingValue,
} from '@/utils/studentTargetRef';
import type {
  StudentVersionContent,
  StudentVersionRow,
} from '@/utils/supportStaff/contract';
import { ModificationsView } from './ModificationsView';
import { StudentVersionEditor } from '../StudentVersionEditor';
import type { OverrideEditorQuestion } from '../OverrideEditorRow';

// Worst-case fixtures, built from parts so they read as data rather than copy.
const LONG_PROMPT = Array.from(
  { length: 6 },
  () => 'Using evidence from both sources, evaluate the settlers'
).join(' and ');
const LONG_ANSWER = Array.from(
  { length: 5 },
  () => 'Read the two texts again then write one sentence'
).join(' and ');

const DEMO_QUESTIONS: OverrideEditorQuestion[] = [
  {
    id: 'q1',
    label:
      'Explain how the author uses the setting to build tension in the first chapter.',
  },
  { id: 'q2', label: 'What is 3/4 + 1/8? Show your work.' },
  { id: 'q3', label: 'Which word best describes the narrator?' },
];

const WORST_QUESTIONS: OverrideEditorQuestion[] = [
  {
    id: 'q1',
    label: LONG_PROMPT,
  },
  ...Array.from({ length: 24 }, (_, i) => ({
    id: `w${i}`,
    label: `Question ${i + 2} with a long prompt about photosynthesis, cellular respiration and the carbon cycle`,
  })),
];

const T = Date.UTC(2026, 10, 30, 19, 5);
const row = (
  id: string,
  questionId: string,
  authorEmail: string,
  updatedAt: number,
  inUse: boolean,
  content: Partial<StudentVersionContent>
): StudentVersionRow => ({
  id,
  questionId,
  studentSourcedId: 'SID-a1',
  classlinkClassId: 'c2',
  authorEmail,
  updatedAt,
  inUse,
  text: content.text ?? null,
  stimuli: content.stimuli ?? [],
});

const DEMO_VERSIONS: StudentVersionRow[] = [
  row('v1', 'q1', 'jordan.case@orono.k12.mn.us', T, true, {
    text: 'How does the place in chapter 1 make the story feel tense? Use one detail.',
  }),
  row('v2', 'q1', 'mia.el@orono.k12.mn.us', T - 3_600_000, false, {
    text: 'What place is chapter 1 in? How does it make you feel?',
  }),
  row('v3', 'q2', 'jordan.case@orono.k12.mn.us', T - 86_400_000, true, {
    stimuli: [{ id: 's1', type: 'text', text: 'Fraction strips: 1/4 = 2/8' }],
  }),
];

const WORST_VERSIONS: StudentVersionRow[] = [
  ...DEMO_VERSIONS,
  row(
    'v4',
    'q1',
    'alexandria.vandermeulen-oconnell.special.education@orono.k12.mn.us',
    T - 7_200_000,
    false,
    {
      text: LONG_ANSWER,
    }
  ),
];

const ROSTERS: ClassRoster[] = [
  {
    id: 'p2',
    name: 'Period 2 English',
    driveFileId: 'f2',
    studentCount: 3,
    createdAt: 0,
    classlinkClassId: 'c2',
    students: [
      {
        id: 'a1',
        firstName: 'Maya',
        lastName: 'Alvarez',
        pin: 'a1',
        classLinkSourcedId: 'SID-a1',
      },
      {
        id: 'a2',
        firstName: 'Ivan',
        lastName: 'Petrov',
        pin: 'a2',
        classLinkSourcedId: 'SID-a2',
      },
      {
        id: 'a3',
        firstName: 'Owen',
        lastName: 'Brooks',
        pin: 'a3',
        classLinkSourcedId: 'SID-a3',
      },
    ],
  },
];

const noop = async () => {
  await new Promise((r) => setTimeout(r, 400));
};

// eslint-disable-next-line react-refresh/only-export-components -- the harness default export is a preview object, not a component
const Preview: React.FC = () => {
  const [worst, setWorst] = useState(false);
  const [asStaff, setAsStaff] = useState(false);
  const [paper, setPaper] = useState(false);
  const [open, setOpen] = useState(true);
  const [value, setValue] = useState<AssignTargetingValue>(
    EMPTY_ASSIGN_TARGETING_VALUE
  );
  return (
    <div className="flex flex-wrap items-start gap-8">
      <div className="flex w-full flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={worst}
            onChange={(e) => setWorst(e.target.checked)}
          />
          Worst case data
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={asStaff}
            onChange={(e) => setAsStaff(e.target.checked)}
          />
          As support staff
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={paper}
            onChange={(e) => setPaper(e.target.checked)}
          />
          On paper
        </label>
        <button
          type="button"
          className="underline"
          onClick={() => setOpen(true)}
        >
          Open dialog
        </button>
      </div>
      <div className="h-[640px] w-full max-w-xl overflow-hidden rounded-2xl bg-white shadow-2xl">
        <ModificationsView
          activityTitle="Chapter 1 check"
          rosters={ROSTERS}
          value={value}
          onChange={setValue}
          onBack={() => undefined}
          quizMode
          quizContext={{
            questions: DEMO_QUESTIONS,
            rubrics: [],
            studentVersions: {
              teacherUid: 'dev',
              quizId: 'dev-quiz',
              myEmail: 'teacher@orono.k12.mn.us',
            },
          }}
        />
      </div>
      <StudentVersionEditor
        key={`${worst}-${asStaff}`}
        isOpen={open}
        onClose={() => setOpen(false)}
        studentName={
          worst
            ? 'Vandermeulen-Oconnell, Alexandria Maria-Josefina'
            : 'Alvarez, Maya'
        }
        questions={worst ? WORST_QUESTIONS : DEMO_QUESTIONS}
        versions={worst ? WORST_VERSIONS : DEMO_VERSIONS}
        myEmail={
          asStaff ? 'jordan.case@orono.k12.mn.us' : 'teacher@orono.k12.mn.us'
        }
        canRemoveAny={!asStaff}
        onPaper={paper}
        onSave={noop}
        onRemove={noop}
        onChoose={asStaff ? undefined : noop}
        uploadPicture={async () => {
          await noop();
          return '1A2b3C4d5E6f7G8h9I0j';
        }}
      />
    </div>
  );
};

const preview = {
  title: 'Student versions',
  render: () => <Preview />,
};

export default preview;
