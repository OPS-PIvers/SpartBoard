// Writing sessions, a class's pieces, frozen drafts and a Writing record, so the Playground's working Writing widget reaches every view.

import React from 'react';
import type {
  ClassRoster,
  WritingAssignmentDefinition,
  WritingAssignmentRecord,
  WritingAssignmentSession,
  WritingDraft,
  WritingGrading,
  WritingPeerMark,
  WritingResponse,
  WritingResponseStatus,
  WritingResponseSummary,
} from '@/types';
import { writingMaxPoints } from '@/utils/writingGrading';
import {
  WritingAssignedFixture,
  type WritingClassCounts,
} from '@/components/widgets/Writing/components/writingAssignedFixture';
import {
  PERIOD_1,
  PERIOD_1_STUDENTS,
  PERIOD_3,
  PERIOD_3_STUDENTS,
  type MockStudent,
} from './playgroundClassMocks';
import { buildWritingRecordSample } from './writingRecordSample';
import { WRITING_SAMPLE_ASSIGNMENTS } from './widgetGrader/fixtures/writingSamples';
import { HARNESS_UID, userPath } from './widgetGrader/fixtures/types';

type Docs = Record<string, Record<string, unknown>>;

const NOW = Date.now();
const MIN = 60_000;
const DAY = 24 * 60 * MIN;

const NARRATIVES = [
  [
    'The summer I turned eleven, my grandmother handed me the keys to her old bike and told me to ride to the lake by myself.',
    'I had never gone farther than the end of our street alone. Every car that passed seemed to slow down just to look at me.',
    'When I reached the water, I sat on the dock and realized nobody knew exactly where I was. That felt scary and wonderful at once.',
  ],
  [
    'I used to think my little brother was just loud. Then he got lost at the state fair for twenty minutes.',
    'I ran past the corn dog stands calling his name until my voice cracked. A police officer found him by the goats, eating cotton candy.',
    'Now when he is loud, I remember how quiet the fair felt without him.',
  ],
  [
    'Moving to Minnesota in January changed how I see snow. In Texas it was a day off. Here it is just Tuesday.',
    'My neighbor showed me how to layer socks and how to walk like a penguin on ice. I fell anyway.',
    'By March I was the one telling new kids that minus ten is not that bad.',
  ],
  [
    'My grandfather taught me to fix a bicycle chain in his garage. I thought it would take five minutes. It took all afternoon.',
    'He never once took the wrench from my hands. When the chain slipped for the third time, he only said, "Again."',
    'Now, whenever something feels too hard, I hear that one word.',
  ],
];

const ARGUMENTS = [
  [
    'Our school should start the day later. Teenagers fall asleep later at night, so early classes cut into the sleep they need.',
    'The article says researchers found students learn better with more rest. A tired student cannot focus in first hour, no matter how hard they try.',
    'Some families worry about sports and jobs. Practices could move a little later, and the gain in learning is worth it.',
  ],
  [
    'Starting school later sounds nice, but it would cause more problems than it solves.',
    'Sports would end after dark, and many students work after school to help their families. The article admits families worry about this.',
    'Instead of moving the whole day, the school should stop giving homework that keeps us up past midnight.',
  ],
  [
    'I think school should start later because I am always tired.',
    'In the article it says teenagers fall asleep later. That is true for me and my friends.',
  ],
];

const REVIEWS = [
  [
    'I would recommend Hatchet to a friend who likes adventure.',
    'First, the plane crash in chapter one grabs you right away. Second, Brian has to solve every problem alone. Third, the ending surprised me.',
  ],
  [
    'Wonder is a book everyone should read.',
    'It shows what it feels like to be the new kid. The chapters switch narrators, so you see every side. It made me laugh and cry.',
  ],
];

const html = (paras: string[]): string =>
  paras.map((p) => `<p>${p}</p>`).join('');
const wordsIn = (paras: string[]): number =>
  paras.join(' ').split(/\s+/).filter(Boolean).length;

const summary = (
  paras: string[],
  minutes: number,
  extra: Partial<WritingResponseSummary> = {}
): WritingResponseSummary => ({
  wordCount: wordsIn(paras),
  savedAt: NOW - minutes * MIN,
  writingMs: (18 + wordsIn(paras) / 8) * MIN,
  sessions: 1 + (wordsIn(paras) % 2),
  pasteCount: 0,
  pastedChars: 0,
  untypedCount: 0,
  untypedChars: 0,
  awayMs: 0,
  awayCount: 0,
  ...extra,
});

