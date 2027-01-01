import { describe, expect, it } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';
import { gradeAnswer } from '@/hooks/useQuizSession';
import {
  applyMediaSlots,
  collectMediaSlots,
  scoringGradeFor,
} from '@/utils/mediaGrading';
import { computeQuestionStats } from '@/utils/quizQuestionStats';
import { selectRepresentativeAnswers } from '@/utils/answerTakeOrdering';
import { getResponseScoreBreakdown } from '@/components/widgets/QuizWidget/utils/quizScoreboard';
import {
  computeAssessmentAggregate,
  resolveGroupQuestions,
} from '@/functions/src/plcAssessmentMath';
import { parseCompletedResponse } from '@/functions/src/recomputePlcAssessments';
import { scoreResponseTotal } from '@/functions/src/quizResponseTotal';
import {
  keyQuestions,
  scoreQuizResponse,
} from '@/functions/src/gradebook/gradeRowMath';

type Doc = Record<string, unknown>;

const RECORDING = {
  prepSeconds: 30,
  limitSeconds: 60,
  prepExpiry: 'armed',
  takeLimit: null,
};

const raw = [
  {
    id: 'm1',
    type: 'MC',
    text: 'Pick',
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    points: 2,
  },
  {
    id: 'r1',
    type: 'free-response',
    text: 'Say it aloud',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 4,
    recording: RECORDING,
  },
];
const questions = raw.map(
  (q) => ({ ...q, timeLimit: 0 }) as unknown as QuizQuestion
);
const groupQuestions = resolveGroupQuestions({ questions: raw }, raw);

const file = (over: Doc = {}): Doc => ({
  id: 'x1',
  kind: 'audio',
  slot: 'primary',
  uploadState: 'uploaded',
  ...over,
});
const take = (artifacts: Doc[] = [file()], over: Doc = {}): Doc => ({
  questionId: 'r1',
  answer: '',
  answeredAt: 2,
  takeIndex: 1,
  artifacts,
  ...over,
});
const mark = (pointsAwarded: number, over: Doc = {}): Doc => ({
  pointsAwarded,
  gradedBy: 't1',
  gradedAt: 1,
  ...over,
});

const picture = (over: Doc = {}) =>
  file({ kind: 'whiteboard', part: 'picture', ...over });
const addendum = (over: Doc = {}) =>
  file({ id: 'x9', slot: 'addendum', ...over });
const failed = { uploadState: 'failed' };
const archived = (archiveStatus: string, driveFileId?: string) => ({
  x1: { archiveStatus, ...(driveFileId ? { driveFileId } : {}) },
});

const answerSets: Record<string, Doc[]> = {
  'audio take': [take()],
  'video take': [take([file({ kind: 'video' })])],
  drawing: [take([picture()])],
  'drawing log only': [take([file({ kind: 'whiteboard', part: 'log' })])],
  'narrated drawing': [
    take([
      picture(),
      file({ id: 'x2' }),
      file({ id: 'x3', kind: 'whiteboard', part: 'log' }),
    ]),
  ],
  'failed drawing with audio': [
    take([picture(failed), file({ id: 'x2', kind: 'audio' })]),
  ],
  'failed upload': [take([file(failed)])],
  'failed first take, good second take': [
    take([file(failed)]),
    take([file({ id: 'x2' })], { takeIndex: 2, answeredAt: 3 }),
  ],
  'typed text only': [take([], { answer: 'Because' })],
  'typed text and a take': [take([file()], { answer: 'Because' })],
  'submitted blank': [take([])],
  'no answer': [],
  passed: [take([], { unresponded: 'passed' })],
  'take on a passed entry': [take([file()], { unresponded: 'passed' })],
  'device gated': [take([], { unresponded: 'device-gated' })],
  'capture unavailable': [take([], { unresponded: 'capture-unavailable' })],
  'capture unavailable, then a take': [
    take([], { unresponded: 'capture-unavailable' }),
    take([file()], { takeIndex: 2, answeredAt: 3 }),
  ],
  'addendum only': [take([addendum()])],
  'take and addendum': [take([file(), addendum()])],
  'take and text addendum': [take([file(), addendum({ kind: 'text' })])],
  'primary text file': [take([file({ kind: 'text' })])],
};
const gradings: Record<string, Doc> = {
  ungraded: {},
  cleared: { r1: null },
  graded: { r1: mark(3) },
  'graded with a comment': { r1: mark(3, { overallComment: 'Heard it' }) },
  'graded above the maximum': { r1: mark(9) },
  excused: { r1: mark(0, { excused: true }) },
  'addendum graded': { 'r1::addendum': mark(1) },
  'both graded': { r1: mark(2), 'r1::addendum': mark(1) },
  'both graded past the maximum': { r1: mark(3), 'r1::addendum': mark(3) },
  'addendum excused': {
    r1: mark(2),
    'r1::addendum': mark(0, { excused: true }),
  },
  'excused with an addendum grade': {
    r1: mark(0, { excused: true }),
    'r1::addendum': mark(1),
  },
};
const archives: Record<string, Doc> = {
  'no archive': {},
  archived: archived('archived', 'd1'),
  'archived with no file': archived('archived'),
  lost: archived('lost'),
  syncing: archived('syncing'),
  deleted: archived('deleted', 'd1'),
};

