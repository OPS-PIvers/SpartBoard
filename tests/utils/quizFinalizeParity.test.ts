import { describe, expect, it } from 'vitest';
import { buildTeacherSubmitUpdate } from '@/utils/quizTeacherSubmit';
import { buildQuizFinalizeUpdate } from '@/functions/src/quizFinalize';
import type { QuizResponse } from '@/types';

const NOW = 1_700_000_000_000;

type Row = Pick<
  QuizResponse,
  | 'status'
  | 'answers'
  | 'completedAttempts'
  | 'servedQuestionIds'
  | 'supportRun'
>;

const cases: [string, Row][] = [
  ['blank joined', { status: 'joined', answers: [] }],
  [
    'drafts and submits',
    {
      status: 'in-progress',
      completedAttempts: 1,
      answers: [
        { questionId: 'q1', answer: 'a', answeredAt: 1, status: 'draft' },
        { questionId: 'q2', answer: 'b', answeredAt: 2, status: 'submitted' },
      ],
    },
  ],
  [
    'served subset',
    {
      status: 'in-progress',
      servedQuestionIds: ['q2', 'q3'],
      answers: [{ questionId: 'q2', answer: 'b', answeredAt: 2 }],
    },
  ],
  [
    'one-student pause with added time',
    {
      status: 'in-progress',
      answers: [],
      supportRun: { extraMs: 60_000, pausedAt: 5 },
    },
  ],
  [
    'one-student pause alone',
    { status: 'in-progress', answers: [], supportRun: { pausedAt: 5 } },
  ],
  ['already completed', { status: 'completed', answers: [] }],
];

describe('quiz finalize: client and server agree', () => {
  it('ends a one-student pause and adds the held time to extraMs', () => {
    const session = { questionIds: ['q1'], completenessModel: 0 };
    const update = buildQuizFinalizeUpdate(
      {
        status: 'in-progress',
        answers: [],
        supportRun: { extraMs: 60_000, pausedAt: 5 },
      },
      session,
      NOW
    );
    expect(update?.supportRun).toEqual({ extraMs: 60_000 + (NOW - 5) });
  });

  for (const completenessModel of [0, 1]) {
    const session = { questionIds: ['q1', 'q2', 'q3'], completenessModel };
    for (const [name, response] of cases) {
      it(`${name}, completenessModel ${completenessModel}`, () => {
        expect(buildQuizFinalizeUpdate(response, session, NOW)).toEqual(
          buildTeacherSubmitUpdate(response, session, NOW)
        );
      });
    }
  }
});
