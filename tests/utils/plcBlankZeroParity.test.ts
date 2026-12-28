import { describe, expect, it } from 'vitest';
import type { QuizQuestion, QuizResponse } from '@/types';
import { computeQuestionStats } from '@/utils/quizQuestionStats';
import {
  unshownQuestionIds,
  type ShownQuestionSession,
} from '@/utils/quizShownQuestions';
import {
  computeAssessmentAggregate,
  resolveGroupQuestions,
  unshownQuizQuestionIds,
  type CompletedResponse,
  type ManualGrade,
} from '@/functions/src/plcAssessmentMath';
import {
  furthestQuestionIndex,
  reopenIndexPatch,
} from '@/utils/quizSessionPhase';

type ClientAnswer = QuizResponse['answers'][number];
type ClientGrading = NonNullable<QuizResponse['grading']>;

const RECORDING = {
  prepSeconds: 30,
  limitSeconds: 60,
  prepExpiry: 'armed',
  takeLimit: null,
};

const keyed = [
  {
    id: 'q1',
    type: 'MC',
    text: 'Pick one',
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    points: 2,
  },
  {
    id: 'q2',
    type: 'FIB',
    text: 'Two plus two?',
    correctAnswer: '4',
    incorrectAnswers: [],
    points: 1,
  },
  {
    id: 'q3',
    type: 'free-response',
    text: 'Explain.',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 4,
  },
  {
    id: 'q4',
    type: 'free-response',
    text: 'Say it aloud.',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 4,
    recording: RECORDING,
  },
  {
    id: 'q5',
    type: 'MC',
    text: 'Pick and explain aloud',
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    points: 2,
    recording: RECORDING,
  },
];

const clientQuestions = keyed.map(
  (q) => ({ ...q, timeLimit: 0 }) as unknown as QuizQuestion
);

const groupQuestions = resolveGroupQuestions(
  { questions: keyed },
  keyed.map(({ id, type, text }) => ({ id, type, text }))
);

interface Case {
  name: string;
  answers: ClientAnswer[];
  grading?: ClientGrading;
  servedQuestionIds?: string[];
}

const given = (questionId: string, answer: string): ClientAnswer => ({
  questionId,
  answer,
  answeredAt: 1,
});

const skipped = (
  questionId: string,
  unresponded: NonNullable<ClientAnswer['unresponded']>
): ClientAnswer => ({ questionId, answer: '', answeredAt: 1, unresponded });

const mark = (pointsAwarded: number): ClientGrading[string] => ({
  pointsAwarded,
  gradedBy: 't1',
  gradedAt: 1,
});

const cases: Case[] = [
  {
    name: 'answered right',
    answers: [
      given('q1', 'a'),
      given('q2', '4'),
      given('q3', 'Because'),
      given('q4', 'Spoken'),
      given('q5', 'a'),
    ],
    grading: { q3: mark(4), q4: mark(4) },
  },
  {
    name: 'answered wrong with a written answer waiting',
    answers: [given('q1', 'b'), given('q2', '5'), given('q3', 'Maybe')],
  },
  {
    name: 'passed and timed out',
    answers: [
      skipped('q1', 'passed'),
      skipped('q2', 'expired'),
      skipped('q3', 'passed'),
    ],
  },
  {
    name: 'left out entirely, written blank hand-scored',
    answers: [given('q1', 'a')],
    grading: { q3: mark(2) },
  },
  {
    name: 'submitted an empty answer',
    answers: [given('q1', 'a'), given('q2', '')],
  },
  {
    name: 'never opened',
    answers: [
      skipped('q1', 'abandoned'),
      skipped('q2', 'abandoned'),
      skipped('q3', 'abandoned'),
    ],
  },
  {
    name: 'unclear paper bubble',
    answers: [skipped('q1', 'paper-unclear'), given('q2', '4')],
  },
  {
    name: 'not served',
    answers: [given('q2', '4')],
    servedQuestionIds: ['q2', 'q3'],
  },
  {
    name: 'blank with a kept override',
    answers: [skipped('q1', 'passed'), given('q2', '4')],
    grading: { q1: { ...mark(2), override: true } },
  },
  {
    name: 'excused written blank',
    answers: [given('q1', 'a')],
    grading: {
      q4: { ...mark(0), excused: true },
      q5: { ...mark(0), excused: true },
    },
  },
];

