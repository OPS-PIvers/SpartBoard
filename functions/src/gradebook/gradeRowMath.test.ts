import { describe, it, expect, vi } from 'vitest';

vi.mock('../firebaseAdmin', () => ({
  apps: [{ name: '[DEFAULT]' }],
  initializeApp: vi.fn(),
  firestore: Object.assign(vi.fn(), {
    FieldValue: { serverTimestamp: vi.fn() },
  }),
}));
vi.mock('firebase-functions/v2', () => ({ setGlobalOptions: vi.fn() }));
vi.mock('firebase-functions/v2/scheduler', () => ({
  onSchedule: (_opts: unknown, handler: () => Promise<void>) => handler,
}));
vi.mock('firebase-functions/logger', () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));

import {
  assembleRow,
  currentShortAnswerGrading,
  effectiveDueAt,
  keyQuestions,
  mergeAttempts,
  parseSessionMeta,
  parseStepTargets,
  scoreFlashcardProgress,
  scoreGuidedLearningResponse,
  scoreMiniAppBest,
  scoreProjectMember,
  scoreQuestions,
  scoreQuizResponse,
  scoreVideoResponse,
  toMillis,
  trustedTurnInMs,
  type QuizContext,
  scoreWritingResponse,
} from './gradeRowMath';
import type { RowScore } from './types';

const target = {
  id: 't1',
  kind: 'standard',
  label: 'Fractions',
  code: '5.NF.1',
};
const key = [
  {
    id: 'q1',
    type: 'MC',
    text: 'a',
    correctAnswer: 'A',
    incorrectAnswers: ['B'],
    points: 2,
    targets: [target],
  },
  { id: 'q2', type: 'FIB', text: 'b', correctAnswer: 'seven', points: 1 },
  { id: 'q3', type: 'free-response', text: 'c', points: 3 },
];

const quizCtx = (questions = keyQuestions(key)): QuizContext => ({
  questions,
  fibAnswersByStudent: () => ({}),
  overrideQuestionIds: () => [],
});

const answers = [
  { questionId: 'q1', answer: 'A' },
  { questionId: 'q2', answer: 'seven' },
  { questionId: 'q3', answer: 'because' },
];

describe('keyQuestions', () => {
  it('fills teacher-private tags from the assignment snapshot', () => {
    const qs = keyQuestions(
      [{ id: 'q1', type: 'MC', text: 'a', correctAnswer: 'A' }],
      [{ id: 'q1', targets: [target] }]
    );
    expect(qs[0].targets.map((t) => t.id)).toEqual(['t1']);
  });

  it('falls back to public questions when there is no key', () => {
    const qs = keyQuestions(
      undefined,
      [],
      [{ id: 'p1', type: 'MC', text: 'x', choices: ['A'] }]
    );
    expect(qs.map((q) => q.id)).toEqual(['p1']);
    expect(qs[0].correctAnswer).toBeNull();
  });
});

describe('trustedTurnInMs', () => {
  it('uses the server stamp only when it vouches for this submission', () => {
    expect(
      trustedTurnInMs(
        { submittedAt: 100, turnIn: { at: 90_000, claimed: 100 } },
        'submittedAt'
      )
    ).toBe(90_000);
    expect(
      trustedTurnInMs(
        { submittedAt: 100, turnIn: { at: 190, claimed: 100 } },
        'submittedAt'
      )
    ).toBe(100);
    expect(
      trustedTurnInMs(
        { submittedAt: 300, turnIn: { at: 190, claimed: 100 } },
        'submittedAt'
      )
    ).toBe(300);
    expect(
      trustedTurnInMs(
        { submittedAt: 150, turnIn: { at: 190, claimed: 100 } },
        'submittedAt'
      )
    ).toBe(190);
    expect(trustedTurnInMs({ completedAt: 7 }, 'completedAt')).toBe(7);
    expect(
      trustedTurnInMs({ submittedAt: null, turnIn: { at: 1 } }, 'submittedAt')
    ).toBeNull();
  });

  it('dates the row by the server turn-in, not a backdated claim', () => {
    const quiz = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers,
        completedAttempts: 1,
        submittedAt: 5_000,
        turnIn: { at: 95_000, claimed: 5_000 },
      },
      quizCtx()
    );
    expect(quiz.submittedAt).toBe(95_000);
    const video = scoreVideoResponse(
      {},
      {
        completedAt: 5_000,
        turnIn: { at: 95_000, claimed: 5_000 },
        answers: [],
      },
      []
    );
    expect(video.submittedAt).toBe(95_000);
  });
});

