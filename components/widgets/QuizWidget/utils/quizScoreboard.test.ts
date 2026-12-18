import { describe, it, expect, vi } from 'vitest';

vi.mock('@/hooks/useQuizSession', () => ({
  gradeAnswer: vi.fn(
    (
      question: { correctAnswer: string; type: string; points?: number },
      answer: string
    ): { isCorrect: boolean; pointsEarned: number; pointsMax: number } => {
      const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
      const isCorrect = norm(question.correctAnswer) === norm(answer);
      const max = question.points ?? 1;
      return {
        isCorrect,
        pointsEarned: isCorrect ? max : 0,
        pointsMax: max,
      };
    }
  ),
}));

vi.mock('@/config/scoreboard', () => ({
  SCOREBOARD_COLORS: [
    'bg-blue-500',
    'bg-red-500',
    'bg-green-500',
    'bg-yellow-500',
  ],
}));

import { gradeAnswer } from '@/hooks/useQuizSession';
import {
  getEarnedPoints,
  getResponseScore,
  getDisplayScore,
  getScoreSuffix,
  getMaxAnsweredPoints,
  isGamificationActive,
  canScoreResponse,
  buildPinToNameMap,
  buildPinToExportNameMap,
  buildScoreboardTeams,
  buildLiveLeaderboard,
  resolvePinName,
  __resetPinNameWarnDedupe,
  buildGameLeaderboard,
  toBroadcastLeaderboard,
  liveScoreboardTarget,
} from './quizScoreboard';
import type {
  QuizResponse,
  QuizQuestion,
  ClassRoster,
  QuizSession,
} from '@/types';

function makeQuestion(
  id: string,
  correctAnswer: string,
  points?: number
): QuizQuestion {
  return {
    id,
    text: `Question ${id}`,
    type: 'MC',
    correctAnswer,
    incorrectAnswers: ['wrong1', 'wrong2'],
    timeLimit: 0,
    ...(points !== undefined ? { points } : {}),
  };
}

function makeResponse(
  pin: string,
  answers: {
    questionId: string;
    answer: string;
    answeredAt?: number;
    speedBonus?: number;
    takeIndex?: number;
  }[],
  status: 'joined' | 'in-progress' | 'completed' = 'completed'
): QuizResponse {
  return {
    studentUid: `uid-${pin}`,
    pin,
    joinedAt: Date.now(),
    status,
    answers: answers.map((a, i) => ({
      questionId: a.questionId,
      answer: a.answer,
      answeredAt: a.answeredAt ?? Date.now() + i,
      ...(a.speedBonus != null ? { speedBonus: a.speedBonus } : {}),
      ...(a.takeIndex != null ? { takeIndex: a.takeIndex } : {}),
    })),
    score: null,
    submittedAt: status === 'completed' ? Date.now() : null,
  };
}

function makeSession(overrides: Partial<QuizSession> = {}): QuizSession {
  return {
    teacherUid: 'teacher1',
    code: '1234',
    quizId: 'quiz1',
    quizTitle: 'Test Quiz',
    status: 'active',
    mode: 'teacher',
    currentQuestionIndex: 0,
    totalQuestions: 3,
    createdAt: Date.now(),
    ...overrides,
  } as QuizSession;
}

function makeRoster(
  name: string,
  students: {
    firstName: string;
    lastName: string;
    pin: string;
    formerPins?: string[];
    formerPinsAt?: number;
  }[]
): ClassRoster {
  return {
    id: `roster-${name}`,
    name,
    driveFileId: null,
    studentCount: students.length,
    createdAt: Date.now(),
    students: students.map((s) => ({
      id: `student-${s.pin}`,
      ...s,
    })),
  };
}