const clientResponse = (c: Case, i: number): QuizResponse =>
  ({
    studentUid: `s${i}`,
    _responseKey: `s${i}`,
    status: 'completed',
    submittedAt: 1,
    tabSwitchWarnings: 0,
    answers: c.answers,
    ...(c.grading ? { grading: c.grading } : {}),
    ...(c.servedQuestionIds ? { servedQuestionIds: c.servedQuestionIds } : {}),
  }) as unknown as QuizResponse;

const serverResponse = (c: Case, i: number): CompletedResponse => {
  const manualGrades: Record<string, ManualGrade> = {};
  const excusedQuestionIds: string[] = [];
  for (const [id, g] of Object.entries(c.grading ?? {})) {
    if (g.excused) {
      excusedQuestionIds.push(id);
      continue;
    }
    manualGrades[id] = g.override
      ? {
          pointsAwarded: g.pointsAwarded,
          scoredCriterionIds: [],
          override: true,
        }
      : { pointsAwarded: g.pointsAwarded, scoredCriterionIds: [] };
  }
  return {
    studentUid: `s${i}`,
    score: null,
    answers: c.answers.map((a) => ({
      questionId: a.questionId,
      answer: a.answer,
      answeredAt: a.answeredAt,
      unresponded: a.unresponded,
    })),
    ...(c.grading ? { manualGrades } : {}),
    ...(excusedQuestionIds.length > 0 ? { excusedQuestionIds } : {}),
    ...(c.servedQuestionIds ? { servedQuestionIds: c.servedQuestionIds } : {}),
  };
};

const publicQuestions = keyed.map(({ id, type, text }) => ({ id, type, text }));

const withQuestions = (session: ShownQuestionSession) =>
  ({ ...session, publicQuestions }) as unknown as ShownQuestionSession;

const aggregateOf = (picked: Case[], unshown: string[]) =>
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
        publicQuestions,
        responses: picked.map(serverResponse),
        scorePublishedAt: null,
        unshownQuestionIds: unshown,
      },
    ],
  });

const compare = (picked: Case[], session?: ShownQuestionSession) => {
  const clientResponses = picked.map(clientResponse);
  const client = computeQuestionStats(
    clientQuestions,
    clientResponses,
    undefined,
    'zero',
    session
      ? unshownQuestionIds(withQuestions(session), clientResponses)
      : undefined
  );
  const unshown = session ? unshownQuizQuestionIds(withQuestions(session)) : [];
  const server = aggregateOf(picked, unshown);
  for (const row of server.perQuestion) {
    const stat = client.get(row.questionId);
    if (!stat) throw new Error(`no client stat for ${row.questionId}`);
    if (row.questionId === 'q3' || row.questionId === 'q4') {
      expect(row.graded).toBe(stat.graded);
      expect(row.correctPercent).toBe(stat.averagePct ?? 0);
    } else {
      expect(row.graded).toBe(stat.autoTotal);
      expect(row.correct).toBe(stat.correct);
      expect(row.correctPercent).toBe(
        stat.autoTotal > 0
          ? Math.round((stat.correct / stat.autoTotal) * 100)
          : 0
      );
    }
  }
  return server;
};

describe('PLC question results match the quiz results for blank answers', () => {
  it.each(cases)('$name', (c) => {
    compare([c]);
  });

  it('agrees across a whole class', () => {
    const server = compare(cases);
    expect(server.perQuestion[0]).toMatchObject({ graded: 7, correct: 5 });
    expect(server.perQuestion[3]).toMatchObject({
      graded: 1,
      correctPercent: 100,
    });
    expect(server.perQuestion[4]).toMatchObject({
      graded: 7,
      correctPercent: 14,
    });
  });
});