describe('scoreQuizResponse', () => {
  it('marks a scan from a printed group copy as on paper', () => {
    const response = {
      status: 'completed',
      studentUid: 's1',
      answers,
      completedAttempts: 1,
      submittedAt: 5,
    };
    const ctx = { ...quizCtx(), paperCopyBatchIds: new Set(['b1']) };
    expect(
      scoreQuizResponse({}, { ...response, paperBatchId: 'b1' }, ctx).onPaper
    ).toBe(true);
    expect(
      scoreQuizResponse({}, { ...response, paperBatchId: 'b2' }, ctx).onPaper
    ).toBeUndefined();
  });

  it('waits for the teacher while a written answer is ungraded', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers,
        completedAttempts: 1,
        submittedAt: 5,
      },
      quizCtx()
    );
    expect(r).toMatchObject({
      state: 'awaiting-grade',
      rawPct: null,
      submittedAt: 5,
      attemptNumber: 1,
    });
  });

  it('keeps a written answer awaiting when its mark is excused', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers,
        grading: Object.fromEntries(
          answers.map((a) => [
            a.questionId,
            { pointsAwarded: 0, excused: true },
          ])
        ),
        completedAttempts: 1,
        submittedAt: 5,
      },
      quizCtx()
    );
    expect(r).toMatchObject({ state: 'awaiting-grade', rawPct: null });
  });

  it('computes live with manual grades and records target evidence', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers: [{ questionId: 'q1', answer: 'B' }, answers[1], answers[2]],
        grading: { q3: { pointsAwarded: 3 } },
        completedAttempts: 2,
      },
      quizCtx()
    );
    expect(r).toMatchObject({
      state: 'scored',
      rawPct: 67,
      points: 4,
      max: 6,
      attemptNumber: 2,
    });
    expect(r.targetEvidence).toEqual([
      {
        targetId: 't1',
        kind: 'standard',
        code: '5.NF.1',
        label: 'Fractions',
        earned: 0,
        possible: 2,
      },
    ]);
  });

  it('keeps a quiz of only not-scored questions out of points and percents', () => {
    const session = {
      sections: [{ id: 's', questionIds: ['q1', 'q2', 'q3'], notScored: true }],
    };
    for (const extra of [{}, { score: 0 }, { score: 50 }])
      expect(
        scoreQuizResponse(
          session,
          { status: 'completed', studentUid: 's1', answers, ...extra },
          quizCtx()
        )
      ).toMatchObject({
        state: 'scored',
        rawPct: null,
        points: null,
        max: null,
      });
  });

  it('trusts a stored score from publish or score-on-submit', () => {
    const r = scoreQuizResponse(
      {},
      { status: 'completed', studentUid: 's1', answers, score: 50 },
      quizCtx()
    );
    expect(r).toMatchObject({ state: 'scored', rawPct: 50, points: 3, max: 6 });
  });

  it('keeps exact points when a stored whole-percent score matches them', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers: [{ questionId: 'q1', answer: 'B' }, answers[1], answers[2]],
        grading: { q3: { pointsAwarded: 3 } },
        score: 67,
      },
      quizCtx()
    );
    expect(r).toMatchObject({
      state: 'scored',
      rawPct: 66.67,
      points: 4,
      max: 6,
    });
  });

  it('marks an in-progress retake as the next attempt', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'in-progress',
        studentUid: 's1',
        answers: [],
        completedAttempts: 1,
      },
      quizCtx()
    );
    expect(r).toMatchObject({
      state: 'in-progress',
      rawPct: null,
      attemptNumber: 2,
    });
  });

  it('follows per-student publish over the session', () => {
    const published = { scorePublishedAt: 10 };
    const base = { status: 'completed', studentUid: 's1', answers, score: 50 };
    expect(scoreQuizResponse(published, base, quizCtx()).published).toBe(true);
    expect(
      scoreQuizResponse(
        published,
        { ...base, resultsOverride: { mode: 'hidden' } },
        quizCtx()
      ).published
    ).toBe(false);
    expect(
      scoreQuizResponse(
        {},
        { ...base, resultsOverride: { mode: 'shown' } },
        quizCtx()
      ).published
    ).toBe(true);
  });

  it('scores only the served subset', () => {
    const r = scoreQuizResponse(
      {},
      {
        status: 'completed',
        studentUid: 's1',
        answers: answers.slice(0, 2),
        servedQuestionIds: ['q1', 'q2'],
      },
      quizCtx()
    );
    expect(r).toMatchObject({ state: 'scored', rawPct: 100, max: 3 });
  });
});

describe('scoreQuestions', () => {
  it('counts an unanswered served question against the max', () => {
    const q = scoreQuestions({
      questions: keyQuestions(key.slice(0, 2)),
      answers: [{ questionId: 'q1', answer: 'A' }],
    });
    expect(q).toMatchObject({ earned: 2, max: 3, awaiting: false });
  });
});

