import { describe, it, expect } from 'vitest';
import { NOT_CHOSEN, type QuizQuestion, type QuizResponse } from '@/types';
import {
  computeQuestionStats,
  countBlankZeros,
  gradeQuestionForResponse,
  type QuestionStat,
} from '@/utils/quizQuestionStats';

const statFor = (m: Map<string, QuestionStat>, id: string): QuestionStat => {
  const s = m.get(id);
  if (!s) throw new Error(`no stat for ${id}`);
  return s;
};

const RECORDING = {
  prepSeconds: 30,
  limitSeconds: 60,
  prepExpiry: 'armed' as const,
  takeLimit: null,
};

const frq = (id: string, points = 10): QuizQuestion =>
  ({
    id,
    type: 'free-response',
    text: `Explain ${id}`,
    correctAnswer: '',
    incorrectAnswers: [],
    timeLimit: 0,
    points,
  }) as unknown as QuizQuestion;

const mc = (id: string, points = 2): QuizQuestion =>
  ({
    id,
    type: 'MC',
    text: `Pick ${id}`,
    correctAnswer: 'a',
    incorrectAnswers: ['b'],
    timeLimit: 0,
    points,
  }) as unknown as QuizQuestion;

const response = (
  uid: string,
  answers: QuizResponse['answers'],
  grading?: QuizResponse['grading'],
  extra: Partial<QuizResponse> = {}
): QuizResponse =>
  ({
    studentUid: uid,
    _responseKey: uid,
    status: 'completed',
    submittedAt: 1,
    tabSwitchWarnings: 0,
    answers,
    ...(grading ? { grading } : {}),
    ...extra,
  }) as unknown as QuizResponse;

const answer = (questionId: string, text = 'my answer') => ({
  questionId,
  answer: text,
  answeredAt: 1,
});

