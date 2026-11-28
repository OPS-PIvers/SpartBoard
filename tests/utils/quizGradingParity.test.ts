import { describe, expect, it } from 'vitest';
import { gradeAnswer } from '@/hooks/useQuizSession';
import {
  gradeGroupAnswer,
  parseSyncedQuestion,
  FIB_BLANK_SEP as SERVER_SEP,
  type GroupQuestion,
} from '@/functions/src/plcAssessmentMath';
import { parseManualGrades } from '@/functions/src/recomputePlcAssessments';
import { FIB_BLANK_SEP } from '@/utils/quizFibBlanks';
import type { QuizQuestion, WrittenAnswerGrade } from '@/types';

interface Case {
  name: string;
  q: Partial<QuizQuestion> & Pick<QuizQuestion, 'type' | 'correctAnswer'>;
  answers: string[];
  accepted?: string[];
}

const S = FIB_BLANK_SEP;

const cases: Case[] = [
  {
    name: 'MC',
    q: {
      type: 'MC',
      correctAnswer: 'Paris',
      incorrectAnswers: ['Rome', 'Oslo'],
    },
    answers: ['Paris', '  paris ', 'PARIS', 'Rome', '', '   ', 'Pa ris'],
  },
  {
    name: 'MC cyrillic yo',
    q: { type: 'MC', correctAnswer: 'ёлка', incorrectAnswers: ['x'] },
    answers: ['елка', 'ёлка', 'ЁЛКА'],
  },
  {
    name: 'FIB single with alternates and accepted',
    q: {
      type: 'FIB',
      correctAnswer: 'color',
      incorrectAnswers: [],
      alternateAnswers: ['colour'],
    },
    answers: ['color', 'Colour', 'hue', '', ' '],
    accepted: ['couleur'],
  },
  {
    name: 'FIB single answer typed with html',
    q: { type: 'FIB', correctAnswer: 'cat', incorrectAnswers: [] },
    answers: ['<p>cat</p>', '<p></p>', '&nbsp;', 'cat'],
  },
  ...[false, true].map((allowPartialCredit): Case => ({
    name: `FIB multi-blank partial=${allowPartialCredit}`,
    q: {
      type: 'FIB',
      correctAnswer: `red${S}blue${S}green`,
      incorrectAnswers: [],
      blankAlternates: [
        { answers: ['crimson'] },
        { answers: [] },
        { answers: ['lime'] },
      ],
      allowPartialCredit,
    },
    answers: [
      `red${S}blue${S}green`,
      `crimson${S}blue${S}lime`,
      `red${S}x${S}green`,
      `x${S}x${S}x`,
      `${S}${S}`,
      '',
      `red`,
      `RED${S} Blue ${S}`,
    ],
    accepted: [`scarlet${S}navy${S}emerald`],
  })),
  ...[false, true].map((allowPartialCredit): Case => ({
    name: `MA partial=${allowPartialCredit}`,
    q: {
      type: 'MA',
      correctAnswer: 'a|b|c',
      incorrectAnswers: ['d', 'e'],
      allowPartialCredit,
    },
    answers: [
      'a|b|c',
      'c|b|a',
      'a|b',
      'a|b|c|d',
      'd|e',
      'a',
      'a|d',
      '',
      'A|B|C',
      'a|a|b|c',
    ],
  })),
  ...[false, true].map((allowPartialCredit): Case => ({
    name: `Matching partial=${allowPartialCredit}`,
    q: {
      type: 'Matching',
      correctAnswer: 'cat:meow|dog:woof|cow:moo',
      incorrectAnswers: [],
      allowPartialCredit,
    },
    answers: [
      'cat:meow|dog:woof|cow:moo',
      'cow:moo|cat:meow|dog:woof',
      'cat:meow|dog:woof',
      'cat:meow|dog:woof|cow:moo|pig:oink',
      'cat:meow|cat:meow|dog:woof|cow:moo',
      'cat:woof|dog:meow|cow:moo',
      'cat|dog|cow',
      '',
      'CAT:MEOW|dog:woof|cow:moo',
      'cat:meow|cat:wrong|dog:woof|cow:moo',
    ],
  })),
  {
    name: 'Matching duplicate lefts in key',
    q: {
      type: 'Matching',
      correctAnswer: 'a:1|a:2|b:3',
      incorrectAnswers: [],
      allowPartialCredit: true,
    },
    answers: ['a:1|b:3', 'a:2|b:3', 'a:2|a:1|b:3'],
  },
  {
    name: 'Matching colon in definition',
    q: {
      type: 'Matching',
      correctAnswer: 'time:10:30|x:y',
      incorrectAnswers: [],
    },
    answers: ['time:10:30|x:y', 'time:10|x:y'],
  },
  ...[false, true].map((allowPartialCredit): Case => ({
    name: `Ordering partial=${allowPartialCredit}`,
    q: {
      type: 'Ordering',
      correctAnswer: 'one|two|three|four',
      incorrectAnswers: [],
      allowPartialCredit,
    },
    answers: [
      'one|two|three|four',
      'four|three|two|one',
      'two|one|three|four',
      'one|three|four',
      'one|two|three|four|five',
      'ONE|Two|three|four',
      '',
      'x|y|z',
    ],
  })),
  {
    name: 'Ordering duplicate items',
    q: {
      type: 'Ordering',
      correctAnswer: 'a|b|a',
      incorrectAnswers: [],
      allowPartialCredit: true,
    },
    answers: ['a|b|a', 'a|a|b', 'b|a|a'],
  },
  {
    name: 'points default and custom',
    q: { type: 'MC', correctAnswer: 'x', incorrectAnswers: ['y'], points: 5 },
    answers: ['x', 'y'],
  },
];

