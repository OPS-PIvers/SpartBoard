import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import * as firestore from 'firebase/firestore';
import { findQuizSessionsByCode } from '@/utils/quizJoinCodes';
import {
  normalizeAnswer,
  gradeAnswer,
  toPublicQuestion,
  useQuizSessionStudent,
  useQuizSessionTeacher,
  isUnsafeBlankDraft,
  isUnsafeStatusDowngrade,
  shouldSnapshotHistory,
  servedSnapshotPatch,
} from '@/hooks/useQuizSession';
import { auth } from '@/config/firebase';
import { makeTestArtifact } from '@/tests/testHelpers/responseArtifacts';
import type {
  QuizQuestion,
  QuizResponse,
  QuizResponseAnswer,
  QuizSession,
  QuizPublicQuestion,
} from '@/types';

vi.mock('firebase/firestore');
const drawCallable = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({
  httpsCallable: vi.fn(() => drawCallable),
}));
vi.mock('@/utils/quizJoinCodes', () => ({
  findQuizSessionsByCode: vi.fn(async () => {
    const { getDocs } = await import('firebase/firestore');
    const snap = (await (getDocs as unknown as () => Promise<unknown>)()) as
      { docs?: { id: string; data: () => unknown }[] } | undefined;
    return (snap?.docs ?? []).map((d) => ({ id: d.id, data: d.data() }));
  }),
  addJoinCodePointerToBatch: vi.fn(),
  deleteJoinCodePointerFromBatch: vi.fn(),
}));
vi.mock('firebase/auth', () => ({
  signInAnonymously: vi.fn().mockResolvedValue({ user: { uid: 'anon-uid' } }),
}));

describe('normalizeAnswer', () => {
  it('lowercases, trims, and collapses internal whitespace', () => {
    expect(normalizeAnswer('  Hello   World  ')).toBe('hello world');
  });

  it('treats tabs and newlines as whitespace', () => {
    expect(normalizeAnswer('a\tb\nc')).toBe('a b c');
  });

  it('returns empty string for all-whitespace input', () => {
    expect(normalizeAnswer('   \t\n ')).toBe('');
  });

  it('folds ё and Ё to е so Russian answers match either spelling', () => {
    expect(normalizeAnswer('Ёлка')).toBe(normalizeAnswer('елка'));
    expect(normalizeAnswer('ещё')).toBe('еще');
  });
});

describe('servedSnapshotPatch', () => {
  it('writes the served ids when the doc has none', () => {
    expect(servedSnapshotPatch(['q0', 'q1'], undefined)).toEqual({
      servedQuestionIds: ['q0', 'q1'],
    });
  });

  it('rewrites when the doc value differs (override edited mid-attempt)', () => {
    expect(servedSnapshotPatch(['q0', 'q2'], ['q0', 'q1'])).toEqual({
      servedQuestionIds: ['q0', 'q2'],
    });
  });

  it('is a no-op when the doc already matches', () => {
    expect(servedSnapshotPatch(['q0', 'q1'], ['q0', 'q1'])).toEqual({});
  });

  it('clears a stale snapshot when the override is removed mid-attempt', () => {
    const patch = servedSnapshotPatch(null, ['q0', 'q1']);
    expect('servedQuestionIds' in patch).toBe(true);
    expect(firestore.deleteField).toHaveBeenCalled();
  });

  it('is a no-op when neither side has a subset', () => {
    expect(servedSnapshotPatch(null, undefined)).toEqual({});
    expect(servedSnapshotPatch([], undefined)).toEqual({});
  });

  it('leaves the doc untouched while the pointer is still loading', () => {
    expect(servedSnapshotPatch(undefined, ['q0', 'q1'])).toEqual({});
    expect(servedSnapshotPatch(undefined, undefined)).toEqual({});
  });
});

describe('gradeAnswer', () => {
  const mcQuestion: QuizQuestion = {
    id: 'q1',
    timeLimit: 30,
    text: 'Capital of France?',
    type: 'MC',
    correctAnswer: 'Paris',
    incorrectAnswers: ['London', 'Berlin', 'Madrid'],
  };

  it('grades MC case-insensitively and ignores surrounding whitespace', () => {
    expect(gradeAnswer(mcQuestion, 'paris').isCorrect).toBe(true);
    expect(gradeAnswer(mcQuestion, '  PARIS  ').isCorrect).toBe(true);
    expect(gradeAnswer(mcQuestion, 'London').isCorrect).toBe(false);
  });

  it('grades FIB with whitespace normalization', () => {
    const fib: QuizQuestion = {
      id: 'q2',
      timeLimit: 0,
      text: 'Two plus two equals',
      type: 'FIB',
      correctAnswer: 'four',
      incorrectAnswers: [],
    };
    expect(gradeAnswer(fib, '  Four  ').isCorrect).toBe(true);
    expect(gradeAnswer(fib, 'five').isCorrect).toBe(false);
  });

  it('grades Matching regardless of pair order', () => {
    const matching: QuizQuestion = {
      id: 'q3',
      timeLimit: 0,
      text: 'Match each',
      type: 'Matching',
      correctAnswer: 'dog:bark|cat:meow|cow:moo',
      incorrectAnswers: [],
    };
    expect(gradeAnswer(matching, 'cat:meow|dog:bark|cow:moo').isCorrect).toBe(
      true
    );
    expect(gradeAnswer(matching, 'dog:bark|cat:meow|cow:moo').isCorrect).toBe(
      true
    );
  });

  it('rejects Matching when a pair is wrong or missing', () => {
    const matching: QuizQuestion = {
      id: 'q3',
      timeLimit: 0,
      text: 'Match each',
      type: 'Matching',
      correctAnswer: 'dog:bark|cat:meow',
      incorrectAnswers: [],
    };
    expect(gradeAnswer(matching, 'dog:meow|cat:bark').isCorrect).toBe(false);
    expect(gradeAnswer(matching, 'dog:bark').isCorrect).toBe(false);
  });

  it('grades Ordering strictly by sequence', () => {
    const ordering: QuizQuestion = {
      id: 'q4',
      timeLimit: 0,
      text: 'Order these',
      type: 'Ordering',
      correctAnswer: 'first|second|third',
      incorrectAnswers: [],
    };
    expect(gradeAnswer(ordering, 'first|second|third').isCorrect).toBe(true);
    expect(gradeAnswer(ordering, 'FIRST|Second|THIRD').isCorrect).toBe(true);
    expect(gradeAnswer(ordering, 'first|third|second').isCorrect).toBe(false);
  });

  it('returns full points for correct answers and zero for wrong', () => {
    const q: QuizQuestion = {
      id: 'p1',
      timeLimit: 0,
      text: 'Order',
      type: 'Ordering',
      correctAnswer: 'a|b|c|d',
      incorrectAnswers: [],
      points: 4,
    };
    const correct = gradeAnswer(q, 'a|b|c|d');
    expect(correct).toEqual({
      isCorrect: true,
      pointsEarned: 4,
      pointsMax: 4,
      state: 'scored',
    });
    const wrong = gradeAnswer(q, 'd|c|b|a');
    expect(wrong).toEqual({
      isCorrect: false,
      pointsEarned: 0,
      pointsMax: 4,
      state: 'scored',
    });
  });

  it('defaults to 1 point when points is unset', () => {
    const q: QuizQuestion = {
      id: 'p2',
      timeLimit: 0,
      text: '?',
      type: 'MC',
      correctAnswer: 'yes',
      incorrectAnswers: ['no'],
    };
    expect(gradeAnswer(q, 'yes').pointsEarned).toBe(1);
    expect(gradeAnswer(q, 'no').pointsEarned).toBe(0);
  });

  describe('partial credit', () => {
    it('Matching: awards (correctPairs / total) * points when allowPartialCredit', () => {
      const q: QuizQuestion = {
        id: 'pm1',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'dog:bark|cat:meow|cow:moo',
        incorrectAnswers: [],
        points: 6,
        allowPartialCredit: true,
      };
      const partial = gradeAnswer(q, 'dog:bark|cat:meow|cow:wrong');
      expect(partial.isCorrect).toBe(false);
      expect(partial.pointsMax).toBe(6);
      expect(partial.pointsEarned).toBeCloseTo(4, 5);
    });

    it('Matching: distractors picked as a "match" grade as wrong, do not crash grading', () => {
      const q: QuizQuestion = {
        id: 'pm2',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'dog:bark|cat:meow',
        incorrectAnswers: [],
        matchingDistractors: ['quack', 'oink'],
        points: 4,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'dog:bark|cat:quack');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBeCloseTo(2, 5);
    });

    it('Matching: duplicate same-pair submission cannot fake full credit', () => {
      const q: QuizQuestion = {
        id: 'pm-dup',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'a:1|b:2',
        incorrectAnswers: [],
        points: 2,
      };
      const grade = gradeAnswer(q, 'a:1|a:1');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBe(0);

      const partialQ: QuizQuestion = { ...q, allowPartialCredit: true };
      const partial = gradeAnswer(partialQ, 'a:1|a:1');
      expect(partial.isCorrect).toBe(false);
      expect(partial.pointsEarned).toBeCloseTo(1, 5);
    });

    it('Matching: duplicate left-term in answer key does not make question ungradeable', () => {
      const q: QuizQuestion = {
        id: 'pm-dup-key',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'a:1|a:2|b:3',
        incorrectAnswers: [],
        points: 2,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'a:2|b:3');
      expect(grade.isCorrect).toBe(true);
      expect(grade.pointsEarned).toBe(2);

      const strictQ: QuizQuestion = { ...q, allowPartialCredit: false };
      const strict = gradeAnswer(strictQ, 'a:2|b:3');
      expect(strict.isCorrect).toBe(true);
      expect(strict.pointsEarned).toBe(2);
    });

    it('Matching: full-credit bonus path still produces isCorrect=true with partial enabled', () => {
      const q: QuizQuestion = {
        id: 'pm3',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'a:1|b:2',
        incorrectAnswers: [],
        points: 2,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'a:1|b:2');
      expect(grade.isCorrect).toBe(true);
      expect(grade.pointsEarned).toBe(2);
    });

    it('Ordering: shifted-but-correct-order subsequence earns LIS-based partial credit', () => {
      const q: QuizQuestion = {
        id: 'po1',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C|D',
        incorrectAnswers: [],
        points: 4,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'B|C|D|A');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBeCloseTo(3, 5);
    });

    it('Ordering: full reverse on a 4-item list awards 1/4 (longest run is 1)', () => {
      const q: QuizQuestion = {
        id: 'po2',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C|D',
        incorrectAnswers: [],
        points: 4,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'D|C|B|A');
      expect(grade.pointsEarned).toBeCloseTo(1, 5);
    });

    it('Ordering: full reverse on a 2-item list awards 1/2', () => {
      const q: QuizQuestion = {
        id: 'po3',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B',
        incorrectAnswers: [],
        points: 2,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'B|A');
      expect(grade.pointsEarned).toBeCloseTo(1, 5);
    });

    it('Ordering: full match earns full points with partial enabled', () => {
      const q: QuizQuestion = {
        id: 'po4',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C',
        incorrectAnswers: [],
        points: 3,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'A|B|C');
      expect(grade.isCorrect).toBe(true);
      expect(grade.pointsEarned).toBe(3);
    });

    it('Ordering: handles duplicate items in correctAnswer positionally so a perfect answer scores full credit', () => {
      const q: QuizQuestion = {
        id: 'po-dup',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|A',
        incorrectAnswers: [],
        points: 3,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'A|B|A');
      expect(grade.isCorrect).toBe(true);
      expect(grade.pointsEarned).toBe(3);
    });

    it('Ordering: isCorrect stays consistent with pointsEarned when the given answer has an extra item not in correctAnswer', () => {
      const q: QuizQuestion = {
        id: 'po-extra',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C',
        incorrectAnswers: [],
        points: 3,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, 'A|B|C|D');
      expect(grade.pointsEarned).toBe(3);
      expect(grade.isCorrect).toBe(true);
    });

    it('Matching: empty student answer earns zero points and is not flagged correct', () => {
      const q: QuizQuestion = {
        id: 'pm-empty',
        timeLimit: 0,
        text: 'Match',
        type: 'Matching',
        correctAnswer: 'a:1|b:2',
        incorrectAnswers: [],
        points: 4,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, '');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBe(0);
    });

    it('Ordering: empty student answer earns zero points and is not flagged correct', () => {
      const q: QuizQuestion = {
        id: 'po-empty',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C',
        incorrectAnswers: [],
        points: 3,
        allowPartialCredit: true,
      };
      const grade = gradeAnswer(q, '');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBe(0);
    });

    it('partial credit is ignored when allowPartialCredit is undefined', () => {
      const q: QuizQuestion = {
        id: 'po5',
        timeLimit: 0,
        text: 'Order',
        type: 'Ordering',
        correctAnswer: 'A|B|C',
        incorrectAnswers: [],
        points: 3,
      };
      const grade = gradeAnswer(q, 'A|C|B');
      expect(grade.isCorrect).toBe(false);
      expect(grade.pointsEarned).toBe(0);
    });
  });
});