describe('scoreQuestions: written answers on paper', () => {
  it('holds an inked paper answer kept as an image on any quiz', () => {
    const answers = [
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: 'seven' },
      { questionId: 'q3', answer: '', paperTranscript: 'image' as const },
    ];
    const questions = keyQuestions(key);
    expect(
      scoreQuestions({ questions, answers, paperAttested: true }).awaiting
    ).toBe(true);
    expect(
      scoreQuestions({
        questions,
        paperAttested: true,
        answers: answers.map((a) =>
          a.questionId === 'q3'
            ? { ...a, paperTranscript: 'pending' as const }
            : a
        ),
      }).awaiting
    ).toBe(true);
  });

  it('holds a paper FIB as owed only on a scanned answer of an imported paper response', () => {
    const questions = keyQuestions(key.slice(0, 2));
    const unscanned = [
      { questionId: 'q1', answer: 'A' },
      { questionId: 'q2', answer: '', paperTranscript: 'pending' as const },
    ];
    expect(
      scoreQuestions({ questions, answers: unscanned, paperAttested: true })
        .awaiting
    ).toBe(false);
    const fib = [
      { questionId: 'q1', answer: 'A' },
      {
        questionId: 'q2',
        answer: '',
        paperTranscript: 'pending' as const,
        paperScanId: 's1',
      },
    ];
    expect(scoreQuestions({ questions, answers: fib })).toMatchObject({
      awaiting: false,
      earned: 2,
      max: 3,
    });
    expect(
      scoreQuestions({ questions, answers: fib, paperAttested: true }).awaiting
    ).toBe(true);
  });

  it('ignores a student-written paperTranscript on a response the import never wrote, or on a non-written question', () => {
    const questions = keyQuestions(key);
    const forged = [
      { questionId: 'q1', answer: '', paperTranscript: 'pending' as const },
      { questionId: 'q2', answer: 'seven' },
      { questionId: 'q3', answer: '', paperTranscript: 'pending' as const },
    ];
    const plain = scoreQuestions({ questions, answers: forged });
    expect(plain).toMatchObject({ awaiting: false, earned: 1, max: 6 });
    const imported = scoreQuestions({
      questions,
      answers: forged.slice(0, 2),
      paperAttested: true,
    });
    expect(imported).toMatchObject({ awaiting: false, earned: 1 });
    expect(
      scoreQuizResponse(
        {},
        {
          studentUid: 'u1',
          status: 'completed',
          submittedAt: 5,
          answers: forged,
        },
        quizCtx()
      )
    ).toMatchObject({ state: 'scored', points: 1 });
  });

  it('holds the score until the paper answer is scanned or graded', () => {
    const questions = keyQuestions(key);
    const base = {
      questions,
      answers: [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'seven' },
      ],
      paperWrittenQuestionIds: ['q3'],
    };
    expect(scoreQuestions(base).awaiting).toBe(true);
    expect(
      scoreQuestions({
        ...base,
        answers: [
          ...base.answers,
          { questionId: 'q3', answer: '', paperTranscript: 'blank' as const },
        ],
      }).awaiting
    ).toBe(false);
    expect(
      scoreQuestions({
        ...base,
        manualGrades: { q3: { pointsAwarded: 2, scoredCriterionIds: [] } },
      })
    ).toMatchObject({ awaiting: false, earned: 5, max: 6 });
  });

  it('reads the ids from the session when scoring a response', () => {
    const r = scoreQuizResponse(
      { paperWrittenQuestionIds: ['q3'] },
      {
        status: 'completed',
        studentUid: 's1',
        answers: [
          { questionId: 'q1', answer: 'A' },
          { questionId: 'q2', answer: 'seven' },
        ],
      },
      quizCtx()
    );
    expect(r).toMatchObject({ state: 'awaiting-grade', rawPct: null });
  });
});

describe('scoreVideoResponse', () => {
  it('never scores a key-less question from the student-written isCorrect', () => {
    const questions = keyQuestions(
      undefined,
      [],
      [
        { id: 'v1', type: 'MC', text: 'x' },
        { id: 'v2', type: 'MC', text: 'y' },
      ]
    );
    const r = scoreVideoResponse(
      {},
      {
        completedAt: 9,
        answers: [
          { questionId: 'v1', answer: 'a', isCorrect: true, answeredAt: 1 },
          { questionId: 'v1', answer: 'b', isCorrect: false, answeredAt: 2 },
          { questionId: 'v2', answer: 'b', isCorrect: true },
        ],
      },
      questions
    );
    expect(r).toMatchObject({
      state: 'scored',
      rawPct: 0,
      points: 0,
      max: 2,
      submittedAt: 9,
    });
  });

  it('carries tags from the session key as target evidence', () => {
    const questions = keyQuestions([
      {
        id: 'v1',
        type: 'MC',
        text: 'x',
        correctAnswer: 'A',
        points: 1,
        targets: [target],
      },
      { id: 'v2', type: 'MC', text: 'y', correctAnswer: 'B', points: 1 },
    ]);
    const r = scoreVideoResponse(
      {},
      {
        completedAt: 9,
        answers: [
          { questionId: 'v1', answer: 'A' },
          { questionId: 'v2', answer: 'B' },
        ],
      },
      questions
    );
    expect(r.targetEvidence).toEqual([
      {
        targetId: 't1',
        kind: 'standard',
        code: '5.NF.1',
        label: 'Fractions',
        earned: 1,
        possible: 1,
      },
    ]);
  });
});