const sessionCases: { name: string; session: ShownQuestionSession }[] = [
  {
    name: 'teacher-paced, ended on the second question',
    session: {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: 1,
    },
  },
  {
    name: 'teacher-paced, ended in the lobby',
    session: {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: -1,
    },
  },
  {
    name: 'teacher-paced, every question shown',
    session: {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: 5,
    },
  },
  {
    name: 'teacher-paced, ended on the last question',
    session: {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: 4,
    },
  },
  {
    name: 'auto-paced, ended early',
    session: { status: 'ended', sessionMode: 'auto', currentQuestionIndex: 2 },
  },
  {
    name: 'game, ended early',
    session: { status: 'ended', sessionMode: 'game', currentQuestionIndex: 0 },
  },
  {
    name: 'self-paced',
    session: {
      status: 'ended',
      sessionMode: 'student',
      currentQuestionIndex: 0,
    },
  },
  {
    name: 'still running',
    session: {
      status: 'active',
      sessionMode: 'teacher',
      currentQuestionIndex: 1,
    },
  },
  {
    name: 'bank draws',
    session: {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: 1,
      bankSlots: [
        { id: 'b1', count: 2, points: 1, poolQuestionIds: [], position: 0 },
      ],
    },
  },
];

const stoppedAfterQ2: Case = {
  name: 'ended after q2',
  answers: [
    given('q1', 'a'),
    skipped('q2', 'passed'),
    skipped('q3', 'abandoned'),
    skipped('q4', 'abandoned'),
    skipped('q5', 'abandoned'),
  ],
};

const endedAfterQ2: ShownQuestionSession = {
  status: 'ended',
  sessionMode: 'teacher',
  currentQuestionIndex: 1,
};