describe('toPublicQuestion', () => {
  it('strips correctAnswer and includes MC choices combining correct + filtered incorrect', () => {
    const q: QuizQuestion = {
      id: 'q1',
      timeLimit: 20,
      text: 'Pick one',
      type: 'MC',
      correctAnswer: 'alpha',
      incorrectAnswers: ['beta', '', 'gamma'], // empty string should be filtered
    };
    const pub = toPublicQuestion(q);
    expect(pub).not.toHaveProperty('correctAnswer');
    expect(pub).not.toHaveProperty('incorrectAnswers');
    expect(pub.id).toBe('q1');
    expect(pub.type).toBe('MC');
    expect(pub.text).toBe('Pick one');
    expect(pub.timeLimit).toBe(20);
    expect(pub.choices).toHaveLength(3);
    expect(pub.choices).toEqual(
      expect.arrayContaining(['alpha', 'beta', 'gamma'])
    );
  });

  it('copies stimulusIds when present and omits the key when absent', () => {
    const base: QuizQuestion = {
      id: 'q-stim',
      timeLimit: 0,
      text: 'With stimulus',
      type: 'FIB',
      correctAnswer: 'x',
      incorrectAnswers: [],
    };
    expect(toPublicQuestion(base)).not.toHaveProperty('stimulusIds');
    expect(toPublicQuestion({ ...base, stimulusIds: [] })).not.toHaveProperty(
      'stimulusIds'
    );
    const pub = toPublicQuestion({ ...base, stimulusIds: ['s1', 's2'] });
    expect(pub.stimulusIds).toEqual(['s1', 's2']);
    expect(pub).not.toHaveProperty('correctAnswer');
  });

  it('splits Matching into left prompts and shuffled right values without leaking pairs', () => {
    const q: QuizQuestion = {
      id: 'q2',
      timeLimit: 0,
      text: 'Match',
      type: 'Matching',
      correctAnswer: 'dog:bark|cat:meow|cow:moo',
      incorrectAnswers: [],
    };
    const pub = toPublicQuestion(q);
    expect(pub.matchingLeft).toEqual(['dog', 'cat', 'cow']);
    expect(pub.matchingRight).toHaveLength(3);
    expect(pub.matchingRight).toEqual(
      expect.arrayContaining(['bark', 'meow', 'moo'])
    );
    expect(pub).not.toHaveProperty('correctAnswer');
    expect(pub).not.toHaveProperty('matchingDistractors');
  });

  it('preserves a colon inside a matching definition end-to-end', () => {
    const q: QuizQuestion = {
      id: 'q-colon',
      timeLimit: 0,
      text: 'Match',
      type: 'Matching',
      correctAnswer: 'breakfast:9:00 AM|lunch:12:30 PM',
      incorrectAnswers: [],
    };
    const pub = toPublicQuestion(q);
    expect(pub.matchingLeft).toEqual(['breakfast', 'lunch']);
    expect(pub.matchingRight).toEqual(
      expect.arrayContaining(['9:00 AM', '12:30 PM'])
    );

    const grade = gradeAnswer(q, 'breakfast:9:00 AM|lunch:12:30 PM');
    expect(grade.isCorrect).toBe(true);
  });

  it('merges matchingDistractors into the shuffled right bank for Matching', () => {
    const q: QuizQuestion = {
      id: 'q2b',
      timeLimit: 0,
      text: 'Match',
      type: 'Matching',
      correctAnswer: 'dog:bark|cat:meow',
      incorrectAnswers: [],
      matchingDistractors: ['quack', 'oink'],
    };
    const pub = toPublicQuestion(q);
    expect(pub.matchingLeft).toEqual(['dog', 'cat']);
    expect(pub.matchingRight).toHaveLength(4);
    expect(pub.matchingRight).toEqual(
      expect.arrayContaining(['bark', 'meow', 'quack', 'oink'])
    );
    expect(pub).not.toHaveProperty('matchingDistractors');
  });

  it('splits Ordering into items without preserving order or correctAnswer', () => {
    const q: QuizQuestion = {
      id: 'q3',
      timeLimit: 0,
      text: 'Order',
      type: 'Ordering',
      correctAnswer: 'one|two|three|four',
      incorrectAnswers: [],
    };
    const pub = toPublicQuestion(q);
    expect(pub.orderingItems).toHaveLength(4);
    expect(pub.orderingItems).toEqual(
      expect.arrayContaining(['one', 'two', 'three', 'four'])
    );
    expect(pub).not.toHaveProperty('correctAnswer');
  });

  it('returns only base fields for FIB questions', () => {
    const q: QuizQuestion = {
      id: 'q4',
      timeLimit: 0,
      text: 'Fill in',
      type: 'FIB',
      correctAnswer: 'secret',
      incorrectAnswers: [],
    };
    const pub = toPublicQuestion(q);
    expect(pub.choices).toBeUndefined();
    expect(pub.matchingLeft).toBeUndefined();
    expect(pub.orderingItems).toBeUndefined();
    expect(pub).not.toHaveProperty('correctAnswer');
    expect(pub.id).toBe('q4');
    expect(pub.type).toBe('FIB');
  });

  it('carries rubricSnapshot onto the public payload for short/essay questions (M12 3-H)', () => {
    const q: QuizQuestion = {
      id: 'q5',
      timeLimit: 0,
      text: 'Explain your reasoning',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      points: 6,
      rubricSnapshot: {
        id: 'r1',
        title: 'Essay Rubric',
        criteria: [
          {
            id: 'c1',
            name: 'Thesis',
            levels: [
              { id: 'l1', label: 'Weak', points: 1 },
              { id: 'l2', label: 'Strong', points: 3 },
            ],
          },
        ],
        createdAt: 0,
        updatedAt: 0,
      },
    };
    const pub = toPublicQuestion(q);
    expect(pub.rubricSnapshot).toEqual(q.rubricSnapshot);
    expect(pub).not.toHaveProperty('correctAnswer');
  });

  it('projects the recording block so the client and callable can read takeLimit', () => {
    const q: QuizQuestion = {
      id: 'q7',
      timeLimit: 0,
      text: 'Explain out loud',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
      recording: {
        prepSeconds: 15,
        limitSeconds: 90,
        prepExpiry: 'auto-start',
        takeLimit: 2,
      },
    };
    expect(toPublicQuestion(q).recording).toEqual({
      prepSeconds: 15,
      limitSeconds: 90,
      prepExpiry: 'auto-start',
      takeLimit: 2,
    });
  });

  it('drops a recording block on a non-written question type', () => {
    const q: QuizQuestion = {
      id: 'q7b',
      timeLimit: 0,
      text: 'Pick one',
      type: 'MC',
      correctAnswer: 'Alpha',
      incorrectAnswers: ['Bravo'],
      recording: {
        prepSeconds: 15,
        limitSeconds: 90,
        prepExpiry: 'auto-start',
        takeLimit: 2,
      },
    };
    const pub = toPublicQuestion(q);
    expect(pub).not.toHaveProperty('recording');
    expect(pub.choices).toContain('Alpha');
  });

  it('omits recording entirely on a legacy question', () => {
    const q: QuizQuestion = {
      id: 'q8',
      timeLimit: 30,
      text: 'Legacy',
      type: 'FIB',
      correctAnswer: 'x',
      incorrectAnswers: [],
    };
    expect(toPublicQuestion(q)).not.toHaveProperty('recording');
  });

  it('omits rubricSnapshot when the question has none', () => {
    const q: QuizQuestion = {
      id: 'q6',
      timeLimit: 0,
      text: 'Short answer',
      type: 'free-response',
      correctAnswer: '',
      incorrectAnswers: [],
    };
    const pub = toPublicQuestion(q);
    expect(pub).not.toHaveProperty('rubricSnapshot');
  });
});

describe('isUnsafeBlankDraft (#1 guard)', () => {
  const priorWithText: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'My long essay response',
    answeredAt: 100,
    status: 'submitted',
  };
  const priorEmpty: QuizResponseAnswer = {
    questionId: 'q1',
    answer: '',
    answeredAt: 100,
    status: 'draft',
  };

  it('refuses a draft autosave writing "" over a non-empty prior answer', () => {
    expect(isUnsafeBlankDraft('', true, priorWithText)).toBe(true);
  });

  it('allows a draft autosave writing "" when the prior answer was also empty', () => {
    expect(isUnsafeBlankDraft('', true, priorEmpty)).toBe(false);
  });

  it('allows a draft autosave writing "" when no prior entry exists', () => {
    expect(isUnsafeBlankDraft('', true, undefined)).toBe(false);
  });

  it('allows a draft autosave writing non-empty text over a non-empty prior', () => {
    expect(isUnsafeBlankDraft('new text', true, priorWithText)).toBe(false);
  });

  it('allows an explicit (non-draft) submit of "" over a non-empty prior', () => {
    expect(isUnsafeBlankDraft('', false, priorWithText)).toBe(false);
  });
});

describe('isUnsafeStatusDowngrade (review fix)', () => {
  const submittedPrior: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'committed answer',
    answeredAt: 100,
    status: 'submitted',
  };
  const draftPrior: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'work in progress',
    answeredAt: 100,
    status: 'draft',
  };
  const legacyPrior: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'legacy answer',
    answeredAt: 100,
  };

  it('refuses a draft autosave when the prior entry was status=submitted', () => {
    expect(isUnsafeStatusDowngrade(true, submittedPrior)).toBe(true);
  });

  it('refuses a draft autosave when the prior entry was legacy (status=undefined)', () => {
    expect(isUnsafeStatusDowngrade(true, legacyPrior)).toBe(true);
  });

  it('allows a draft autosave when the prior entry was already a draft', () => {
    expect(isUnsafeStatusDowngrade(true, draftPrior)).toBe(false);
  });

  it('allows a draft autosave when no prior entry exists', () => {
    expect(isUnsafeStatusDowngrade(true, undefined)).toBe(false);
  });

  it('allows an explicit submit even over a previously-submitted entry', () => {
    expect(isUnsafeStatusDowngrade(false, submittedPrior)).toBe(false);
  });
});

describe('shouldSnapshotHistory (#5 throttle)', () => {
  const priorWithText: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'first draft',
    answeredAt: 100,
    status: 'draft',
  };
  const priorSubmitted: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'committed answer',
    answeredAt: 100,
    status: 'submitted',
  };
  const priorLegacy: QuizResponseAnswer = {
    questionId: 'q1',
    answer: 'legacy answer',
    answeredAt: 100,
  };
  const THROTTLE = 5000;

  it('captures a snapshot when overwriting a non-empty prior with different content past the throttle window', () => {
    expect(
      shouldSnapshotHistory(
        priorWithText,
        'second draft',
        true,
        0,
        6000,
        THROTTLE
      )
    ).toBe(true);
  });

  it('skips when no prior entry exists', () => {
    expect(
      shouldSnapshotHistory(undefined, 'first text', true, 0, 1e9, THROTTLE)
    ).toBe(false);
  });

  it('skips when the prior entry was empty', () => {
    const priorEmpty: QuizResponseAnswer = {
      questionId: 'q1',
      answer: '',
      answeredAt: 0,
      status: 'draft',
    };
    expect(
      shouldSnapshotHistory(priorEmpty, 'new text', true, 0, 1e9, THROTTLE)
    ).toBe(false);
  });

  it('skips when the new value matches the prior text AND the status is not being downgraded', () => {
    expect(
      shouldSnapshotHistory(
        priorWithText,
        'first draft',
        true,
        0,
        1e9,
        THROTTLE
      )
    ).toBe(false);
  });

  it('captures a snapshot on a status downgrade even with identical text', () => {
    expect(
      shouldSnapshotHistory(
        priorSubmitted,
        'committed answer',
        true,
        0,
        1e9,
        THROTTLE
      )
    ).toBe(true);
  });

  it('captures a snapshot on a status downgrade from legacy (status=undefined) even with identical text', () => {
    expect(
      shouldSnapshotHistory(
        priorLegacy,
        'legacy answer',
        true,
        0,
        1e9,
        THROTTLE
      )
    ).toBe(true);
  });

  it('throttles back-to-back snapshots inside the window', () => {
    expect(
      shouldSnapshotHistory(
        priorWithText,
        'second draft',
        true,
        4000,
        5000,
        THROTTLE
      )
    ).toBe(false);
  });
});

function buildSessionDoc(
  id: string,
  data: Partial<QuizSession> & { status: QuizSession['status'] }
) {
  return {
    id,
    data: () => data as QuizSession,
  };
}

describe('useQuizSessionStudent — lookupSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReturnValue({});
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(() => vi.fn());
  });

  it('returns null when the code is empty after normalization', async () => {
    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(result.current.lookupSession('  !!!  ')).resolves.toBeNull();
  });

  it('returns null when no matching session is found', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ empty: true, docs: [] });

    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(result.current.lookupSession('ABC123')).resolves.toBeNull();
  });

  it('returns null when every matching session has already ended', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('old-1', { status: 'ended' })],
    });

    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(result.current.lookupSession('ABC123')).resolves.toBeNull();
  });

  it('returns resolved periodNames for the most recently started joinable session', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('older', {
          status: 'active',
          startedAt: 100,
          periodNames: ['Stale Period'],
        }),
        buildSessionDoc('newer', {
          status: 'waiting',
          startedAt: 999,
          periodNames: ['Period 1', 'Period 2'],
        }),
      ],
    });

    const { result } = renderHook(() => useQuizSessionStudent());
    const out = await result.current.lookupSession('abc-123');
    expect(out).toEqual({
      periodNames: ['Period 1', 'Period 2'],
      classIds: [],
      sessionId: 'newer',
      anonymousJoinBlocked: false,
      staffAudience: false,
      viewOnly: false,
    });
  });

  it('surfaces the session classIds (drives the SSO-redirect gate) and defaults to [] when absent', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('classlink', {
          status: 'active',
          startedAt: 1,
          periodNames: ['Hour 1'],
          classIds: ['F33EC569', 'FB8737C8'],
        }),
      ],
    });

    const { result } = renderHook(() => useQuizSessionStudent());
    const out = await result.current.lookupSession('abc-123');
    expect(out).toEqual({
      periodNames: ['Hour 1'],
      classIds: ['F33EC569', 'FB8737C8'],
      sessionId: 'classlink',
      anonymousJoinBlocked: false,
      staffAudience: false,
      viewOnly: false,
    });
  });
});