describe('scoreVideoResponse answer selection', () => {
  const questions = () =>
    keyQuestions([
      { id: 'v1', type: 'MC', text: 'x', correctAnswer: 'A', points: 1 },
    ]);

  it('grades the first entry, not a later duplicate with answeredAt 0', () => {
    const r = scoreVideoResponse(
      {},
      {
        completedAt: 9,
        answers: [
          { questionId: 'v1', answer: 'B', answeredAt: 5000 },
          { questionId: 'v1', answer: 'A', answeredAt: 0, takeIndex: 9 },
        ],
      },
      questions()
    );
    expect(r).toMatchObject({ rawPct: 0 });
  });

  it('scores a live entry the check callable never recorded as 0', () => {
    const r = scoreVideoResponse(
      { sessionMode: 'teacher', live: { askedQuestionIds: ['v1'] } },
      {
        completedAt: 9,
        answers: [{ questionId: 'v1', answer: 'A', answeredAt: 9000 }],
        checkedAnswers: {},
      },
      questions()
    );
    expect(r).toMatchObject({ rawPct: 0 });
  });
});

describe('scoreVideoResponse short answer', () => {
  const questions = keyQuestions([
    { id: 'v1', type: 'MC', text: 'x', correctAnswer: 'A', points: 1 },
    { id: 'sa', type: 'SA', text: 'Why?', correctAnswer: '', points: 3 },
  ]);
  const answers = [
    { questionId: 'v1', answer: 'A' },
    { questionId: 'sa', answer: 'Because light' },
  ];

  it('awaits a mark until the teacher grades it', () => {
    const r = scoreVideoResponse({}, { completedAt: 9, answers }, questions);
    expect(r).toMatchObject({ state: 'awaiting-grade', rawPct: null });
  });

  it('scores a marked short answer from the response grading', () => {
    const r = scoreVideoResponse(
      {},
      {
        completedAt: 9,
        answers,
        grading: { sa: { pointsAwarded: 2, gradedBy: 't', gradedAt: 1 } },
      },
      questions
    );
    expect(r).toMatchObject({ state: 'scored', rawPct: 75, points: 3, max: 4 });
  });
});

describe('scores saved only as a rounded percent', () => {
  it('gives the points the student earned, not the percent rounded back', () => {
    const questions = keyQuestions(
      ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({
        id,
        type: 'MC',
        text: id,
        correctAnswer: 'A',
        incorrectAnswers: ['B'],
        points: 1,
      }))
    );
    const r = scoreVideoResponse(
      {},
      { completedAt: 9, score: 67, answers: [] },
      questions
    );
    expect(r).toMatchObject({ points: 4, max: 6 });
  });
});

describe('scoreVideoResponse after publish', () => {
  const questions = keyQuestions([
    { id: 'v1', type: 'MC', text: 'x', correctAnswer: 'A', points: 1 },
    { id: 'sa', type: 'SA', text: 'Why?', correctAnswer: '', points: 3 },
  ]);
  const response = {
    completedAt: 9,
    answers: [
      { questionId: 'v1', answer: 'B', answeredAt: 1 },
      { questionId: 'sa', answer: 'Because light', answeredAt: 2 },
    ],
    grading: {
      sa: { pointsAwarded: 3, gradedBy: 't', gradedAt: 5, answeredAt: 2 },
    },
  };

  it('keeps the stored score when the key snapshot disagrees', () => {
    const r = scoreVideoResponse({}, { ...response, score: 100 }, questions);
    expect(r).toMatchObject({ rawPct: 100, points: 4, state: 'scored' });
  });

  it('follows the stored score rewritten after a re-mark', () => {
    const r = scoreVideoResponse(
      {},
      {
        ...response,
        score: 25,
        grading: {
          sa: { pointsAwarded: 1, gradedBy: 't', gradedAt: 6, answeredAt: 2 },
        },
      },
      questions
    );
    expect(r).toMatchObject({ rawPct: 25, points: 1 });
  });

  it('awaits a grade again once a cleared mark has removed the score', () => {
    const r = scoreVideoResponse(
      {},
      { ...response, score: null, grading: {} },
      questions
    );
    expect(r).toMatchObject({ rawPct: null, state: 'awaiting-grade' });
  });
});

describe('video publish state', () => {
  it('stays unpublished after Unpublish leaves the score behind', () => {
    const r = scoreVideoResponse(
      { scoreVisibility: 'score' },
      { completedAt: 1, score: 80, answers: [] },
      []
    );
    expect(r.published).toBe(false);
  });

  it('scores only the questions a live session asked', () => {
    const questions = keyQuestions([
      { id: 'v1', type: 'MC', text: 'x', correctAnswer: 'A' },
      { id: 'v2', type: 'MC', text: 'y', correctAnswer: 'A' },
    ]);
    const r = scoreVideoResponse(
      { live: { askedQuestionIds: ['v1'] } },
      { completedAt: 1, answers: [{ questionId: 'v1', answer: 'A' }] },
      questions
    );
    expect(r).toMatchObject({ rawPct: 100, max: 1 });
  });
});