describe('computeQuestionStats', () => {
  it('averages earned ratio over graded FRQ responses and drops ungraded ones', () => {
    const stats = statFor(
      computeQuestionStats(
        [frq('q1')],
        [
          response('a', [answer('q1')], {
            q1: { pointsAwarded: 8, gradedBy: 't', gradedAt: 1 },
          }),
          response('b', [answer('q1')], {
            q1: { pointsAwarded: 6, gradedBy: 't', gradedAt: 1 },
          }),
          response('c', [answer('q1')]),
        ]
      ),
      'q1'
    );
    expect(stats.averagePct).toBe(70);
    expect(stats.scoredCount).toBe(2);
    expect(stats.graded).toBe(2);
    expect(stats.manualTotal).toBe(3);
    expect(stats.answered).toBe(3);
  });

  it('counts an answer with a blank rubric category as ungraded', () => {
    const level = (id: string) => [{ id, label: 'Meets', points: 5 }];
    const rubric = {
      id: 'r',
      title: 'Rubric',
      createdAt: 0,
      updatedAt: 0,
      criteria: [
        { id: 'c1', name: 'Claim', levels: level('l1') },
        { id: 'c2', name: 'Evidence', levels: level('l2') },
      ],
    };
    const score = (criterionId: string, levelId: string) => ({
      criterionId,
      levelId,
      points: 5,
    });
    const stats = statFor(
      computeQuestionStats(
        [{ ...frq('q1'), rubricId: 'r', rubricSnapshot: rubric }],
        [
          response('a', [answer('q1')], {
            q1: {
              pointsAwarded: 10,
              gradedBy: 't',
              gradedAt: 1,
              rubricScores: [score('c1', 'l1'), score('c2', 'l2')],
            },
          }),
          response('b', [answer('q1')], {
            q1: {
              pointsAwarded: 5,
              gradedBy: 't',
              gradedAt: 1,
              rubricScores: [score('c1', 'l1')],
            },
          }),
        ]
      ),
      'q1'
    );
    expect(stats).toMatchObject({ graded: 1, manualTotal: 2, averagePct: 100 });
  });

  it('reports null when nothing is graded yet', () => {
    const stats = statFor(
      computeQuestionStats(
        [frq('q1')],
        [response('a', [answer('q1')]), response('b', [answer('q1')])]
      ),
      'q1'
    );
    expect(stats.averagePct).toBeNull();
    expect(stats.scoredCount).toBe(0);
    expect(stats.manualTotal).toBe(2);
  });

  it('excludes an excused response from the mean', () => {
    const q = { ...frq('q1'), recording: RECORDING } as QuizQuestion;
    const stats = statFor(
      computeQuestionStats(
        [q],
        [
          response('a', [answer('q1')], {
            q1: { pointsAwarded: 5, gradedBy: 't', gradedAt: 1 },
          }),
          response('b', [answer('q1')], {
            q1: { pointsAwarded: 0, excused: true, gradedBy: 't', gradedAt: 1 },
          }),
        ]
      ),
      'q1'
    );
    expect(stats.averagePct).toBe(50);
    expect(stats.scoredCount).toBe(1);
  });

  it('matches percent-correct for a pure auto-graded question', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1')],
        [
          response('a', [answer('q1', 'a')]),
          response('b', [answer('q1', 'b')]),
          response('c', [answer('q1', 'a')]),
          response('d', [answer('q1', 'a')]),
        ]
      ),
      'q1'
    );
    expect(stats.autoTotal).toBe(4);
    expect(stats.correct).toBe(3);
    expect(stats.averagePct).toBe(75);
  });

  it('combines the auto primary and a graded addendum into one ratio', () => {
    const q = { ...mc('q1', 4), recording: RECORDING } as QuizQuestion;
    const withAddendum = (uid: string, choice: string, addendumPts?: number) =>
      response(
        uid,
        [
          {
            questionId: 'q1',
            answer: choice,
            answeredAt: 1,
            artifacts: [
              {
                id: `art-${uid}`,
                slot: 'addendum',
                kind: 'audio',
                uploadState: 'uploaded',
                durationMs: 1000,
              },
            ],
          } as unknown as QuizResponse['answers'][number],
        ],
        addendumPts === undefined
          ? undefined
          : {
              'q1::addendum': {
                pointsAwarded: addendumPts,
                gradedBy: 't',
                gradedAt: 1,
              },
            }
      );
    const stats = statFor(
      computeQuestionStats(
        [q],
        [withAddendum('a', 'b', 2), withAddendum('b', 'a', 0)]
      ),
      'q1'
    );
    expect(stats.averagePct).toBe(75);
    expect(stats.autoTotal).toBe(2);
    expect(stats.correct).toBe(1);
    expect(stats.manualTotal).toBe(2);
    expect(stats.graded).toBe(2);
  });

  it('holds a mixed question out of the mean while its addendum is ungraded', () => {
    const q = { ...mc('q1', 4), recording: RECORDING } as QuizQuestion;
    const stats = statFor(
      computeQuestionStats(
        [q],
        [
          response('a', [
            {
              questionId: 'q1',
              answer: 'a',
              answeredAt: 1,
              artifacts: [
                {
                  id: 'art-a',
                  slot: 'addendum',
                  kind: 'audio',
                  uploadState: 'uploaded',
                  durationMs: 1000,
                },
              ],
            } as unknown as QuizResponse['answers'][number],
          ]),
        ]
      ),
      'q1'
    );
    expect(stats.averagePct).toBeNull();
    expect(stats.correct).toBe(1);
    expect(stats.graded).toBe(0);
  });

  it('counts a submitted pass as a zero and dedupes repeated question ids', () => {
    const stats = computeQuestionStats(
      [mc('q1'), mc('q1')],
      [
        response('a', [
          {
            questionId: 'q1',
            answer: '',
            answeredAt: 1,
            unresponded: 'passed',
          },
        ] as unknown as QuizResponse['answers']),
      ]
    );
    expect(stats.size).toBe(1);
    expect(statFor(stats, 'q1')).toMatchObject({
      answered: 0,
      autoTotal: 1,
      correct: 0,
      averagePct: 0,
    });
  });
});