describe('useQuizSessionStudent — joinQuizSession', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      { exists: () => false }
    );
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'student-uid-1',
    };
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(() => vi.fn());
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReturnValue({});
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
  });

  it('throws "Invalid code" when the code normalizes to empty', async () => {
    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(
      result.current.joinQuizSession('  !!  ', '1234')
    ).rejects.toThrow('Invalid code');
  });

  it('throws "PIN is required" when the PIN is only whitespace (anonymous joiner)', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'anon-uid', isAnonymous: true };
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('sess-1', { status: 'active', quizId: 'quiz-1' })],
    });
    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(
      result.current.joinQuizSession('ABC123', '   ')
    ).rejects.toThrow('PIN is required');
  });

  it('throws a not-found error when no session matches the code', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ empty: true, docs: [] });

    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(
      result.current.joinQuizSession('ABC123', '1234')
    ).rejects.toThrow('No active quiz found with that code.');
  });

  it('throws when every matching session is ended', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('ended-1', { status: 'ended' })],
    });

    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(
      result.current.joinQuizSession('ABC123', '1234')
    ).rejects.toThrow('This quiz session has already ended.');
  });

  it('prefers the most recently started joinable session and creates a response doc', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('old', { status: 'active', startedAt: 100 }),
        buildSessionDoc('new', { status: 'waiting', startedAt: 999 }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    let sessionId = '';
    await act(async () => {
      sessionId = await result.current.joinQuizSession('abc-123', '1234');
    });
    expect(sessionId).toBe('new');
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as {
      pin: string;
      studentUid: string;
      status: string;
    };
    expect(writtenResponse.pin).toBeUndefined();
    expect(writtenResponse.studentUid).toBe('student-uid-1');
    expect(writtenResponse.status).toBe('joined');
  });

  it('truncates an over-long PIN to 10 characters before writing', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'waiting' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'anon-uid', isAnonymous: true };
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '123456789012345');
    });
    const writtenResponse = setDocMock.mock.calls[0][1] as { pin: string };
    expect(writtenResponse.pin).toBe('1234567890');
    expect(writtenResponse.pin.length).toBe(10);
  });

  it('normalizes the code by stripping non-alphanumerics and uppercasing before querying', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'waiting' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    (
      firestore.setDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('  abc-123!!  ', '1234');
    });

    expect(findQuizSessionsByCode).toHaveBeenCalledWith('ABC123', undefined);
  });

  it('backfills classPeriod on an existing response when it changed', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ classPeriod: 'Period 1' }),
    });
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateDocMock.mockResolvedValueOnce(undefined);
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234', 'Period 2');
    });
    expect(setDocMock).not.toHaveBeenCalled();
    expect(updateDocMock).toHaveBeenCalledTimes(1);
    expect(updateDocMock.mock.calls[0][1]).toEqual({ classPeriod: 'Period 2' });
  });

  it('clears the persisted bank draw when a completed response starts a new attempt', async () => {
    const BANK_DELETE = Symbol('deleteField');
    (
      firestore.deleteField as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValueOnce(BANK_DELETE);
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'active',
          attemptLimit: null,
          bankSlots: [
            {
              id: 'slot',
              count: 1,
              points: 1,
              poolQuestionIds: ['p1', 'p2'],
              position: 0,
            },
          ],
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        status: 'completed',
        completedAttempts: 1,
        servedQuestionIds: ['p1'],
      }),
    });
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
    });
    expect(updateDocMock).toHaveBeenCalledTimes(1);
    expect(updateDocMock.mock.calls[0][1]).toMatchObject({
      status: 'joined',
      servedQuestionIds: BANK_DELETE,
    });
  });

  it('does not touch servedQuestionIds on a retake without bank slots', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active', attemptLimit: null })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ status: 'completed', completedAttempts: 1 }),
    });
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
    });
    expect(updateDocMock.mock.calls[0][1]).not.toHaveProperty(
      'servedQuestionIds'
    );
  });

  it('drawBankQuestions asks the server for the draw instead of writing it', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    (
      firestore.setDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce(undefined);
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateDocMock.mockResolvedValueOnce(undefined);
    drawCallable.mockResolvedValueOnce({
      data: { servedQuestionIds: ['f1', 'p2'] },
    });

    const { result } = renderHook(() => useQuizSessionStudent());
    let ids: string[] = [];
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
      ids = await result.current.drawBankQuestions();
    });
    expect(ids).toEqual(['f1', 'p2']);
    expect(drawCallable).toHaveBeenCalledWith({
      sessionId: 's1',
      responseKey: expect.any(String),
    });
    expect(
      updateDocMock.mock.calls.some(
        (c) => (c[1] as { servedQuestionIds?: unknown }).servedQuestionIds
      )
    ).toBe(false);
  });

  it('treats permission-denied on the deterministic-key getDoc as "no doc" for anon joiners', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'fresh-anon-uid', isAnonymous: true };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    const permissionDenied = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' }
    );
    getDocMock.mockRejectedValueOnce(permissionDenied);
    getDocMock.mockResolvedValueOnce({ exists: () => false });

    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    let sessionId = '';
    await act(async () => {
      sessionId = await result.current.joinQuizSession('ABC123', '1234');
    });

    expect(sessionId).toBe('s1');
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as {
      studentUid: string;
      status: string;
    };
    expect(writtenResponse.studentUid).toBe('fresh-anon-uid');
    expect(writtenResponse.status).toBe('joined');
  });

  it('still propagates non-permission-denied errors from the deterministic-key getDoc', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'fresh-anon-uid', isAnonymous: true };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    const unavailable = Object.assign(new Error('Backend unavailable.'), {
      code: 'unavailable',
    });
    getDocMock.mockRejectedValueOnce(unavailable);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(
        result.current.joinQuizSession('ABC123', '1234')
      ).rejects.toThrow('Backend unavailable.');
    });
  });

  it('propagates permission-denied on the deterministic-key getDoc for non-anonymous (studentRole) joiners', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'sso-uid-1', isAnonymous: false };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    const permissionDenied = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' }
    );
    getDocMock.mockRejectedValueOnce(permissionDenied);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(result.current.joinQuizSession('ABC123')).rejects.toThrow(
        'Missing or insufficient permissions.'
      );
    });
  });

  it('treats permission-denied on the legacy-key getDoc as "no legacy doc" for anon joiners', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = {
      uid: 'new-anon-uid',
      isAnonymous: true,
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDocMock.mockResolvedValueOnce({ exists: () => false });
    const permissionDenied = Object.assign(
      new Error('Missing or insufficient permissions.'),
      { code: 'permission-denied' }
    );
    getDocMock.mockRejectedValueOnce(permissionDenied);

    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    let sessionId = '';
    await act(async () => {
      sessionId = await result.current.joinQuizSession('ABC123', '1234');
    });

    expect(sessionId).toBe('s1');
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as {
      studentUid: string;
      status: string;
    };
    expect(writtenResponse.studentUid).toBe('new-anon-uid');
    expect(writtenResponse.status).toBe('joined');
  });

  it('still propagates non-permission-denied errors from the legacy-key getDoc', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = {
      uid: 'new-anon-uid',
      isAnonymous: true,
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'active' })],
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDocMock.mockResolvedValueOnce({ exists: () => false });
    const unavailable = Object.assign(new Error('Backend unavailable.'), {
      code: 'unavailable',
    });
    getDocMock.mockRejectedValueOnce(unavailable);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(
        result.current.joinQuizSession('ABC123', '1234')
      ).rejects.toThrow('Backend unavailable.');
    });
  });

  it('does not require a PIN for non-anonymous (studentRole) joiners', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'sso-uid-1', isAnonymous: false };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'waiting' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    let sessionId = '';
    await act(async () => {
      sessionId = await result.current.joinQuizSession('ABC123');
    });

    expect(sessionId).toBe('s1');
    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.studentUid).toBe('sso-uid-1');
    expect(writtenResponse).not.toHaveProperty('pin');
    expect(writtenResponse.status).toBe('joined');
  });

  it('keys the studentRole response doc by auth.uid (not by pin-{period}-{pin})', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'sso-uid-2', isAnonymous: false };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('s1', { status: 'waiting' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    (
      firestore.setDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce(undefined);

    const docMock = firestore.doc as unknown as ReturnType<typeof vi.fn>;

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', undefined, 'Period 1');
    });

    const responseKeys: string[] = (docMock.mock.calls as unknown[][])
      .map((args) => args[args.length - 1])
      .filter((v): v is string => typeof v === 'string');
    expect(responseKeys).toContain('sso-uid-2');
    expect(
      responseKeys.some((k) => typeof k === 'string' && k.startsWith('pin-'))
    ).toBe(false);
  });

  it('keys the attempt ledger by SESSION id (per-assignment), not quiz id', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'sso-uid', isAnonymous: false };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('sess-1', { status: 'active', quizId: 'quiz-1' })],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    (
      firestore.setDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce(undefined);

    const docMock = firestore.doc as unknown as ReturnType<typeof vi.fn>;
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', undefined, undefined);
    });

    const lastSegments = (docMock.mock.calls as unknown[][])
      .map((args) => args[args.length - 1])
      .filter((v): v is string => typeof v === 'string');
    expect(lastSegments).toContain('sess-1__sso-uid');
    expect(lastSegments).not.toContain('quiz-1__sso-uid');
  });

  it('still rejects anonymous joiners with no PIN', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'anon-uid', isAnonymous: true };
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('sess-1', { status: 'active', quizId: 'quiz-1' })],
    });
    const { result } = renderHook(() => useQuizSessionStudent());
    await expect(result.current.joinQuizSession('ABC123')).rejects.toThrow(
      'PIN is required'
    );
  });

  it('writes classId on the SSO response when the token claim overlaps the session', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-classid-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['classlink-A'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.classId).toBe('classlink-A');
    expect(writtenResponse).not.toHaveProperty('classPeriod');
  });

  it('omits classId when the SSO claim does not overlap the session', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-classid-2',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['unrelated-class'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse).not.toHaveProperty('classId');
  });

  describe('a signed-in student in two of the session classes', () => {
    const joinTwoClasses = async (input: {
      pointer?: Record<string, unknown> | Error;
      classPeriod?: string;
      claims?: () => Promise<{ claims: { classIds?: unknown } }>;
      existing?: Record<string, unknown>;
    }) => {
      (
        auth as unknown as {
          currentUser: {
            uid: string;
            isAnonymous: boolean;
            getIdTokenResult: () => Promise<{
              claims: { classIds?: unknown };
            }>;
          } | null;
        }
      ).currentUser = {
        uid: 'sso-uid-two',
        isAnonymous: false,
        getIdTokenResult:
          input.claims ??
          (() =>
            Promise.resolve({
              claims: { classIds: ['classlink-B', 'classlink-A'] },
            })),
      };
      (
        firestore.getDocs as unknown as ReturnType<typeof vi.fn>
      ).mockResolvedValueOnce({
        empty: false,
        docs: [
          buildSessionDoc('s1', {
            status: 'waiting',
            teacherUid: 't1',
            classIds: ['classlink-A', 'classlink-B'],
            classPeriodByClassId: {
              'classlink-A': 'Period 1',
              'classlink-B': 'Period 3',
            },
          }),
        ],
      });
      (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockImplementation(
        (_db: unknown, ...segs: string[]) => ({
          path: segs.join('/'),
        })
      );
      const getDocMock = firestore.getDoc as unknown as ReturnType<
        typeof vi.fn
      >;
      const pointerReads: string[] = [];
      getDocMock.mockImplementation((ref: { path?: string } | undefined) => {
        const path = ref?.path ?? '';
        if (path.startsWith('student_assignments/')) {
          pointerReads.push(path);
          if (input.pointer instanceof Error)
            return Promise.reject(input.pointer);
          const pointer = input.pointer;
          return Promise.resolve({
            exists: () => !!pointer,
            data: () => pointer,
          });
        }
        const existing = path.includes('/responses/')
          ? input.existing
          : undefined;
        return Promise.resolve({
          exists: () => !!existing,
          data: () => existing,
        });
      });
      const setDocMock = firestore.setDoc as unknown as ReturnType<
        typeof vi.fn
      >;
      const updateDocMock = firestore.updateDoc as unknown as ReturnType<
        typeof vi.fn
      >;
      setDocMock.mockResolvedValue(undefined);
      updateDocMock.mockResolvedValue(undefined);
      const { result } = renderHook(() => useQuizSessionStudent());
      await act(async () => {
        await result.current.joinQuizSession(
          'ABC123',
          undefined,
          input.classPeriod
        );
      });
      getDocMock.mockReset();
      (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReset();
      return {
        written: setDocMock.mock.calls[0]?.[1] as
          Record<string, unknown> | undefined,
        updates: updateDocMock.mock.calls.map((c) => c[1] as unknown),
        pointerReads,
      };
    };

    it('sends the first of the session classes', async () => {
      const { written, pointerReads } = await joinTwoClasses({});
      expect(written?.classId).toBe('classlink-A');
      expect(written).not.toHaveProperty('classPeriod');
      expect(pointerReads).toEqual([
        'student_assignments/sso-uid-two/items/s1',
      ]);
    });

    it('sends the class the quiz was assigned to them in', async () => {
      const { written } = await joinTwoClasses({
        pointer: {
          kind: 'quiz',
          sessionId: 's1',
          teacherUid: 't1',
          classId: 'classlink-B',
        },
      });
      expect(written?.classId).toBe('classlink-B');
    });

    it('still joins with a claimed class when the assignment read fails', async () => {
      const { written } = await joinTwoClasses({ pointer: new Error('down') });
      expect(written?.classId).toBe('classlink-A');
    });

    it('sends the class of the picked period without reading the assignment', async () => {
      const { written, pointerReads } = await joinTwoClasses({
        classPeriod: 'Period 3',
      });
      expect(written?.classId).toBe('classlink-B');
      expect(written?.classPeriod).toBe('Period 3');
      expect(pointerReads).toEqual([]);
    });

    it('joins with no class when the claim cannot be read', async () => {
      const { written } = await joinTwoClasses({
        claims: () => Promise.reject(new Error('offline')),
      });
      expect(written).toBeDefined();
      expect(written).not.toHaveProperty('classId');
    });

    it('resumes a response that has no class and leaves it as it was', async () => {
      const { written, updates, pointerReads } = await joinTwoClasses({
        existing: {
          studentUid: 'sso-uid-two',
          status: 'in-progress',
          answers: [],
          completedAttempts: 0,
        },
      });
      expect(written).toBeUndefined();
      expect(updates).toEqual([]);
      expect(pointerReads).toEqual([]);
    });
  });

  it('prefers the ClassLink class over the Schoology section when a bridged claim matches both', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-bridged',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({
          claims: { classIds: ['classlink-A', 'schoology:ctx-1'] },
        }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A', 'schoology:ctx-1'],
          classPeriodByClassId: {
            'classlink-A': 'Period 3',
            'schoology:ctx-1': 'Math: Section 1',
          },
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.classId).toBe('classlink-A');
    expect(writtenResponse.classPeriod).toBe('Period 3');
  });

  it('does not resolve classId for anonymous PIN joiners', async () => {
    (
      auth as unknown as {
        currentUser: { uid: string; isAnonymous: boolean } | null;
      }
    ).currentUser = { uid: 'anon-uid-pin', isAnonymous: true };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
        }),
      ],
    });
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce({ exists: () => false })
      .mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234', 'Period 1');
    });

    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.classPeriod).toBe('Period 1');
    expect(writtenResponse).not.toHaveProperty('classId');
  });

  describe('a sheet scanned before a PIN join (hybrid session)', () => {
    const scanned = {
      studentUid: 'anon-uid-pin',
      pin: '1234',
      classPeriod: 'Period 1',
      status: 'joined',
      answers: [{ questionId: 'q2', answer: '', paperScanId: 'scan-1' }],
      paperWrittenBatchId: 'batch-1',
      completedAttempts: 0,
    };
    const hybridSession = (paperWrittenQuestionIds: string[] = ['q2']) => ({
      empty: false,
      docs: [
        buildSessionDoc('s1', { status: 'active', paperWrittenQuestionIds }),
      ],
    });
    const denied = Object.assign(new Error('denied'), {
      code: 'permission-denied',
    });
    const getDocsMock = () =>
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>;
    const getDocMock = () =>
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    const setDocMock = () =>
      firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    const creates = () =>
      setDocMock().mock.calls.filter(
        ([, d]) => !!d && typeof d === 'object' && 'studentUid' in d
      ).length;
    const refuseCreates = () => setDocMock().mockRejectedValue(denied);
    const join = async () => {
      const { result } = renderHook(() => useQuizSessionStudent());
      let outcome: unknown;
      await act(async () => {
        outcome = await result.current
          .joinQuizSession('ABC123', '1234', 'Period 1')
          .catch((err: unknown) => err);
      });
      return { result, outcome };
    };

    beforeEach(() => {
      (
        auth as unknown as {
          currentUser: { uid: string; isAnonymous: boolean } | null;
        }
      ).currentUser = { uid: 'anon-uid-pin', isAnonymous: true };
    });
    afterEach(() => {
      setDocMock().mockReset();
    });

    it('claims the row through the server when the create is refused, then joins it', async () => {
      getDocsMock()
        .mockResolvedValueOnce(hybridSession())
        .mockResolvedValueOnce(hybridSession());
      getDocMock()
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({ exists: () => true, data: () => scanned });
      refuseCreates();
      drawCallable.mockResolvedValueOnce({ data: { claimed: true } });

      const { result, outcome } = await join();

      expect(drawCallable).toHaveBeenCalledWith({
        sessionId: 's1',
        pin: '1234',
        period: 'Period 1',
      });
      expect(creates()).toBe(2);
      expect(outcome).toBe('s1');
      expect(result.current.error).toBeNull();
    });

    it('runs the pinLoginV1 bridge once, not again on the rejoin after a claim', async () => {
      const rostered = {
        empty: false,
        docs: [
          buildSessionDoc('s1', {
            status: 'active',
            paperWrittenQuestionIds: ['q2'],
            rosterIds: ['r1'],
          }),
        ],
      };
      getDocsMock()
        .mockResolvedValueOnce(rostered)
        .mockResolvedValueOnce(rostered);
      getDocMock()
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({ exists: () => false })
        .mockResolvedValueOnce({ exists: () => true, data: () => scanned });
      refuseCreates();
      drawCallable
        .mockResolvedValueOnce({ data: { matched: false } })
        .mockResolvedValueOnce({ data: { claimed: true } });

      const { outcome } = await join();

      expect(outcome).toBe('s1');
      expect(drawCallable).toHaveBeenCalledTimes(2);
      expect(drawCallable.mock.calls[1][0]).toMatchObject({ sessionId: 's1' });
    });

    it('creates normally, without a claim, when no row is at the PIN key', async () => {
      getDocsMock().mockResolvedValueOnce(hybridSession());
      const { outcome } = await join();

      expect(creates()).toBe(1);
      expect(drawCallable).not.toHaveBeenCalled();
      expect(outcome).toBe('s1');
    });

    it('surfaces the refused create when the server refuses the claim', async () => {
      getDocsMock().mockResolvedValueOnce(hybridSession());
      refuseCreates();
      drawCallable.mockResolvedValueOnce({
        data: { claimed: false, reason: 'rate-limited' },
      });

      const { result, outcome } = await join();

      expect(drawCallable).toHaveBeenCalledTimes(1);
      expect(outcome).toBe(denied);
      expect(creates()).toBe(2);
      expect(result.current.error).toMatch(/already in this quiz/);
    });

    it('never asks for a claim on a session without paper-written questions', async () => {
      getDocsMock().mockResolvedValueOnce(hybridSession([]));
      refuseCreates();

      const { outcome } = await join();

      expect(drawCallable).not.toHaveBeenCalled();
      expect(outcome).toBe(denied);
    });

    it.each([
      ['a long PIN on a class quiz', ['CL1'], '123456', /PIN can't join/],
      ['a short PIN on a class quiz', ['CL1'], '1234', /already in this quiz/],
      ['a long PIN with no class', [], '123456', /already in this quiz/],
    ])('explains a refused join for %s', async (_, classIds, pin, message) => {
      getDocsMock().mockResolvedValueOnce({
        empty: false,
        docs: [buildSessionDoc('s1', { status: 'active', classIds })],
      });
      refuseCreates();
      const { result } = renderHook(() => useQuizSessionStudent());

      await act(async () => {
        await result.current
          .joinQuizSession('ABC123', pin, 'Period 1')
          .catch(() => undefined);
      });

      expect(result.current.error).toMatch(message);
    });
  });

  it('snapshots classPeriod from session.classPeriodByClassId when the SSO claim resolves unambiguously', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-snapshot-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['classlink-A'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
          classPeriodByClassId: { 'classlink-A': 'Period 3' },
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    expect(setDocMock).toHaveBeenCalledTimes(1);
    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.classId).toBe('classlink-A');
    expect(writtenResponse.classPeriod).toBe('Period 3');
  });

  it('omits classPeriod when the session lacks a classPeriodByClassId entry for the resolved classId', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-legacy-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['classlink-A'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
          // No classPeriodByClassId — legacy session.
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });
    const setDocMock = firestore.setDoc as unknown as ReturnType<typeof vi.fn>;
    setDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    const writtenResponse = setDocMock.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(writtenResponse.classId).toBe('classlink-A');
    expect(writtenResponse).not.toHaveProperty('classPeriod');
  });

  it('backfills classPeriod (only) on SSO rejoin — classId is create-only per firestore.rules', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-backfill-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['classlink-A'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
          classPeriodByClassId: { 'classlink-A': 'Period 3' },
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        studentUid: 'sso-uid-backfill-1',
        status: 'in-progress',
        answers: [],
        score: null,
        submittedAt: null,
        completedAttempts: 0,
        joinedAt: 0,
      }),
    });
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateDocMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    expect(updateDocMock).toHaveBeenCalledTimes(1);
    expect(updateDocMock.mock.calls[0][1]).toEqual({
      classPeriod: 'Period 3',
    });
  });

  it('skips the backfill update when the existing SSO response already has classPeriod current', async () => {
    (
      auth as unknown as {
        currentUser: {
          uid: string;
          isAnonymous: boolean;
          getIdTokenResult: () => Promise<{
            claims: { classIds?: unknown };
          }>;
        } | null;
      }
    ).currentUser = {
      uid: 'sso-uid-noop-1',
      isAnonymous: false,
      getIdTokenResult: () =>
        Promise.resolve({ claims: { classIds: ['classlink-A'] } }),
    };

    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'waiting',
          classIds: ['classlink-A'],
          classPeriodByClassId: { 'classlink-A': 'Period 3' },
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({
        studentUid: 'sso-uid-noop-1',
        status: 'in-progress',
        answers: [],
        score: null,
        submittedAt: null,
        completedAttempts: 0,
        joinedAt: 0,
        classId: 'classlink-A',
        classPeriod: 'Period 3',
      }),
    });
    const updateDocMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    expect(updateDocMock).not.toHaveBeenCalled();
  });
});

