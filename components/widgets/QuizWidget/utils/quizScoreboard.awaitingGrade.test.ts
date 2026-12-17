/**
 * M12 3-G: isResponseAwaitingGrade — the gate that keeps an ungraded written
 * response out of gradebook pushes and marks its total provisional. Uses the
 * REAL gradeAnswer (unlike quizScoreboard.test.ts, which stubs it) because the
 * whole point is the `GradeResult.state` contract.
 */
import { describe, it, expect } from 'vitest';
import {
  isResponseAwaitingGrade,
  selectPushableResponses,
  getEarnedPoints,
  getResponseScore,
  getMaxAnsweredPoints,
  getResponseScoreBreakdown,
} from './quizScoreboard';
import { NOT_CHOSEN } from '@/types';
import type { QuizQuestion, QuizResponse, Rubric } from '@/types';

const mc = (id: string): QuizQuestion => ({
  id,
  text: 'Pick one',
  timeLimit: 0,
  type: 'MC',
  correctAnswer: 'A',
  incorrectAnswers: ['B'],
  points: 1,
});

const rubric = (criterionIds: string[]): Rubric => ({
  id: 'rub-1',
  title: 'Essay rubric',
  criteria: criterionIds.map((id) => ({
    id,
    name: id,
    levels: [
      { id: `${id}-lo`, label: 'Below', points: 0 },
      { id: `${id}-hi`, label: 'Meets', points: 3 },
    ],
  })),
  createdAt: 0,
  updatedAt: 0,
});

const essay = (id: string, snapshot?: Rubric): QuizQuestion => ({
  id,
  text: 'Explain',
  timeLimit: 0,
  type: 'free-response',
  correctAnswer: '',
  incorrectAnswers: [],
  points: 6,
  ...(snapshot ? { rubricSnapshot: snapshot } : {}),
});

const response = (
  answers: {
    questionId: string;
    answer: string;
    answeredAt?: number;
    takeIndex?: number;
    paperTranscript?: 'pending' | 'done' | 'blank';
  }[],
  grading?: QuizResponse['grading']
): QuizResponse =>
  ({
    pin: '01',
    studentUid: 'u1',
    status: 'completed',
    answers,
    ...(grading ? { grading } : {}),
  }) as unknown as QuizResponse;

describe('isResponseAwaitingGrade', () => {
  it('is false when every answered question is auto-graded', () => {
    const r = response([{ questionId: 'q1', answer: 'A' }]);
    expect(isResponseAwaitingGrade(r, [mc('q1')])).toBe(false);
  });

  it('is true when an answered essay has no teacher grade', () => {
    const r = response([{ questionId: 'e1', answer: 'my essay' }]);
    expect(isResponseAwaitingGrade(r, [essay('e1')])).toBe(true);
  });

  it('is false when the essay was left blank (a genuine 0, not owed a grade)', () => {
    const r = response([{ questionId: 'e1', answer: '   ' }]);
    expect(isResponseAwaitingGrade(r, [essay('e1')])).toBe(false);
  });

  it('is false once the essay carries a manual grade', () => {
    const r = response([{ questionId: 'e1', answer: 'my essay' }], {
      e1: { pointsAwarded: 4, gradedBy: 't1', gradedAt: 1 },
    });
    expect(isResponseAwaitingGrade(r, [essay('e1')])).toBe(false);
  });

  it('is true when a rubric grade leaves a criterion unscored (partial save)', () => {
    const snap = rubric(['c1', 'c2']);
    const r = response([{ questionId: 'e1', answer: 'my essay' }], {
      e1: {
        pointsAwarded: 3,
        rubricScores: [{ criterionId: 'c1', levelId: 'c1-hi', points: 3 }],
        gradedBy: 't1',
        gradedAt: 1,
      },
    });
    expect(isResponseAwaitingGrade(r, [essay('e1', snap)])).toBe(true);
  });

  it('is false when every rubric criterion has been scored', () => {
    const snap = rubric(['c1', 'c2']);
    const r = response([{ questionId: 'e1', answer: 'my essay' }], {
      e1: {
        pointsAwarded: 6,
        rubricScores: [
          { criterionId: 'c1', levelId: 'c1-hi', points: 3 },
          { criterionId: 'c2', levelId: 'c2-hi', points: 3 },
        ],
        gradedBy: 't1',
        gradedAt: 1,
      },
    });
    expect(isResponseAwaitingGrade(r, [essay('e1', snap)])).toBe(false);
  });

  it('ignores answers that map to no loaded question', () => {
    const r = response([{ questionId: 'gone', answer: 'my essay' }]);
    expect(isResponseAwaitingGrade(r, [mc('q1')])).toBe(false);
  });

  it('flags a mixed response when only the essay is ungraded', () => {
    const r = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: 'my essay' },
    ]);
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')])).toBe(true);
  });

  it('picks the same duplicate answer getEarnedPoints does (earliest answeredAt)', () => {
    // Raw array order puts the blank retry first; chronological order (what
    // getEarnedPoints credits) puts the real essay first.
    const r = response([
      { questionId: 'e1', answer: '<p><br></p>', answeredAt: 500 },
      { questionId: 'e1', answer: 'my essay', answeredAt: 100 },
    ]);
    const qs = [essay('e1')];
    expect(getEarnedPoints(r, qs)).toBe(0);
    expect(isResponseAwaitingGrade(r, qs)).toBe(true);
  });

  it('a strictly higher takeIndex wins over take 0 for the ungraded check', () => {
    // Take 0 is a blank essay (a genuine 0, not owed a grade); take 1 is a
    // real, still-ungraded retake. The representative must be take 1.
    const r = response([
      { questionId: 'e1', answer: '   ', answeredAt: 100, takeIndex: 0 },
      { questionId: 'e1', answer: 'my essay', answeredAt: 200, takeIndex: 1 },
    ]);
    expect(isResponseAwaitingGrade(r, [essay('e1')])).toBe(true);
  });

  it('equal takeIndex ties are broken by earliest answeredAt, matching getEarnedPoints', () => {
    const r = response([
      { questionId: 'e1', answer: 'my essay', answeredAt: 100, takeIndex: 0 },
      { questionId: 'e1', answer: 'A', answeredAt: 150, takeIndex: 0 },
    ]);
    const qs = [essay('e1')];
    expect(isResponseAwaitingGrade(r, qs)).toBe(true);
  });
});

