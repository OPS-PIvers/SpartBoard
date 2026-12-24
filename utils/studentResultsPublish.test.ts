import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GuidedLearningStep,
  VideoActivityQuestion,
  VideoActivityResponse,
} from '@/types';

const docs = new Map<string, Record<string, unknown>>();
const writes: { path: string; patch: Record<string, unknown> }[] = [];
const grades = new Map<string, Record<string, unknown>>();
const DELETE = { __delete: true };

vi.mock('@/config/firebase', () => ({ db: {} }));
vi.mock('firebase/firestore', () => ({
  doc: (_db: unknown, ...path: string[]) => path.join('/'),
  getDoc: (path: string) =>
    Promise.resolve({
      ref: path,
      id: path.split('/').pop(),
      exists: () => docs.has(path),
      data: () => docs.get(path),
    }),
  writeBatch: () => {
    const pending: typeof writes = [];
    return {
      update: (path: string, patch: Record<string, unknown>) => {
        pending.push({ path, patch });
      },
      set: (path: string, data: Record<string, unknown>) => {
        grades.set(path, data);
      },
      commit: () => {
        writes.push(...pending);
        return Promise.resolve();
      },
    };
  },
  deleteField: () => DELETE,
}));

import {
  clearResultsOverride,
  gradeVideoActivityResponseForPublish,
  hideResultsForStudents,
  publishGuidedLearningResultsForStudents,
  publishVideoActivityResultsForStudents,
  unlockResultsForStudent,
  vaPublishedAnswers,
  vaPublishPatch,
} from './studentResultsPublish';

const vaQ = (id: string, correctAnswer: string, points = 1) =>
  ({
    id,
    type: 'MC',
    text: id,
    timestamp: 0,
    choices: ['a', 'b'],
    correctAnswer,
    points,
  }) as unknown as VideoActivityQuestion;

const glMc = (id: string, correctAnswer: string): GuidedLearningStep => ({
  id,
  xPct: 0,
  yPct: 0,
  imageIndex: 0,
  interactionType: 'question',
  question: {
    type: 'multiple-choice',
    text: id,
    choices: ['a', 'b'],
    correctAnswer,
  },
});

beforeEach(() => {
  docs.clear();
  writes.length = 0;
  grades.clear();
});

describe('gradeVideoActivityResponseForPublish', () => {
  it('counts unanswered questions and one answer per question', () => {
    const questions = [vaQ('q1', 'a', 2), vaQ('q2', 'b')];
    const response = {
      answers: [
        { questionId: 'q1', answer: 'a', answeredAt: 1 },
        { questionId: 'q1', answer: 'a', answeredAt: 2 },
      ],
    } as unknown as VideoActivityResponse;
    const graded = gradeVideoActivityResponseForPublish(
      response,
      new Map(questions.map((q) => [q.id, q]))
    );
    expect(graded.score).toBe(67);
    expect(graded.answers.every((a) => a.isCorrect === true)).toBe(true);
  });
});

describe('gradeVideoActivityResponseForPublish short answer', () => {
  const sa = { ...vaQ('sa', '', 2), type: 'SA' } as VideoActivityQuestion;
  const byId = new Map([vaQ('q1', 'a'), sa].map((q) => [q.id, q]));
  const answers = [
    { questionId: 'q1', answer: 'a', answeredAt: 1 },
    { questionId: 'sa', answer: 'Because', answeredAt: 2 },
  ];

  it('publishes no score while a short answer is unmarked', () => {
    const graded = gradeVideoActivityResponseForPublish(
      { answers } as unknown as VideoActivityResponse,
      byId
    );
    expect(graded.score).toBeNull();
    expect(graded.answers[1]).not.toHaveProperty('isCorrect');
  });

  it('scores the teacher mark once given', () => {
    const graded = gradeVideoActivityResponseForPublish(
      {
        answers,
        grading: { sa: { pointsAwarded: 1, gradedBy: 't', gradedAt: 1 } },
      } as unknown as VideoActivityResponse,
      byId
    );
    expect(graded.score).toBe(67);
    expect(graded.answers[1].isCorrect).toBe(false);
  });
});