describe('scoreGuidedLearningResponse', () => {
  it('scores from the stored score over every gradable step', () => {
    const session = {
      publicSteps: [
        { id: 'a', question: {} },
        { id: 'b', question: {} },
        { id: 'c' },
      ],
    };
    const r = scoreGuidedLearningResponse(session, {
      completedAt: 3,
      score: 50,
      answers: [
        { stepId: 'a', isCorrect: true },
        { stepId: 'c', isCorrect: true },
      ],
    });
    expect(r).toMatchObject({ state: 'scored', rawPct: 50, points: 1, max: 2 });
  });

  it("uses the server's turn-in stamp, not a backdated completedAt", () => {
    const session = { publicSteps: [{ id: 'a', question: {} }] };
    const backdated = scoreGuidedLearningResponse(session, {
      completedAt: 1_000,
      score: 100,
      turnIn: { at: 9_000_000, claimed: 1_000 },
    });
    expect(backdated.submittedAt).toBe(9_000_000);
    const honest = scoreGuidedLearningResponse(session, {
      completedAt: 9_000_000,
      score: 100,
      turnIn: { at: 9_002_000, claimed: 9_000_000 },
    });
    expect(honest.submittedAt).toBe(9_000_000);
    const legacy = scoreGuidedLearningResponse(session, {
      completedAt: 5,
      score: 100,
    });
    expect(legacy.submittedAt).toBe(5);
  });

  it('holds a turned-in response with no stored score, whatever isCorrect says', () => {
    const session = {
      publicSteps: [
        { id: 'a', question: {} },
        { id: 'b', question: {} },
      ],
    };
    const r = scoreGuidedLearningResponse(
      session,
      {
        completedAt: 3,
        answers: [
          { stepId: 'a', isCorrect: true },
          { stepId: 'b', isCorrect: true },
        ],
      },
      parseStepTargets({ a: [target], b: [target] })
    );
    expect(r).toMatchObject({
      state: 'awaiting-grade',
      rawPct: null,
      points: null,
      targetEvidence: [],
    });
  });

  it('turns tagged question steps into one-point evidence', () => {
    const session = {
      publicSteps: [
        { id: 'a', question: {} },
        { id: 'b', question: {} },
        { id: 'c', question: {} },
        { id: 'd' },
      ],
    };
    const stepTargets = parseStepTargets({
      a: [target],
      b: [target],
      c: [target],
      d: [target],
      missing: 'junk',
    });
    const r = scoreGuidedLearningResponse(
      session,
      {
        completedAt: 3,
        score: 33,
        answers: [
          { stepId: 'a', isCorrect: true },
          { stepId: 'b', isCorrect: false },
        ],
      },
      stepTargets
    );
    expect(r.targetEvidence).toEqual([
      {
        targetId: 't1',
        kind: 'standard',
        code: '5.NF.1',
        label: 'Fractions',
        earned: 1,
        possible: 3,
      },
    ]);
  });

  it('gives no evidence for answers not yet marked, or before completion', () => {
    const session = { publicSteps: [{ id: 'a', question: {} }] };
    const stepTargets = parseStepTargets({ a: [target] });
    const ungraded = scoreGuidedLearningResponse(
      session,
      { completedAt: 3, answers: [{ stepId: 'a', isCorrect: null }] },
      stepTargets
    );
    expect(ungraded.targetEvidence).toEqual([]);
    const inProgress = scoreGuidedLearningResponse(
      session,
      { answers: [{ stepId: 'a', isCorrect: true }] },
      stepTargets
    );
    expect(inProgress.targetEvidence).toEqual([]);
  });
});

describe('scoreFlashcardProgress', () => {
  it('turns a correct count into a percent', () => {
    const r = scoreFlashcardProgress(
      { scorePublishedAt: 1 },
      { submittedAt: 4, score: 9, total: 12, classId: 'c1' }
    );
    expect(r).toMatchObject({
      state: 'scored',
      rawPct: 75,
      points: 9,
      max: 12,
      classId: 'c1',
      published: true,
    });
  });

  it("follows one student's Show or Hide over the class publish", () => {
    const done = { submittedAt: 4, score: 9, total: 12 };
    expect(
      scoreFlashcardProgress(
        {},
        { ...done, resultsOverride: { mode: 'shown', publishedAt: 5 } }
      ).published
    ).toBe(true);
    expect(
      scoreFlashcardProgress(
        { scorePublishedAt: 1 },
        { ...done, resultsOverride: { mode: 'hidden', publishedAt: 5 } }
      ).published
    ).toBe(false);
  });
});

describe('scoreFlashcardProgress release', () => {
  const done = { submittedAt: 4, score: 9, total: 12 };
  it('is published when students see their score as soon as they submit', () => {
    for (const scoreVisibility of ['score', 'score-only', 'score-and-answers'])
      expect(scoreFlashcardProgress({ scoreVisibility }, done).published).toBe(
        true
      );
    for (const scoreVisibility of [undefined, 'none'])
      expect(scoreFlashcardProgress({ scoreVisibility }, done).published).toBe(
        false
      );
  });

  it('keeps the submitted check while another try is open', () => {
    const meta = parseSessionMeta('flashcards', 's', { teacherUid: 't' });
    const base = {
      meta,
      studentUid: 'u',
      assigned: true,
      pointerDueAt: null,
      now: 99,
    };
    const first = assembleRow({
      ...base,
      previousAttempts: [],
      score: scoreFlashcardProgress({}, { ...done, completedAttempts: 1 }),
    });
    const reopened = assembleRow({
      ...base,
      previousAttempts: first.attempts,
      score: scoreFlashcardProgress(
        {},
        { completedAttempts: 1, lastActiveAt: 5 }
      ),
    });
    expect(reopened).toMatchObject({ state: 'scored', points: 9, max: 12 });
  });
});