describe('selectPushableResponses', () => {
  const qs = [mc('q1'), essay('e1')];

  it('keeps a response whose every answered question is scored', () => {
    const r = response([{ questionId: 'q1', answer: 'A' }]);
    expect(selectPushableResponses([r], qs)).toEqual([r]);
  });

  it('drops a response whose essay is still awaiting a teacher grade', () => {
    const graded = response([{ questionId: 'q1', answer: 'A' }]);
    const ungraded = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: 'my essay' },
    ]);
    expect(selectPushableResponses([graded, ungraded], qs)).toEqual([graded]);
  });

  it('keeps the response once the essay carries a grade', () => {
    const r = response([{ questionId: 'e1', answer: 'my essay' }], {
      e1: { pointsAwarded: 6, gradedBy: 't1', gradedAt: 1 },
    });
    expect(selectPushableResponses([r], qs)).toEqual([r]);
  });

  it('drops a response that cannot be scored yet (answer key not loaded)', () => {
    const r = response([{ questionId: 'q1', answer: 'A' }]);
    expect(selectPushableResponses([r], [])).toEqual([]);
  });
});

const RECORDING = {
  prepSeconds: 30,
  limitSeconds: 60,
  prepExpiry: 'armed' as const,
  takeLimit: null,
};

const spoken = (
  id: string,
  over: Partial<QuizQuestion> = {}
): QuizQuestion => ({
  id,
  text: 'Say it out loud',
  timeLimit: 0,
  type: 'free-response',
  correctAnswer: '',
  incorrectAnswers: [],
  points: 4,
  recording: RECORDING,
  ...over,
});

const recordedResponse = (
  grading?: QuizResponse['grading'],
  unresponded?: 'capture-unavailable'
): QuizResponse =>
  ({
    pin: '01',
    studentUid: 'u1',
    status: 'completed',
    answers: unresponded
      ? [{ questionId: 'q1', answer: '', answeredAt: 1, unresponded }]
      : [
          {
            questionId: 'q1',
            answer: '',
            answeredAt: 1,
            takeIndex: 1,
            artifacts: [
              {
                id: 'a1',
                slot: 'primary',
                kind: 'audio',
                uploadState: 'uploaded',
                durationMs: 9000,
              },
            ],
          },
        ],
    ...(grading ? { grading } : {}),
  }) as unknown as QuizResponse;