describe('publishVideoActivityResultsForStudents', () => {
  it('grades and shows finished responses and skips the rest', async () => {
    docs.set('video_activity_sessions/s1', {});
    docs.set('video_activity_sessions/s1/responses/done', {
      completedAt: 5,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    docs.set('video_activity_sessions/s1/responses/working', {
      completedAt: null,
      answers: [],
    });
    const result = await publishVideoActivityResultsForStudents(
      's1',
      [vaQ('q1', 'a'), vaQ('q2', 'b')],
      ['done', 'working', 'missing'],
      'score-only',
      null
    );
    expect(result).toEqual({ responsesUpdated: 1, skipped: 2 });
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toBe('video_activity_sessions/s1/responses/done');
    expect(writes[0].patch.score).toBe(50);
    expect(writes[0].patch.resultsOverride).toMatchObject({
      mode: 'shown',
      visibility: 'score-only',
      expiresAt: null,
    });
    expect(writes[0].patch.resultsOverride).not.toHaveProperty(
      'revealedAnswers'
    );
    expect([...grades.keys()]).toEqual([
      'video_activity_sessions/s1/grades/done',
    ]);
    expect(grades.get('video_activity_sessions/s1/grades/done')).toEqual({
      score: writes[0].patch.score,
      attempt: 0,
      updatedAt: expect.any(Number) as number,
    });
  });

  it('flags the grade doc when the publish withholds verdicts', async () => {
    docs.set('video_activity_sessions/s1', {
      sessionOptions: { answerRulesSet: true, showResultToStudent: false },
    });
    docs.set('video_activity_sessions/s1/responses/done', {
      completedAt: 5,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    await publishVideoActivityResultsForStudents(
      's1',
      [vaQ('q1', 'a')],
      ['done'],
      'score-only',
      null
    );
    expect(writes[0].patch.verdictsWithheld).toBe(true);
    expect(grades.get('video_activity_sessions/s1/grades/done')).toEqual({
      score: 100,
      verdictsWithheld: true,
      attempt: 0,
      updatedAt: expect.any(Number) as number,
    });
  });

  it('copies verdicts and short-answer marks to the grade doc when responses show', async () => {
    const grading = { q1: { pointsAwarded: 1, gradedAt: 1, gradedBy: 't' } };
    docs.set('video_activity_sessions/s1', {});
    docs.set('video_activity_sessions/s1/responses/done', {
      completedAt: 5,
      completedAttempts: 1,
      grading,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    await publishVideoActivityResultsForStudents(
      's1',
      [vaQ('q1', 'a')],
      ['done'],
      'score-and-responses',
      null
    );
    expect(grades.get('video_activity_sessions/s1/grades/done')).toEqual({
      score: writes[0].patch.score,
      isCorrect: { q1: true },
      grading,
      attempt: 1,
      updatedAt: expect.any(Number) as number,
    });
  });
});

describe('VA graded entry is the first by list position', () => {
  const byId = new Map([vaQ('q1', 'a')].map((q) => [q.id, q]));

  it('scores a wrong first entry over a correct duplicate with answeredAt 0', () => {
    const graded = gradeVideoActivityResponseForPublish(
      {
        answers: [
          { questionId: 'q1', answer: 'b', answeredAt: 5000 },
          { questionId: 'q1', answer: 'a', answeredAt: 0, takeIndex: 9 },
        ],
      } as unknown as VideoActivityResponse,
      byId
    );
    expect(graded.score).toBe(0);
  });

  it('scores a live entry the check callable never recorded as 0', () => {
    const graded = gradeVideoActivityResponseForPublish(
      {
        answers: [{ questionId: 'q1', answer: 'a', answeredAt: 9000 }],
        checkedAnswers: {},
      } as unknown as VideoActivityResponse,
      byId,
      true
    );
    expect(graded.score).toBe(0);
    expect(graded.answers[0].isCorrect).toBeUndefined();
    const recorded = gradeVideoActivityResponseForPublish(
      {
        answers: [{ questionId: 'q1', answer: 'a', answeredAt: 9000 }],
        checkedAnswers: { q1: { answer: 'a', attempt: 0 } },
      } as unknown as VideoActivityResponse,
      byId,
      true
    );
    expect(recorded.score).toBe(100);
  });
});

describe('VA score-only publish keeps right/wrong off responses', () => {
  const graded = [
    { questionId: 'q1', answer: 'a', answeredAt: 1, isCorrect: true },
  ];
  const bare = [{ questionId: 'q1', answer: 'a', answeredAt: 1 }];

  it('strips verdicts at score-only on a results-hidden session', () => {
    expect(
      vaPublishedAnswers(
        { answers: [], completedAt: 5 },
        graded,
        'score-only',
        1,
        false
      )
    ).toEqual(bare);
  });

  it('keeps them when responses are shown, by class or override', () => {
    expect(
      vaPublishedAnswers(
        { answers: [], completedAt: 5 },
        graded,
        'score-and-responses',
        1,
        false
      )
    ).toEqual(graded);
    expect(
      vaPublishedAnswers(
        {
          answers: [],
          completedAt: 5,
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-and-responses',
            publishedAt: 1,
            expiresAt: null,
          },
        } as unknown as VideoActivityResponse,
        graded,
        'score-only',
        1,
        false
      )
    ).toEqual(graded);
  });

  it('lets a score-only override beat a class level that shows responses', () => {
    expect(
      vaPublishedAnswers(
        {
          answers: [],
          completedAt: 5,
          resultsOverride: {
            mode: 'shown',
            visibility: 'score-only',
            publishedAt: 1,
            expiresAt: null,
          },
        } as unknown as VideoActivityResponse,
        graded,
        'score-and-responses',
        1,
        false
      )
    ).toEqual(bare);
  });

  it('gives an open attempt no new verdicts', () => {
    expect(
      vaPublishedAnswers(
        { answers: bare, completedAt: null },
        graded,
        'score-and-responses',
        1,
        true
      )
    ).toEqual(bare);
  });

  it('keeps session-shown verdicts for a uid-keyed self-paced response only', () => {
    const done = { answers: [], completedAt: 5 };
    expect(
      vaPublishedAnswers(done, graded, 'score-only', 1, true, 'u1', 'u1')
    ).toEqual(graded);
    expect(
      vaPublishedAnswers(done, graded, 'score-only', 1, true, 'pin-p-01', 'u1')
    ).toEqual(bare);
    const pinProven = { ...done, pin: '0123' };
    expect(
      vaPublishedAnswers(pinProven, graded, 'score-only', 1, true, 'u1', 'u1')
    ).toEqual(bare);
  });

  it('marks the response when score-only withholds verdicts, and clears it otherwise', () => {
    const data = {
      studentUid: 'u1',
      answers: bare,
      completedAt: 5,
    } as unknown as VideoActivityResponse;
    const opts = {
      now: 1,
      sessionShowsResults: false,
      responseKey: 'u1',
    };
    expect(
      vaPublishPatch(
        data,
        { score: 100, answers: graded },
        { ...opts, visibility: 'score-only' }
      )
    ).toEqual({ score: 100, answers: bare, verdictsWithheld: true });
    expect(
      vaPublishPatch(
        data,
        { score: 100, answers: graded },
        { ...opts, visibility: 'score-and-responses' }
      )
    ).toEqual({ score: 100, answers: graded, verdictsWithheld: DELETE });
  });

  it('writes no isCorrect in a per-student score-only publish', async () => {
    docs.set('video_activity_sessions/s2', {
      sessionOptions: { answerRulesSet: true, showResultToStudent: false },
    });
    docs.set('video_activity_sessions/s2/responses/done', {
      studentUid: 'done',
      completedAt: 5,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    await publishVideoActivityResultsForStudents(
      's2',
      [vaQ('q1', 'a')],
      ['done'],
      'score-only',
      null
    );
    expect(writes[0].patch.score).toBe(100);
    expect(writes[0].patch.answers).toEqual([
      { questionId: 'q1', answer: 'a' },
    ]);
    expect(writes[0].patch.verdictsWithheld).toBe(true);
  });

  it('writes no verdicts for an unrevealed live question at score-only', async () => {
    docs.set('video_activity_sessions/live1', {
      sessionMode: 'teacher',
      sessionOptions: { answerRulesSet: true, showResultToStudent: true },
    });
    docs.set('video_activity_sessions/live1/responses/u1', {
      studentUid: 'u1',
      completedAt: 5,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
    await publishVideoActivityResultsForStudents(
      'live1',
      [vaQ('q1', 'a')],
      ['u1'],
      'score-only',
      null
    );
    expect(writes[0].patch.answers).toEqual([
      { questionId: 'q1', answer: 'a' },
    ]);
  });
});

describe('publishGuidedLearningResultsForStudents', () => {
  it('carries the answer key only at the answers level', async () => {
    docs.set('guided_learning_sessions/g1/responses/u1', {
      completedAt: 5,
      answers: [{ stepId: 's1', answer: 'b', isCorrect: null }],
    });
    const result = await publishGuidedLearningResultsForStudents(
      'g1',
      [glMc('s1', 'b'), glMc('s2', 'a')],
      ['u1'],
      'score-responses-and-answers',
      99
    );
    expect(result).toEqual({ responsesUpdated: 1, skipped: 0 });
    expect(writes[0].patch.score).toBe(50);
    expect(writes[0].patch.resultsOverride).toMatchObject({
      mode: 'shown',
      visibility: 'score-responses-and-answers',
      expiresAt: 99,
      revealedAnswers: { s1: 'b', s2: 'a' },
    });
    expect(writes[0].patch.resultsOverride).not.toHaveProperty('protection');
  });

  it('carries protection on the override when given', async () => {
    docs.set('guided_learning_sessions/g1/responses/u1', {
      completedAt: 5,
      answers: [],
    });
    const protection = {
      watermarkEnabled: true,
      tabWarningEnabled: true,
      tabWarningThreshold: 2,
    };
    await publishGuidedLearningResultsForStudents(
      'g1',
      [glMc('s1', 'b')],
      ['u1'],
      'score-only',
      null,
      protection
    );
    expect(writes[0].patch.resultsOverride).toMatchObject({ protection });
  });
});

describe('Guided Learning grade docs from per-student publish', () => {
  it('writes the same score to the response and its grade doc', async () => {
    docs.set('guided_learning_sessions/g1/responses/u1', {
      completedAt: 5,
      answers: [{ stepId: 's1', answer: 'b', isCorrect: null }],
    });
    await publishGuidedLearningResultsForStudents(
      'g1',
      [glMc('s1', 'b'), glMc('s2', 'a')],
      ['u1'],
      'score-only',
      null
    );
    expect(writes[0].patch.score).toBe(50);
    expect(grades.get('guided_learning_sessions/g1/grades/u1')).toEqual({
      score: 50,
      attempt: 0,
      updatedAt: expect.any(Number) as number,
    });
  });
});

describe('unlockResultsForStudent', () => {
  it('gives back one warning and clears the lock', async () => {
    docs.set('video_activity_sessions/s1/responses/k', {
      resultsTabWarnings: 3,
      resultsLockedOut: true,
    });
    await unlockResultsForStudent('video_activity_sessions', 's1', 'k');
    expect(writes[0].patch).toEqual({
      resultsTabWarnings: 2,
      resultsLockedOut: false,
      resultsLockedOutAt: DELETE,
    });
  });

  it('throws when the response is missing', async () => {
    await expect(
      unlockResultsForStudent('video_activity_sessions', 's1', 'gone')
    ).rejects.toThrow('not found');
  });
});

describe('hide and clear', () => {
  it('writes a hidden override, then removes it', async () => {
    await hideResultsForStudents('guided_learning_sessions', 'g1', [
      'u1',
      'u1',
    ]);
    expect(writes).toHaveLength(1);
    expect(writes[0].patch.resultsOverride).toMatchObject({ mode: 'hidden' });
    await clearResultsOverride('guided_learning_sessions', 'g1', ['u1']);
    expect(writes[1].patch.resultsOverride).toBe(DELETE);
    expect(grades.size).toBe(0);
  });

  it('rebuilds the VA grade doc on clear when the class shows responses', async () => {
    const grading = { q1: { pointsAwarded: 1, gradedAt: 1, gradedBy: 't' } };
    docs.set('video_activity_sessions/s1', {
      scoreVisibility: 'score-and-responses',
    });
    docs.set('video_activity_sessions/s1/responses/u1', {
      completedAt: 5,
      completedAttempts: 1,
      score: 100,
      grading,
      answers: [{ questionId: 'q1', answer: 'a', isCorrect: true }],
      resultsOverride: { mode: 'hidden', publishedAt: 1 },
    });
    await clearResultsOverride('video_activity_sessions', 's1', ['u1']);
    expect(writes[0].patch.resultsOverride).toBe(DELETE);
    expect(grades.get('video_activity_sessions/s1/grades/u1')).toEqual({
      score: 100,
      isCorrect: { q1: true },
      grading,
      attempt: 1,
      updatedAt: expect.any(Number) as number,
    });
  });

  it.each([
    ['hide', hideResultsForStudents],
    ['clear', clearResultsOverride],
  ])(
    'strips published verdicts and marks from the VA grade doc on %s',
    async (_name, action) => {
      await action('video_activity_sessions', 's1', ['u1', 'u2']);
      expect([...grades]).toEqual(
        ['u1', 'u2'].map((key) => [
          `video_activity_sessions/s1/grades/${key}`,
          { isCorrect: DELETE, grading: DELETE },
        ])
      );
    }
  );
});
