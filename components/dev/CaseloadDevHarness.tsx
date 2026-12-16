// DEV-ONLY: Caseload against fixtures (/caseload-dev, auth bypass): `?empty=1` empty, `?norun=1` no run controls, `?page=supports` Student supports, `?drive=off` Notes before Drive.
import React, { useMemo, useRef, useState } from 'react';
import { AuthProvider } from '@/context/AuthContext';
import { DialogProvider } from '@/context/DialogContext';
import type { StaffSharedSets } from '@/utils/supportStaff/sharedAccommodations';
import type { QuizQuestion, QuizResponse } from '@/types';
import { CaseloadPage } from '@/components/supportStaff/caseload/CaseloadPage';
import { StudentSupportsPage } from '@/components/supportStaff/studentSupports/StudentSupportsPage';
import {
  teacherSetsForStudent,
  type StudentSupportsSource,
} from '@/utils/supportStaff/studentSupports';
import type { TeacherSharedSets } from '@/utils/supportStaff/sharedAccommodations';
import type { ClassRoster } from '@/types';
import type {
  CaseloadClass,
  CaseloadNow,
  CaseloadNowRow,
  CaseloadRunInput,
  CaseloadQuestionOrder,
  CaseloadRunLive,
  CaseloadRunSource,
  CaseloadSource,
  CaseloadStudentClass,
  CaseloadStudentWork,
  CaseloadDetailItem,
  CaseloadWorkItem,
  CaseloadWorkResult,
} from '@/utils/supportStaff/caseload';
import type { StudentVersionCalls } from '@/hooks/useStudentVersions';
import type {
  StudentVersionRow,
  SupportNoteRow,
  SupportNotesLatest,
  SupportStaffListEntry,
  SupportStaffRequestRow,
  SupportStaffLogRow,
} from '@/utils/supportStaff/contract';
import type { SupportNotesSource } from '@/utils/supportStaff/notes';

const NOW = Date.UTC(2026, 10, 30, 18);
const DAY = 86_400_000;

const QUESTIONS: QuizQuestion[] = [
  {
    id: 'q1',
    type: 'MC',
    text: 'Which fraction is equal to 1/2?',
    correctAnswer: '2/4',
    incorrectAnswers: ['1/3', '3/4', '2/3'],
    timeLimit: 0,
    points: 1,
  },
  {
    id: 'q2',
    type: 'FIB',
    text: '3/4 + 1/4 = ___',
    correctAnswer: '1',
    incorrectAnswers: [],
    timeLimit: 0,
    points: 1,
  },
  {
    id: 'q3',
    type: 'MC',
    text: 'Which is the largest?',
    correctAnswer: '7/8',
    incorrectAnswers: ['3/4', '5/8', '1/2'],
    timeLimit: 0,
    points: 1,
  },
] as QuizQuestion[];

// `?shuffled`: the quiz shuffles questions, so each student's numbers follow their own order.
const QUESTION_ORDER: CaseloadQuestionOrder | null = new URLSearchParams(
  window.location.search
).has('shuffled')
  ? { questions: QUESTIONS.map((q) => ({ id: q.id })), shuffle: true }
  : null;

const response = (
  uid: string,
  answers: [string, string][],
  done: boolean
): QuizResponse =>
  ({
    studentUid: uid,
    joinedAt: NOW - 3_600_000,
    status: done ? 'completed' : 'in-progress',
    answers: answers.map(([questionId, answer], i) => ({
      questionId,
      answer,
      answeredAt: NOW - 3_000_000 + i * 60_000,
    })),
    score: null,
    ...(done ? { submittedAt: NOW - 2_400_000 } : {}),
  }) as unknown as QuizResponse;