const pick = (lib: WritingAssignmentDefinition['id']) => {
  const def = WRITING_SAMPLE_ASSIGNMENTS.find((a) => a.id === lib);
  if (!def) throw new Error(`no sample Writing item ${lib}`);
  return def;
};

interface SampleRun {
  id: string;
  itemId: string;
  status: 'active' | 'ended';
  classes: { id: string; name: string; students: MockStudent[] }[];
  texts: string[][];
  /** Each student's state, by place in the class list; missing means not opened yet. */
  states: (WritingResponseStatus | null)[];
  startedDaysAgo: number;
  dueInDays: number;
}

const RUNS: SampleRun[] = [
  {
    id: 'ws-1',
    itemId: 'writing-0',
    status: 'active',
    classes: [
      { ...PERIOD_1, students: PERIOD_1_STUDENTS },
      { ...PERIOD_3, students: PERIOD_3_STUDENTS },
    ],
    texts: NARRATIVES,
    states: [
      'turned-in',
      'draft',
      'turned-in',
      'revising',
      'draft',
      'returned',
      'turned-in',
      'draft',
      null,
      'turned-in',
      'draft',
      'returned',
      null,
      'turned-in',
      'draft',
      'turned-in',
      'draft',
      null,
      'turned-in',
      'draft',
      'turned-in',
      'returned',
      'draft',
      null,
    ],
    startedDaysAgo: 1,
    dueInDays: 2,
  },
  {
    id: 'ws-2',
    itemId: 'writing-1',
    status: 'active',
    classes: [{ ...PERIOD_1, students: PERIOD_1_STUDENTS }],
    texts: ARGUMENTS,
    states: [
      'turned-in',
      'returned',
      'returned',
      'turned-in',
      'revising',
      'returned',
      'draft',
      'turned-in',
      'returned',
      'returned',
      'draft',
      'returned',
      null,
      'turned-in',
    ],
    startedDaysAgo: 3,
    dueInDays: 1,
  },
  {
    id: 'ws-3',
    itemId: 'writing-3',
    status: 'ended',
    classes: [{ ...PERIOD_3, students: PERIOD_3_STUDENTS }],
    texts: REVIEWS,
    states: [
      'returned',
      'turned-in',
      'returned',
      'turned-in',
      'returned',
      'turned-in',
      'returned',
      'turned-in',
      null,
      'turned-in',
    ],
    startedDaysAgo: 9,
    dueInDays: -5,
  },
];

// Peer review partners in the argument essay: each student reads the next one's writing.
const PEER_GROUPS = [
  { members: ['stu-01', 'stu-02', 'stu-03'] },
  { members: ['stu-04', 'stu-05', 'stu-06'] },
];

const PEER_MARKS: WritingPeerMark[] = [
  {
    id: 'pm-1',
    by: 'stu-03',
    kind: 'comment',
    start: 0,
    end: 47,
    quote: 'Our school should start the day later.',
    body: 'Strong claim. Maybe name our school?',
    status: 'open',
    createdAt: NOW - 50 * MIN,
  },
  {
    id: 'pm-2',
    by: 'stu-03',
    kind: 'edit',
    start: 120,
    end: 129,
    quote: 'first hour',
    insert: 'first period',
    status: 'accepted',
    createdAt: NOW - 48 * MIN,
    resolvedAt: NOW - 30 * MIN,
  },
];

const scoreFor = (
  grading: WritingGrading,
  n: number
): Pick<WritingDraft['grade'] & object, 'pointsAwarded' | 'rubricScores'> => {
  if (grading.mode === 'rubric') {
    const rubricScores = grading.rubricSnapshot.criteria.map((c, i) => {
      const level = c.levels[c.levels.length - 1 - ((n * (i + 2)) % 3)];
      return { criterionId: c.id, levelId: level.id, points: level.points };
    });
    return {
      rubricScores,
      pointsAwarded: rubricScores.reduce((s, r) => s + r.points, 0),
    };
  }
  const max = writingMaxPoints(grading);
  return max === null
    ? {}
    : { pointsAwarded: Math.max(0, max - ((n * 3) % 9)) };
};