describe('quizScoreboard', () => {
  describe('canScoreResponse', () => {
    const qs = [makeQuestion('q1', 'a'), makeQuestion('q2', 'b')];

    it('returns false when the answer key has not loaded (empty questions)', () => {
      const r = makeResponse('1', [{ questionId: 'q1', answer: 'a' }]);
      expect(canScoreResponse(r, [])).toBe(false);
    });

    it('returns true for a completed response whose answers match loaded questions', () => {
      const r = makeResponse('1', [{ questionId: 'q1', answer: 'a' }]);
      expect(canScoreResponse(r, qs)).toBe(true);
    });

    it('treats a zero-answer response as scoreable (genuine 0, not a missing key)', () => {
      const r = makeResponse('1', [], 'completed');
      expect(canScoreResponse(r, qs)).toBe(true);
    });

    it('returns false when no answer matches a loaded question id (synced ID drift)', () => {
      const r = makeResponse('1', [
        { questionId: 'old-q1', answer: 'a' },
        { questionId: 'old-q2', answer: 'b' },
      ]);
      expect(canScoreResponse(r, qs)).toBe(false);
    });

    it('returns true when at least one answer matches (partial drift still gradable)', () => {
      const r = makeResponse('1', [
        { questionId: 'q1', answer: 'a' },
        { questionId: 'old-q2', answer: 'b' },
      ]);
      expect(canScoreResponse(r, qs)).toBe(true);
    });
  });

  describe('ranking builders exclude unscoreable responses', () => {
    const qs = [makeQuestion('q1', 'a'), makeQuestion('q2', 'b')];

    it('buildScoreboardTeams drops a completed response whose answers match no loaded question', () => {
      const matched = makeResponse('1', [{ questionId: 'q1', answer: 'a' }]);
      const drifted = makeResponse('2', [{ questionId: 'old-q', answer: 'a' }]);
      const teams = buildScoreboardTeams([matched, drifted], qs, 'pin', {});
      expect(teams.map((t) => t.name)).toEqual(['PIN 1']);
    });

    it('buildScoreboardTeams returns empty when the answer key has not loaded', () => {
      const r = makeResponse('1', [{ questionId: 'q1', answer: 'a' }]);
      expect(buildScoreboardTeams([r], [], 'pin', {})).toEqual([]);
    });

    it('buildLiveLeaderboard drops a completed response with no matching question ids', () => {
      const matched = makeResponse('1', [{ questionId: 'q1', answer: 'a' }]);
      const drifted = makeResponse('2', [{ questionId: 'old-q', answer: 'a' }]);
      const entries = buildLiveLeaderboard([matched, drifted], qs, null, {});
      expect(entries.map((e) => e.pin)).toEqual(['1']);
    });
  });

  describe('getEarnedPoints', () => {
    it('returns points for correct answers', () => {
      const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'B' },
      ]);
      expect(getEarnedPoints(response, questions)).toBe(2);
    });

    it('keeps a half point instead of rounding the total', () => {
      vi.mocked(gradeAnswer).mockReturnValueOnce({
        isCorrect: false,
        pointsEarned: 8.5,
        pointsMax: 10,
        state: 'scored',
      });
      const questions = [makeQuestion('q1', 'A', 10)];
      const response = makeResponse('01', [{ questionId: 'q1', answer: 'x' }]);
      expect(getEarnedPoints(response, questions)).toBe(8.5);
    });

    it('returns 0 for wrong answers', () => {
      const questions = [makeQuestion('q1', 'A')];
      const response = makeResponse('01', [{ questionId: 'q1', answer: 'X' }]);
      expect(getEarnedPoints(response, questions)).toBe(0);
    });

    it('returns 0 for missing answers', () => {
      const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
      const response = makeResponse('01', []);
      expect(getEarnedPoints(response, questions)).toBe(0);
    });

    it('respects custom point values', () => {
      const questions = [
        makeQuestion('q1', 'A', 5),
        makeQuestion('q2', 'B', 10),
      ];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'wrong' },
      ]);
      expect(getEarnedPoints(response, questions)).toBe(5);
    });

    it('defaults to 1 point when points is undefined', () => {
      const questions = [makeQuestion('q1', 'A')];
      const response = makeResponse('01', [{ questionId: 'q1', answer: 'A' }]);
      expect(getEarnedPoints(response, questions)).toBe(1);
    });

    describe('streak multiplier', () => {
      it('applies 1.5x at 2 consecutive correct', () => {
        const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q2', answer: 'B', answeredAt: 200 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(3);
      });

      it('applies 2x at 3+ consecutive correct', () => {
        const questions = [
          makeQuestion('q1', 'A'),
          makeQuestion('q2', 'B'),
          makeQuestion('q3', 'C'),
        ];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q2', answer: 'B', answeredAt: 200 },
          { questionId: 'q3', answer: 'C', answeredAt: 300 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(5);
      });

      it('resets streak on wrong answer', () => {
        const questions = [
          makeQuestion('q1', 'A'),
          makeQuestion('q2', 'B'),
          makeQuestion('q3', 'C'),
        ];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q2', answer: 'wrong', answeredAt: 200 },
          { questionId: 'q3', answer: 'C', answeredAt: 300 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(2);
      });

      it('does not apply streak when streakBonusEnabled is false', () => {
        const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
        const session = makeSession({ streakBonusEnabled: false });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q2', answer: 'B', answeredAt: 200 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(2);
      });

      it('partial credit holds the streak — neither extends nor resets it', () => {
        const mocked = vi.mocked(gradeAnswer);
        mocked.mockImplementationOnce(
          (q: { points?: number }) =>
            ({
              isCorrect: true,
              pointsEarned: q.points ?? 1,
              pointsMax: q.points ?? 1,
            }) as ReturnType<typeof gradeAnswer>
        );
        mocked.mockImplementationOnce(
          (q: { points?: number }) =>
            ({
              isCorrect: false,
              pointsEarned: (q.points ?? 1) / 2,
              pointsMax: q.points ?? 1,
            }) as ReturnType<typeof gradeAnswer>
        );
        mocked.mockImplementationOnce(
          (q: { points?: number }) =>
            ({
              isCorrect: true,
              pointsEarned: q.points ?? 1,
              pointsMax: q.points ?? 1,
            }) as ReturnType<typeof gradeAnswer>
        );

        const questions = [
          makeQuestion('q1', 'A'),
          makeQuestion('q2', 'B'), // partial — holds streak
          makeQuestion('q3', 'C'),
        ];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q2', answer: 'partial', answeredAt: 200 },
          { questionId: 'q3', answer: 'C', answeredAt: 300 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(3);
      });
    });

    describe('speed bonus', () => {
      it('applies speed bonus percentage to correct answers', () => {
        const questions = [makeQuestion('q1', 'A')];
        questions[0].timeLimit = 30;
        const session = makeSession({ speedBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100, speedBonus: 50 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(2);
      });

      it('does not apply speed bonus when disabled', () => {
        const questions = [makeQuestion('q1', 'A')];
        questions[0].timeLimit = 30;
        const session = makeSession({ speedBonusEnabled: false });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100, speedBonus: 50 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(1);
      });

      it('ignores speed bonus when timeLimit is 0', () => {
        const questions = [makeQuestion('q1', 'A')];
        const session = makeSession({ speedBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100, speedBonus: 50 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(1);
      });
    });

    describe('answeredAt ordering', () => {
      it('computes streak based on chronological answeredAt order', () => {
        const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q2', answer: 'B', answeredAt: 200 },
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(3);
      });

      it('handles missing answeredAt with fallback to 0', () => {
        const questions = [makeQuestion('q1', 'A')];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A' },
        ]);
        expect(getEarnedPoints(response, questions)).toBe(1);
      });
    });

    describe('duplicate answer deduplication (arrayUnion race)', () => {
      it('credits a question only once when the answers array contains duplicate questionIds', () => {
        const questions = [makeQuestion('q1', 'A', 5)];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q1', answer: 'A', answeredAt: 101 }, // duplicate
        ]);
        expect(getEarnedPoints(response, questions)).toBe(5);
      });

      it('getResponseScore stays at most 100% when duplicate answers exist', () => {
        const questions = [makeQuestion('q1', 'A')];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q1', answer: 'A', answeredAt: 101 }, // duplicate
        ]);
        expect(getResponseScore(response, questions)).toBe(100);
      });

      it('keeps the chronologically-first answer when duplicates disagree', () => {
        const questions = [
          makeQuestion('q1', 'A', 2),
          makeQuestion('q2', 'B', 2),
        ];
        const session = makeSession({ streakBonusEnabled: true });
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 }, // correct
          { questionId: 'q1', answer: 'wrong', answeredAt: 150 }, // duplicate, wrong — resets streak without dedup
          { questionId: 'q2', answer: 'B', answeredAt: 200 }, // correct
        ]);
        expect(getEarnedPoints(response, questions, session)).toBe(5);
      });

      it('a strictly higher takeIndex wins over take 0, regardless of array order', () => {
        const questions = [makeQuestion('q1', 'A', 5)];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'wrong', answeredAt: 200, takeIndex: 0 },
          { questionId: 'q1', answer: 'A', answeredAt: 100, takeIndex: 1 },
        ]);
        expect(getEarnedPoints(response, questions)).toBe(5);
      });

      it('equal takeIndex ties are broken by earliest answeredAt (same-index race)', () => {
        const questions = [makeQuestion('q1', 'A', 5)];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100, takeIndex: 0 },
          {
            questionId: 'q1',
            answer: 'wrong',
            answeredAt: 150,
            takeIndex: 0,
          },
        ]);
        expect(getEarnedPoints(response, questions)).toBe(5);
      });

      it('legacy documents with no takeIndex anywhere score exactly as before', () => {
        const questions = [makeQuestion('q1', 'A', 5)];
        const response = makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100 },
          { questionId: 'q1', answer: 'wrong', answeredAt: 150 },
        ]);
        expect(getEarnedPoints(response, questions)).toBe(5);
      });
    });
  });

  describe('getMaxAnsweredPoints', () => {
    it('sums point values for each answered question', () => {
      const questions = [
        makeQuestion('q1', 'A', 5),
        makeQuestion('q2', 'B', 10),
      ];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'wrong' },
      ]);
      expect(getMaxAnsweredPoints(response, questions)).toBe(15);
    });

    it('is not inflated when the answers array contains a duplicate questionId (arrayUnion race)', () => {
      const questions = [makeQuestion('q1', 'A', 5)];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A', answeredAt: 100 },
        { questionId: 'q1', answer: 'A', answeredAt: 101 }, // duplicate
      ]);
      expect(getMaxAnsweredPoints(response, questions)).toBe(5);
    });

    it('ignores answers for questions not in the loaded set', () => {
      const questions = [makeQuestion('q1', 'A', 5)];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'stale-q', answer: 'x' },
      ]);
      expect(getMaxAnsweredPoints(response, questions)).toBe(5);
    });
  });

  describe('getResponseScore', () => {
    it('calculates percentage correctly', () => {
      const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'wrong' },
      ]);
      expect(getResponseScore(response, questions)).toBe(50);
    });

    it('is not deflated when the questions array contains duplicate question ids (Drive-sync race)', () => {
      const dupQuestions = [makeQuestion('q1', 'A'), makeQuestion('q1', 'A')];
      const response = makeResponse('01', [{ questionId: 'q1', answer: 'A' }]);
      expect(getResponseScore(response, dupQuestions)).toBe(100);
    });

    it('returns 100 for all correct', () => {
      const questions = [makeQuestion('q1', 'A')];
      const response = makeResponse('01', [{ questionId: 'q1', answer: 'A' }]);
      expect(getResponseScore(response, questions)).toBe(100);
    });

    it('returns 0 when no questions exist (zero max points)', () => {
      const response = makeResponse('01', []);
      expect(getResponseScore(response, [])).toBe(0);
    });

    it('rounds to the nearest integer', () => {
      const questions = [
        makeQuestion('q1', 'A'),
        makeQuestion('q2', 'B'),
        makeQuestion('q3', 'C'),
      ];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'wrong' },
        { questionId: 'q3', answer: 'wrong' },
      ]);
      expect(getResponseScore(response, questions)).toBe(33);
    });
  });

  describe('isGamificationActive', () => {
    it('returns false when no session is provided', () => {
      expect(isGamificationActive()).toBe(false);
      expect(isGamificationActive(null)).toBe(false);
    });

    it('returns false when neither bonus is enabled', () => {
      const session = makeSession({
        speedBonusEnabled: false,
        streakBonusEnabled: false,
      });
      expect(isGamificationActive(session)).toBe(false);
    });

    it('returns true when speed bonus is enabled', () => {
      const session = makeSession({ speedBonusEnabled: true });
      expect(isGamificationActive(session)).toBe(true);
    });

    it('returns true when streak bonus is enabled', () => {
      const session = makeSession({ streakBonusEnabled: true });
      expect(isGamificationActive(session)).toBe(true);
    });

    it('returns true when speed is false and streak is true', () => {
      const session = makeSession({
        speedBonusEnabled: false,
        streakBonusEnabled: true,
      });
      expect(isGamificationActive(session)).toBe(true);
    });
  });

  describe('getDisplayScore', () => {
    it('returns percentage when gamification is not active', () => {
      const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A' },
        { questionId: 'q2', answer: 'wrong' },
      ]);
      expect(getDisplayScore(response, questions)).toBe(50);
    });

    it('returns raw points when speed bonus is active', () => {
      const questions = [
        makeQuestion('q1', 'A', 5),
        makeQuestion('q2', 'B', 5),
      ];
      questions[0].timeLimit = 30;
      questions[1].timeLimit = 30;
      const session = makeSession({ speedBonusEnabled: true });
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A', answeredAt: 100, speedBonus: 50 },
        { questionId: 'q2', answer: 'B', answeredAt: 200, speedBonus: 50 },
      ]);
      expect(getDisplayScore(response, questions, session)).toBe(15);
      expect(getResponseScore(response, questions, session)).toBe(150);
    });

    it('returns raw points when streak bonus is active', () => {
      const questions = [
        makeQuestion('q1', 'A'),
        makeQuestion('q2', 'B'),
        makeQuestion('q3', 'C'),
      ];
      const session = makeSession({ streakBonusEnabled: true });
      const response = makeResponse('01', [
        { questionId: 'q1', answer: 'A', answeredAt: 100 },
        { questionId: 'q2', answer: 'B', answeredAt: 200 },
        { questionId: 'q3', answer: 'C', answeredAt: 300 },
      ]);
      expect(getDisplayScore(response, questions, session)).toBe(5);
    });
  });

  describe('getScoreSuffix', () => {
    it('returns "%" when no gamification is active', () => {
      expect(getScoreSuffix()).toBe('%');
      expect(getScoreSuffix(null)).toBe('%');
      expect(getScoreSuffix(makeSession())).toBe('%');
    });

    it('returns " pts" when gamification is active', () => {
      expect(getScoreSuffix(makeSession({ speedBonusEnabled: true }))).toBe(
        ' pts'
      );
      expect(getScoreSuffix(makeSession({ streakBonusEnabled: true }))).toBe(
        ' pts'
      );
    });
  });

  describe('buildPinToNameMap', () => {
    it('resolves a PIN to a full name when roster matches', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
          { firstName: 'Bob', lastName: 'Jones', pin: '02' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '1')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '02')).toBe('Bob Jones');
      expect(resolvePinName(map, 'Period 1', '2')).toBe('Bob Jones');
    });

    it('still names a student by a replaced PIN, but a current PIN wins', () => {
      const rosters = [
        makeRoster('Period 1', [
          {
            firstName: 'Alice',
            lastName: 'Smith',
            pin: '482913',
            formerPins: ['01', '03'],
            formerPinsAt: 5000,
          },
          { firstName: 'Bob', lastName: 'Jones', pin: '03' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '482913')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '01', 4000)).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '1', 4000)).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '03', 4000)).toBe('Bob Jones');
      const exportMap = buildPinToExportNameMap(rosters, ['Period 1']);
      expect(resolvePinName(exportMap, 'Period 1', '01', 4000)).toBe(
        'Smith, Alice'
      );
    });

    it('does not name a student by a PIN retired before the response joined', () => {
      const rosters = [
        makeRoster('Period 1', [
          {
            firstName: 'Alice',
            lastName: 'Smith',
            pin: '482913',
            formerPins: ['01'],
            formerPinsAt: 5000,
          },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01', 6000)).toBeUndefined();
      expect(resolvePinName(map, 'Period 1', '1', 6000)).toBeUndefined();
      expect(resolvePinName(map, undefined, '01', 6000)).toBeUndefined();
      expect(resolvePinName(map, 'Period 1', '01')).toBeUndefined();
      const exportMap = buildPinToExportNameMap(rosters, ['Period 1']);
      expect(resolvePinName(exportMap, 'Period 1', '01', 6000)).toBeUndefined();
    });

    it('treats a re-roll with no recorded time as retired by the legacy cutoff', () => {
      const rosters = [
        makeRoster('Period 1', [
          {
            firstName: 'Alice',
            lastName: 'Smith',
            pin: '482913',
            formerPins: ['01'],
          },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01', Date.UTC(2026, 9, 1))).toBe(
        'Alice Smith'
      );
      expect(
        resolvePinName(map, 'Period 1', '01', Date.UTC(2026, 11, 1))
      ).toBeUndefined();
    });

    it('uses the server retire time when a save dropped formerPinsAt', () => {
      const rosters = [
        {
          ...makeRoster('Period 1', [
            {
              firstName: 'Alice',
              lastName: 'Smith',
              pin: '482913',
              formerPins: ['01'],
            },
          ]),
          retiredPinsAt: { '01': Date.UTC(2026, 11, 10) },
        },
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01', Date.UTC(2026, 11, 1))).toBe(
        'Alice Smith'
      );
      expect(
        resolvePinName(map, 'Period 1', '1', Date.UTC(2026, 11, 11))
      ).toBeUndefined();
    });

    it('cuts each former PIN off at its own retire time', () => {
      const rosters = [
        {
          ...makeRoster('Period 1', [
            {
              firstName: 'Alice',
              lastName: 'Smith',
              pin: '482913',
              formerPins: ['01', '271828'],
              formerPinsAt: 9000,
            },
          ]),
          retiredPinsAt: { '01': 3000, '271828': 7000 },
        },
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01', 2000)).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '01', 5000)).toBeUndefined();
      expect(resolvePinName(map, 'Period 1', '271828', 5000)).toBe(
        'Alice Smith'
      );
      expect(resolvePinName(map, 'Period 1', '271828', 8000)).toBeUndefined();
    });

    it('does not let a zero-stripped form borrow a sign-in-length PIN', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '048213' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '048213')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '48213')).toBeUndefined();
    });

    it('returns empty map when no matching roster is found', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 2']);
      expect(map).toEqual({});
    });

    it('returns empty map when periodNames is undefined', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, undefined);
      expect(map).toEqual({});
    });

    it('skips students without PINs', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '' },
          { firstName: 'Bob', lastName: 'Jones', pin: '02' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '02')).toBe('Bob Jones');
      expect(Object.values(map)).toEqual(['Bob Jones', 'Bob Jones']);
    });

    it('handles students with only first name', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Cher', lastName: '', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Cher');
      expect(resolvePinName(map, 'Period 1', '1')).toBe('Cher');
    });

    it('disambiguates same PIN across multiple periods', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Alice2', lastName: 'Smith2', pin: '01' },
          { firstName: 'Charlie', lastName: 'Brown', pin: '03' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1', 'Period 2']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 2', '01')).toBe('Alice2 Smith2');
      expect(resolvePinName(map, 'Period 2', '03')).toBe('Charlie Brown');
      expect(resolvePinName(map, 'Period 1', '1')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 2', '1')).toBe('Alice2 Smith2');
    });

    it('period-scoped tier short-circuits before any fallback', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Bob', lastName: 'Jones', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1', 'Period 2']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Alice Smith');
      expect(resolvePinName(map, 'Period 1', '1')).toBe('Alice Smith');
    });

    it('returns undefined when classPeriod is provided but does not match any roster', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Bob', lastName: 'Jones', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1', 'Period 2']);
      expect(resolvePinName(map, 'Period 9', '01')).toBeUndefined();
      expect(resolvePinName(map, 'Nonexistent', '1')).toBeUndefined();
    });

    it('falls back to suffix scan when classPeriod is missing (legacy path)', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, undefined, '01')).toBe('Alice Smith');
      expect(resolvePinName(map, '', '01')).toBe('Alice Smith');
      expect(resolvePinName(map, null, '1')).toBe('Alice Smith');
    });

    it('warns when the legacy suffix scan finds multiple distinct candidates', () => {
      __resetPinNameWarnDedupe();
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Bob', lastName: 'Jones', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1', 'Period 2']);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* suppress expected warning */
      });
      try {
        const result = resolvePinName(map, undefined, '01');
        expect(['Alice Smith', 'Bob Jones']).toContain(result);
        expect(warnSpy).toHaveBeenCalledWith(
          expect.stringContaining('Ambiguous PIN 01')
        );
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('dedupes the ambiguity warn so live-monitor renders do not flood', () => {
      __resetPinNameWarnDedupe();
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Bob', lastName: 'Jones', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1', 'Period 2']);
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {
        /* suppress */
      });
      try {
        for (let i = 0; i < 5; i++) {
          resolvePinName(map, undefined, '01');
        }
        expect(warnSpy).toHaveBeenCalledTimes(1);
      } finally {
        warnSpy.mockRestore();
      }
    });

    it('returns undefined for unknown PINs', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '99')).toBeUndefined();
      expect(resolvePinName(map, 'Period 1', '')).toBeUndefined();
      expect(resolvePinName(map, 'Period 1', undefined)).toBeUndefined();
    });
  });

  describe('buildPinToExportNameMap', () => {
    it('formats as "Last, First" when both names exist', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
          { firstName: 'Bob', lastName: 'Jones', pin: '02' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Smith, Alice');
      expect(resolvePinName(map, 'Period 1', '02')).toBe('Jones, Bob');
    });

    it('returns just first name when last name is empty', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Cher', lastName: '', pin: '01' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Cher');
      expect(resolvePinName(map, 'Period 1', '1')).toBe('Cher');
    });

    it('returns just last name when first name is empty', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: '', lastName: 'Madonna', pin: '03' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, ['Period 1']);
      expect(resolvePinName(map, 'Period 1', '03')).toBe('Madonna');
      expect(resolvePinName(map, 'Period 1', '3')).toBe('Madonna');
    });

    it('disambiguates same PIN across multiple periods (export naming)', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
        makeRoster('Period 2', [
          { firstName: 'Bob', lastName: 'Jones', pin: '01' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, ['Period 1', 'Period 2']);
      expect(resolvePinName(map, 'Period 1', '01')).toBe('Smith, Alice');
      expect(resolvePinName(map, 'Period 2', '01')).toBe('Jones, Bob');
    });

    it('returns empty map when no matching roster is found', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, ['Period 2']);
      expect(map).toEqual({});
    });

    it('returns empty map when periodNames is undefined', () => {
      const rosters = [
        makeRoster('Period 1', [
          { firstName: 'Alice', lastName: 'Smith', pin: '01' },
        ]),
      ];
      const map = buildPinToExportNameMap(rosters, undefined);
      expect(map).toEqual({});
    });
  });

  describe('buildScoreboardTeams', () => {
    it('ranks a Review game by its server points', () => {
      const withGame = (pin: string, points: number) => ({
        ...makeResponse(pin, [{ questionId: 'q1', answer: 'wrong' }]),
        game: {
          points,
          streak: 0,
          answered: 1,
          correct: 0,
          firstTry: {},
          lastCorrect: {},
          last: null,
        },
      });
      const teams = buildScoreboardTeams(
        [withGame('01', 2.5), withGame('02', 4)],
        [],
        'pin',
        {},
        { sessionMode: 'game' } as QuizSession
      );
      expect(teams.map((t) => [t.name, t.score])).toEqual([
        ['PIN 02', 400],
        ['PIN 01', 250],
      ]);
    });

    it('sorts teams by score descending', () => {
      const questions = [makeQuestion('q1', 'A'), makeQuestion('q2', 'B')];
      const responses = [
        makeResponse('01', [
          { questionId: 'q1', answer: 'A' },
          { questionId: 'q2', answer: 'wrong' },
        ]),
        makeResponse('02', [
          { questionId: 'q1', answer: 'A' },
          { questionId: 'q2', answer: 'B' },
        ]),
      ];
      const teams = buildScoreboardTeams(responses, questions, 'pin', {});
      expect(teams[0].name).toBe('PIN 02');
      expect(teams[0].score).toBe(100);
      expect(teams[1].name).toBe('PIN 01');
      expect(teams[1].score).toBe(50);
    });

    it('uses PIN mode for names', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = [
        makeResponse('03', [{ questionId: 'q1', answer: 'A' }]),
      ];
      const teams = buildScoreboardTeams(responses, questions, 'pin', {
        '03': 'Alice Smith',
      });
      expect(teams[0].name).toBe('PIN 03');
    });

    it('uses name mode and falls back to PIN when name not in roster', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = [
        makeResponse('03', [{ questionId: 'q1', answer: 'A' }]),
        makeResponse('04', [{ questionId: 'q1', answer: 'A' }]),
      ];
      const pinToName = { '03': 'Alice Smith' };
      const teams = buildScoreboardTeams(
        responses,
        questions,
        'name',
        pinToName
      );
      expect(teams[0].name).toBe('Alice Smith');
      expect(teams[1].name).toBe('PIN 04');
    });

    it('assigns colors from SCOREBOARD_COLORS by PIN index', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = [
        makeResponse('00', [{ questionId: 'q1', answer: 'A' }]),
        makeResponse('05', [{ questionId: 'q1', answer: 'A' }]),
      ];
      const teams = buildScoreboardTeams(responses, questions, 'pin', {});
      expect(teams[0].color).toBe('bg-blue-500');
      expect(teams[1].color).toBe('bg-red-500');
    });

    it('returns empty array for no responses', () => {
      const questions = [makeQuestion('q1', 'A')];
      const teams = buildScoreboardTeams([], questions, 'pin', {});
      expect(teams).toEqual([]);
    });

    it('uses raw points instead of percentage when gamification is active', () => {
      const questions = [
        makeQuestion('q1', 'A', 5),
        makeQuestion('q2', 'B', 5),
      ];
      questions[0].timeLimit = 30;
      questions[1].timeLimit = 30;
      const session = makeSession({ speedBonusEnabled: true });
      const responses = [
        makeResponse('01', [
          { questionId: 'q1', answer: 'A', answeredAt: 100, speedBonus: 50 },
          { questionId: 'q2', answer: 'B', answeredAt: 200, speedBonus: 50 },
        ]),
      ];
      const teams = buildScoreboardTeams(
        responses,
        questions,
        'pin',
        {},
        session
      );
      expect(teams[0].score).toBe(15);
    });
  });

  describe('buildGameLeaderboard', () => {
    it('ranks game points and skips students who have not answered', () => {
      const withGame = (pin: string, points: number) => ({
        ...makeResponse(pin, [], 'in-progress'),
        game: {
          points,
          streak: 0,
          answered: 1,
          correct: 0,
          firstTry: {},
          lastCorrect: {},
          last: null,
        },
      });
      const entries = buildGameLeaderboard(
        [
          withGame('01', 12.4),
          withGame('02', 30),
          makeResponse('03', [], 'joined'),
        ],
        { '01': 'Alice' }
      );
      expect(entries.map((e) => [e.name, e.score, e.rank])).toEqual([
        ['PIN 02', 3000, 1],
        ['Alice', 1240, 2],
      ]);
    });
  });

  describe('buildLiveLeaderboard', () => {
    it('excludes joined responses and ranks by descending score', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = [
        makeResponse('01', [{ questionId: 'q1', answer: 'A' }], 'completed'),
        makeResponse(
          '02',
          [{ questionId: 'q1', answer: 'wrong' }],
          'in-progress'
        ),
        makeResponse('03', [], 'joined'),
      ];

      const entries = buildLiveLeaderboard(responses, questions, null, {
        '01': 'Alice',
      });

      expect(entries).toEqual([
        { pin: '01', studentUid: 'uid-01', name: 'Alice', score: 100, rank: 1 },
        {
          pin: '02',
          studentUid: 'uid-02',
          name: 'PIN 02',
          score: 0,
          rank: 2,
        },
      ]);
    });

    it('keeps stable tie order and assigns sequential ranks', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = [
        makeResponse('10', [{ questionId: 'q1', answer: 'A' }]),
        makeResponse('11', [{ questionId: 'q1', answer: 'A' }]),
      ];

      const entries = buildLiveLeaderboard(responses, questions, null, {});
      expect(entries.map((entry) => entry.pin)).toEqual(['10', '11']);
      expect(entries.map((entry) => entry.rank)).toEqual([1, 2]);
    });

    it('limits leaderboard to top 10 entries', () => {
      const questions = [makeQuestion('q1', 'A')];
      const responses = Array.from({ length: 12 }, (_, i) =>
        makeResponse(String(i + 1).padStart(2, '0'), [
          { questionId: 'q1', answer: 'A' },
        ])
      );

      const entries = buildLiveLeaderboard(responses, questions, null, {});
      expect(entries).toHaveLength(10);
      expect(entries[0]?.rank).toBe(1);
      expect(entries[9]?.rank).toBe(10);
    });
  });
});