const CLASSES: CaseloadClass[] = [
  {
    teacherUid: 't1',
    teacherName: 'Jordan Lee',
    rosterId: 'r1',
    classlinkClassId: 'c1',
    className: 'Period 3 Math 7',
    students: [
      { sourcedId: 's1', givenName: 'Ana', familyName: 'Rivera' },
      {
        sourcedId: 's2',
        givenName: 'Mohammed',
        familyName: 'Abdul-Rahman Castellanos-Whitfield',
      },
      { sourcedId: 's3', givenName: 'Jo', familyName: 'Ng' },
    ],
    work: [
      {
        kind: 'quiz',
        sessionId: 'quiz-1',
        title: 'Fractions check',
        createdAt: NOW - DAY,
        openAt: null,
        dueAt: NOW + 2 * DAY,
        closeAt: null,
        studentIds: ['s1', 's2', 's3'],
        isNew: true,
      },
      {
        kind: 'quiz',
        sessionId: 'quiz-2',
        title: 'Fractions warm-up',
        createdAt: NOW - 2 * DAY,
        openAt: null,
        dueAt: NOW - DAY,
        closeAt: null,
        studentIds: ['s1', 's2', 's3'],
        isNew: false,
      },
      {
        kind: 'video-activity',
        sessionId: 'va-1',
        title: 'Equivalent fractions video',
        createdAt: NOW - 2 * DAY,
        openAt: null,
        dueAt: NOW + DAY,
        closeAt: null,
        studentIds: ['s1', 's3'],
        isNew: false,
      },
      {
        kind: 'guided-learning',
        sessionId: 'gl-1',
        title: 'Number line walk-through',
        createdAt: NOW - 3 * DAY,
        openAt: NOW + 3 * DAY,
        dueAt: null,
        closeAt: null,
        studentIds: ['s1', 's2', 's3'],
        isNew: true,
      },
      {
        kind: 'writing',
        sessionId: 'wr-1',
        title:
          'Explain how you compare two fractions with different denominators',
        createdAt: NOW - 6 * DAY,
        openAt: null,
        dueAt: NOW - DAY,
        closeAt: null,
        studentIds: ['s2'],
        isNew: false,
      },
    ],
  },
  {
    teacherUid: 't2',
    teacherName: 'Sam Okafor',
    rosterId: 'r2',
    classlinkClassId: 'c2',
    className: 'Biology 9 (Section 2)',
    students: [{ sourcedId: 's1', givenName: 'Ana', familyName: 'Rivera' }],
    work: [
      {
        kind: 'flashcards',
        sessionId: 'fc-1',
        title: 'Cell parts vocabulary',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW + 3 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: true,
      },
      {
        kind: 'mini-app',
        sessionId: 'ma-1',
        title: 'Osmosis lab simulation',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW + DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'flashcards',
        sessionId: 'aw-1',
        title: 'Organelle matching',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 2 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'quiz',
        sessionId: 'pj-1',
        title: 'Cell membrane check',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 3 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'writing',
        sessionId: 'wr-2',
        title: 'Lab report: plant and animal cells',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 4 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'quiz',
        sessionId: 'quiz-3',
        title: 'Cell structure quiz',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 4 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'guided-learning',
        sessionId: 'gl-2',
        title: 'Microscope parts tour',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 5 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
      {
        kind: 'video-activity',
        sessionId: 'va-2',
        title: 'Mitosis video',
        createdAt: NOW - 5 * DAY,
        openAt: null,
        dueAt: NOW - 5 * DAY,
        closeAt: null,
        studentIds: ['s1'],
        isNew: false,
      },
    ],
  },
];

const SCIENCE: CaseloadClass = {
  teacherUid: 't3',
  teacherName: 'Priya Patel',
  rosterId: 'r3',
  classlinkClassId: 'c3',
  className: 'Period 4 Science 7',
  students: [
    { sourcedId: 's4', givenName: 'Maya', familyName: 'Johnson' },
    { sourcedId: 's5', givenName: 'Bao', familyName: 'Nguyen' },
    { sourcedId: 's6', givenName: 'Chidi', familyName: 'Okonkwo' },
    { sourcedId: 's7', givenName: 'Elsa', familyName: 'Larsen' },
    { sourcedId: 's8', givenName: 'Sofía', familyName: 'Hernández' },
  ],
  work: [
    {
      kind: 'quiz',
      sessionId: 'quiz-4',
      title: 'Cells unit test',
      createdAt: NOW - 3_600_000,
      openAt: null,
      dueAt: NOW + DAY,
      closeAt: null,
      studentIds: ['s4', 's5', 's8'],
      isNew: true,
    },
    {
      kind: 'writing',
      sessionId: 'wr-3',
      title: 'Ecosystem essay',
      createdAt: NOW - DAY,
      openAt: null,
      dueAt: NOW + 2 * DAY,
      closeAt: null,
      studentIds: ['s6'],
      isNew: false,
    },
    {
      kind: 'quiz',
      sessionId: 'quiz-5',
      title: 'Food web vocabulary check',
      createdAt: NOW - DAY,
      openAt: null,
      dueAt: NOW,
      closeAt: null,
      studentIds: ['s7'],
      isNew: false,
    },
    {
      kind: 'video-activity',
      sessionId: 'va-3',
      title: 'Food webs video',
      createdAt: NOW - 2 * DAY,
      openAt: null,
      dueAt: NOW + DAY,
      closeAt: null,
      studentIds: ['s4', 's5', 's6', 's7', 's8'],
      isNew: false,
    },
  ],
};
CLASSES.push(SCIENCE);

const MIN = 60_000;
type NowFixture = Partial<CaseloadNowRow> &
  Pick<CaseloadNowRow, 'studentSourcedId' | 'sessionId'>;
/** The All students rows; clocks count from when the page first asks. */
const NOW_FIXTURES: (NowFixture & {
  minutesLeft?: number;
  /** Minutes since the student last did something. */
  idle?: number;
})[] = [
  {
    studentSourcedId: 's2',
    sessionId: 'quiz-1',
    status: 'inProgress',
    answered: 1,
    progress: { unit: 'answered', done: 1, total: 3 },
    idle: 1,
    handRaised: true,
    minutesLeft: 12,
  },
  {
    studentSourcedId: 's3',
    sessionId: 'quiz-1',
    status: 'notStarted',
    waitingForStart: true,
  },
  {
    studentSourcedId: 's1',
    sessionId: 'quiz-1',
    status: 'done',
    answered: 3,
    progress: { unit: 'answered', done: 3, total: 3 },
    idle: 40,
    submittedAt: NOW - 40 * MIN,
  },
  {
    studentSourcedId: 's1',
    sessionId: 'va-1',
    status: 'inProgress',
    answered: 2,
    progress: { unit: 'answered', done: 2, total: 6 },
    idle: 2,
  },
  {
    studentSourcedId: 's4',
    sessionId: 'quiz-4',
    status: 'inProgress',
    answered: 14,
    progress: { unit: 'answered', done: 14, total: 20 },
    idle: 1,
    minutesLeft: 3,
  },
  {
    studentSourcedId: 's5',
    sessionId: 'quiz-4',
    status: 'inProgress',
    answered: 8,
    progress: { unit: 'answered', done: 8, total: 20 },
    idle: 9,
    paused: true,
  },
  { studentSourcedId: 's8', sessionId: 'quiz-4', status: 'notStarted' },
  {
    studentSourcedId: 's6',
    sessionId: 'wr-3',
    status: 'inProgress',
    progress: { unit: 'words', done: 212, total: null },
    idle: 3,
    minutesLeft: 25,
  },
  {
    studentSourcedId: 's7',
    sessionId: 'quiz-5',
    status: 'inProgress',
    answered: 6,
    progress: { unit: 'answered', done: 6, total: 15 },
    idle: 26,
    timed: false,
  },
  { studentSourcedId: 's7', sessionId: 'va-3', status: 'notStarted' },
  { studentSourcedId: 's1', sessionId: 'ma-1', status: 'inProgress', idle: 75 },
  {
    studentSourcedId: 's1',
    sessionId: 'fc-1',
    status: 'inProgress',
    progress: {
      unit: 'mastered',
      done: 12,
      total: 30,
      buckets: { new: 6, learning: 5, familiar: 7, mastered: 12 },
    },
    idle: 3 * 24 * 60,
  },
  {
    studentSourcedId: 's1',
    sessionId: 'gl-1',
    status: 'inProgress',
    progress: { unit: 'slides', done: 7, total: 12 },
    idle: 18,
  },
];

function nowRows(at: number): CaseloadNowRow[] {
  return NOW_FIXTURES.map(({ minutesLeft, idle, ...f }) => {
    const cls = CLASSES.find((c) =>
      c.work.some((w) => w.sessionId === f.sessionId)
    );
    const work = cls?.work.find((w) => w.sessionId === f.sessionId);
    return {
      teacherUid: cls?.teacherUid ?? '',
      rosterId: cls?.rosterId ?? '',
      classlinkClassId: cls?.classlinkClassId ?? '',
      className: cls?.className ?? '',
      kind: work?.kind ?? 'quiz',
      title: work?.title ?? '',
      dueAt: work?.dueAt ?? null,
      status: 'notStarted',
      answered: null,
      submittedAt: null,
      locked: false,
      paused: false,
      waitingForStart: false,
      timed: minutesLeft !== undefined,
      deadline: minutesLeft !== undefined ? at + minutesLeft * MIN : null,
      handRaised: false,
      progress: null,
      activeAt: idle !== undefined ? at - idle * MIN : null,
      ...f,
    };
  });
}

/** All students rows that follow the run buttons. */
function nowFixture(run: CaseloadRunSource | undefined) {
  let rows: CaseloadNowRow[] | null = null;
  const load = () => {
    rows ??= nowRows(Date.now());
    return Promise.resolve({ rows: rows.map((r) => ({ ...r })), sessions: [] });
  };
  const wrapped: CaseloadRunSource | undefined = run && {
    ...run,
    // The open view agrees with All students for the same student.
    live: async (input, withQuestions) => {
      const base = await run.live(input, withQuestions);
      const r = (rows ?? nowRows(Date.now())).find(
        (x) =>
          x.studentSourcedId === input.studentSourcedId &&
          x.sessionId === input.sessionId
      );
      if (!r) return base;
      return {
        ...base,
        row: { ...base.row, status: r.status, answered: r.answered },
        paused: r.paused,
        handRaised: r.handRaised,
        waitingForStart: r.waitingForStart,
        timed: r.timed,
        deadline: r.deadline,
      };
    },
    act: (input, action, minutes) => {
      rows = (rows ?? nowRows(Date.now())).map((r) => {
        if (
          r.studentSourcedId !== input.studentSourcedId ||
          r.sessionId !== input.sessionId
        )
          return r;
        const next = { ...r };
        if (action === 'pause') next.paused = true;
        if (action === 'resume') next.paused = false;
        if (action === 'start') {
          next.waitingForStart = false;
          next.status = 'inProgress';
          next.answered = 0;
        }
        if (action === 'add-time' && next.deadline !== null)
          next.deadline += (minutes ?? 0) * MIN;
        if (action === 'end') {
          next.status = 'done';
          next.submittedAt = Date.now();
          next.paused = false;
          next.handRaised = false;
        }
        if (action === 'reopen') {
          next.status = 'inProgress';
          next.submittedAt = null;
        }
        return next;
      });
      return run.act(input, action, minutes);
    },
  };
  return { load, run: wrapped };
}

const WORK: Record<string, CaseloadWorkResult> = {
  'quiz-1': {
    kind: 'quiz',
    sessionId: 'quiz-1',
    title: 'Fractions check',
    dueAt: NOW + 2 * DAY,
    answersShown: false,
    questions: null,
    rows: [
      {
        sourcedId: 's1',
        status: 'done',
        percent: 67,
        awaitingGrade: false,
        submittedAt: NOW - 2_400_000,
        answered: 3,
        response: response(
          'u1',
          [
            ['q1', '2/4'],
            ['q2', '1'],
            ['q3', '3/4'],
          ],
          true
        ),
      },
      {
        sourcedId: 's2',
        status: 'inProgress',
        percent: null,
        awaitingGrade: false,
        submittedAt: null,
        answered: 1,
        response: response('u2', [['q1', '1/3']], false),
      },
      {
        sourcedId: 's3',
        status: 'notStarted',
        percent: null,
        awaitingGrade: false,
        submittedAt: null,
        answered: null,
        response: null,
      },
    ],
  },
};

WORK['quiz-2'] = {
  kind: 'quiz',
  sessionId: 'quiz-2',
  title: 'Fractions warm-up',
  dueAt: NOW - DAY,
  answersShown: true,
  questions: QUESTIONS,
  questionOrder: QUESTION_ORDER,
  rows: [
    {
      ...WORK['quiz-1'].rows[0],
    },
    {
      sourcedId: 's2',
      status: 'done',
      percent: 33,
      awaitingGrade: false,
      submittedAt: NOW - 2_000_000,
      answered: 3,
      response: response(
        'u2',
        [
          ['q1', '1/3'],
          ['q2', '1'],
          ['q3', '1/2'],
        ],
        true
      ),
    },
    {
      sourcedId: 's3',
      status: 'done',
      percent: 100,
      awaitingGrade: false,
      submittedAt: NOW - 1_800_000,
      answered: 3,
      response: response(
        'u3',
        [
          ['q1', '2/4'],
          ['q2', '1'],
          ['q3', '7/8'],
        ],
        true
      ),
    },
  ],
};

/** Any other work: the class's students, standing as All students shows them. */
const CARD_TERMS = [
  'Cell wall',
  'Nucleus',
  'Mitochondria',
  'Ribosome',
  'Chloroplast',
  'Vacuole',
  'Cytoplasm',
  'Cell membrane',
];
const CARD_LEVELS = [
  'mastered',
  'mastered',
  'familiar',
  'learning',
  'familiar',
  'new',
  'learning',
  'mastered',
] as const;
const DETAIL: Record<string, CaseloadDetailItem[]> = {
  'fc-1': CARD_TERMS.map((label, i) => ({ label, state: CARD_LEVELS[i] })),
  'gl-1': Array.from({ length: 12 }, (_, i) => ({
    label: [
      'Find zero on the line',
      'Mark one half',
      'Count quarters',
      'Compare 2/4 and 1/2',
    ][i % 4],
    state: i < 7 ? ('done' as const) : ('open' as const),
  })),
  'va-1': [
    {
      label: 'What does the top number of a fraction tell you?',
      state: 'done',
      answer: 'How many parts you have',
      correct: true,
    },
    {
      label: 'Which fraction is the same as 1/2?',
      state: 'done',
      answer: '3/4',
      correct: false,
    },
    { label: 'Why are 2/4 and 1/2 equal?', state: 'open', answer: null },
    {
      label: 'Draw 3/6 on a number line. What else equals it?',
      state: 'open',
      answer: null,
    },
    { label: 'Name two fractions equal to 2/3.', state: 'open', answer: null },
    { label: 'Which is bigger, 3/8 or 1/2?', state: 'open', answer: null },
  ],
};

const workFromNow = (sessionId: string, only?: string): CaseloadWorkResult => {
  const cls = CLASSES.find((c) =>
    c.work.some((w) => w.sessionId === sessionId)
  );
  const work = cls?.work.find((w) => w.sessionId === sessionId);
  const now = nowRows(Date.now());
  return {
    kind: work?.kind ?? 'quiz',
    sessionId,
    title: work?.title ?? '',
    dueAt: work?.dueAt ?? null,
    answersShown: false,
    questions: null,
    rows: (cls?.students ?? []).map((st) => {
      const r = now.find(
        (x) => x.sessionId === sessionId && x.studentSourcedId === st.sourcedId
      );
      return {
        sourcedId: st.sourcedId,
        status: r?.status ?? 'notStarted',
        percent: r?.status === 'done' ? 90 : null,
        awaitingGrade: false,
        submittedAt: r?.submittedAt ?? null,
        answered: r?.answered ?? null,
        progress: r?.progress ?? null,
        activeAt: r?.activeAt ?? null,
        response: null,
        ...(st.sourcedId === only ? { detail: DETAIL[sessionId] ?? null } : {}),
      };
    }),
  };
};

const HOUR = 3_600_000;
const ACCOMMODATIONS: StaffSharedSets = {
  wide: {
    override: { timeMultiplier: 1.5, readAloud: true, blockCopyPaste: true },
    cleared: [],
    changes: {
      timeMultiplier: {
        byEmail: 'casey.manager@orono.k12.mn.us',
        at: NOW - 26 * HOUR,
      },
      readAloud: {
        byEmail: 'casey.manager@orono.k12.mn.us',
        at: NOW - 26 * HOUR,
      },
    },
    carriedIn: false,
  },
  classes: [
    {
      teacherUid: 't1',
      classlinkClassId: 'c1',
      cls: {
        override: { answerChoices: 3 },
        cleared: [],
        changes: {
          answerChoices: {
            byEmail: 'jordan.lee@orono.k12.mn.us',
            at: NOW - 3 * HOUR,
          },
        },
        carriedIn: false,
        startHold: true,
      },
    },
  ],
};

const VERSIONS: StudentVersionRow[] = [
  {
    id: 'v1',
    questionId: 'q1',
    studentSourcedId: 's1',
    classlinkClassId: 'c1',
    authorEmail: 'jordan.lee@orono.k12.mn.us',
    updatedAt: NOW - 3 * HOUR,
    inUse: true,
    text: 'Which one is the same as one half?',
    stimuli: [],
  },
];

/** How each fixture student stands on each piece of work; anything not listed is not started. */
const PROGRESS: Record<string, Partial<CaseloadStudentWork>> = {
  's1:quiz-1': {
    status: 'done',
    percent: 67,
    submittedAt: NOW - 2_400_000,
  },
  's1:quiz-2': { status: 'done', percent: 67, submittedAt: NOW - DAY },
  's1:va-1': { status: 'inProgress' },
  's1:ma-1': { status: 'inProgress' },
  's1:wr-2': {
    status: 'done',
    percent: 88,
    awaitingGrade: true,
    submittedAt: NOW - 4 * DAY,
  },
  's1:quiz-3': { status: 'done', percent: 54, submittedAt: NOW - 4 * DAY },
  's1:gl-2': { status: 'done', percent: 100, submittedAt: NOW - 5 * DAY },
  's1:va-2': { status: 'done', percent: 72, submittedAt: NOW - 5 * DAY },
  's2:quiz-1': { status: 'inProgress' },
  's2:quiz-2': { status: 'done', percent: 33, submittedAt: NOW - DAY },
  's2:wr-1': {
    status: 'done',
    percent: 80,
    awaitingGrade: true,
    submittedAt: NOW - 2 * DAY,
  },
  's3:quiz-2': { status: 'done', percent: 100, submittedAt: NOW - DAY },
};

const CLOSED = [
  'quiz-2',
  'wr-1',
  'aw-1',
  'pj-1',
  'wr-2',
  'quiz-3',
  'gl-2',
  'va-2',
];

/** The session fields getCaseloadStudentV1 sends; fc-1 is a study set, so it lists under Resources. */
const harnessSession = (
  w: Omit<CaseloadWorkItem, 'studentIds'>,
  classlinkClassId: string
): Record<string, unknown> => {
  const closed = CLOSED.includes(w.sessionId);
  const study = w.sessionId === 'fc-1';
  return {
    status: closed ? 'ended' : 'active',
    classIds: [classlinkClassId],
    createdAt: w.createdAt,
    ...(closed ? { endedAt: (w.createdAt ?? NOW) + DAY } : {}),
    ...(w.dueAt !== null ? { dueAt: w.dueAt } : {}),
    ...(w.kind === 'flashcards' ? { kind: study ? 'study' : 'check' } : {}),
    workKind: study ? 'resource' : 'work',
  };
};

const studentClasses = (sid: string): CaseloadStudentClass[] =>
  CLASSES.filter((c) => c.students.some((s) => s.sourcedId === sid)).map(
    (c) => ({
      teacherUid: c.teacherUid,
      teacherName: c.teacherName,
      rosterId: c.rosterId,
      classlinkClassId: c.classlinkClassId,
      className: c.className,
      classPage:
        c.rosterId === 'r1'
          ? {
              teacherName: c.teacherName,
              agenda: {
                fileId: '1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789abcdEF',
                title: 'Math 7 agenda',
              },
              pinnedLinks: [
                { title: 'Fraction strips', url: 'https://example.com/strips' },
              ],
            }
          : null,
      work: c.work
        .filter((w) => w.studentIds.includes(sid))
        .map(({ studentIds: _ids, ...w }) => ({
          ...w,
          closed: CLOSED.includes(w.sessionId),
          session: harnessSession(w, c.classlinkClassId),
          status: 'notStarted' as const,
          percent: null,
          awaitingGrade: false,
          submittedAt: null,
          ...PROGRESS[`${sid}:${w.sessionId}`],
        })),
    })
  );

const logRow = (
  id: string,
  over: Partial<SupportStaffLogRow>
): SupportStaffLogRow => ({
  id,
  action: 'accommodations-changed',
  actorEmail: 'casey.manager@orono.k12.mn.us',
  at: NOW - DAY,
  staffEmail: 'casey.manager@orono.k12.mn.us',
  teacherUid: 't1',
  classlinkClassId: 'c1',
  studentSourcedId: 's1',
  detail: {},
  schoolYear: '2026-27',
  ...over,
});

const LOG: SupportStaffLogRow[] = [
  logRow('l1', {
    at: NOW - 3 * 3_600_000,
    actorEmail: 'jordan.lee@orono.k12.mn.us',
    staffEmail: null,
  }),
  logRow('l2', { at: NOW - 26 * 3_600_000 }),
  logRow('l3', {
    action: 'student-version-saved',
    actorEmail: 'jordan.lee@orono.k12.mn.us',
    staffEmail: null,
    at: NOW - 2 * DAY,
  }),
  logRow('l4', {
    action: 'grant-added',
    actorEmail: 'jordan.lee@orono.k12.mn.us',
    at: NOW - 10 * DAY,
  }),
  logRow('l5', { studentSourcedId: 's2', at: NOW - 4 * DAY }),
  logRow('l6', {
    action: 'run-add-time',
    studentSourcedId: 's2',
    detail: { kind: 'quiz', sessionId: 'quiz-1', minutes: 10 },
    at: NOW - 3_600_000,
  }),
];

const PIECE =
  '<p>The river was higher than anyone remembered.</p><p>We carried the boxes up to the second floor.</p>';

/** Run controls against fixtures that change as the buttons are used. */
function fixtureRun(): CaseloadRunSource {
  const held = new Map<string, CaseloadRunLive>();
  const liveFor = (input: CaseloadRunInput): CaseloadRunLive => {
    const id = `${input.kind}:${input.sessionId}:${input.studentSourcedId}`;
    const found = held.get(id);
    if (found) return found;
    const row = WORK[input.sessionId]?.rows.find(
      (r) => r.sourcedId === input.studentSourcedId
    ) ?? {
      sourcedId: input.studentSourcedId,
      status: 'inProgress' as const,
      percent: null,
      awaitingGrade: false,
      submittedAt: null,
      answered: null,
      response: null,
    };
    const made: CaseloadRunLive = {
      kind: input.kind,
      title: '',
      row,
      ended: false,
      locked: false,
      paused: false,
      // C25: fixture students who have not started wait for Start.
      waitingForStart: input.kind === 'quiz' && row.status === 'notStarted',
      timed: true,
      deadline: Date.now() + 12 * 60_000,
      handRaised: input.kind === 'quiz' && row.status === 'inProgress',
      tabWarnings: 0,
      response:
        input.kind === 'quiz'
          ? row.response
          : { status: 'writing', html: PIECE, summary: { wordCount: 17 } },
      questions: input.kind === 'quiz' ? QUESTIONS : null,
      questionOrder: input.kind === 'quiz' ? QUESTION_ORDER : null,
    } as CaseloadRunLive;
    held.set(id, made);
    return made;
  };
  return {
    live: (input) => Promise.resolve({ ...liveFor(input) }),
    act: (input, action, minutes) => {
      const cur = liveFor(input);
      const id = `${input.kind}:${input.sessionId}:${input.studentSourcedId}`;
      const next = { ...cur, row: { ...cur.row } };
      if (action === 'pause') next.paused = true;
      if (action === 'resume') next.paused = false;
      if (action === 'unlock') next.locked = false;
      if (action === 'start') next.waitingForStart = false;
      if (action === 'add-time' && next.deadline !== null)
        next.deadline += (minutes ?? 0) * 60_000;
      if (action === 'end') {
        next.row.status = 'done';
        next.row.submittedAt = Date.now();
        next.paused = false;
      }
      if (action === 'reopen') {
        next.row.status = 'inProgress';
        next.row.submittedAt = null;
      }
      held.set(id, next);
      return Promise.resolve();
    },
    paperCopy: (input) =>
      Promise.resolve({
        title: 'Fractions check',
        quizId: 'quiz-fractions',
        className: 'Period 3 Math 7',
        questions: [
          ...QUESTIONS.map((q) => ({
            id: q.id,
            type: q.type,
            text: q.text,
            timeLimit: 0,
            ...(q.type === 'MC'
              ? { choices: [q.correctAnswer, ...q.incorrectAnswers].sort() }
              : {}),
          })),
          {
            id: 'q4',
            type: 'free-response' as const,
            text: 'Explain how you know 2/4 and 1/2 are equal.',
            timeLimit: 0,
            points: 4,
          },
        ],
        stimuli: [],
        override: {
          modifiedQuestions: true,
          hiddenOptionIdsByQuestion: { q1: ['2/3'] },
          supports: [
            {
              kind: 'text' as const,
              title: 'Fraction strips',
              text: 'Use the fraction strips on your desk.',
            },
          ],
        },
        studentVersions: {},
        seat: {
          rosterId: input.rosterId,
          studentId: `row-${input.studentSourcedId}`,
          firstName:
            ROSTERS[0].students.find((s) => s.id === input.studentSourcedId)
              ?.firstName ?? '',
          lastName:
            ROSTERS[0].students.find((s) => s.id === input.studentSourcedId)
              ?.lastName ?? '',
        },
      }),
    savePaperCopy: () => Promise.resolve(),
  };
}

const rosterStudent = (id: string, firstName: string, lastName: string) => ({
  id,
  firstName,
  lastName,
  pin: '',
  classLinkSourcedId: id,
});

const ROSTERS = [
  {
    id: 'r1',
    name: 'Period 3 Math 7',
    driveFileId: null,
    studentCount: 6,
    createdAt: NOW - 90 * DAY,
    origin: 'classlink',
    classlinkClassId: 'c1',
    students: [
      rosterStudent('s1', 'Ana', 'Rivera'),
      rosterStudent('s2', 'Mohammed', 'Abdul-Rahman Castellanos-Whitfield'),
      rosterStudent('s3', 'Jo', 'Ng'),
      rosterStudent('s4', 'Sofía', 'Hernández'),
      rosterStudent('s5', 'Theo', 'Anderson'),
      rosterStudent('s6', 'Priya', 'Raman'),
    ],
  },
  {
    id: 'r2',
    name: 'Period 4 Math 7',
    driveFileId: null,
    studentCount: 3,
    createdAt: NOW - 90 * DAY,
    origin: 'classlink',
    classlinkClassId: 'c2',
    students: [
      rosterStudent('s7', 'Liam', "O'Connor"),
      rosterStudent('s8', 'Amara', 'Okafor'),
      rosterStudent('s9', 'Bao', 'Tran'),
    ],
  },
  {
    id: 'r3',
    name: 'Period 5 Math 7 Advisory and Intervention Block',
    driveFileId: null,
    studentCount: 2,
    createdAt: NOW - 90 * DAY,
    origin: 'classlink',
    classlinkClassId: 'c3',
    students: [
      rosterStudent('s1', 'Ana', 'Rivera'),
      rosterStudent('s8', 'Amara', 'Okafor'),
    ],
  },
] as unknown as ClassRoster[];

const staffStudent = (
  studentSourcedId: string,
  over: Partial<SupportStaffListEntry['students'][number]> = {}
) => ({
  studentSourcedId,
  route: 'teacher' as const,
  approval: 'approved' as const,
  addedByEmail: 'jordan.lee@orono.k12.mn.us',
  addedAt: NOW - 10 * DAY,
  ...over,
});

const STAFF: Record<string, SupportStaffListEntry[]> = {
  r1: [
    {
      staffEmail: 'casey.manager@orono.k12.mn.us',
      students: [staffStudent('s1'), staffStudent('s2'), staffStudent('s4')],
    },
    {
      staffEmail: 'pat.speech@orono.k12.mn.us',
      students: [
        staffStudent('s1', { route: 'admin', approval: 'pending' }),
        staffStudent('s5'),
      ],
    },
    {
      staffEmail: 'dana.el@orono.k12.mn.us',
      students: [staffStudent('s4'), staffStudent('s6')],
    },
  ],
  r2: [
    {
      staffEmail: 'casey.manager@orono.k12.mn.us',
      students: [staffStudent('s7'), staffStudent('s8')],
    },
    {
      staffEmail: 'morgan.para@orono.k12.mn.us',
      students: [staffStudent('s9', { approval: 'pending' })],
    },
  ],
  r3: [
    {
      staffEmail: 'casey.manager@orono.k12.mn.us',
      students: [staffStudent('s1', { route: 'admin' }), staffStudent('s8')],
    },
  ],
};

const set = (override: Record<string, unknown>, startHold = false) => ({
  override,
  cleared: [],
  changes: {},
  carriedIn: false,
  startHold,
});

/** The teacher's whole view: Class id, then student key. */
const TEACHER_SETS = {
  c1: {
    s1: {
      wide: ACCOMMODATIONS.wide,
      cls: ACCOMMODATIONS.classes[0].cls,
    },
    s2: {
      wide: set({ timeMultiplier: 2, speechToText: true }),
      cls: set({ modifiedQuestions: true }),
    },
    s4: { wide: set({ language: 'es', readAloud: true }), cls: null },
    s5: { wide: null, cls: set({ tabWarningThreshold: 'off' }, true) },
  },
  c2: {
    s7: { wide: set({ timeMultiplier: 'unlimited' }), cls: null },
    s8: { wide: set({ answerChoices: 2, readAloud: true }), cls: null },
  },
  c3: {
    s1: { wide: ACCOMMODATIONS.wide, cls: null },
    s8: { wide: set({ answerChoices: 2, readAloud: true }), cls: null },
  },
} as unknown as TeacherSharedSets;

const pendingRequests = (): SupportStaffRequestRow[] =>
  Object.entries(STAFF).flatMap(([rosterId, entries]) =>
    entries.flatMap((e) =>
      e.students
        .filter((st) => st.approval === 'pending')
        .map((st) => ({
          grantId: `${rosterId}|${e.staffEmail}|${st.studentSourcedId}`,
          staffEmail: e.staffEmail,
          rosterId,
          classlinkClassId: rosterId,
          studentSourcedId: st.studentSourcedId,
          approval: 'pending' as const,
          addedByEmail: 'admin@orono.k12.mn.us',
          addedAt: Date.UTC(2026, 10, 30),
        }))
    )
  );

const SUPPORTS: StudentSupportsSource = {
  loadStaff: (rosterId) =>
    Promise.resolve(structuredClone(STAFF[rosterId] ?? [])),
  removeStaff: () => Promise.resolve(),
  requests: {
    list: () => Promise.resolve(pendingRequests()),
    respond: ({ grantIds, decision }) => {
      for (const id of grantIds) {
        const [rosterId, email, sid] = id.split('|');
        const st = STAFF[rosterId]
          ?.find((e) => e.staffEmail === email)
          ?.students.find((x) => x.studentSourcedId === sid);
        if (st) st.approval = decision === 'approve' ? 'approved' : 'declined';
      }
      return Promise.resolve();
    },
  },
  loadLog: (sid) =>
    Promise.resolve(LOG.filter((r) => r.studentSourcedId === sid)),
  accommodations: {
    loadAll: () => Promise.resolve(TEACHER_SETS),
    load: (sid) =>
      Promise.resolve(teacherSetsForStudent(TEACHER_SETS, sid, 't1')),
    save: () => Promise.resolve(),
    setStartHold: () => Promise.resolve(),
  },
};

const note = (id: string, over: Partial<SupportNoteRow>): SupportNoteRow => ({
  id,
  replyTo: null,
  writerEmail: 'casey.manager@orono.k12.mn.us',
  writerName: 'Manager, Casey',
  mine: false,
  at: NOW - DAY,
  editedAt: null,
  unread: false,
  readerUids: ['t1', 't2'],
  text: '',
  ...over,
});

const NOTES: Record<string, SupportNoteRow[]> = {
  s1: [
    note('n1', {
      at: NOW - 2 * DAY,
      text: 'Ana does best with the passage read aloud before she starts. She used the full extra time on Friday.',
    }),
    note('n2', {
      replyTo: 'n1',
      writerEmail: 'jordan.lee@orono.k12.mn.us',
      writerName: 'Lee, Jordan',
      mine: true,
      at: NOW - DAY,
      text: 'Thanks. I will read it with her before Thursday’s quiz.',
    }),
    note('n2b', {
      replyTo: 'n1',
      at: NOW - 5 * HOUR,
      unread: true,
      text: 'Sounds good. I will be in the room for the second half of the period.',
    }),
    note('n3', {
      writerEmail: 'pat.speech@orono.k12.mn.us',
      writerName: 'Speech, Pat',
      at: NOW - 6 * DAY,
      readerUids: ['t1'],
      text: null,
    }),
    note('n4', {
      writerEmail: 'jordan.lee@orono.k12.mn.us',
      writerName: 'Lee, Jordan',
      mine: true,
      at: NOW - 4 * DAY,
      editedAt: NOW - 3 * DAY,
      text: 'Ana asked to sit near the front for tests. I moved her seat this week.',
    }),
  ],
  s2: [
    note('n5', {
      at: NOW - 3 * HOUR,
      unread: true,
      text: 'Mohammed is using speech to text for the written answers now. It is going well.',
    }),
  ],
  s8: [
    note('n6', {
      writerEmail: 'jordan.lee@orono.k12.mn.us',
      writerName: 'Lee, Jordan',
      mine: true,
      at: NOW - 2 * DAY,
      text: 'Amara finished the unit test early. Can we try 2 choices on the next quiz?',
    }),
  ],
};

/** In-memory notes; a saved, changed or deleted note shows at once and nothing leaves the page. */
function notesFixture(driveOff: boolean): SupportNotesSource {
  const rows: Record<string, SupportNoteRow[]> = structuredClone(NOTES);
  let connected = !driveOff;
  const all = () => Object.values(rows).flat();
  return {
    load: (sid) => {
      return Promise.resolve({
        notes: structuredClone(rows[sid] ?? []),
        teacherUids: ['t1', 't2'],
        teacherNames: { t1: 'Lee, Jordan', t2: 'Okafor, Sam' },
        driveConnected: connected,
      });
    },
    save: (n) => {
      const list = (rows[n.studentSourcedId] ??= []);
      list.push(
        note(`new-${all().length}`, {
          replyTo: n.replyTo ?? null,
          writerEmail: 'jordan.lee@orono.k12.mn.us',
          writerName: 'Lee, Jordan',
          mine: true,
          at: NOW,
          readerUids: n.teacherUids ?? ['t1', 't2'],
          text: n.text,
        })
      );
      return Promise.resolve();
    },
    edit: (id, text) => {
      const row = all().find((r) => r.id === id);
      if (row) {
        row.text = text;
        row.editedAt = NOW;
      }
      return Promise.resolve();
    },
    remove: (id) => {
      for (const [sid, list] of Object.entries(rows))
        rows[sid] = list.filter((r) => r.id !== id && r.replyTo !== id);
      return Promise.resolve();
    },
    connectDrive: () => {
      connected = true;
      return Promise.resolve(true);
    },
  };
}

/** The newest message per student, as getSupportNotesLatestV1 shapes it. */
const notesLatest = (keys: string[]): Promise<SupportNotesLatest> => {
  const students: SupportNotesLatest['students'] = {};
  for (const key of keys) {
    const list = NOTES[key] ?? [];
    if (list.length === 0) continue;
    const latest = [...list].sort(
      (a, b) => (b.editedAt ?? b.at) - (a.editedAt ?? a.at)
    )[0];
    students[key] = {
      latest,
      threads: list.filter((r) => r.replyTo === null).length,
      unread: list.filter((r) => r.unread).length,
    };
  }
  return Promise.resolve({ students });
};

const UNREAD = { caseload: { s1: 1, s2: 1 }, supports: { s1: 1, s2: 1 } };
const notesUnread = () => Promise.resolve(UNREAD);

export const CaseloadDevHarness: React.FC = () => (
  <DialogProvider>
    <AuthProvider>
      <Harness />
    </AuthProvider>
  </DialogProvider>
);

const Harness: React.FC = () => {
  const [{ empty, stuck, page, notes, run, loadNow }] = useState<{
    empty: boolean;
    stuck: boolean;
    page: string | null;
    notes: SupportNotesSource;
    run: CaseloadRunSource | undefined;
    loadNow: () => Promise<CaseloadNow>;
  }>(() => {
    const params = new URLSearchParams(window.location.search);
    const now = nowFixture(params.has('norun') ? undefined : fixtureRun());
    return {
      empty: params.has('empty'),
      stuck: params.has('loading'),
      page: params.get('page'),
      notes: notesFixture(params.get('drive') === 'off'),
      run: now.run,
      loadNow: now.load,
    };
  });
  const versions = useRef<StudentVersionRow[]>(VERSIONS);
  const source = useMemo<CaseloadSource>(
    () => ({
      loadCaseload: () => Promise.resolve(empty ? [] : CLASSES),
      loadStudent: (sid) => Promise.resolve(studentClasses(sid)),
      loadLog: (sid) =>
        Promise.resolve(LOG.filter((r) => r.studentSourcedId === sid)),
      notes,
      notesUnread,
      agendaEmbedUrl: () => 'about:blank',
      run,
      loadNow,
      loadWork: (input) =>
        Promise.resolve(
          WORK[input.sessionId] ??
            workFromNow(input.sessionId, input.studentSourcedId)
        ),
      accommodations: {
        load: () => Promise.resolve(ACCOMMODATIONS),
        save: () => Promise.resolve(),
        setStartHold: () => Promise.resolve(),
      },
      studentVersions: {
        questions: () =>
          Promise.resolve({
            quizId: 'quiz',
            questions: QUESTIONS.map((q) => ({ id: q.id, text: q.text })),
          }),
        calls: {
          list: () => Promise.resolve(versions.current),
          save: () => Promise.resolve(),
          choose: () => Promise.resolve(),
          remove: (id) => {
            versions.current = versions.current.filter((v) => v.id !== id);
            return Promise.resolve();
          },
        } satisfies StudentVersionCalls,
      },
    }),
    [empty, notes, run, loadNow]
  );
  const supports = useMemo(
    () => ({
      ...SUPPORTS,
      ...(stuck
        ? { loadStaff: () => new Promise<never>(() => undefined) }
        : {}),
      notes,
      notesUnread,
      notesLatest,
    }),
    [notes, stuck]
  );
  if (page === 'supports')
    return (
      <StudentSupportsPage
        source={supports}
        rosters={empty ? [] : ROSTERS}
        enabled
        onClose={() => undefined}
      />
    );
  return (
    <CaseloadPage source={source} enabled now={NOW} onClose={() => undefined} />
  );
};