describe('useQuizSessionStudent — submitAnswer field ownership (RR-08 sd-9)', () => {
  let responseCallback: ((snap: unknown) => void) | null = null;
  let latestResponseData: Record<string, unknown> = {
    status: 'in-progress',
    answers: [] as Record<string, unknown>[],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    responseCallback = null;
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      { exists: () => false }
    );
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'student-uid-1',
    };
    let snapshotCallIndex = 0;
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      (_target: unknown, onNext: (snap: unknown) => void) => {
        if (snapshotCallIndex === 1) responseCallback = onNext;
        snapshotCallIndex += 1;
        return vi.fn();
      }
    );
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReturnValue({});
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.setDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      undefined
    );
    (firestore.addDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      undefined
    );
    (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue(undefined);
    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<unknown>
      ) => {
        let patch: Record<string, unknown> | null = null;
        const returned = await updateFn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => latestResponseData,
            }),
          update: (_ref, p) => {
            patch = p;
          },
        });
        if (patch) {
          const updateDocMock = firestore.updateDoc as unknown as (
            ref: unknown,
            patch: Record<string, unknown>
          ) => Promise<void>;
          await updateDocMock({}, patch);
        }
        return returned;
      }
    );
  });

  async function joinAndSeedPrior(priorEntry: Record<string, unknown>) {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [buildSessionDoc('sess-1', { status: 'active' })],
    });
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
    });
    expect(responseCallback).not.toBeNull();
    latestResponseData = {
      studentUid: 'student-uid-1',
      status: 'in-progress',
      answers: [priorEntry],
    };
    act(() => {
      responseCallback?.({
        exists: () => true,
        id: 'student-uid-1',
        data: () => latestResponseData,
      });
    });
    return result;
  }

  it('writes timedOutUnderMinimum only when the caller passes it', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'draft',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;

    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'too short', 0, {
        timedOutUnderMinimum: true,
      });
    });
    let payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0].timedOutUnderMinimum).toBe(true);

    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'plain submit');
    });
    payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0]).not.toHaveProperty('timedOutUnderMinimum');
  });

  it('marks a timed-out answer and drops every later save to it', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'B',
      answeredAt: 100,
      status: 'draft',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;

    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'B', 0, { timedOut: true });
    });
    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0].timedOut).toBe(true);

    latestResponseData = { ...latestResponseData, answers: payload.answers };
    act(() => {
      responseCallback?.({
        exists: () => true,
        id: 'student-uid-1',
        data: () => latestResponseData,
      });
    });
    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'C');
      await result.current.submitAnswer('q1', 'C', undefined, {
        isDraft: true,
      });
    });
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('clears a stale timedOutUnderMinimum on a later re-submit', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'short',
      answeredAt: 100,
      status: 'submitted',
      timedOutUnderMinimum: true,
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'a much longer answer');
    });
    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0]).not.toHaveProperty('timedOutUnderMinimum');
  });

  it('preserves unowned sibling fields and strips stale speedBonus/isCorrect on rewrite', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'old answer',
      answeredAt: 100,
      status: 'submitted',
      speedBonus: 25,
      isCorrect: true,
      takeIndex: 0,
      artifacts: [makeTestArtifact({ id: 'art-1' })],
    });

    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'new answer');
    });

    expect(updateMock).toHaveBeenCalledTimes(1);
    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers).toHaveLength(1);
    const written = payload.answers[0];
    expect(written.answer).toBe('new answer');
    expect(written.status).toBe('submitted');
    expect(written.takeIndex).toBe(0);
    expect(written.artifacts).toEqual([makeTestArtifact({ id: 'art-1' })]);
    expect(written).not.toHaveProperty('speedBonus');
    expect(written).not.toHaveProperty('isCorrect');
  });

  it('preserves a multi-artifact array through a draft autosave that carries none', async () => {
    const prior = [
      makeTestArtifact({ id: 'art-1', slot: 'primary' }),
      makeTestArtifact({
        id: 'art-2',
        slot: 'addendum',
        kind: 'text',
        text: 'My reasoning.',
        storagePath: undefined,
        mimeType: undefined,
        bytes: undefined,
        durationMs: undefined,
      }),
    ];
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'old answer',
      answeredAt: 100,
      status: 'draft',
      artifacts: prior,
    });

    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'edited answer', undefined, {
        isDraft: true,
      });
    });

    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    const written = payload.answers[0];
    expect(written.answer).toBe('edited answer');
    expect(written.status).toBe('draft');
    expect(written.artifacts).toEqual(prior);
  });

  it('writes a draft autosave via a plain updateDoc, not runTransaction', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'old answer',
      answeredAt: 100,
      status: 'draft',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    const transactionMock = firestore.runTransaction as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    transactionMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'typing...', undefined, {
        isDraft: true,
      });
    });

    expect(transactionMock).not.toHaveBeenCalled();
    expect(updateMock).toHaveBeenCalledTimes(1);
    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0].answer).toBe('typing...');
    expect(payload).not.toHaveProperty('status');
  });

  it('moves a joined student to in-progress on their first draft', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q0',
      answer: 'x',
      answeredAt: 100,
      status: 'submitted',
    });
    latestResponseData = { ...latestResponseData, status: 'joined' };
    act(() => {
      responseCallback?.({
        exists: () => true,
        id: 'student-uid-1',
        data: () => latestResponseData,
      });
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'typing...', undefined, {
        isDraft: true,
      });
    });

    expect(updateMock.mock.calls[0][1]).toMatchObject({
      status: 'in-progress',
    });
  });

  it('skips a changed draft over a submitted answer outside Live view', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'Wrong',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'Right', undefined, {
        isDraft: true,
      });
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it('saves a changed answer on a Live view revisit of a submitted question and keeps it submitted', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'Wrong',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'Right', undefined, {
        isDraft: true,
        liveRevisit: true,
      });
    });

    expect(updateMock).toHaveBeenCalledTimes(1);
    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
      lastWriteAt: unknown;
    };
    expect(payload.answers[0]).toMatchObject({
      questionId: 'q1',
      answer: 'Right',
      status: 'submitted',
    });
    expect(payload.answers[0].answeredAt).toBeGreaterThan(100);
    expect(payload).toHaveProperty('lastWriteAt');
  });

  it('saves a retyped draft over a blank submitted answer as a draft', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'Right', undefined, {
        isDraft: true,
      });
    });

    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0]).toMatchObject({
      answer: 'Right',
      status: 'draft',
    });
  });

  it('skips a blank draft over a blank submitted answer', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', '', undefined, {
        isDraft: true,
      });
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it('keeps a blank submitted answer submitted when retyped on a Live view revisit', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'Right', undefined, {
        isDraft: true,
        liveRevisit: true,
      });
    });

    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0]).toMatchObject({
      answer: 'Right',
      status: 'submitted',
    });
  });

  it('drops the unanswered marker when a student writes over a close-time blank', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'submitted',
      unresponded: 'abandoned',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', '<p>Mi ensayo</p>', undefined, {
        isDraft: true,
        liveRevisit: true,
      });
    });

    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0]).toMatchObject({
      answer: '<p>Mi ensayo</p>',
      status: 'submitted',
    });
    expect(payload.answers[0]).not.toHaveProperty('unresponded');
  });

  it('skips a draft that repeats a submitted answer', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'Right',
      answeredAt: 100,
      status: 'submitted',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    await act(async () => {
      await result.current.submitAnswer('q1', 'Right', undefined, {
        isDraft: true,
        liveRevisit: true,
      });
    });

    expect(updateMock).not.toHaveBeenCalled();
  });

  it('writes only the freshly-earned speedBonus, clamped to [0, 50]', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: 'old answer',
      answeredAt: 100,
      status: 'submitted',
      speedBonus: 25,
    });

    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    await act(async () => {
      await result.current.submitAnswer('q1', 'new answer', 80);
    });

    const payload = updateMock.mock.calls[0][1] as {
      answers: Record<string, unknown>[];
    };
    expect(payload.answers[0].speedBonus).toBe(50);
  });

  it('does not drop a submitAnswer write when it races setArtifactUploadState for a different question (cross-function lost-update guard)', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q2',
      answer: '',
      answeredAt: 50,
      status: 'submitted',
      artifacts: [
        makeTestArtifact({ id: 'art-existing', uploadState: 'pending' }),
      ],
    });

    let serverDoc: Record<string, unknown> = {
      ...latestResponseData,
    };
    let version = 0;

    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<unknown>
      ) => {
        for (let attempt = 0; attempt < 5; attempt++) {
          const readVersion = version;
          const snapshotData = JSON.parse(JSON.stringify(serverDoc)) as Record<
            string,
            unknown
          >;
          let conflict = false;
          const returned = await updateFn({
            get: () =>
              Promise.resolve({
                exists: () => true,
                data: () => snapshotData,
              }),
            update: (_ref, patch) => {
              if (version !== readVersion) {
                conflict = true;
                return;
              }
              serverDoc = { ...serverDoc, ...patch };
              version += 1;
            },
          });
          if (!conflict) return returned;
        }
        return null;
      }
    );

    await act(async () => {
      await Promise.all([
        result.current.submitAnswer('q1', 'brand new answer'),
        result.current.setArtifactUploadState('q2', 'art-existing', 'uploaded'),
      ]);
    });

    const finalAnswers = serverDoc.answers as Record<string, unknown>[];
    const q1Answer = finalAnswers.find((a) => a.questionId === 'q1');
    const q2Answer = finalAnswers.find((a) => a.questionId === 'q2');
    expect(q1Answer).toBeDefined();
    expect(q1Answer?.answer).toBe('brand new answer');
    expect(q2Answer).toBeDefined();
    expect(
      (q2Answer?.artifacts as { uploadState: string }[])[0].uploadState
    ).toBe('uploaded');
  });

  it('resolves without writing when the response doc no longer exists', async () => {
    const result = await joinAndSeedPrior({
      questionId: 'q1',
      answer: '',
      answeredAt: 100,
      status: 'draft',
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();
    const errorSpy = vi
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);
    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementationOnce(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<unknown>
      ) =>
        updateFn({
          get: () => Promise.resolve({ exists: () => false, data: () => ({}) }),
          update: () => {
            throw new Error('must not write when the response doc is missing');
          },
        })
    );

    await act(async () => {
      await result.current.submitAnswer('q1', 'too late');
    });

    expect(updateMock).not.toHaveBeenCalled();
    expect(errorSpy).toHaveBeenCalledWith(
      '[useQuizSession] submitAnswer: response doc missing on write',
      expect.any(Object)
    );
    errorSpy.mockRestore();
  });
});