const FEEDBACK = [
  'Your opening pulls me right in. Show more of how you felt in the middle.',
  'Clear and well organized. Add one more detail a reader can picture.',
  'Good start. Read it aloud once and fix the run-on sentences.',
];

const liveWriting = (): {
  firestoreDocs: Docs;
  rosters: ClassRoster[];
  Wrapper: React.FC<{ children: React.ReactNode }>;
} => {
  const docs: Docs = {};
  const record = buildWritingRecordSample();
  const counts: Record<string, Record<string, WritingClassCounts>> = {};
  const grading: Record<string, Pick<WritingAssignmentSession, 'grading'>> = {};
  RUNS.forEach((run) => {
    const def = pick(run.itemId);
    const classIds = run.classes.map((c) => c.id);
    const periodNames = run.classes.map((c) => c.name);
    const createdAt = NOW - run.startedDaysAgo * DAY;
    const dueAt = NOW + run.dueInDays * DAY;
    const endedAt = run.status === 'ended' ? NOW - 4 * DAY : undefined;
    const peer = run.id === 'ws-2';
    const session: WritingAssignmentSession = {
      id: run.id,
      teacherUid: HARNESS_UID,
      itemId: def.id,
      title: def.title,
      prompt: def.prompt,
      ...(def.stimuli?.length ? { stimuli: def.stimuli } : {}),
      minWords: def.minWords,
      maxWords: def.maxWords,
      grading: def.grading,
      allowPaste: false,
      recordingNotice: true,
      studentCanViewRecord: false,
      spellCheck: true,
      classIds,
      classId: classIds[0],
      periodNames,
      status: run.status,
      dueAt,
      ...(peer
        ? { peerReview: { access: 'comment', startedAt: NOW - DAY } }
        : {}),
      createdAt,
      updatedAt: NOW - 5 * MIN,
      ...(endedAt ? { endedAt } : {}),
    };
    docs[`writing_assignment_sessions/${run.id}`] = { ...session };
    const rec: WritingAssignmentRecord = {
      id: run.id,
      sessionId: run.id,
      itemId: def.id,
      title: def.title,
      teacherUid: HARNESS_UID,
      status: run.status,
      createdAt,
      updatedAt: NOW - 5 * MIN,
      classIds,
      periodNames,
      dueAt,
      ...(endedAt ? { endedAt } : {}),
      ...(peer ? { peerGroups: PEER_GROUPS } : {}),
    };
    docs[userPath(`writing_assignment_records/${run.id}`)] = { ...rec };

    const students = run.classes.flatMap((c) =>
      c.students.map((s) => ({ s, classId: c.id }))
    );
    const max = writingMaxPoints(def.grading);
    grading[run.id] = { grading: def.grading };
    counts[run.id] = {
      '': {
        turnedIn: run.states.filter((x) => x === 'turned-in').length,
        returned: run.states.filter((x) => x === 'returned').length,
      },
    };
    students.forEach(({ s, classId }, n) => {
      const status = run.states[n];
      if (!status) return;
      const paras = run.texts[n % run.texts.length];
      const base = `writing_assignment_sessions/${run.id}/responses/${s.uid}`;
      const minutes = status === 'draft' ? n % 4 : 30 + n * 7;
      // The first student's piece carries a full Writing record, two drafts deep.
      const recorded = run.id === 'ws-1' && n === 0;
      const sum = recorded
        ? record.summary
        : summary(paras, minutes, {
            ...(n % 5 === 1 ? { awayMs: 72_000, awayCount: 2 } : {}),
            ...(n % 7 === 3 ? { pasteCount: 1, pastedChars: 64 } : {}),
          });
      const body = recorded
        ? html([
            'The morning of the science fair, I dropped my volcano in the parking lot. Baking soda went everywhere, and the cone folded in half.',
            'Volcanoes form where magma reaches the surface of the earth. My little brother picked up the pieces and handed me the tape.',
            'We rebuilt it on the hood of the car in twenty minutes. It was not perfect, but it worked.',
            'That was the day I learned that a plan B is still a plan.',
          ])
        : html(paras);
      const draftTotal =
        status === 'draft' ? 0 : recorded || status === 'revising' ? 2 : 1;
      const returned = status === 'returned' || status === 'revising';
      const turnedInAt = NOW - minutes * MIN;
      const score = scoreFor(def.grading, n);
      for (let d = 1; d <= draftTotal; d += 1) {
        const last = d === draftTotal;
        const isReturned = returned && (status === 'revising' ? !last : last);
        const graded = isReturned || (status === 'turned-in' && n % 3 === 0);
        const draft: WritingDraft = {
          number: d,
          seq: d,
          ...(d > 1 ? { prevDraftId: String(d - 1) } : {}),
          html: body,
          summary: sum,
          turnedInAt: turnedInAt - (draftTotal - d) * DAY,
          turnedInBy: n === 9 && last ? 'timer' : 'student',
          logMark: recorded
            ? record.drafts[d - 1].logMark
            : { chunk: 0, length: 0 },
          ...(graded
            ? {
                feedback: {
                  overallComment: FEEDBACK[n % FEEDBACK.length],
                  annotations: [
                    {
                      id: `a-${n}-${d}`,
                      from: 0,
                      to: Math.min(60, paras[0].length),
                      comment: 'Strong first line.',
                      highlightColor: 'green' as const,
                      authorUid: HARNESS_UID,
                      createdAt: NOW - DAY,
                    },
                  ],
                  ...score,
                  gradedBy: HARNESS_UID,
                  gradedAt: NOW - 20 * MIN,
                },
                feedbackAt: NOW - 20 * MIN,
                ...(max !== null
                  ? {
                      grade: {
                        draftId: String(d),
                        draftNumber: d,
                        ...score,
                        maxPoints: max,
                        gradedAt: NOW - 20 * MIN,
                      },
                    }
                  : {}),
              }
            : {}),
          ...(isReturned
            ? {
                returnedAt: NOW - 10 * MIN,
                returnKind:
                  status === 'revising'
                    ? ('revision' as const)
                    : ('return' as const),
              }
            : {}),
        };
        docs[`${base}/drafts/${d}`] = { ...draft };
      }
      const response: WritingResponse = {
        studentUid: s.uid,
        classId,
        html: body,
        summary: sum,
        status,
        saveCount: 20 + n * 3,
        tabId: `tab-${s.uid}`,
        logChunk: recorded ? record.chunks.length - 1 : 0,
        startedAt: createdAt + n * 3 * MIN,
        draftCount: draftTotal,
        draftSeq: draftTotal,
        ...(draftTotal
          ? { latestDraftId: String(draftTotal), turnedInAt }
          : {}),
        ...(status === 'returned' && max !== null
          ? {
              returnedAt: NOW - 10 * MIN,
              grade: {
                draftId: String(draftTotal),
                draftNumber: draftTotal,
                ...score,
                maxPoints: max,
                gradedAt: NOW - 20 * MIN,
              },
            }
          : status === 'returned'
            ? { returnedAt: NOW - 10 * MIN }
            : {}),
        updatedAt: NOW - minutes * MIN,
      };
      docs[base] = { ...response };
      if (recorded)
        for (const chunk of record.chunks)
          docs[`${base}/log/${chunk.index}`] = {
            log: chunk.log,
            closed: chunk.index < record.chunks.length - 1,
            updatedAt: NOW - minutes * MIN,
          };
      if (peer && s.uid === 'stu-01')
        for (const mark of PEER_MARKS)
          docs[`${base}/peer/${mark.id}`] = { ...mark };
    });
  });
  const value = { counts, grading };
  // The Assigned tab counts pieces with server count queries, which can't run offline.
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <WritingAssignedFixture value={value}>{children}</WritingAssignedFixture>
  );
  return { firestoreDocs: docs, rosters: ROSTERS, Wrapper };
};

const roster = (
  c: { id: string; name: string },
  students: MockStudent[]
): ClassRoster => ({
  id: `roster-${c.id}`,
  name: c.name,
  driveFileId: null,
  studentCount: students.length,
  createdAt: NOW - 60 * DAY,
  origin: 'classlink',
  classlinkClassId: c.id,
  students: students.map((s, i) => ({
    id: s.uid,
    firstName: s.givenName,
    lastName: s.familyName,
    pin: String(2001 + i),
  })),
});

const ROSTERS = [
  roster(PERIOD_1, PERIOD_1_STUDENTS),
  roster(PERIOD_3, PERIOD_3_STUDENTS),
];

/** The Writing widget's sample runs: a class mid-draft, an argument essay to grade with a rubric, and a finished book review. */
export const writingLiveData = liveWriting;