describe('computeQuestionStats — blank answers', () => {
  const blank = (
    questionId: string,
    unresponded: NonNullable<
      QuizResponse['answers'][number]['unresponded']
    > = 'passed'
  ) => ({ questionId, answer: '', answeredAt: 1, unresponded });
  const answers = (...list: object[]) =>
    list as unknown as QuizResponse['answers'];
  const threeRight = [
    response('a', [answer('q1', 'a')]),
    response('b', [answer('q1', 'a')]),
    response('c', [answer('q1', 'a')]),
  ];

  it('counts a blank from a submitted student as wrong', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [...threeRight, response('d', answers(answer('q2', 'a'), blank('q1')))]
      ),
      'q1'
    );
    expect(stats).toMatchObject({
      answered: 3,
      autoTotal: 4,
      correct: 3,
      noAnswer: 1,
      scoredCount: 4,
      averagePct: 75,
    });
  });

  it('leaves out blanks on questions a paced quiz never showed', () => {
    const ended = response(
      'd',
      answers(answer('q1', 'a'), blank('q2', 'abandoned'))
    );
    const unshown = new Set(['q2']);
    expect(
      statFor(
        computeQuestionStats(
          [mc('q1'), mc('q2')],
          [ended],
          undefined,
          'zero',
          unshown
        ),
        'q2'
      )
    ).toMatchObject({ autoTotal: 0, noAnswer: 0, averagePct: null });
    expect(countBlankZeros(mc('q2'), [ended], unshown)).toBe(0);
    expect(countBlankZeros(mc('q2'), [ended])).toBe(1);
  });

  it('keeps blanks out when asked to skip them', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [...threeRight, response('d', answers(answer('q2', 'a'), blank('q1')))],
        undefined,
        'skip'
      ),
      'q1'
    );
    expect(stats).toMatchObject({ autoTotal: 3, noAnswer: 0, averagePct: 100 });
  });

  it('counts a question with no entry on a submitted response as wrong', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [...threeRight, response('d', [answer('q2', 'a')])]
      ),
      'q1'
    );
    expect(stats.averagePct).toBe(75);
  });

  it('leaves out blanks while the student is still working', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [
          ...threeRight,
          response('d', answers(answer('q2', 'a'), blank('q1')), undefined, {
            status: 'in-progress',
          }),
          response('e', answers(answer('q2', 'a')), undefined, {
            status: 'in-progress',
          }),
        ]
      ),
      'q1'
    );
    expect(stats).toMatchObject({ autoTotal: 3, averagePct: 100 });
  });

  it('leaves out students who never opened the quiz', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [
          ...threeRight,
          response(
            'd',
            answers(blank('q1', 'abandoned'), blank('q2', 'abandoned'))
          ),
          response('e', [], undefined, { status: 'joined' }),
        ]
      ),
      'q1'
    );
    expect(stats).toMatchObject({ autoTotal: 3, averagePct: 100 });
  });

  it('leaves out an unclear paper mark, a not-chosen question and a question not served', () => {
    const stats = statFor(
      computeQuestionStats(
        [mc('q1'), mc('q2')],
        [
          ...threeRight,
          response(
            'd',
            answers(answer('q2', 'a'), blank('q1', 'paper-unclear'))
          ),
          response('e', answers(answer('q2', 'a')), undefined, {
            [NOT_CHOSEN]: ['q1'],
          }),
          response('f', answers(answer('q2', 'a')), undefined, {
            servedQuestionIds: ['q2'],
          }),
        ]
      ),
      'q1'
    );
    expect(stats).toMatchObject({ autoTotal: 3, averagePct: 100 });
  });

  it('keeps a blank written answer out until the teacher scores it', () => {
    const graded = { q1: { pointsAwarded: 0, gradedBy: 't', gradedAt: 1 } };
    const base = [
      response('a', [answer('q1')], {
        q1: { pointsAwarded: 10, gradedBy: 't', gradedAt: 1 },
      }),
    ];
    const ungraded = statFor(
      computeQuestionStats(
        [frq('q1'), mc('q2')],
        [...base, response('b', answers(answer('q2', 'a'), blank('q1')))]
      ),
      'q1'
    );
    expect(ungraded).toMatchObject({ manualTotal: 1, averagePct: 100 });
    const scored = statFor(
      computeQuestionStats(
        [frq('q1'), mc('q2')],
        [
          ...base,
          response('b', answers(answer('q2', 'a'), blank('q1')), graded),
        ]
      ),
      'q1'
    );
    expect(scored).toMatchObject({
      manualTotal: 2,
      graded: 2,
      averagePct: 50,
    });
  });
});

describe('gradeQuestionForResponse — paper transcripts', () => {
  const essay: QuizQuestion = {
    id: 'e1',
    text: 'Explain',
    timeLimit: 0,
    type: 'free-response',
    correctAnswer: '',
    incorrectAnswers: [],
    points: 5,
  };
  const withTranscript = (paperTranscript: 'pending' | 'blank') =>
    ({
      pin: '01',
      status: 'completed',
      answers: [{ questionId: 'e1', answer: '', paperTranscript }],
    }) as unknown as QuizResponse;

  it('reads a pending transcript off the response as awaiting grade', () => {
    expect(
      gradeQuestionForResponse(essay, '', withTranscript('pending')).state
    ).toBe('awaiting-grade');
  });

  it('keeps a blank transcript as a 0', () => {
    expect(
      gradeQuestionForResponse(essay, '', withTranscript('blank')).state
    ).toBe('not-attempted');
  });
});
