import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import type { QuizData, QuizResponse } from '@/types';

vi.mock('@/functions/src/firebaseAdmin', () => ({ firestore: vi.fn() }));
vi.mock('@/functions/src/functionsInit', () => ({}));

import {
  HELD_KEY_FIELDS as SERVER_FIELDS,
  PUBLISHED_KEY_DOC as SERVER_DOC,
  releasedKey,
  RUN_CLOSE_GRACE_MS as SERVER_GRACE,
} from '@/functions/src/quizHeldAnswers';
import {
  buildResponseGradingContext,
  classPublishWriter,
  HELD_KEY_FIELDS,
  RUN_CLOSE_GRACE_MS,
} from '@/hooks/quizAssignments/publishGrading';
import {
  buildPublishedKey,
  PUBLISHED_KEY_DOC,
} from '@/hooks/quizAssignments/publishedKey';

const calc = {
  seed: 'seed',
  variables: [{ name: 'a', min: 1, max: 900, decimals: 1 }],
  formula: 'a*2',
  tolerance: { kind: 'relative', percent: 1 },
  unit: 'm',
};
const quiz = {
  id: 'quiz',
  title: 'Q',
  createdAt: 0,
  updatedAt: 0,
  questions: [
    {
      id: 'q0',
      type: 'MC',
      text: 'Pick',
      correctAnswer: 'a',
      incorrectAnswers: ['b'],
      explanation: 'why a',
    },
    { id: 'q1', type: 'FIB', text: 'Twice {a} is __', correctAnswer: '', calc },
    {
      id: 'q2',
      type: 'FIB',
      text: 'Twice {a} is __',
      correctAnswer: '',
      calc: { ...calc, seed: 'other', modifiedAnswer: '4 m' },
      modifiedText: 'Twice 2 is __',
      modifiedLevel2: { text: 'One plus one is __', answer: '2 m' },
    },
    {
      id: 'q3',
      type: 'free-response',
      text: 'Explain',
      correctAnswer: '',
      rubricSnapshot: {
        id: 'r1',
        title: 'R',
        criteria: [
          {
            id: 'c1',
            title: 'C',
            levels: [{ id: 'l1', title: 'L', points: 1, example: 'Like this' }],
          },
        ],
      },
    },
  ],
} as unknown as QuizData;

const base = {
  studentUid: 's1',
  status: 'completed',
  completedAttempts: 1,
  joinedAt: 77,
  answers: [],
};
const override = (o: object) => ({
  sessionMode: 'student',
  overridesByStudentUid: { s1: o },
});

const cases: [string, object, object, object][] = [
  ['a plain attempt', {}, {}, {}],
  ['a third attempt with new numbers', { completedAttempts: 3 }, {}, {}],
  ['dealt questions', { servedQuestionIds: ['q1', 'q3'] }, {}, {}],
  ['assigned questions', {}, override({ questionIds: ['q0', 'q2'] }), {}],
  ['a bank quiz with no draw', {}, { resolvedDriveFileId: 'f' }, {}],
  ['Level 1 wording', {}, override({ modifiedQuestions: true }), {}],
  [
    'Level 2 wording',
    {},
    override({ modifiedQuestions: true, modificationLevel: 2 }),
    {},
  ],
  [
    'a section that is not scored',
    {},
    {},
    {
      sections: [{ id: 'x', title: 'X', questionIds: ['q0'], notScored: true }],
    },
  ],
  [
    'shown explanations',
    {},
    { sessionOptions: { showExplanations: true } },
    {},
  ],
];

describe('the key the server releases', () => {
  it('uses the same document and fields as the client', () => {
    expect(SERVER_DOC).toBe(PUBLISHED_KEY_DOC);
    expect(SERVER_FIELDS).toEqual(HELD_KEY_FIELDS);
  });

  it('waits out the time the rules still accept a new attempt', () => {
    expect(SERVER_GRACE).toBe(RUN_CLOSE_GRACE_MS);
    const rules = readFileSync('firestore.rules', 'utf8');
    for (const from of ['s.closeAt', "s.get('endedAt', 0)"])
      expect(rules).toContain(
        `request.time.toMillis() < ${from} + ${RUN_CLOSE_GRACE_MS}`
      );
  });

  it.each(cases)('matches a client publish for %s', (_n, r, assignment, s) => {
    const response = { ...base, ...r } as unknown as QuizResponse;
    const session = { status: 'ended', ...s } as Parameters<
      typeof classPublishWriter
    >[2]['session'] & { sections?: never };
    const { patch } = classPublishWriter(
      quiz,
      {
        ...buildResponseGradingContext(
          quiz,
          assignment as Record<string, unknown>
        ),
        sections: session.sections,
      },
      {
        visibility: 'score-responses-and-answers',
        now: 1,
        session,
        showExplanations: 'sessionOptions' in assignment,
      }
    )(response, 'pin-1-22');
    const client = Object.fromEntries(
      HELD_KEY_FIELDS.flatMap((f) =>
        Object.getPrototypeOf(patch[f]) === Object.prototype
          ? [[f, patch[f]]]
          : []
      )
    );
    const server = releasedKey(
      JSON.parse(JSON.stringify(buildPublishedKey(quiz))) as Record<
        string,
        unknown
      >,
      session,
      assignment as Record<string, unknown>,
      response as unknown as Record<string, unknown>,
      'pin-1-22'
    );
    expect(server).toEqual(client);
  });
});