describe('toBroadcastLeaderboard', () => {
  it('drops PINs, PIN-fallback names and names below rank 10', () => {
    const out = toBroadcastLeaderboard([
      { pin: '1111', studentUid: 'a', name: 'Ada L.', score: 9, rank: 1 },
      { pin: '2222', studentUid: 'b', name: 'PIN 2222', score: 8, rank: 2 },
      { pin: '3333', studentUid: 'c', name: 'Cy D.', score: 1, rank: 11 },
    ]);
    expect(out).toEqual([
      { studentUid: 'a', name: 'Ada L.', score: 9, rank: 1 },
      { studentUid: 'b', score: 8, rank: 2 },
      { studentUid: 'c', score: 1, rank: 11 },
    ]);
  });
});

describe('liveScoreboardTarget', () => {
  const widgets = [
    { id: 'a', type: 'scoreboard' },
    { id: 'b', type: 'scoreboard' },
    { id: 'c', type: 'scoreboard' },
  ];
  it('sends live scores to the connected Scoreboard over the remembered or first one', () => {
    expect(liveScoreboardTarget(widgets, 'c', 'b')?.id).toBe('c');
  });
  it('keeps the remembered Scoreboard, else the first, without a connection', () => {
    expect(liveScoreboardTarget(widgets, undefined, 'b')?.id).toBe('b');
    expect(liveScoreboardTarget(widgets, undefined, undefined)?.id).toBe('a');
    expect(liveScoreboardTarget(widgets, undefined, 'gone')).toBeUndefined();
  });
  it('never takes over a Scoreboard another widget leads, even a remembered one', () => {
    const taken = new Set(['a']);
    expect(liveScoreboardTarget(widgets, undefined, undefined, taken)?.id).toBe(
      'b'
    );
    expect(
      liveScoreboardTarget(widgets, undefined, 'a', taken)
    ).toBeUndefined();
  });
  it('moves off a taken remembered Scoreboard only to one it made', () => {
    const taken = new Set(['a']);
    const withOwn = [
      ...widgets,
      { id: 'd', type: 'scoreboard', config: { liveQuizWidgetId: 'r1' } },
    ];
    expect(liveScoreboardTarget(withOwn, undefined, 'a', taken, 'r1')?.id).toBe(
      'd'
    );
    expect(
      liveScoreboardTarget(withOwn, undefined, 'a', taken, 'r2')
    ).toBeUndefined();
  });
});