describe('isResponseAwaitingGrade — media slots', () => {
  it('a recorded answer with no grade is awaiting, not a silent zero', () => {
    const qs = [spoken('q1')];
    const r = recordedResponse();
    expect(isResponseAwaitingGrade(r, qs)).toBe(true);
    expect(getEarnedPoints(r, qs)).toBe(0);
    expect(selectPushableResponses([r], qs)).toEqual([]);
  });

  it('a graded recording scores from the manual grade', () => {
    const qs = [spoken('q1')];
    const r = recordedResponse({
      q1: { pointsAwarded: 3, gradedBy: 't', gradedAt: 1 },
    });
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(getEarnedPoints(r, qs)).toBe(3);
    expect(selectPushableResponses([r], qs)).toHaveLength(1);
  });

  it('an excused slot is terminal: it publishes, and leaves the denominator', () => {
    const qs = [spoken('q1'), spoken('q2', { recording: undefined })];
    const r = recordedResponse({
      q1: { pointsAwarded: 0, excused: true, gradedBy: 't', gradedAt: 1 },
    });
    // Was `true` before INT-B, which deleted the student's published score
    // forever with no way to undo the excuse.
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(selectPushableResponses([r], qs)).toHaveLength(1);
    // q1's points leave this student's max, so the percentage is over q2 only.
    expect(getResponseScore(r, qs)).toBe(0);
  });

  it('an excused slot leaves the live running-accuracy denominator too', () => {
    const qs = [spoken('q1'), mc('q2')];
    const r = recordedResponse({
      q1: { pointsAwarded: 0, excused: true, gradedBy: 't', gradedAt: 1 },
    });
    r.answers.push({ questionId: 'q2', answer: 'A', answeredAt: 2 });
    expect(getEarnedPoints(r, qs)).toBe(1);
    expect(getMaxAnsweredPoints(r, qs)).toBe(1);
  });

  it('an unadjudicated capture-unavailable slot still owes a decision', () => {
    const qs = [spoken('q1')];
    expect(
      isResponseAwaitingGrade(
        recordedResponse(undefined, 'capture-unavailable'),
        qs
      )
    ).toBe(true);
  });

  it('Blank resolves a capture-unavailable slot to a real zero', () => {
    const qs = [spoken('q1')];
    const r = recordedResponse(
      { q1: { pointsAwarded: 0, gradedBy: 't', gradedAt: 1 } },
      'capture-unavailable'
    );
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(getEarnedPoints(r, qs)).toBe(0);
  });

  it('an offline substitute scores its points from the note-bearing grade', () => {
    const qs = [spoken('q1')];
    const r = recordedResponse(
      {
        q1: {
          pointsAwarded: 2,
          overallComment: 'Answered aloud at my desk',
          gradedBy: 't',
          gradedAt: 1,
        },
      },
      'capture-unavailable'
    );
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(getEarnedPoints(r, qs)).toBe(2);
  });

  it('a partial rubric stays awaiting-grade even when the question also records', () => {
    const snap = rubric(['c1', 'c2']);
    const spokenEssay: QuizQuestion = {
      ...essay('q1', snap),
      recording: RECORDING,
    };
    const r = recordedResponse({
      q1: {
        pointsAwarded: 3,
        rubricScores: [{ criterionId: 'c1', levelId: 'c1-hi', points: 3 }],
        gradedBy: 't1',
        gradedAt: 1,
      },
    });
    expect(isResponseAwaitingGrade(r, [spokenEssay])).toBe(true);
    expect(selectPushableResponses([r], [spokenEssay])).toEqual([]);
  });

  it('leaves a question with no recording block completely alone', () => {
    const qs = [mc('q1')];
    const r = response([{ questionId: 'q1', answer: 'A' }]);
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(getEarnedPoints(r, qs)).toBe(1);
  });
});

describe('paper written answers', () => {
  const qs = [mc('q1'), essay('e1')];
  const paper = (paperTranscript: 'pending' | 'done' | 'blank') =>
    response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: '', paperTranscript },
    ]);

  it('a pending transcript is awaiting grade and held back from the gradebook', () => {
    const r = paper('pending');
    expect(isResponseAwaitingGrade(r, qs)).toBe(true);
    expect(selectPushableResponses([r], qs)).toEqual([]);
  });

  it('a blank transcript scores 0 and is pushable', () => {
    const r = paper('blank');
    expect(isResponseAwaitingGrade(r, qs)).toBe(false);
    expect(selectPushableResponses([r], qs)).toEqual([r]);
    expect(getEarnedPoints(r, qs)).toBe(1);
  });

  it('a graded pending transcript keeps the teacher grade', () => {
    const r = response(
      [{ questionId: 'e1', answer: '', paperTranscript: 'pending' }],
      { e1: { pointsAwarded: 4, gradedBy: 't', gradedAt: 1 } }
    );
    expect(isResponseAwaitingGrade(r, [essay('e1')])).toBe(false);
    expect(getEarnedPoints(r, [essay('e1')])).toBe(4);
  });
});