describe('useQuizSessionStudent — commitRecordingTake / markUnresponded', () => {
  let responseCallback: ((snap: unknown) => void) | null = null;
  let latestResponseData: Record<string, unknown> = {
    status: 'in-progress',
    answers: [] as Record<string, unknown>[],
  };

  beforeEach(() => {
    vi.clearAllMocks();
    responseCallback = null;
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      { exists: () => false }
    );
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'student-uid-1',
    };
    let snapshotCallIndex = 0;
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      (_target: unknown, onNext: (snap: unknown) => void) => {
        if (snapshotCallIndex === 1) responseCallback = onNext;
        snapshotCallIndex += 1;
        return vi.fn();
      }
    );
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReturnValue({});
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.setDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      undefined
    );
    (firestore.addDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      undefined
    );
    (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValue(undefined);
    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<void>
      ) => {
        let patch: Record<string, unknown> | null = null;
        await updateFn({
          get: () =>
            Promise.resolve({
              exists: () => true,
              data: () => latestResponseData,
            }),
          update: (_ref, p) => {
            patch = p;
          },
        });
        if (patch) {
          const updateDocMock = firestore.updateDoc as unknown as (
            ref: unknown,
            patch: Record<string, unknown>
          ) => Promise<void>;
          await updateDocMock({}, patch);
        }
      }
    );
  });

  async function joinAndSeed(
    answers: Record<string, unknown>[],
    sessionOver: Partial<QuizSession> = {}
  ) {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('sess-1', {
          status: 'active',
          mediaResponseEnabled: true,
          ...sessionOver,
        }),
      ],
    });
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234');
    });
    latestResponseData = {
      studentUid: 'student-uid-1',
      status: 'in-progress',
      answers,
    };
    act(() => {
      responseCallback?.({
        exists: () => true,
        id: 'student-uid-1',
        data: () => latestResponseData,
      });
    });
    return result;
  }

  function lastAnswers() {
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    const call = updateMock.mock.calls[updateMock.mock.calls.length - 1];
    return (call[1] as { answers: Record<string, unknown>[] }).answers;
  }

  it('appends a second take as a sibling entry rather than replacing', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 100,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [makeTestArtifact({ id: 'art-1' })],
      },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.commitRecordingTake({
        questionId: 'q1',
        artifact: makeTestArtifact({ id: 'art-2' }),
      });
    });
    const answers = lastAnswers();
    expect(answers).toHaveLength(2);
    expect(answers.map((a) => a.takeIndex)).toEqual([1, 2]);
    expect(answers[1].status).toBe('submitted');
    expect(answers[1].answer).toBe('');
  });

  it.each([
    ['pending', 1],
    ['uploaded', null],
  ] as const)(
    'never stores the same recording twice (%s)',
    async (uploadState, expected) => {
      const result = await joinAndSeed([
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 100,
          status: 'submitted',
          takeIndex: 1,
          artifacts: [makeTestArtifact({ id: 'art-1', uploadState })],
        },
      ]);
      (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
      let takeIndex: number | null = 999;
      await act(async () => {
        takeIndex = await result.current.commitRecordingTake({
          questionId: 'q1',
          artifact: makeTestArtifact({ id: 'art-1' }),
        });
      });
      expect(firestore.updateDoc).not.toHaveBeenCalled();
      expect(takeIndex).toBe(expected);
    }
  );

  it('writes every artifact of a whiteboard take and its mic state on one entry', async () => {
    const result = await joinAndSeed([]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.commitRecordingTake({
        questionId: 'q1',
        artifacts: [
          makeTestArtifact({ id: 'a' }),
          makeTestArtifact({ id: 'p', kind: 'whiteboard', part: 'picture' }),
          makeTestArtifact({ id: 'l', kind: 'whiteboard', part: 'log' }),
        ],
        micState: 'denied',
      });
    });
    const answers = lastAnswers();
    expect(answers).toHaveLength(1);
    expect((answers[0].artifacts as { id: string }[]).map((a) => a.id)).toEqual(
      ['a', 'p', 'l']
    );
    expect(answers[0].micState).toBe('denied');
  });

  it('returns null without writing when the response doc no longer exists', async () => {
    const result = await joinAndSeed([]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementationOnce(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<void>
      ) => {
        await updateFn({
          get: () => Promise.resolve({ exists: () => false, data: () => ({}) }),
          update: () => {
            throw new Error('must not write when the response doc is missing');
          },
        });
      }
    );
    let takeIndex: number | null = 999;
    await act(async () => {
      takeIndex = await result.current.commitRecordingTake({
        questionId: 'q1',
        artifact: makeTestArtifact({ id: 'art-1' }),
      });
    });
    expect(takeIndex).toBeNull();
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('does not drop a take when two commits race concurrently (lost-update guard)', async () => {
    const result = await joinAndSeed([]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();

    let serverDoc: Record<string, unknown> = {
      answers: [] as Record<string, unknown>[],
      status: 'in-progress',
    };
    let version = 0;

    (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation((_ref: unknown, patch: Record<string, unknown>) => {
      serverDoc = { ...serverDoc, ...patch };
      version += 1;
      return Promise.resolve();
    });

    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<void>
      ) => {
        for (let attempt = 0; attempt < 5; attempt++) {
          const readVersion = version;
          const snapshotData = JSON.parse(JSON.stringify(serverDoc)) as Record<
            string,
            unknown
          >;
          let conflict = false;
          await updateFn({
            get: () =>
              Promise.resolve({
                exists: () => true,
                data: () => snapshotData,
              }),
            update: (_ref, patch) => {
              if (version !== readVersion) {
                conflict = true;
                return;
              }
              serverDoc = { ...serverDoc, ...patch };
              version += 1;
            },
          });
          if (!conflict) return;
        }
      }
    );

    await act(async () => {
      await Promise.all([
        result.current.commitRecordingTake({
          questionId: 'q1',
          artifact: makeTestArtifact({ id: 'art-1' }),
        }),
        result.current.commitRecordingTake({
          questionId: 'q1',
          artifact: makeTestArtifact({ id: 'art-2' }),
        }),
      ]);
    });

    const finalAnswers = serverDoc.answers as Record<string, unknown>[];
    const artifactIds = finalAnswers
      .flatMap((a) => (a.artifacts as { id: string }[] | undefined) ?? [])
      .map((a) => a.id)
      .sort();
    expect(finalAnswers).toHaveLength(2);
    expect(artifactIds).toEqual(['art-1', 'art-2']);
    expect((finalAnswers.map((a) => a.takeIndex) as number[]).sort()).toEqual([
      1, 2,
    ]);
  });

  it('does not drop a take when it races setArtifactUploadState for a different question (cross-function lost-update guard)', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q2',
        answer: '',
        answeredAt: 50,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [
          makeTestArtifact({ id: 'art-existing', uploadState: 'pending' }),
        ],
      },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();

    let serverDoc: Record<string, unknown> = {
      answers: latestResponseData.answers,
      status: 'in-progress',
    };
    let version = 0;

    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      async (
        _db: unknown,
        updateFn: (tx: {
          get: (ref: unknown) => Promise<{
            exists: () => boolean;
            data: () => Record<string, unknown>;
          }>;
          update: (ref: unknown, patch: Record<string, unknown>) => void;
        }) => Promise<void>
      ) => {
        for (let attempt = 0; attempt < 5; attempt++) {
          const readVersion = version;
          const snapshotData = JSON.parse(JSON.stringify(serverDoc)) as Record<
            string,
            unknown
          >;
          let conflict = false;
          await updateFn({
            get: () =>
              Promise.resolve({
                exists: () => true,
                data: () => snapshotData,
              }),
            update: (_ref, patch) => {
              if (version !== readVersion) {
                conflict = true;
                return;
              }
              serverDoc = { ...serverDoc, ...patch };
              version += 1;
            },
          });
          if (!conflict) return;
        }
      }
    );

    await act(async () => {
      await Promise.all([
        result.current.commitRecordingTake({
          questionId: 'q1',
          artifact: makeTestArtifact({ id: 'art-new' }),
        }),
        result.current.setArtifactUploadState('q2', 'art-existing', 'uploaded'),
      ]);
    });

    const finalAnswers = serverDoc.answers as Record<string, unknown>[];
    const q1Answer = finalAnswers.find((a) => a.questionId === 'q1');
    const q2Answer = finalAnswers.find((a) => a.questionId === 'q2');
    expect(q1Answer).toBeDefined();
    expect(q2Answer).toBeDefined();
    expect(
      (q2Answer?.artifacts as { uploadState: string }[])[0].uploadState
    ).toBe('uploaded');
  });

  it('starts at takeIndex 1 and leaves other questions untouched', async () => {
    const result = await joinAndSeed([
      { questionId: 'q2', answer: 'B', answeredAt: 50, status: 'submitted' },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.commitRecordingTake({
        questionId: 'q1',
        artifact: makeTestArtifact({ id: 'art-1' }),
        noticeAckedAt: 1700000000000,
      });
    });
    const answers = lastAnswers();
    expect(answers).toHaveLength(2);
    expect(answers[0]).toMatchObject({ questionId: 'q2', answer: 'B' });
    expect(answers[1]).toMatchObject({
      questionId: 'q1',
      takeIndex: 1,
      noticeAckedAt: 1700000000000,
    });
  });

  it('writes nothing when the session carries no mediaResponseEnabled marker', async () => {
    const result = await joinAndSeed([], { mediaResponseEnabled: undefined });
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      const takeIndex = await result.current.commitRecordingTake({
        questionId: 'q1',
        artifact: makeTestArtifact({ id: 'art-1' }),
      });
      expect(takeIndex).toBeNull();
      await result.current.markUnresponded('q1', 'capture-unavailable');
    });
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('stamps the response-level Tennessen ack once', async () => {
    const result = await joinAndSeed([]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.acknowledgeRecordingNotice(1700000000000);
    });
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    expect(updateMock.mock.calls[0][1]).toMatchObject({
      recordingNoticeAckedAt: 1700000000000,
    });
  });

  it('a non-recording submitAnswer still replaces', async () => {
    const result = await joinAndSeed([
      { questionId: 'q2', answer: 'B', answeredAt: 50, status: 'submitted' },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.submitAnswer('q2', 'C');
    });
    const answers = lastAnswers();
    expect(answers).toHaveLength(1);
    expect(answers[0].answer).toBe('C');
  });

  it('markUnresponded writes the reason but never clobbers a real take', async () => {
    const result = await joinAndSeed([]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.markUnresponded('q1', 'capture-unavailable');
    });
    expect(lastAnswers()[0]).toMatchObject({
      questionId: 'q1',
      unresponded: 'capture-unavailable',
      status: 'submitted',
    });
  });

  it.each(['expired', 'passed'])(
    'refuses a take once prep expiry wrote the %s marker',
    async (reason) => {
      const result = await joinAndSeed([
        {
          questionId: 'q1',
          answer: '',
          answeredAt: 100,
          status: reason === 'passed' ? 'draft' : 'submitted',
          unresponded: reason,
        },
      ]);
      (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
      await act(async () => {
        const takeIndex = await result.current.commitRecordingTake({
          questionId: 'q1',
          artifact: makeTestArtifact({ id: 'art-late' }),
        });
        expect(takeIndex).toBeNull();
      });
      expect(firestore.updateDoc).not.toHaveBeenCalled();
    }
  );

  it('still accepts a take after a capture-unavailable marker', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 100,
        status: 'submitted',
        unresponded: 'capture-unavailable',
      },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      const takeIndex = await result.current.commitRecordingTake({
        questionId: 'q1',
        artifact: makeTestArtifact({ id: 'art-1' }),
      });
      expect(takeIndex).toBe(1);
    });
    expect(firestore.updateDoc).toHaveBeenCalledTimes(1);
  });

  it('markUnresponded never clobbers a committed take', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 100,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [makeTestArtifact({ id: 'art-1' })],
      },
    ]);
    (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mockClear();
    await act(async () => {
      await result.current.markUnresponded('q1', 'expired');
    });
    expect(
      (firestore.updateDoc as unknown as ReturnType<typeof vi.fn>).mock.calls
    ).toHaveLength(0);
  });

  it('reports a locked turned-in attempt instead of settling uploadState silently', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 50,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [makeTestArtifact({ id: 'art-1', uploadState: 'pending' })],
      },
    ]);
    latestResponseData = { ...latestResponseData, status: 'completed' };
    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    updateMock.mockClear();

    let locked: boolean | undefined;
    await act(async () => {
      locked = await result.current.setArtifactUploadState(
        'q1',
        'art-1',
        'failed'
      );
    });

    expect(locked).toBe(true);
    expect(updateMock).not.toHaveBeenCalled();
  });

  it('reports not locked when it settles uploadState on an open attempt', async () => {
    const result = await joinAndSeed([
      {
        questionId: 'q1',
        answer: '',
        answeredAt: 50,
        status: 'submitted',
        takeIndex: 1,
        artifacts: [makeTestArtifact({ id: 'art-1', uploadState: 'pending' })],
      },
    ]);
    let locked: boolean | undefined;
    await act(async () => {
      locked = await result.current.setArtifactUploadState(
        'q1',
        'art-1',
        'uploaded'
      );
    });
    expect(locked).toBe(false);
    expect(
      (lastAnswers()[0].artifacts as { uploadState: string }[])[0].uploadState
    ).toBe('uploaded');
  });
});