describe('scoreProjectMember', () => {
  it('uses a member override over the group points', () => {
    const grade = {
      points: 8,
      maxPoints: 10,
      released: true,
      overridesByUid: { u2: { points: 10 } },
    };
    expect(scoreProjectMember(grade, { classId: 'c1' }, 'u1')).toMatchObject({
      rawPct: 80,
      points: 8,
    });
    expect(scoreProjectMember(grade, { classId: 'c1' }, 'u2')).toMatchObject({
      rawPct: 100,
      points: 10,
      published: true,
    });
  });
});

describe('due dates and rows', () => {
  const session = {
    teacherUid: 't',
    quizTitle: 'Unit 1',
    rosterIds: ['r1', 'r2'],
    classIds: ['c1', 'c2'],
    dueAt: 100,
    periodAccess: { c2: { rosterId: 'r2' } },
  };
  const meta = parseSessionMeta('quiz', 's', session, {
    dueAtByRosterId: { r2: 200 },
  });

  it('resolves pointer, then class, then session due dates', () => {
    expect(effectiveDueAt(meta, 'c1', null)).toBe(100);
    expect(effectiveDueAt(meta, 'c2', null)).toBe(200);
    expect(effectiveDueAt(meta, 'c2', 300)).toBe(300);
  });

  it('uses the class due date and keeps the roster of the class', () => {
    const score: RowScore = {
      classId: 'c2',
      published: false,
      targetEvidence: [],
      rawPct: 90,
      points: 9,
      max: 10,
      state: 'scored',
      submittedAt: 250,
      attemptNumber: 1,
    };
    const row = assembleRow({
      meta,
      studentUid: 'u',
      score,
      previousAttempts: [],
      assigned: true,
      pointerDueAt: null,
      now: 1,
    });
    expect(row.submittedAt! > row.dueAt!).toBe(true);
    expect(row).toMatchObject({
      dueAt: 200,
      rosterId: 'r2',
      title: 'Unit 1',
      ownerUid: 't',
      editorUids: [],
    });
    expect(row.attempts).toEqual([
      { n: 1, at: 250, points: 9, max: 10, state: 'scored' },
    ]);
  });

  it('takes the due date of the class a response carries', () => {
    const meta = parseSessionMeta(
      'video-activity',
      's',
      {
        teacherUid: 't',
        classIds: ['c1', 'c2'],
        dueAt: 100,
        dueAtByClassId: { c1: 200, c2: 300 },
      },
      {}
    );
    const rowFor = (classId: string | null) =>
      assembleRow({
        meta,
        studentUid: 'u',
        score: {
          classId,
          published: false,
          targetEvidence: [],
          rawPct: 90,
          points: 9,
          max: 10,
          state: 'scored',
          submittedAt: 250,
          attemptNumber: 1,
        },
        previousAttempts: [],
        assigned: true,
        pointerDueAt: null,
        now: 1,
      });
    expect(rowFor('c2')).toMatchObject({ classId: 'c2', dueAt: 300 });
    expect(rowFor(null)).toMatchObject({ classId: null, dueAt: 100 });
  });

  it("never takes the due date from a class outside the session's classes", () => {
    const one = parseSessionMeta(
      'quiz',
      's',
      { teacherUid: 't', classIds: ['c1'], dueAt: 100, dueAtByClassId: {} },
      {}
    );
    const row = assembleRow({
      meta: { ...one, dueAtByClassId: { other: 999 } },
      studentUid: 'u',
      score: {
        classId: 'other',
        published: false,
        targetEvidence: [],
        rawPct: 90,
        points: 9,
        max: 10,
        state: 'scored',
        submittedAt: 250,
        attemptNumber: 1,
      },
      previousAttempts: [],
      assigned: true,
      pointerDueAt: null,
      now: 1,
    });
    expect(row).toMatchObject({ classId: 'c1', dueAt: 100 });
  });
});

describe('per-student close', () => {
  const widened = {
    teacherUid: 't',
    closeAt: 900,
    studentWindows: { classCloseAt: 500, closeAt: 900 },
  };
  const row = (pointerCloseAt: number | null) =>
    assembleRow({
      meta: parseSessionMeta('video-activity', 's', widened),
      studentUid: 'u',
      score: {
        classId: null,
        published: false,
        targetEvidence: [],
        rawPct: null,
        points: null,
        max: 10,
        state: 'not-attempted',
        submittedAt: null,
        attemptNumber: 1,
      },
      previousAttempts: [],
      assigned: true,
      pointerDueAt: null,
      pointerCloseAt,
      now: 1,
    });

  it('closes a student without an extension at the class close', () => {
    expect(parseSessionMeta('quiz', 's', widened)).toMatchObject({
      closeAt: 500,
      studentWindows: true,
    });
    expect(row(null).closeAt).toBe(500);
  });

  it("uses the student's own close when they have one", () => {
    expect(row(900).closeAt).toBe(900);
  });
});