const toServer = (q: Case['q'], id: string): GroupQuestion => {
  const parsed = parseSyncedQuestion({ id, text: '', ...q });
  if (!parsed) throw new Error('question did not parse');
  return parsed;
};

const toClient = (q: Case['q'], id: string): QuizQuestion => ({
  id,
  timeLimit: 0,
  text: '',
  incorrectAnswers: [],
  ...q,
});

describe('quiz grading: client gradeAnswer and server gradeGroupAnswer agree', () => {
  it('shares the multi-blank separator', () => {
    expect(SERVER_SEP).toBe(FIB_BLANK_SEP);
  });

  for (const c of cases) {
    describe(c.name, () => {
      for (const answer of c.answers) {
        it(`answer ${JSON.stringify(answer)}`, () => {
          const client = gradeAnswer(
            toClient(c.q, 'q1'),
            answer,
            undefined,
            c.accepted
          );
          const server = gradeGroupAnswer(
            toServer(c.q, 'q1'),
            answer,
            undefined,
            c.accepted
          );
          expect(server.isCorrect).toBe(client.isCorrect);
          expect(server.pointsEarned).toBeCloseTo(client.pointsEarned, 9);
          expect(server.pointsMax).toBe(client.pointsMax);
          expect(server.state).toBe(client.state);
        });
      }
    });
  }

  describe('free-response with a manual grade', () => {
    const q = { type: 'free-response' as const, correctAnswer: '', points: 4 };
    const grades = [
      undefined,
      { pointsAwarded: 4 },
      { pointsAwarded: 2 },
      { pointsAwarded: 9 },
      { pointsAwarded: -1 },
    ];
    for (const g of grades) {
      for (const answer of ['an essay', '']) {
        it(`${JSON.stringify(g)} / ${JSON.stringify(answer)}`, () => {
          const client = gradeAnswer(toClient(q, 'q1'), answer, g as never);
          const server = gradeGroupAnswer(
            toServer(q, 'q1'),
            answer,
            g
              ? { pointsAwarded: g.pointsAwarded, scoredCriterionIds: [] }
              : undefined
          );
          expect(server).toEqual(client);
        });
      }
    }
  });

  describe('free-response rubric saved one criterion at a time', () => {
    const q = {
      type: 'free-response' as const,
      correctAnswer: '',
      points: 4,
      rubricSnapshot: {
        criteria: [{ id: 'c1' }, { id: 'c2' }],
      } as unknown as QuizQuestion['rubricSnapshot'],
    };
    const scored = (ids: string[]) => ({
      client: {
        pointsAwarded: 2,
        rubricScores: ids.map((criterionId) => ({ criterionId })),
      } as unknown as WrittenAnswerGrade,
      server: { pointsAwarded: 2, scoredCriterionIds: ids },
    });
    for (const ids of [[], ['c1'], ['c1', 'c2']]) {
      it(`criteria scored: ${ids.join(',') || 'none'}`, () => {
        const g = scored(ids);
        const client = gradeAnswer(toClient(q, 'q1'), 'essay', g.client);
        const server = gradeGroupAnswer(toServer(q, 'q1'), 'essay', g.server);
        expect(server).toEqual(client);
      });
    }
  });

  describe('teacher override on an auto-scored question (D6)', () => {
    for (const c of cases.filter((x) => x.q.type !== 'free-response')) {
      for (const awarded of [0, 0.5, 1, 99, -3]) {
        it(`${c.name} / ${awarded}`, () => {
          const answer = c.answers[0];
          const client = gradeAnswer(
            toClient(c.q, 'q1'),
            answer,
            { pointsAwarded: awarded, override: true } as WrittenAnswerGrade,
            c.accepted
          );
          const server = gradeGroupAnswer(
            toServer(c.q, 'q1'),
            answer,
            { pointsAwarded: awarded, scoredCriterionIds: [], override: true },
            c.accepted
          );
          const { autoPointsEarned, ...rest } = client;
          expect(server).toEqual(rest);
          expect(autoPointsEarned).toBeCloseTo(
            gradeAnswer(toClient(c.q, 'q1'), answer, undefined, c.accepted)
              .pointsEarned,
            9
          );
        });
      }
    }

    it('the server reads the marker from a stored grade', () => {
      expect(
        parseManualGrades({
          q1: { pointsAwarded: 1, override: true, gradedBy: 't' },
          q2: { pointsAwarded: 2, override: 'yes' },
        })
      ).toEqual({
        q1: { pointsAwarded: 1, scoredCriterionIds: [], override: true },
        q2: { pointsAwarded: 2, scoredCriterionIds: [] },
      });
    });

    it('a grade without the marker leaves an auto score alone', () => {
      const q: Case['q'] = {
        type: 'MC',
        correctAnswer: 'x',
        incorrectAnswers: ['y'],
      };
      const g = { pointsAwarded: 1 } as WrittenAnswerGrade;
      expect(gradeAnswer(toClient(q, 'q1'), 'y', g).pointsEarned).toBe(0);
      expect(
        gradeGroupAnswer(toServer(q, 'q1'), 'y', {
          pointsAwarded: 1,
          scoredCriterionIds: [],
        }).pointsEarned
      ).toBe(0);
    });

    it('a key-less question still takes an override', () => {
      const q: Case['q'] = {
        type: 'MC',
        correctAnswer: '',
        incorrectAnswers: ['y'],
      };
      const server = gradeGroupAnswer(toServer(q, 'q1'), 'y', {
        pointsAwarded: 1,
        scoredCriterionIds: [],
        override: true,
      });
      expect(server.state).toBe('scored');
      expect(server.pointsEarned).toBe(1);
    });
  });

  describe('question with no answer key', () => {
    // Documented divergence: the server reports no-key; the client has no such state. Points match.
    it('both award zero points', () => {
      const q: Case['q'] = {
        type: 'MC',
        correctAnswer: '',
        incorrectAnswers: ['y'],
      };
      const client = gradeAnswer(toClient(q, 'q1'), 'y');
      const server = gradeGroupAnswer(toServer(q, 'q1'), 'y', undefined);
      expect(server.pointsEarned).toBe(client.pointsEarned);
      expect(server.state).toBe('no-key');
    });
  });
});