describe('isResponseAwaitingGrade: written answers on paper', () => {
  const ids = ['e1'];

  it('is owed a grade before the paper is scanned', () => {
    const r = response([{ questionId: 'q1', answer: 'A' }]);
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')], ids)).toBe(true);
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')])).toBe(false);
    expect(selectPushableResponses([r], [mc('q1'), essay('e1')], ids)).toEqual(
      []
    );
  });

  it('is owed a grade when the device wrote a blank for the paper question', () => {
    const r = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: '' },
    ]);
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')], ids)).toBe(true);
  });

  it('follows the scanned answer once it lands', () => {
    const blank = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: '', paperTranscript: 'blank' },
    ]);
    expect(isResponseAwaitingGrade(blank, [mc('q1'), essay('e1')], ids)).toBe(
      false
    );
    const pending = response([
      { questionId: 'e1', answer: '', paperTranscript: 'pending' },
    ]);
    expect(isResponseAwaitingGrade(pending, [essay('e1')], ids)).toBe(true);
  });

  it('is settled once the teacher grades the paper answer', () => {
    const r = response([{ questionId: 'q1', answer: 'A' }], {
      e1: { pointsAwarded: 5, gradedBy: 't1', gradedAt: 1 },
    });
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')], ids)).toBe(
      false
    );
  });

  it('ignores a paper question this student was not served', () => {
    const r = {
      ...response([{ questionId: 'q1', answer: 'A' }]),
      servedQuestionIds: ['q1'],
    } as QuizResponse;
    expect(isResponseAwaitingGrade(r, [mc('q1'), essay('e1')], ids)).toBe(
      false
    );
  });
});

describe('getResponseScoreBreakdown (ungraded answers stay in the total)', () => {
  const qs = [mc('q1'), mc('q2'), essay('e1')];

  it('keeps an ungraded essay in the total and reports it as awaiting', () => {
    const r = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: 'B' },
      { questionId: 'e1', answer: 'my essay' },
    ]);
    expect(getResponseScoreBreakdown(r, qs)).toEqual({
      earned: 1,
      possible: 8,
      awaitingPossible: 6,
      percent: 13,
    });
    expect(getResponseScore(r, qs)).toBe(13);
  });

  it('shows every choose-N student out of the same total, however many they answered', () => {
    const sectionQs = [
      mc('q1'),
      mc('q2'),
      essay('e1'),
      essay('e2'),
      essay('e3'),
    ];
    const answeredTwo = {
      ...response([
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'A' },
        { questionId: 'e1', answer: 'one' },
        { questionId: 'e2', answer: 'two' },
      ]),
      [NOT_CHOSEN]: ['e3'],
    } as QuizResponse;
    const answeredOne = {
      ...response([
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'A' },
        { questionId: 'e1', answer: 'one' },
      ]),
      [NOT_CHOSEN]: ['e3'],
    } as QuizResponse;
    expect(getResponseScoreBreakdown(answeredTwo, sectionQs)).toMatchObject({
      possible: 14,
      awaitingPossible: 12,
    });
    expect(getResponseScoreBreakdown(answeredOne, sectionQs)).toMatchObject({
      possible: 14,
      awaitingPossible: 6,
    });
  });

  it('counts the essay once it is graded', () => {
    const r = response(
      [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'B' },
        { questionId: 'e1', answer: 'my essay' },
      ],
      { e1: { pointsAwarded: 3, gradedBy: 't', gradedAt: 1 } }
    );
    expect(getResponseScoreBreakdown(r, qs).percent).toBe(50);
    expect(getResponseScoreBreakdown(r, qs).possible).toBe(8);
  });

  it('keeps a blank essay as a genuine 0', () => {
    const r = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: 'A' },
    ]);
    expect(getResponseScoreBreakdown(r, qs)).toMatchObject({
      possible: 8,
      awaitingPossible: 0,
      percent: 25,
    });
  });

  it('has no percent while nothing is graded yet', () => {
    const r = response([{ questionId: 'e1', answer: 'my essay' }]);
    expect(getResponseScoreBreakdown(r, [essay('e1')]).percent).toBeNull();
  });

  it('counts partial rubric points as awaiting until every criterion is scored', () => {
    const snap = rubric(['c1', 'c2']);
    const r = response([{ questionId: 'e1', answer: 'my essay' }], {
      e1: {
        pointsAwarded: 3,
        gradedBy: 't',
        gradedAt: 1,
        rubricScores: [{ criterionId: 'c1', levelId: 'c1-hi', points: 3 }],
      },
    });
    const qs2 = [mc('q1'), essay('e1', snap)];
    const withMc = {
      ...r,
      answers: [{ questionId: 'q1', answer: 'A' }, ...r.answers],
    } as QuizResponse;
    expect(isResponseAwaitingGrade(withMc, qs2)).toBe(true);
    expect(getEarnedPoints(withMc, qs2)).toBe(1);
    expect(getResponseScore(withMc, qs2)).toBe(14);
  });

  it('leaves an ungraded answer out of the live running accuracy', () => {
    const r = response([
      { questionId: 'q1', answer: 'A' },
      { questionId: 'e1', answer: 'my essay' },
    ]);
    expect(getMaxAnsweredPoints(r, qs)).toBe(1);
  });
});