describe('retakes', () => {
  it('keeps showing the last submitted attempt while a retake is open', () => {
    const meta = parseSessionMeta('quiz', 's', { teacherUid: 't' });
    const row = assembleRow({
      meta,
      studentUid: 'u',
      score: {
        classId: null,
        published: false,
        targetEvidence: [],
        rawPct: null,
        points: null,
        max: 10,
        state: 'in-progress',
        submittedAt: null,
        attemptNumber: 2,
      },
      previousAttempts: [{ n: 1, at: 50, points: 7, max: 10, state: 'scored' }],
      assigned: true,
      pointerDueAt: null,
      now: 99,
    });
    expect(row).toMatchObject({
      state: 'scored',
      points: 7,
      rawPct: 70,
      submittedAt: 50,
    });
  });
});

describe('a retake that was opened but not started', () => {
  it('keeps the submitted score and its target results', () => {
    const evidence = [
      { targetId: 't1', kind: 'standard' as const, earned: 1, possible: 2 },
    ];
    const row = assembleRow({
      meta: parseSessionMeta('quiz', 's', { teacherUid: 't' }),
      studentUid: 'u',
      score: scoreQuizResponse(
        {},
        { status: 'joined', studentUid: 'u', completedAttempts: 1 },
        quizCtx()
      ),
      previousAttempts: [{ n: 1, at: 50, points: 4, max: 6, state: 'scored' }],
      previousEvidence: evidence,
      assigned: true,
      pointerDueAt: null,
      now: 99,
    });
    expect(row).toMatchObject({
      state: 'scored',
      points: 4,
      submittedAt: 50,
      targetEvidence: evidence,
    });
  });

  it('drops the target results of a submitted attempt the teacher reopened', () => {
    const reopened = {
      meta: parseSessionMeta('quiz', 's', { teacherUid: 't' }),
      studentUid: 'u',
      score: scoreQuizResponse(
        {},
        { status: 'in-progress', studentUid: 'u', completedAttempts: 1 },
        quizCtx()
      ),
      assigned: true,
      pointerDueAt: null,
      now: 99,
    };
    const row = assembleRow({
      ...reopened,
      previousAttempts: [
        { n: 1, at: 50, points: 4, max: 6, state: 'scored' },
        { n: 2, at: 70, points: 6, max: 6, state: 'scored' },
      ],
      previousEvidence: [
        { targetId: 't1', kind: 'standard', earned: 2, possible: 2 },
      ],
    });
    expect(row).toMatchObject({
      points: 4,
      submittedAt: 50,
      targetEvidence: [],
    });
    expect(
      assembleRow({
        ...reopened,
        previousAttempts: row.attempts,
        previousEvidence: row.targetEvidence,
      })
    ).toMatchObject({ points: 4, targetEvidence: [] });
  });
});

describe('mergeAttempts', () => {
  const s = (over: Partial<RowScore>): RowScore => ({
    classId: null,
    published: false,
    targetEvidence: [],
    rawPct: 50,
    points: 5,
    max: 10,
    state: 'scored',
    submittedAt: 1,
    attemptNumber: 1,
    ...over,
  });

  it('keeps each attempt and replaces a regraded one', () => {
    const one = mergeAttempts([], s({}));
    const two = mergeAttempts(
      one,
      s({ attemptNumber: 2, points: 7, submittedAt: 2 })
    );
    const regraded = mergeAttempts(
      two,
      s({ attemptNumber: 2, points: 8, submittedAt: 2 })
    );
    expect(regraded.map((a) => [a.n, a.points])).toEqual([
      [1, 5],
      [2, 8],
    ]);
  });

  it('a raised count re-scoring the same turn-in adds no attempt', () => {
    let list = mergeAttempts([], s({ points: 4, submittedAt: 10 }));
    list = mergeAttempts(
      list,
      s({ attemptNumber: 2, points: 9, submittedAt: 20 })
    );
    for (const n of [3, 4, 5])
      list = mergeAttempts(
        list,
        s({ attemptNumber: n, points: 9, submittedAt: 20 })
      );
    expect(list.map((a) => [a.n, a.points])).toEqual([
      [1, 4],
      [5, 9],
    ]);
  });

  it('a rebuild folds phantom entries already on the row', () => {
    const inflated = [10, 20, 20, 20].map((at, i) => ({
      n: i + 1,
      at,
      points: at === 10 ? 4 : 9,
      max: 10,
      state: 'scored' as const,
    }));
    expect(
      mergeAttempts(
        inflated,
        s({ attemptNumber: 5, points: 6, submittedAt: 30 })
      ).map((a) => [a.n, a.at])
    ).toEqual([
      [1, 10],
      [4, 20],
      [5, 30],
    ]);
    expect(
      mergeAttempts(
        inflated,
        s({ state: 'in-progress', attemptNumber: 5, rawPct: null })
      ).map((a) => a.n)
    ).toEqual([1, 4]);
  });

  it('keeps earlier attempts while a retake is in progress', () => {
    const one = mergeAttempts([], s({}));
    expect(
      mergeAttempts(
        one,
        s({ state: 'in-progress', attemptNumber: 2, rawPct: null })
      )
    ).toEqual(one);
  });
});