const DELETE_FIELD_SENTINEL = Symbol('__deleteField__');

type SnapshotCallback = (snap: unknown) => void;

interface TeacherMockEnv {
  sessionCallback: SnapshotCallback | null;
  responsesCallback: SnapshotCallback | null;
  docCalls: unknown[][];
  collectionCalls: unknown[][];
  storedSession: unknown;
  sessionTxUpdate: ReturnType<typeof vi.fn>;
  batch: {
    set: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
    commit: ReturnType<typeof vi.fn>;
  };
}

function setupTeacherMocks(): TeacherMockEnv {
  const env: TeacherMockEnv = {
    sessionCallback: null,
    responsesCallback: null,
    storedSession: undefined,
    sessionTxUpdate: vi.fn(),
    docCalls: [],
    collectionCalls: [],
    batch: {
      set: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
      commit: vi.fn().mockResolvedValue(undefined),
    },
  };

  (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockImplementation(
    (...args: unknown[]) => {
      env.docCalls.push(args.slice(1));
      return { __type: 'doc', path: args.slice(1) };
    }
  );
  (
    firestore.collection as unknown as ReturnType<typeof vi.fn>
  ).mockImplementation((...args: unknown[]) => {
    env.collectionCalls.push(args.slice(1));
    return { __type: 'collection', path: args.slice(1) };
  });

  let snapshotCallIndex = 0;
  (
    firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
  ).mockImplementation((_target: unknown, onNext: SnapshotCallback) => {
    if (snapshotCallIndex === 0) {
      env.sessionCallback = (snap) => {
        const s = snap as { exists: () => boolean; data: () => unknown };
        env.storedSession = s.exists() ? s.data() : undefined;
        onNext(snap);
      };
    } else env.responsesCallback = onNext;
    snapshotCallIndex += 1;
    return vi.fn();
  });

  (
    firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
  ).mockResolvedValue(undefined);
  (
    firestore.deleteDoc as unknown as ReturnType<typeof vi.fn>
  ).mockResolvedValue(undefined);
  (
    firestore.deleteField as unknown as ReturnType<typeof vi.fn>
  ).mockReturnValue(DELETE_FIELD_SENTINEL);
  (firestore.writeBatch as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
    env.batch
  );
  responseFixtures.clear();
  (
    firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
  ).mockImplementation((_db: unknown, fn: (tx: unknown) => Promise<unknown>) =>
    fn({
      get: (ref: { path: string[] }) => {
        const data =
          ref.path.length === 2
            ? env.storedSession
            : responseFixtures.get(ref.path[3]);
        return Promise.resolve({
          exists: () => data != null,
          data: () => data,
        });
      },
      update: (ref: { path: string[] }, patch: unknown) => {
        const target =
          ref.path.length === 2 ? env.sessionTxUpdate : env.batch.update;
        (target as unknown as (r: unknown, p: unknown) => void)(ref, patch);
      },
    })
  );
  (firestore.getDocs as unknown as ReturnType<typeof vi.fn>).mockResolvedValue({
    docs: [],
    empty: true,
  });

  return env;
}

interface ResponseDocFixture {
  id: string;
  data: QuizResponse;
}

const responseFixtures = new Map<string, QuizResponse>();

function buildResponseDocs(fixtures: ResponseDocFixture[]) {
  for (const f of fixtures) responseFixtures.set(f.id, f.data);
  return fixtures.map((f) => ({
    id: f.id,
    ref: {
      __type: 'doc',
      path: ['quiz_sessions', 'sess-1', 'responses', f.id],
    },
    data: () => f.data,
  }));
}

function buildSession(
  partial: Partial<QuizSession> & { status: QuizSession['status'] }
): QuizSession {
  return {
    code: 'ABC123',
    publicQuestions: [] as QuizPublicQuestion[],
    currentQuestionIndex: 0,
    totalQuestions: 0,
    sessionMode: 'auto',
    showPodiumBetweenQuestions: false,
    revealedAnswers: {},
    autoProgressAt: null,
    startedAt: null,
    endedAt: null,
    questionPhase: 'answering',
    ...partial,
  } as unknown as QuizSession;
}

describe('useQuizSessionTeacher — removeStudent / revealAnswer / hideAnswer', () => {
  let env: TeacherMockEnv;

  beforeEach(() => {
    vi.clearAllMocks();
    env = setupTeacherMocks();
  });

  it('deletes the response doc keyed by responseKey (not studentUid)', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.removeStudent('pin-period_1-9999');
    });

    expect(env.batch.delete).toHaveBeenCalledTimes(1);
    expect(env.batch.commit).toHaveBeenCalledTimes(1);
    const responseRef = env.batch.delete.mock.calls[0][0] as {
      path: string[];
    };
    expect(responseRef.path).toEqual([
      'quiz_sessions',
      'sess-1',
      'responses',
      'pin-period_1-9999',
    ]);
  });

  it('removeStudent is a no-op when sessionId is null', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher(null));

    await act(async () => {
      await result.current.removeStudent('pin-period_1-9999');
    });

    expect(env.batch.delete).not.toHaveBeenCalled();
    expect(env.batch.commit).not.toHaveBeenCalled();
  });

  it('cascade-deletes the answer-history subcollection before removing the parent response', async () => {
    const historyDocs = [
      {
        ref: {
          __type: 'doc',
          path: [
            'quiz_sessions',
            'sess-1',
            'responses',
            'pin-period_1-9999',
            'history',
            'h1',
          ],
        },
      },
      {
        ref: {
          __type: 'doc',
          path: [
            'quiz_sessions',
            'sess-1',
            'responses',
            'pin-period_1-9999',
            'history',
            'h2',
          ],
        },
      },
    ];
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ docs: historyDocs, empty: false });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    await act(async () => {
      await result.current.removeStudent('pin-period_1-9999');
    });

    expect(env.batch.delete).toHaveBeenCalledTimes(3);
    expect(env.batch.commit).toHaveBeenCalledTimes(2);
    const deletedPaths = env.batch.delete.mock.calls.map(
      (c) => (c[0] as { path: string[] }).path
    );
    expect(deletedPaths).toContainEqual([
      'quiz_sessions',
      'sess-1',
      'responses',
      'pin-period_1-9999',
      'history',
      'h1',
    ]);
    expect(deletedPaths).toContainEqual([
      'quiz_sessions',
      'sess-1',
      'responses',
      'pin-period_1-9999',
      'history',
      'h2',
    ]);
  });

  it('skips the ledger delete (and still commits) when the response has no attempt-ledger doc', async () => {
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'teacher-1',
    };

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => buildSession({ status: 'active', quizId: 'quiz-1' }),
      });
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDocMock
      .mockResolvedValueOnce({
        exists: () => true,
        id: 'sso-key',
        data: () => ({
          studentUid: 'sso-uid',
          status: 'completed',
          answers: [],
        }),
      })
      .mockResolvedValueOnce({ exists: () => false });

    await act(async () => {
      await result.current.removeStudent('sso-key');
    });

    expect(env.batch.set).toHaveBeenCalledTimes(1);
    expect(env.batch.delete).toHaveBeenCalledTimes(1);
    expect(env.batch.commit).toHaveBeenCalledTimes(1);
    const deletedPaths = env.batch.delete.mock.calls.map(
      (c) => (c[0] as { path: string[] }).path
    );
    expect(deletedPaths.some((p) => p[0] === 'quiz_attempt_ledger')).toBe(
      false
    );
  });

  it('deletes the attempt-ledger atomically when one exists', async () => {
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'teacher-1',
    };

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => buildSession({ status: 'active', quizId: 'quiz-1' }),
      });
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDocMock
      .mockResolvedValueOnce({
        exists: () => true,
        id: 'sso-key',
        data: () => ({
          studentUid: 'sso-uid',
          status: 'completed',
          answers: [],
        }),
      })
      // Ledger probe → EXISTS, so its delete must be enqueued.
      .mockResolvedValueOnce({
        exists: () => true,
        data: () => ({ teacherUid: 'teacher-1' }),
      });

    await act(async () => {
      await result.current.removeStudent('sso-key');
    });

    expect(env.batch.delete).toHaveBeenCalledTimes(2);
    expect(env.batch.commit).toHaveBeenCalledTimes(1);
    const deletedPaths = env.batch.delete.mock.calls.map(
      (c) => (c[0] as { path: string[] }).path
    );
    expect(deletedPaths).toContainEqual([
      'quiz_attempt_ledger',
      'sess-1__sso-uid',
    ]);
  });

  it('skips the ledger probe entirely for anonymous PIN joiners (pin- keys never have a ledger)', async () => {
    (auth as unknown as { currentUser: { uid: string } | null }).currentUser = {
      uid: 'teacher-1',
    };

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => buildSession({ status: 'active', quizId: 'quiz-1' }),
      });
    });

    const getDocMock = firestore.getDoc as unknown as ReturnType<typeof vi.fn>;
    getDocMock.mockResolvedValueOnce({
      exists: () => true,
      id: 'pin-period_1-07',
      data: () => ({
        studentUid: 'anon-rotating-uid',
        status: 'completed',
        answers: [],
      }),
    });

    await act(async () => {
      await result.current.removeStudent('pin-period_1-07');
    });

    expect(getDocMock).toHaveBeenCalledTimes(1);
    expect(env.batch.delete).toHaveBeenCalledTimes(1);
    expect(env.batch.commit).toHaveBeenCalledTimes(1);
    const deletedPaths = env.batch.delete.mock.calls.map(
      (c) => (c[0] as { path: string[] }).path
    );
    expect(deletedPaths.some((p) => p[0] === 'quiz_attempt_ledger')).toBe(
      false
    );
  });

  it('revealAnswer writes a dotted-path map entry on the session doc', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.revealAnswer('q-7', 'Paris');
    });

    expect(firestore.updateDoc).toHaveBeenCalledTimes(1);
    const updatePayload = (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0][1];
    expect(updatePayload).toEqual({ 'revealedAnswers.q-7': 'Paris' });
  });

  it('hideAnswer writes deleteField() at the dotted path', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.hideAnswer('q-7');
    });

    expect(firestore.deleteField).toHaveBeenCalledTimes(1);
    const updatePayload = (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0][1];
    expect(updatePayload).toEqual({
      'revealedAnswers.q-7': DELETE_FIELD_SENTINEL,
    });
  });
});