describe('questions a paced quiz never showed', () => {
  it.each(sessionCases)('client and server agree: $name', ({ session }) => {
    expect([...unshownQuestionIds(withQuestions(session), [])]).toEqual(
      unshownQuizQuestionIds(withQuestions(session))
    );
  });

  it('finds the questions after the last one shown', () => {
    expect([...unshownQuestionIds(withQuestions(endedAfterQ2), [])]).toEqual([
      'q3',
      'q4',
      'q5',
    ]);
  });

  it('does not count them as zeros on either side', () => {
    const server = compare([stoppedAfterQ2], endedAfterQ2);
    expect(server.perQuestion[1]).toMatchObject({ graded: 1, correct: 0 });
    for (const row of server.perQuestion.slice(2))
      expect(row).toMatchObject({ graded: 0, answered: 0, servedCount: 0 });
  });

  it('ended after q2 but someone answered q4', () => {
    const answeredQ4: Case = {
      name: 'answered q4',
      answers: [
        given('q1', 'a'),
        given('q2', '4'),
        skipped('q3', 'abandoned'),
        given('q4', 'Spoken'),
        skipped('q5', 'abandoned'),
      ],
    };
    const picked = [stoppedAfterQ2, answeredQ4];
    expect([
      ...unshownQuestionIds(
        withQuestions(endedAfterQ2),
        picked.map(clientResponse)
      ),
    ]).toEqual(['q3', 'q5']);
    const server = compare(picked, endedAfterQ2);
    expect(server.perQuestion[3]).toMatchObject({
      answered: 1,
      servedCount: 2,
    });
    expect(server.perQuestion[4]).toMatchObject({ graded: 0, servedCount: 0 });
  });

  it('reopened after a natural end, then ended from the lobby', () => {
    const reopened: ShownQuestionSession = {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: -1,
    };
    const ranAll: Case = {
      name: 'ran every question',
      answers: [
        given('q1', 'b'),
        skipped('q2', 'passed'),
        given('q3', 'Because'),
        skipped('q4', 'expired'),
        given('q5', 'a'),
      ],
    };
    expect([
      ...unshownQuestionIds(withQuestions(reopened), [
        clientResponse(ranAll, 0),
      ]),
    ]).toEqual([]);
    expect(compare([ranAll], reopened)).toEqual(compare([ranAll]));
  });

  it('a question everyone left blank stays shown after a reopen and a second end', () => {
    const naturalEnd: ShownQuestionSession = {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: 5,
    };
    const reopenPatch = reopenIndexPatch({
      currentQuestionIndex: 5,
      totalQuestions: 5,
      sessionMode: 'teacher',
    });
    expect(reopenPatch).toMatchObject({
      currentQuestionIndex: -1,
      reachedQuestionIndex: 5,
    });
    const secondEnd: ShownQuestionSession = {
      status: 'ended',
      sessionMode: 'teacher',
      currentQuestionIndex: -1,
      reachedQuestionIndex: 5,
    };
    const blankQ1: Case = {
      name: 'left q1 blank',
      answers: [
        skipped('q1', 'abandoned'),
        given('q2', '4'),
        given('q3', 'Because'),
        given('q4', 'Spoken'),
        given('q5', 'a'),
      ],
    };
    for (const session of [naturalEnd, secondEnd]) {
      expect([
        ...unshownQuestionIds(withQuestions(session), [
          clientResponse(blankQ1, 0),
        ]),
      ]).toEqual([]);
      expect(unshownQuizQuestionIds(withQuestions(session))).toEqual([]);
    }
    expect(compare([blankQ1], secondEnd)).toEqual(compare([blankQ1]));
    expect(compare([blankQ1], secondEnd).perQuestion[0]).toMatchObject({
      graded: 1,
      correct: 0,
    });
  });

  it('a reopen that steps back into the run still counts what was reached first', () => {
    const steppedAfterReopen: ShownQuestionSession = {
      status: 'ended',
      sessionMode: 'auto',
      currentQuestionIndex: 1,
      reachedQuestionIndex: 3,
    };
    expect([
      ...unshownQuestionIds(withQuestions(steppedAfterReopen), []),
    ]).toEqual(['q5']);
    expect(unshownQuizQuestionIds(withQuestions(steppedAfterReopen))).toEqual([
      'q5',
    ]);
  });

  it('a paused run at q4 that changes to auto and ends from the lobby still counts blanks as zeros', () => {
    const switchedToAuto: ShownQuestionSession = {
      status: 'ended',
      sessionMode: 'auto',
      currentQuestionIndex: -1,
      reachedQuestionIndex: furthestQuestionIndex({
        currentQuestionIndex: 3,
      }),
    };
    const blankQ2: Case = {
      name: 'left q2 blank',
      answers: [
        given('q1', 'a'),
        skipped('q2', 'abandoned'),
        given('q3', 'Because'),
        given('q4', 'Spoken'),
        skipped('q5', 'abandoned'),
      ],
    };
    expect([
      ...unshownQuestionIds(withQuestions(switchedToAuto), [
        clientResponse(blankQ2, 0),
      ]),
    ]).toEqual(['q5']);
    expect(unshownQuizQuestionIds(withQuestions(switchedToAuto))).toEqual([
      'q5',
    ]);
    const server = compare([blankQ2], switchedToAuto);
    expect(server.perQuestion[1]).toMatchObject({ graded: 1, correct: 0 });
    expect(server.perQuestion[4]).toMatchObject({ graded: 0, servedCount: 0 });
  });

  it('leaves the score average alone', () => {
    const picked = [...cases, stoppedAfterQ2];
    const without = aggregateOf(picked, []);
    const withUnshown = aggregateOf(picked, ['q3', 'q4', 'q5']);
    expect(withUnshown.teamAveragePercent).toBe(without.teamAveragePercent);
    expect(withUnshown.scoredStudentCount).toBe(without.scoredStudentCount);
    expect(withUnshown.scoreDistribution).toEqual(without.scoreDistribution);
  });
});