describe('toMillis', () => {
  it('reads numbers, timestamps and ISO strings', () => {
    expect(toMillis(5)).toBe(5);
    expect(toMillis({ toMillis: () => 7 })).toBe(7);
    expect(toMillis({ seconds: 2 })).toBe(2000);
    expect(toMillis('1970-01-01T00:00:01.000Z')).toBe(1000);
    expect(toMillis(null)).toBeNull();
  });
});

describe('currentShortAnswerGrading', () => {
  it('drops a VA mark whose answeredAt no longer matches an answer', () => {
    expect(
      currentShortAnswerGrading(
        {
          q1: { pointsAwarded: 1, answeredAt: 100 },
          q2: { pointsAwarded: 2 },
        },
        [{ questionId: 'q1', answer: 'retake', answeredAt: 200 }]
      )
    ).toEqual({ q2: { pointsAwarded: 2 } });
  });
});

describe('scoreMiniAppBest', () => {
  const submission = {
    best: { score: 3, maxScore: 4, gradedBy: 'server' },
    submittedAt: 1000,
  };

  it('publishes the best score when students see their answers', () => {
    expect(scoreMiniAppBest({}, submission, 'c1')).toMatchObject({
      published: true,
      rawPct: 75,
      points: 3,
      max: 4,
    });
    expect(
      scoreMiniAppBest({ showCorrectAnswers: true }, submission, null)
    ).toMatchObject({ published: true });
  });

  it('holds an app-graded best for the teacher instead of counting its posted score and max', () => {
    expect(
      scoreMiniAppBest(
        {},
        {
          best: { score: 1e9, maxScore: 1e9, gradedBy: 'app' },
          submittedAt: 1,
        },
        'c1'
      )
    ).toMatchObject({
      state: 'awaiting-grade',
      points: null,
      max: null,
      rawPct: null,
      gradedBy: 'app',
    });
  });

  it('keeps the score unpublished when answers are hidden from students', () => {
    expect(
      scoreMiniAppBest({ showCorrectAnswers: false }, submission, 'c1')
    ).toMatchObject({ published: false, rawPct: 75, state: 'scored' });
  });

  it('publishes a hidden-answers score once the teacher publishes scores', () => {
    expect(
      scoreMiniAppBest(
        {
          showCorrectAnswers: false,
          scoreVisibility: 'score-only',
          scorePublishedAt: 5,
        },
        submission,
        'c1'
      )
    ).toMatchObject({ published: true });
    expect(
      scoreMiniAppBest(
        { showCorrectAnswers: false, scoreVisibility: 'none' },
        submission,
        'c1'
      )
    ).toMatchObject({ published: false });
  });
});

describe('scoreWritingResponse', () => {
  it('scores the returned grade out of its own total', () => {
    expect(
      scoreWritingResponse(20, {
        status: 'returned',
        classId: 'c1',
        turnedInAt: 1_000,
        grade: { draftId: '2', pointsAwarded: 15, maxPoints: 20 },
      })
    ).toMatchObject({
      state: 'scored',
      points: 15,
      max: 20,
      rawPct: 75,
      submittedAt: 1_000,
      classId: 'c1',
      published: true,
    });
  });

  it('awaits a grade once turned in, and is in progress before', () => {
    expect(
      scoreWritingResponse(20, { status: 'turned-in', turnedInAt: 5 })
    ).toMatchObject({ state: 'awaiting-grade', points: null, max: 20 });
    expect(scoreWritingResponse(20, { status: 'draft' })).toMatchObject({
      state: 'in-progress',
      submittedAt: null,
    });
  });

  it('keeps an excused piece out of the average', () => {
    expect(
      scoreWritingResponse(20, {
        status: 'returned',
        turnedInAt: 5,
        grade: { draftId: '1', excused: true },
      })
    ).toMatchObject({
      state: 'scored',
      points: null,
      rawPct: null,
      excused: true,
    });
  });

  it('shows a piece under revision as in progress until it is scored', () => {
    expect(
      scoreWritingResponse(20, { status: 'revising', turnedInAt: 5 })
    ).toMatchObject({ state: 'in-progress' });
  });
});

describe('titles', () => {
  it("keeps the assignment name for the teacher and the material's own title for the student", () => {
    const meta = parseSessionMeta('video-activity', 's', {
      teacherUid: 't',
      assignmentName: 'Phase Changes - Dec 24, 7:14 AM',
      activityTitle: 'Phase Changes',
    });
    expect(meta).toMatchObject({
      title: 'Phase Changes - Dec 24, 7:14 AM',
      studentTitle: 'Phase Changes',
    });
    expect(
      parseSessionMeta('quiz', 's', { teacherUid: 't', quizTitle: 'Unit 1' })
    ).not.toHaveProperty('studentTitle');
  });
});