describe('useQuizSessionTeacher — unlockResultsForStudent', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupTeacherMocks();
  });

  it('decrements resultsTabWarnings by 1, clears the lockout, and removes resultsLockedOutAt', async () => {
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({ resultsTabWarnings: 3, resultsLockedOut: true }),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.unlockResultsForStudent('pin-period_1-9999');
    });

    expect(firestore.updateDoc).toHaveBeenCalledTimes(1);
    const updatePayload = (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0][1];
    expect(updatePayload).toEqual({
      resultsTabWarnings: 2,
      resultsLockedOut: false,
      resultsLockedOutAt: DELETE_FIELD_SENTINEL,
    });
  });

  it('floors resultsTabWarnings at 0 when the prior value is already 0 or missing', async () => {
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => true,
      data: () => ({}),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.unlockResultsForStudent('pin-period_1-9999');
    });

    const updatePayload = (
      firestore.updateDoc as unknown as ReturnType<typeof vi.fn>
    ).mock.calls[0][1];
    expect(updatePayload).toMatchObject({
      resultsTabWarnings: 0,
      resultsLockedOut: false,
      resultsLockedOutAt: DELETE_FIELD_SENTINEL,
    });
  });

  it('throws when the response doc no longer exists (snapshot races with student removal)', async () => {
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      exists: () => false,
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await expect(
      result.current.unlockResultsForStudent('pin-period_1-9999')
    ).rejects.toThrow(/Student response not found/);
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('is a no-op when sessionId is null', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher(null));

    await expect(
      result.current.unlockResultsForStudent('pin-period_1-9999')
    ).rejects.toThrow(/No active session/);
    expect(firestore.getDoc).not.toHaveBeenCalled();
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });
});

describe('useQuizSessionTeacher — endQuizSession', () => {
  let env: TeacherMockEnv;

  beforeEach(() => {
    vi.clearAllMocks();
    env = setupTeacherMocks();
  });

  it('flips the session to ended and finalizes only joined / in-progress responses', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([
        {
          id: 'pin-default-aaa',
          data: {
            studentUid: 'a',
            pin: 'aaa',
            joinedAt: 1,
            status: 'in-progress',
            answers: [],
            score: null,
            submittedAt: null,
          },
        },
        {
          id: 'pin-default-bbb',
          data: {
            studentUid: 'b',
            pin: 'bbb',
            joinedAt: 2,
            status: 'joined',
            answers: [],
            score: null,
            submittedAt: null,
          },
        },
        {
          id: 'pin-default-ccc',
          data: {
            studentUid: 'c',
            pin: 'ccc',
            joinedAt: 3,
            status: 'completed',
            answers: [],
            score: null,
            submittedAt: 999,
          },
        },
      ]),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    const before = Date.now();
    await act(async () => {
      await result.current.endQuizSession();
    });
    const after = Date.now();

    const updateMock = firestore.updateDoc as unknown as ReturnType<
      typeof vi.fn
    >;
    expect(updateMock).toHaveBeenCalledTimes(1);
    const sessionPatch = updateMock.mock.calls[0][1] as {
      status: string;
      endedAt: number;
      autoProgressAt: null;
    };
    expect(sessionPatch.status).toBe('ended');
    expect(sessionPatch.autoProgressAt).toBeNull();
    expect(sessionPatch.endedAt).toBeGreaterThanOrEqual(before);
    expect(sessionPatch.endedAt).toBeLessThanOrEqual(after);

    expect(env.batch.update).toHaveBeenCalledTimes(2);
    const updateCalls = env.batch.update.mock.calls as Array<
      [
        { path: string[] },
        {
          status: string;
          submittedAt: unknown;
          completedAttempts: unknown;
        },
      ]
    >;
    const updatedRefs = updateCalls.map((c) => c[0].path[3]);
    expect(updatedRefs).toEqual(
      expect.arrayContaining(['pin-default-aaa', 'pin-default-bbb'])
    );
    expect(updatedRefs).not.toContain('pin-default-ccc');
    for (const call of updateCalls) {
      expect(call[1]).toMatchObject({ status: 'completed', unlocked: false });
      expect(typeof call[1].submittedAt).toBe('number');
      expect(call[1]).not.toHaveProperty('completedAttempts');
    }
    expect(firestore.runTransaction).toHaveBeenCalledTimes(2);
  });

  it('leaves a scanned written-answers row the student never opened', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([
        {
          id: 'pin-default-aaa',
          data: {
            studentUid: 'a',
            pin: 'aaa',
            joinedAt: 1,
            status: 'joined',
            paperWrittenBatchId: 'b1',
            answers: [],
            score: null,
            submittedAt: null,
          },
        },
        {
          id: 'pin-default-bbb',
          data: {
            studentUid: 'b',
            pin: 'bbb',
            joinedAt: 2,
            status: 'in-progress',
            answers: [],
            score: null,
            submittedAt: null,
          },
        },
      ]),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    await act(async () => {
      await result.current.endQuizSession();
    });

    const refs = (
      env.batch.update.mock.calls as Array<[{ path: string[] }]>
    ).map((c) => c[0].path[3]);
    expect(refs).toEqual(['pin-default-bbb']);
  });

  it('promotes drafts, clears unlocked and counts the attempt from the fresh read', async () => {
    const fixture = {
      studentUid: 'a',
      pin: 'aaa',
      joinedAt: 1,
      status: 'in-progress' as const,
      unlocked: true,
      completedAttempts: 1,
      answers: [
        {
          questionId: 'q1',
          answer: 'x',
          answeredAt: 5,
          status: 'draft' as const,
        },
      ],
      score: null,
      submittedAt: null,
    };
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([{ id: 'pin-default-aaa', data: fixture }]),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    await act(async () => {
      await result.current.endQuizSession();
    });

    expect(env.batch.update).toHaveBeenCalledTimes(1);
    expect(env.batch.update.mock.calls[0][1]).toMatchObject({
      status: 'completed',
      unlocked: false,
      completedAttempts: 2,
      answers: [{ questionId: 'q1', answer: 'x', status: 'submitted' }],
    });
  });

  it('leaves a response the student turned in between the list and the transaction', async () => {
    const listed = {
      studentUid: 'a',
      pin: 'aaa',
      joinedAt: 1,
      status: 'in-progress' as const,
      completedAttempts: 0,
      answers: [],
      score: null,
      submittedAt: null,
    };
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([{ id: 'pin-default-aaa', data: listed }]),
    });
    responseFixtures.set('pin-default-aaa', {
      ...listed,
      status: 'completed',
      completedAttempts: 1,
      submittedAt: 10,
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    await act(async () => {
      await result.current.endQuizSession();
    });

    expect(env.batch.update).not.toHaveBeenCalled();
  });

  it('runs no transaction when no responses need finalizing', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([
        {
          id: 'pin-default-ccc',
          data: {
            studentUid: 'c',
            pin: 'ccc',
            joinedAt: 3,
            status: 'completed',
            answers: [],
            score: null,
            submittedAt: 999,
          },
        },
      ]),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.endQuizSession();
    });

    expect(env.batch.update).not.toHaveBeenCalled();
    expect(firestore.runTransaction).not.toHaveBeenCalled();
  });

  it('endQuizSession is a no-op when sessionId is null', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher(null));

    await act(async () => {
      await result.current.endQuizSession();
    });

    expect(firestore.updateDoc).not.toHaveBeenCalled();
    expect(firestore.getDocs).not.toHaveBeenCalled();
  });
});

describe('useQuizSessionTeacher — advanceQuestion', () => {
  let env: TeacherMockEnv;

  beforeEach(() => {
    vi.clearAllMocks();
    env = setupTeacherMocks();
  });

  function emitSession(session: QuizSession) {
    if (!env.sessionCallback) {
      throw new Error('Session listener was never subscribed');
    }
    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => session,
      });
    });
  }

  it('returns early without writing when no session has loaded yet', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));

    await act(async () => {
      await result.current.advanceQuestion();
    });

    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('enters the review phase when podium-between is enabled and not yet reviewing', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 5,
        sessionMode: 'auto',
        showPodiumBetweenQuestions: true,
        questionPhase: 'answering',
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    const updateMock = env.sessionTxUpdate;
    expect(updateMock).toHaveBeenCalledTimes(1);
    expect(updateMock.mock.calls[0][1]).toEqual({
      questionPhase: 'reviewing',
      autoProgressAt: null,
    });
  });

  it('skips the review-phase gate for student-paced sessions', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 5,
        sessionMode: 'student',
        showPodiumBetweenQuestions: true,
        questionPhase: 'answering',
        startedAt: 1234,
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    const updateMock = env.sessionTxUpdate;
    expect(updateMock).toHaveBeenCalledTimes(1);
    const patch = updateMock.mock.calls[0][1] as Record<string, unknown>;
    expect(patch.currentQuestionIndex).toBe(1);
    expect(patch.questionPhase).toBe('answering');
    expect(patch).not.toHaveProperty('startedAt');
  });

  it('advances to the next question and sets startedAt on the first advance', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'auto',
        showPodiumBetweenQuestions: false,
        startedAt: null,
      })
    );

    const before = Date.now();
    await act(async () => {
      await result.current.advanceQuestion();
    });
    const after = Date.now();

    const updateMock = env.sessionTxUpdate;
    expect(updateMock).toHaveBeenCalledTimes(1);
    const patch = updateMock.mock.calls[0][1] as Record<string, unknown>;
    expect(patch.status).toBe('active');
    expect(patch.currentQuestionIndex).toBe(1);
    expect(patch.questionPhase).toBe('answering');
    expect(patch.autoProgressAt).toBeNull();
    expect(typeof patch.startedAt).toBe('number');
    expect(patch.startedAt as number).toBeGreaterThanOrEqual(before);
    expect(patch.startedAt as number).toBeLessThanOrEqual(after);
  });

  it('does not overwrite startedAt on subsequent advances', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 1,
        totalQuestions: 3,
        sessionMode: 'auto',
        showPodiumBetweenQuestions: false,
        startedAt: 5555,
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    const patch = env.sessionTxUpdate.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(patch).not.toHaveProperty('startedAt');
    expect(patch.currentQuestionIndex).toBe(2);
  });

  it('passes through the review gate when already in the reviewing phase', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'auto',
        showPodiumBetweenQuestions: true,
        questionPhase: 'reviewing',
        startedAt: 1000,
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    const patch = env.sessionTxUpdate.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(patch.currentQuestionIndex).toBe(1);
    expect(patch.questionPhase).toBe('answering');
  });

  it('flips the session to ended and finalizes responses when advancing past the last question', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      docs: buildResponseDocs([
        {
          id: 'pin-default-aaa',
          data: {
            studentUid: 'a',
            pin: 'aaa',
            joinedAt: 1,
            status: 'in-progress',
            answers: [],
            score: null,
            submittedAt: null,
          },
        },
      ]),
    });

    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 2, // last index — advancing rolls past the end
        totalQuestions: 3,
        sessionMode: 'auto',
        showPodiumBetweenQuestions: false,
        startedAt: 1000,
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    const updateMock = env.sessionTxUpdate;
    expect(updateMock).toHaveBeenCalledTimes(1);
    const patch = updateMock.mock.calls[0][1] as Record<string, unknown>;
    expect(patch.status).toBe('ended');
    expect(patch.currentQuestionIndex).toBe(3);
    expect(patch.autoProgressAt).toBeNull();
    expect(patch.questionPhase).toBe(DELETE_FIELD_SENTINEL);
    expect(typeof patch.endedAt).toBe('number');

    expect(env.batch.update).toHaveBeenCalledTimes(1);
    expect(firestore.runTransaction).toHaveBeenCalledTimes(2);
  });

  it('does nothing while the session is paused, so only Resume unpauses it', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'paused',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'teacher',
        startedAt: 1000,
      })
    );

    await act(async () => {
      await result.current.advanceQuestion();
    });

    expect(firestore.updateDoc).not.toHaveBeenCalled();
    expect(env.sessionTxUpdate).not.toHaveBeenCalled();
  });

  it('writes nothing when another tab already moved the stored session on', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'teacher',
        startedAt: 1000,
      })
    );
    env.storedSession = buildSession({
      status: 'active',
      currentQuestionIndex: 1,
      totalQuestions: 3,
      sessionMode: 'teacher',
      startedAt: 1000,
    });

    await act(async () => {
      await result.current.advanceQuestion();
    });

    expect(env.sessionTxUpdate).not.toHaveBeenCalled();
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('writes nothing when the stored session ended in another tab', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 2,
        totalQuestions: 3,
        sessionMode: 'teacher',
        startedAt: 1000,
      })
    );
    env.storedSession = buildSession({
      status: 'ended',
      currentQuestionIndex: 3,
      totalQuestions: 3,
      sessionMode: 'teacher',
      startedAt: 1000,
    });

    await act(async () => {
      await result.current.advanceQuestion();
    });

    expect(env.sessionTxUpdate).not.toHaveBeenCalled();
    expect(firestore.getDocs).not.toHaveBeenCalled();
  });

  it('rejects when the transaction cannot reach the server, so the monitor can say so', async () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'teacher',
        startedAt: 1000,
      })
    );
    (
      firestore.runTransaction as unknown as ReturnType<typeof vi.fn>
    ).mockRejectedValueOnce(new Error('unavailable'));

    await act(async () => {
      await expect(result.current.advanceQuestion()).rejects.toThrow(
        'unavailable'
      );
    });
    expect(firestore.updateDoc).not.toHaveBeenCalled();
  });

  it('retries the auto-advance after a failed transaction instead of stranding the quiz', async () => {
    vi.useFakeTimers();
    try {
      renderHook(() => useQuizSessionTeacher('sess-1'));
      const armed = buildSession({
        status: 'active',
        currentQuestionIndex: 0,
        totalQuestions: 3,
        sessionMode: 'auto',
        startedAt: 1000,
        autoProgressAt: Date.now() - 1,
      });
      env.storedSession = armed;
      emitSession(armed);
      const txMock = firestore.runTransaction as unknown as ReturnType<
        typeof vi.fn
      >;
      const consoleSpy = vi
        .spyOn(console, 'error')
        .mockImplementation(() => undefined);
      txMock.mockRejectedValueOnce(new Error('unavailable'));

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(env.sessionTxUpdate).not.toHaveBeenCalled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
      expect(env.sessionTxUpdate).toHaveBeenCalledTimes(1);
      consoleSpy.mockRestore();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('useQuizSessionTeacher — responses listener stability + throttling', () => {
  let env: TeacherMockEnv;

  beforeEach(() => {
    vi.clearAllMocks();
    env = setupTeacherMocks();
  });

  function emitSession(session: QuizSession) {
    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => session,
      });
    });
  }

  function emitResponses(fixtures: ResponseDocFixture[]) {
    act(() => {
      env.responsesCallback?.({ docs: buildResponseDocs(fixtures) });
    });
  }

  function buildResponse(partial: Partial<QuizResponse>): QuizResponse {
    return {
      studentUid: 'stu-1',
      pin: '1234',
      status: 'in-progress',
      answers: [],
      ...partial,
    } as unknown as QuizResponse;
  }

  it('does not re-subscribe the responses listener on session-state churn', () => {
    const onSnapshotMock = firestore.onSnapshot as unknown as ReturnType<
      typeof vi.fn
    >;
    renderHook(() => useQuizSessionTeacher('sess-1'));

    expect(onSnapshotMock).toHaveBeenCalledTimes(2);

    emitSession(buildSession({ status: 'active', currentQuestionIndex: 0 }));
    emitSession(buildSession({ status: 'active', currentQuestionIndex: 1 }));
    emitSession(
      buildSession({ status: 'active', revealedAnswers: { '0': 'Paris' } })
    );
    emitSession(buildSession({ status: 'ended' }));

    expect(onSnapshotMock).toHaveBeenCalledTimes(2);
  });

  it('collapses a burst of response snapshots into a single throttled update', () => {
    vi.useFakeTimers();
    try {
      const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
      emitSession(buildSession({ status: 'active' }));

      emitResponses([{ id: 'a', data: buildResponse({ studentUid: 'a' }) }]);
      expect(result.current.responses.map((r) => r._responseKey)).toEqual([
        'a',
      ]);

      emitResponses([
        { id: 'a', data: buildResponse({ studentUid: 'a' }) },
        { id: 'b', data: buildResponse({ studentUid: 'b' }) },
      ]);
      emitResponses([
        { id: 'a', data: buildResponse({ studentUid: 'a' }) },
        { id: 'b', data: buildResponse({ studentUid: 'b' }) },
        { id: 'c', data: buildResponse({ studentUid: 'c' }) },
      ]);
      expect(result.current.responses.map((r) => r._responseKey)).toEqual([
        'a',
      ]);

      act(() => {
        vi.advanceTimersByTime(200);
      });
      expect(result.current.responses.map((r) => r._responseKey)).toEqual([
        'a',
        'b',
        'c',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('hides a removed class and brings it back when the class is re-added', () => {
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    emitSession(
      buildSession({
        status: 'active',
        classIds: ['cl-A', 'cl-B'],
        periodNames: ['Period 1', 'Period 2'],
      })
    );
    emitResponses([
      { id: 'a', data: buildResponse({ studentUid: 'a', classId: 'cl-A' }) },
      { id: 'b', data: buildResponse({ studentUid: 'b', classId: 'cl-B' }) },
      {
        id: 'p',
        data: buildResponse({ studentUid: 'p', classPeriod: 'Period 2' }),
      },
      { id: 'x', data: buildResponse({ studentUid: 'x' }) },
    ]);
    const keys = () => result.current.responses.map((r) => r._responseKey);
    expect(keys()).toEqual(['a', 'b', 'p', 'x']);

    emitSession(
      buildSession({
        status: 'active',
        classIds: ['cl-A'],
        periodNames: ['Period 1'],
        removedClasses: { classIds: ['cl-B'], periodNames: ['Period 2'] },
      })
    );
    expect(keys()).toEqual(['a', 'x']);

    emitSession(
      buildSession({
        status: 'active',
        classIds: ['cl-A', 'cl-B'],
        periodNames: ['Period 1', 'Period 2'],
      })
    );
    expect(keys()).toEqual(['a', 'b', 'p', 'x']);
  });
});

describe('useQuizSessionStudent — subscribeForReview', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (auth as unknown as { currentUser: unknown }).currentUser = {
      uid: 'sso-uid-1',
      isAnonymous: false,
    };
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockReturnValue({});
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    (firestore.query as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (firestore.where as unknown as ReturnType<typeof vi.fn>).mockReturnValue(
      {}
    );
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(() => vi.fn());
  });

  it('rejects anonymous callers — review needs a stable identity', async () => {
    (auth as unknown as { currentUser: unknown }).currentUser = {
      uid: 'anon-uid',
      isAnonymous: true,
    };
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(result.current.subscribeForReview('ABC123')).rejects.toThrow(
        /anonymous review is not supported/i
      );
    });
  });

  it('throws when no session matches the code', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ empty: true, docs: [] });

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(result.current.subscribeForReview('NOPE12')).rejects.toThrow(
        /no quiz found with that code/i
      );
    });
  });

  it('throws when the student has no response doc on the resolved session', async () => {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'ended',
          scoreVisibility: 'score-only',
        }),
      ],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => false });

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(result.current.subscribeForReview('ABC123')).rejects.toThrow(
        /no submission found/i
      );
    });
  });

  it('prefers a published-score session over a plain ended one when both share the code', async () => {
    const recentDoc = buildSessionDoc('recent', {
      status: 'ended',
      endedAt: 9999,
    });
    const publishedDoc = buildSessionDoc('published', {
      status: 'ended',
      endedAt: 1,
      scoreVisibility: 'score-only',
    });
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [recentDoc, publishedDoc],
    });
    (
      firestore.getDoc as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({ exists: () => true });

    const docMock = firestore.doc as unknown as ReturnType<typeof vi.fn>;
    docMock.mockClear();

    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.subscribeForReview('ABC123');
    });

    const responseProbeCall = docMock.mock.calls.find((args: unknown[]) =>
      args.includes('published')
    );
    expect(responseProbeCall).toBeDefined();
    const recentProbeCall = docMock.mock.calls.find((args: unknown[]) =>
      args.includes('recent')
    );
    expect(recentProbeCall).toBeUndefined();
  });
});