const cases: { name: string; doc: Doc }[] = Object.entries(answerSets).flatMap(
  ([a, answers]) =>
    Object.entries(gradings).flatMap(([g, grading]) =>
      Object.entries(archives).map(([z, artifactArchive]) => ({
        name: `${a}, ${g}, ${z}`,
        doc: {
          studentUid: 's1',
          status: 'completed',
          completedAttempts: 1,
          submittedAt: 5,
          answers: [
            { questionId: 'm1', answer: 'a', answeredAt: 1 },
            ...answers,
          ],
          grading,
          artifactArchive,
        },
      }))
    )
);

const APP_IGNORES_GRADE_WITHOUT_AN_ANSWER = 'no answer, ';

const serverTotal = (doc: Doc) => {
  const parsed = parseCompletedResponse(doc);
  return scoreResponseTotal({
    questions: groupQuestions,
    answers: parsed.answers,
    manualGrades: parsed.manualGrades,
    media: parsed.media,
  });
};

const named = (name: string): Doc => {
  const found = cases.find((c) => c.name === name);
  if (!found) throw new Error(`no case ${name}`);
  return found.doc;
};

const row = (doc: Doc) =>
  scoreQuizResponse({}, doc, {
    questions: keyQuestions(raw),
    fibAnswersByStudent: () => ({}),
    overrideQuestionIds: () => [],
  });

const plc = (doc: Doc) =>
  computeAssessmentAggregate({
    assessmentId: 'a1',
    title: 'Parity',
    kind: 'quiz',
    groupQuestions,
    sessions: [
      {
        id: 's1',
        teacherUid: 't1',
        teacherName: 'T',
        publicQuestions: raw,
        responses: [parseCompletedResponse(doc)],
        scorePublishedAt: null,
      },
    ],
  });

describe('recordings score the same on the server as in the app', () => {
  it('grades the recorded question like applyMediaSlots', () => {
    const question = questions[1];
    for (const { name, doc } of cases) {
      const response = doc as unknown as QuizResponse;
      const own = selectRepresentativeAnswers(
        response.answers.filter((a) => !a.unresponded)
      ).get('r1');
      const app = applyMediaSlots(
        question,
        response,
        gradeAnswer(
          question,
          own?.answer ?? '',
          scoringGradeFor(response.grading, question)
        )
      );
      const server = { ...serverTotal(doc).questions[1].grade };
      delete server.awaitsRecording;
      expect({ name, ...server }).toEqual({ name, ...app });
    }
  });

  it('totals the response like the quiz results', () => {
    for (const { name, doc } of cases) {
      const response = doc as unknown as QuizResponse;
      if (name.startsWith(APP_IGNORES_GRADE_WITHOUT_AN_ANSWER)) continue;
      const app = getResponseScoreBreakdown(response, questions);
      const server = serverTotal(doc);
      expect({
        name,
        earned: server.earned,
        possible: server.max,
        awaitingPossible: server.max - server.gradedMax,
      }).toEqual({
        name,
        earned: app.earned,
        possible: app.possible,
        awaitingPossible: app.awaitingPossible,
      });
    }
  });

  it('gives a PLC the same question average', () => {
    for (const { name, doc } of cases) {
      const response = doc as unknown as QuizResponse;
      const app = computeQuestionStats(questions, [response]).get('r1');
      const server = plc(doc).perQuestion[1];
      expect({
        name,
        graded: server.graded,
        percent: server.correctPercent,
      }).toEqual({
        name,
        graded: app?.scoredCount,
        percent: app?.averagePct ?? 0,
      });
    }
  });
});

describe('what a recording does to the score', () => {
  it('waits for a grade in Grades and leaves the PLC score', () => {
    const doc = named('audio take, ungraded, no archive');
    expect(row(doc)).toMatchObject({
      state: 'awaiting-grade',
      rawPct: null,
      points: null,
      max: 6,
    });
    expect(plc(doc)).toMatchObject({ teamAveragePercent: 100 });
    expect(plc(doc).perQuestion[1]).toMatchObject({ answered: 1, graded: 0 });
  });

  it('keeps a submitted blank as a zero', () => {
    const doc = named('submitted blank, ungraded, no archive');
    expect(row(doc)).toMatchObject({ state: 'scored', points: 2, max: 6 });
  });

  it('marks the row excused when the only question is excused', () => {
    const doc = named('audio take, excused, no archive');
    const only = { ...doc, servedQuestionIds: ['r1'] };
    expect(row(doc)).toMatchObject({ state: 'scored', points: 2, max: 2 });
    expect(row(only)).toMatchObject({
      state: 'scored',
      rawPct: null,
      points: null,
      excused: true,
    });
    expect(plc(only)).toMatchObject({ scoredStudentCount: 0 });
  });

  it('reads the recording from the assignment when the key has none', () => {
    const keyed = keyQuestions(
      raw.map(({ recording: _recording, ...q }) => q),
      [],
      raw
    );
    expect(keyed.map((q) => q.recording)).toEqual([undefined, true]);
    expect(
      resolveGroupQuestions(
        { questions: raw.map(({ recording: _recording, ...q }) => q) },
        raw
      )[1].recording
    ).toBe(true);
  });

  it('covers every slot the app collects', () => {
    const slots = new Set(
      cases.flatMap(({ doc }) =>
        collectMediaSlots(questions[1], doc).map((s) => s.slot)
      )
    );
    expect([...slots].sort()).toEqual(['addendum', 'primary']);
  });
});