describe('useQuizSessionStudent — per-period joins', () => {
  const period = (state: 'open' | 'closed', label: string) => ({
    state,
    openAt: null,
    closeAt: null,
    bellPeriodId: null,
    verified: true,
    label,
  });
  const batchSet = vi.fn();
  const batchCommit = vi.fn();

  function signInAs(uid: string, isAnonymous: boolean, classIds: string[]) {
    (auth as unknown as { currentUser: unknown }).currentUser = {
      uid,
      isAnonymous,
      getIdTokenResult: () => Promise.resolve({ claims: { classIds } }),
    };
  }

  function sessionWith(extra: Partial<QuizSession>) {
    (
      firestore.getDocs as unknown as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce({
      empty: false,
      docs: [
        buildSessionDoc('s1', {
          status: 'active',
          classIds: ['A', 'B'],
          questionsInContent: true,
          periodAccess: { A: period('closed', 'P1'), B: period('open', 'P3') },
          ...extra,
        }),
      ],
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      { exists: () => false }
    );
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(() => vi.fn());
    (firestore.doc as unknown as ReturnType<typeof vi.fn>).mockImplementation(
      (...segments: unknown[]) => ({ path: segments.slice(1).join('/') })
    );
    (
      firestore.collection as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue({});
    const batch = { set: batchSet, commit: batchCommit };
    batchSet.mockReturnValue(batch);
    batchCommit.mockResolvedValue(undefined);
    (
      firestore.writeBatch as unknown as ReturnType<typeof vi.fn>
    ).mockReturnValue(batch);
  });

  it('joins the open one of two periods and seats the student in the same batch', async () => {
    signInAs('sso-1', false, ['A', 'B']);
    sessionWith({});
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123');
    });

    expect(firestore.setDoc).not.toHaveBeenCalled();
    const [[responseRef, response], [seat, seatData]] = batchSet.mock.calls as [
      { path: string },
      Record<string, unknown>,
    ][];
    expect(responseRef.path).toBe('quiz_sessions/s1/responses/sso-1');
    expect(response).toMatchObject({ classId: 'B', classPeriod: 'P3' });
    expect(seat.path).toBe('quiz_sessions/s1/seats/sso-1');
    expect(seatData).toEqual({ responseKey: 'sso-1' });
    expect(result.current.periodKeys).toEqual(['A', 'B']);
  });

  it('matches an anonymous PIN joiner to the period they picked in assignment mode', async () => {
    signInAs('anon-1', true, []);
    sessionWith({ accessMode: 'assignment' });
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await result.current.joinQuizSession('ABC123', '1234', 'P1');
    });

    const [, response] = batchSet.mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(response).toMatchObject({ classId: 'A', classPeriod: 'P1' });
  });

  it('refuses an anonymous PIN joiner in assessment mode', async () => {
    signInAs('anon-1', true, []);
    sessionWith({ accessMode: 'assessment' });
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(
        result.current.joinQuizSession('ABC123', '1234', 'P1')
      ).rejects.toThrow('This quiz needs your school sign-in');
    });
    expect(batchCommit).not.toHaveBeenCalled();
  });

  it('refuses a student in none of the targeted periods', async () => {
    signInAs('sso-2', false, ['Z']);
    sessionWith({});
    const { result } = renderHook(() => useQuizSessionStudent());
    await act(async () => {
      await expect(result.current.joinQuizSession('ABC123')).rejects.toThrow(
        "You're not in a class this quiz was assigned to"
      );
    });
  });
});

describe('useQuizSessionTeacher — per-period content', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupTeacherMocks();
  });

  it('stays loading until the content doc arrives, then merges its questions', () => {
    const byPath = new Map<string, SnapshotCallback>();
    (
      firestore.onSnapshot as unknown as ReturnType<typeof vi.fn>
    ).mockImplementation(
      (target: { path: string[] }, onNext: SnapshotCallback) => {
        byPath.set(target.path.join('/'), onNext);
        return vi.fn();
      }
    );
    const { result } = renderHook(() => useQuizSessionTeacher('sess-1'));
    act(() =>
      byPath.get('quiz_sessions/sess-1')?.({
        exists: () => true,
        data: () =>
          buildSession({
            status: 'active',
            questionsInContent: true,
            publicQuestions: [],
          }),
      })
    );
    expect(result.current.loading).toBe(true);
    act(() =>
      byPath.get('quiz_sessions/sess-1/content/questions')?.({
        exists: () => true,
        data: () => ({ publicQuestions: [{ id: 'q1' }] }),
      })
    );
    expect(result.current.loading).toBe(false);
    expect(result.current.session?.publicQuestions).toHaveLength(1);
  });
});

describe('useQuizSessionTeacher — reopenStudentAttempt vs unlockStudentAttempt', () => {
  let env: TeacherMockEnv;

  beforeEach(() => {
    vi.clearAllMocks();
    env = setupTeacherMocks();
    (firestore.getDoc as unknown as ReturnType<typeof vi.fn>).mockResolvedValue(
      { exists: () => false }
    );
  });

  function mountWithTurnedIn() {
    const hook = renderHook(() => useQuizSessionTeacher('sess-1'));
    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => buildSession({ status: 'active' }),
      });
    });
    act(() => {
      env.responsesCallback?.({
        docs: buildResponseDocs([
          {
            id: 'stu-1',
            data: {
              studentUid: 'stu-1',
              status: 'completed',
              answers: [{ questionId: 'q1', answer: 'a' }],
              completedAttempts: 1,
              tabSwitchWarnings: 3,
            } as unknown as QuizResponse,
          },
        ]),
      });
    });
    return hook;
  }

  it('reopen keeps answers, refunds the attempt and marks the unlock as a reopen', async () => {
    const { result } = mountWithTurnedIn();
    await act(async () => {
      await result.current.reopenStudentAttempt('stu-1');
    });
    const patch = env.batch.update.mock.calls[0][1] as Record<string, unknown>;
    expect(patch).toMatchObject({
      status: 'in-progress',
      completedAttempts: 0,
      unlocked: true,
      unlockKind: 'reopen',
    });
    expect(patch).not.toHaveProperty('answers');
    expect(env.batch.delete).toHaveBeenCalledWith({
      __type: 'doc',
      path: ['quiz_sessions', 'sess-1', 'grades', 'stu-1'],
    });
    expect(env.batch.commit).toHaveBeenCalledTimes(1);
  });

  it('reopen strips the published key and right/wrong marks from the attempt', async () => {
    const hook = renderHook(() => useQuizSessionTeacher('sess-1'));
    act(() => {
      env.sessionCallback?.({
        exists: () => true,
        data: () => buildSession({ status: 'active' }),
      });
    });
    act(() => {
      env.responsesCallback?.({
        docs: buildResponseDocs([
          {
            id: 'stu-1',
            data: {
              studentUid: 'stu-1',
              status: 'completed',
              answers: [{ questionId: 'q1', answer: 'a', isCorrect: true }],
              revealedAnswers: { q1: 'a' },
              completedAttempts: 1,
            } as unknown as QuizResponse,
          },
        ]),
      });
    });
    await act(async () => {
      await hook.result.current.reopenStudentAttempt('stu-1');
    });
    const patch = env.batch.update.mock.calls[0][1] as Record<string, unknown>;
    expect(patch).toMatchObject({
      revealedAnswers: DELETE_FIELD_SENTINEL,
      revealedRubricExamples: DELETE_FIELD_SENTINEL,
      revealedExplanations: DELETE_FIELD_SENTINEL,
      'resultsOverride.revealedAnswers': DELETE_FIELD_SENTINEL,
      'resultsOverride.revealedRubricExamples': DELETE_FIELD_SENTINEL,
      'resultsOverride.revealedExplanations': DELETE_FIELD_SENTINEL,
      answers: [{ questionId: 'q1', answer: 'a' }],
    });
  });

  it('unlock clears a leftover reopen marker so the one-exit rule applies', async () => {
    const { result } = mountWithTurnedIn();
    await act(async () => {
      await result.current.unlockStudentAttempt('stu-1');
    });
    const patch = env.batch.update.mock.calls[0][1] as Record<string, unknown>;
    expect(patch).toMatchObject({
      unlocked: true,
      unlockKind: DELETE_FIELD_SENTINEL,
    });
  });
  it('takes back one tab warning only when asked', async () => {
    const { result } = mountWithTurnedIn();
    await act(async () => {
      await result.current.unlockStudentAttempt('stu-1');
    });
    expect(env.batch.update.mock.calls[0][1]).not.toHaveProperty(
      'tabSwitchWarnings'
    );
    await act(async () => {
      await result.current.unlockStudentAttempt('stu-1', {
        takeBackWarning: true,
      });
    });
    expect(env.batch.update.mock.calls[1][1]).toMatchObject({
      tabSwitchWarnings: 2,
    });
  });
});
